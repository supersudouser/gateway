"""Per-project request budgets: UTC period math and atomic Redis admission.

Design notes:
- Postgres holds the budget configuration; Redis holds the counter.
- One Lua round trip checks the limit and increments atomically, so concurrent
  requests cannot overshoot.
- Keys expire shortly after the UTC period boundary, so usage resets without a
  cron job or reset task.
- On a Redis outage the request is allowed (fail-open) and reported as
  ``available=False``; an outage must not take all traffic down.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Protocol

PERIODS = ("hourly", "daily", "monthly")
TTL_GRACE_SECONDS = 300

# Returns the new count, or -1 when the limit has already been reached.
ADMIT_SCRIPT = """
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local limit = tonumber(ARGV[1])
if current >= limit then
  return -1
end
local next_value = redis.call("INCR", KEYS[1])
if next_value == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))
end
return next_value
"""


@dataclass(frozen=True)
class BudgetConfig:
    enabled: bool
    period: str
    limit_value: int


@dataclass(frozen=True)
class BudgetDecision:
    applied: bool
    allowed: bool
    used: int
    limit: int
    period: str | None
    period_start: datetime | None
    period_end: datetime | None
    available: bool


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def period_window(period: str, now: datetime) -> tuple[datetime, datetime]:
    """Return ``[start, end)`` UTC boundaries for the configured period."""
    now = now.astimezone(timezone.utc)

    if period == "hourly":
        start = now.replace(minute=0, second=0, microsecond=0)
        return start, start + timedelta(hours=1)

    if period == "daily":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        return start, start + timedelta(days=1)

    if period == "monthly":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        if start.month == 12:
            end = start.replace(year=start.year + 1, month=1)
        else:
            end = start.replace(month=start.month + 1)
        return start, end

    raise ValueError(f"Unsupported budget period: {period}")


def period_bucket(period: str, now: datetime) -> str:
    """Calendar bucket used in the Redis key, e.g. 2026121013 / 20261210 / 202612."""
    now = now.astimezone(timezone.utc)
    if period == "hourly":
        return f"{now.year:04d}{now.month:02d}{now.day:02d}{now.hour:02d}"
    if period == "daily":
        return f"{now.year:04d}{now.month:02d}{now.day:02d}"
    if period == "monthly":
        return f"{now.year:04d}{now.month:02d}"
    raise ValueError(f"Unsupported budget period: {period}")


def period_ttl_seconds(period: str, now: datetime) -> int:
    """Seconds until the period resets, plus a grace window."""
    _, end = period_window(period, now)
    remaining = (end - now.astimezone(timezone.utc)).total_seconds()
    return max(1, math.ceil(remaining)) + TTL_GRACE_SECONDS


class BudgetStore(Protocol):
    async def admit(self, key: str, limit: int, ttl_seconds: int) -> int:
        """Atomically admit one request. Returns the new count or -1 if blocked."""


class PostgresBudgetLoader:
    """Read budget config from the control-plane DB, cached for a short TTL."""

    def __init__(
        self,
        pool: Any,
        *,
        cache_ttl_seconds: int = 30,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._pool = pool
        self._cache_ttl = max(0, int(cache_ttl_seconds))
        self._clock = clock
        self._cache: dict[str, tuple[float, BudgetConfig | None]] = {}

    async def load(self, project_id: str) -> BudgetConfig | None:
        now = self._clock()
        cached = self._cache.get(project_id)
        if cached is not None and cached[0] > now:
            return cached[1]

        row = await self._pool.fetchrow(
            """
            SELECT enabled, period::text AS period, limit_value
            FROM project_budgets
            WHERE project_id = $1
            """,
            project_id,
        )

        config: BudgetConfig | None
        if row is None:
            config = None
        else:
            config = BudgetConfig(
                enabled=bool(row["enabled"]),
                period=str(row["period"]),
                limit_value=int(row["limit_value"]),
            )

        self._cache[project_id] = (now + self._cache_ttl, config)
        return config


class RedisBudgetStore:
    """Redis-backed atomic admission using a single Lua script."""

    def __init__(self, client: Any) -> None:
        self._client = client
        self._script = client.register_script(ADMIT_SCRIPT)

    async def admit(self, key: str, limit: int, ttl_seconds: int) -> int:
        result = await self._script(keys=[key], args=[limit, ttl_seconds])
        return int(result)


class BudgetService:
    def __init__(
        self,
        loader: PostgresBudgetLoader,
        store: BudgetStore | None,
        *,
        key_prefix: str = "occludra:budget",
        logger: Any | None = None,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._loader = loader
        self._store = store
        self._key_prefix = key_prefix
        self._logger = logger
        self._clock = clock

    def _log(self, event: str, **fields: Any) -> None:
        if self._logger is not None:
            self._logger.warning(event, **fields)

    async def check(self, project_id: str) -> BudgetDecision:
        """Resolve the project budget and admit one request if it is enabled."""
        now = self._clock()

        try:
            config = await self._loader.load(project_id)
        except Exception:
            # Budget config is not auth-critical: fail open, but never silently.
            self._log("budget_config_unavailable", project_id=project_id)
            return BudgetDecision(
                applied=False,
                allowed=True,
                used=0,
                limit=0,
                period=None,
                period_start=None,
                period_end=None,
                available=False,
            )

        if config is None or not config.enabled:
            return BudgetDecision(
                applied=False,
                allowed=True,
                used=0,
                limit=config.limit_value if config else 0,
                period=config.period if config else None,
                period_start=None,
                period_end=None,
                available=True,
            )

        if config.period not in PERIODS:
            self._log("budget_config_invalid_period", period=config.period)
            return BudgetDecision(
                applied=False,
                allowed=True,
                used=0,
                limit=config.limit_value,
                period=None,
                period_start=None,
                period_end=None,
                available=False,
            )

        start, end = period_window(config.period, now)
        ttl = period_ttl_seconds(config.period, now)
        key = self._key(project_id, config.period, now)

        if self._store is None:
            self._log("budget_store_not_configured", project_id=project_id)
            return BudgetDecision(
                applied=True,
                allowed=True,
                used=0,
                limit=config.limit_value,
                period=config.period,
                period_start=start,
                period_end=end,
                available=False,
            )

        try:
            result = await self._store.admit(key, config.limit_value, ttl)
        except Exception:
            self._log("budget_store_unavailable", project_id=project_id)
            return BudgetDecision(
                applied=True,
                allowed=True,
                used=0,
                limit=config.limit_value,
                period=config.period,
                period_start=start,
                period_end=end,
                available=False,
            )

        allowed = result >= 0
        return BudgetDecision(
            applied=True,
            allowed=allowed,
            used=result if allowed else config.limit_value,
            limit=config.limit_value,
            period=config.period,
            period_start=start,
            period_end=end,
            available=True,
        )

    def _key(self, project_id: str, period: str, now: datetime) -> str:
        return f"{self._key_prefix}:{project_id}:{period}:{period_bucket(period, now)}"
