"""Gateway API key authentication against the cloud control-plane database.

Only used when cloud mode is enabled. Keys are looked up by an HMAC-SHA256 hash
(peppered with ``GATEWAY_KEY_PEPPER``, identical to the web app) and cached
in-process for a short TTL so hot request paths do not hit Postgres every time.

Raw keys are never logged or stored here.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import time
from dataclasses import dataclass
from typing import Any, Callable


class CloudAuthUnavailable(Exception):
    """Raised when the control-plane database cannot answer an auth lookup."""


@dataclass(frozen=True)
class CloudKey:
    api_key_id: str
    project_id: str
    name: str


def hash_gateway_key(raw_key: str, pepper: str) -> str:
    """Mirror of ``hashGatewayKey`` in ``web/src/lib/api-keys.ts``."""
    return hmac.new(pepper.encode("utf-8"), raw_key.encode("utf-8"), hashlib.sha256).hexdigest()


def _cache_key(raw_key: str) -> str:
    """Cache by digest so the raw key never sits in process memory maps."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


_LOOKUP_SQL = """
    SELECT id, project_id, name
    FROM gateway_api_keys
    WHERE key_hash = $1 AND status = 'active'
"""

_TOUCH_SQL = """
    UPDATE gateway_api_keys
    SET last_used_at = now()
    WHERE id = $1
      AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')
"""


class UnavailableKeyStore:
    """Placeholder used when cloud mode is on but the database is unreachable.

    Every lookup fails closed with ``CloudAuthUnavailable`` so the gateway
    returns 503 instead of silently falling back to self-hosted YAML keys.
    """

    async def lookup(self, raw_key: str) -> CloudKey | None:  # noqa: ARG002
        raise CloudAuthUnavailable("Control-plane database is unavailable.")


class CloudKeyStore:
    """Cached, read-only key lookup with best-effort last-used tracking."""

    def __init__(
        self,
        pool: Any,
        pepper: str,
        *,
        cache_ttl_seconds: int = 30,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if not pepper:
            raise ValueError("GATEWAY_KEY_PEPPER is required for cloud key lookups.")
        self._pool = pool
        self._pepper = pepper
        self._cache_ttl = max(0, int(cache_ttl_seconds))
        self._clock = clock
        self._cache: dict[str, tuple[float, CloudKey | None]] = {}
        self._last_touched: dict[str, float] = {}
        self._tasks: set[asyncio.Task[Any]] = set()

    async def lookup(self, raw_key: str) -> CloudKey | None:
        """Return the active key record, or ``None`` for unknown/revoked keys."""
        if not raw_key:
            return None

        cache_key = _cache_key(raw_key)
        now = self._clock()
        cached = self._cache.get(cache_key)
        if cached is not None and cached[0] > now:
            return cached[1]

        key_hash = hash_gateway_key(raw_key, self._pepper)

        try:
            row = await self._pool.fetchrow(_LOOKUP_SQL, key_hash)
        except Exception as exc:  # pragma: no cover - exercised via fakes
            raise CloudAuthUnavailable("Gateway key lookup failed.") from exc

        record: CloudKey | None
        if row is None:
            record = None
        else:
            record = CloudKey(
                api_key_id=str(row["id"]),
                project_id=str(row["project_id"]),
                name=str(row["name"]),
            )

        self._cache[cache_key] = (now + self._cache_ttl, record)

        if record is not None:
            self._schedule_touch(record.api_key_id, now)

        return record

    def _schedule_touch(self, api_key_id: str, now: float) -> None:
        """Update ``last_used_at`` at most once per five minutes per key."""
        last = self._last_touched.get(api_key_id)
        if last is not None and now - last < 300:
            return
        self._last_touched[api_key_id] = now
        task = asyncio.create_task(self._safe_touch(api_key_id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _safe_touch(self, api_key_id: str) -> None:
        try:
            await self._pool.execute(_TOUCH_SQL, api_key_id)
        except Exception:  # last-used tracking is not security-critical
            return

    def clear_cache(self) -> None:
        self._cache.clear()
