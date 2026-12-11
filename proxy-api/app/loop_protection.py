"""Recursive loop protection: request fingerprints and Redis repeat counters.

Design notes:
- Postgres holds the per-project config; Redis holds the window/cooldown keys.
- Requests are fingerprinted with HMAC-SHA256 using the shared
  ``GATEWAY_KEY_PEPPER``. Only truncated hashes ever leave this module.
- One Lua round trip checks the cooldown, increments the window, and decides, so
  concurrent repeats cannot slip past the threshold.
- The Nth matching request is the first blocked request
  (``repeat_threshold=5`` allows four, blocks the fifth).
- On Redis/config failure the check fails open and reports
  ``available=False``; availability must not take all traffic down.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Protocol

DIMENSIONS = ("api_key", "provider", "model", "prompt", "tools")
DEFAULT_DIMENSIONS = ("api_key", "provider", "model", "prompt")
ACTIONS = ("block", "cooldown")
DEFAULT_WINDOW_SECONDS = 60
DEFAULT_REPEAT_THRESHOLD = 5
DEFAULT_COOLDOWN_SECONDS = 300
FINGERPRINT_LENGTH = 16

# Returns {blocked, count, ttl_seconds}. TTL is the retry delay: the remaining
# window for `block`, or the remaining/new cooldown for `cooldown`.
CHECK_SCRIPT = """
local cooldown_ttl = redis.call("TTL", KEYS[2])
if cooldown_ttl > 0 then
  return { 1, tonumber(redis.call("GET", KEYS[1]) or "0"), cooldown_ttl }
end
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))
end
if count >= tonumber(ARGV[1]) then
  if ARGV[3] == "cooldown" then
    redis.call("SET", KEYS[2], "1", "EX", tonumber(ARGV[4]))
    return { 1, count, tonumber(ARGV[4]) }
  end
  return { 1, count, redis.call("TTL", KEYS[1]) }
end
return { 0, count, 0 }
"""


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class LoopConfig:
    enabled: bool
    window_seconds: int
    repeat_threshold: int
    action: str
    cooldown_seconds: int
    dimensions: tuple[str, ...]
    allowlist_models: tuple[str, ...]


@dataclass(frozen=True)
class LoopDecision:
    applied: bool
    allowed: bool
    action: str | None
    count: int
    threshold: int
    window_seconds: int
    cooldown_until: datetime | None
    available: bool
    fingerprint: str | None = None
    retry_after_seconds: int = 1


@dataclass(frozen=True)
class LoopStoreResult:
    blocked: bool
    count: int
    ttl_seconds: int


# ── Fingerprinting ────────────────────────────────────────────────────────────


def _content_text(content: Any) -> str:
    """Extract text parts from a message content value."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                text = item.get("text")
                if isinstance(text, str):
                    parts.append(text)
        return " ".join(parts)
    return str(content)


def normalize_messages(messages: Any) -> str:
    """Join `role:collapsed content` lines. Case is preserved."""
    lines: list[str] = []
    for message in messages or ():
        if isinstance(message, dict):
            role = message.get("role", "")
            content = message.get("content")
        else:
            role = getattr(message, "role", "")
            content = getattr(message, "content", None)
        collapsed = " ".join(_content_text(content).split())
        lines.append(f"{role}:{collapsed}")
    return "\n".join(lines)


def canonical_tools(tools: Any) -> str | None:
    """Deterministic JSON for tool/function definitions, or None when absent."""
    if not tools:
        return None
    try:
        return json.dumps(tools, sort_keys=True, separators=(",", ":"), default=str)
    except (TypeError, ValueError):
        return None


def _digest(pepper: str, value: str) -> str:
    return hmac.new(
        pepper.encode("utf-8"), value.encode("utf-8"), hashlib.sha256
    ).hexdigest()


def build_fingerprint(
    *,
    project_id: str,
    api_key_id: str | None,
    provider: str | None,
    model: str | None,
    normalized_prompt: str,
    tools_json: str | None,
    dimensions: tuple[str, ...] | list[str],
    pepper: str,
) -> str:
    """Truncated HMAC fingerprint over the selected dimensions.

    Raw prompt/tool content never leaves this function: the prompt and tools
    dimensions contribute their own HMAC digests to the joined string.
    """
    if not pepper:
        raise ValueError("GATEWAY_KEY_PEPPER is required for loop fingerprints.")

    selected = [dimension for dimension in dimensions if dimension in DIMENSIONS]
    parts: list[str] = []

    for dimension in selected:
        if dimension == "api_key":
            parts.append(f"api_key={api_key_id or ''}")
        elif dimension == "provider":
            parts.append(f"provider={provider or ''}")
        elif dimension == "model":
            parts.append(f"model={model or ''}")
        elif dimension == "prompt":
            parts.append(f"prompt={_digest(pepper, normalized_prompt)}")
        elif dimension == "tools" and tools_json:
            parts.append(f"tools={_digest(pepper, tools_json)}")

    if not parts:
        # No usable dimensions: keep a stable per-project value rather than
        # colliding every request in the process.
        parts.append(f"project={project_id}")

    return _digest(pepper, "\x1f".join(parts))[:FINGERPRINT_LENGTH]


# ── Config loading ────────────────────────────────────────────────────────────


def _json_list(value: Any) -> list[Any]:
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        try:
            decoded = json.loads(value)
        except (TypeError, ValueError):
            return []
        return decoded if isinstance(decoded, list) else []
    return []


def _parse_config(row: Any) -> LoopConfig:
    dimensions = tuple(
        dimension
        for dimension in _json_list(row["fingerprint_dimensions_json"])
        if isinstance(dimension, str) and dimension in DIMENSIONS
    )
    allowlist = tuple(
        model.strip().lower()
        for model in _json_list(row["allowlist_models_json"])
        if isinstance(model, str) and model.strip()
    )
    action = str(row["action"])
    if action not in ACTIONS:
        action = "block"

    return LoopConfig(
        enabled=bool(row["enabled"]),
        window_seconds=int(row["window_seconds"]),
        repeat_threshold=int(row["repeat_threshold"]),
        action=action,
        cooldown_seconds=int(row["cooldown_seconds"]),
        dimensions=dimensions or DEFAULT_DIMENSIONS,
        allowlist_models=allowlist,
    )


class PostgresLoopLoader:
    """Read loop-protection config from the control-plane DB, cached briefly."""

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
        self._cache: dict[str, tuple[float, LoopConfig | None]] = {}

    async def load(self, project_id: str) -> LoopConfig | None:
        now = self._clock()
        cached = self._cache.get(project_id)
        if cached is not None and cached[0] > now:
            return cached[1]

        row = await self._pool.fetchrow(
            """
            SELECT enabled, window_seconds, repeat_threshold,
                   action::text AS action, cooldown_seconds,
                   fingerprint_dimensions_json, allowlist_models_json
            FROM project_loop_protection
            WHERE project_id = $1
            """,
            project_id,
        )
        config = _parse_config(row) if row is not None else None
        self._cache[project_id] = (now + self._cache_ttl, config)
        return config


# ── Redis store ───────────────────────────────────────────────────────────────


def window_key(prefix: str, project_id: str, fingerprint: str) -> str:
    return f"{prefix}:{project_id}:{fingerprint}"


def cooldown_key(prefix: str, project_id: str, fingerprint: str) -> str:
    return f"{prefix}:cooldown:{project_id}:{fingerprint}"


class LoopStore(Protocol):
    async def check(
        self,
        window: str,
        cooldown: str,
        threshold: int,
        window_seconds: int,
        action: str,
        cooldown_seconds: int,
    ) -> LoopStoreResult:
        """Atomically count a repeat and decide whether to block it."""


class RedisLoopStore:
    """Redis-backed window + cooldown counters using one Lua script."""

    def __init__(self, client: Any) -> None:
        self._client = client
        self._script = client.register_script(CHECK_SCRIPT)

    async def check(
        self,
        window: str,
        cooldown: str,
        threshold: int,
        window_seconds: int,
        action: str,
        cooldown_seconds: int,
    ) -> LoopStoreResult:
        result = await self._script(
            keys=[window, cooldown],
            args=[threshold, window_seconds, action, cooldown_seconds],
        )
        blocked, count, ttl = (int(value) for value in result)
        return LoopStoreResult(blocked=blocked == 1, count=max(0, count), ttl_seconds=max(0, ttl))


# ── Service ───────────────────────────────────────────────────────────────────


class LoopService:
    def __init__(
        self,
        loader: PostgresLoopLoader,
        store: LoopStore | None,
        *,
        pepper: str,
        key_prefix: str = "occludra:loop",
        logger: Any | None = None,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._loader = loader
        self._store = store
        self._pepper = pepper
        self._key_prefix = key_prefix
        self._logger = logger
        self._clock = clock

    def _log(self, event: str, **fields: Any) -> None:
        if self._logger is not None:
            self._logger.warning(event, **fields)

    def _open(
        self,
        *,
        applied: bool,
        action: str | None,
        threshold: int = 0,
        window_seconds: int = 0,
        available: bool,
        fingerprint: str | None = None,
    ) -> LoopDecision:
        return LoopDecision(
            applied=applied,
            allowed=True,
            action=action,
            count=0,
            threshold=threshold,
            window_seconds=window_seconds,
            cooldown_until=None,
            available=available,
            fingerprint=fingerprint,
        )

    async def check(
        self,
        *,
        project_id: str,
        api_key_id: str | None,
        provider: str | None,
        model: str | None,
        messages: Any,
        tools: Any = None,
    ) -> LoopDecision:
        try:
            config = await self._loader.load(project_id)
        except Exception:
            self._log("loop_config_unavailable", project_id=project_id)
            return self._open(applied=False, action=None, available=False)

        if config is None or not config.enabled:
            return self._open(applied=False, action=None, available=True)

        if model and model.strip().lower() in config.allowlist_models:
            return self._open(
                applied=False,
                action=config.action,
                threshold=config.repeat_threshold,
                window_seconds=config.window_seconds,
                available=True,
            )

        normalized_prompt = normalize_messages(messages)
        tools_json = canonical_tools(tools)
        fingerprint = build_fingerprint(
            project_id=project_id,
            api_key_id=api_key_id,
            provider=provider,
            model=model,
            normalized_prompt=normalized_prompt,
            tools_json=tools_json,
            dimensions=config.dimensions,
            pepper=self._pepper,
        )

        if self._store is None:
            self._log("loop_store_not_configured", project_id=project_id)
            return self._open(
                applied=True,
                action=config.action,
                threshold=config.repeat_threshold,
                window_seconds=config.window_seconds,
                available=False,
                fingerprint=fingerprint,
            )

        window = window_key(self._key_prefix, project_id, fingerprint)
        cooldown = cooldown_key(self._key_prefix, project_id, fingerprint)

        try:
            result = await self._store.check(
                window,
                cooldown,
                config.repeat_threshold,
                config.window_seconds,
                config.action,
                config.cooldown_seconds,
            )
        except Exception:
            self._log("loop_store_unavailable", project_id=project_id)
            return self._open(
                applied=True,
                action=config.action,
                threshold=config.repeat_threshold,
                window_seconds=config.window_seconds,
                available=False,
                fingerprint=fingerprint,
            )

        now = self._clock()
        blocked = result.blocked
        cooldown_until = (
            now + timedelta(seconds=max(1, result.ttl_seconds))
            if blocked and config.action == "cooldown"
            else None
        )

        return LoopDecision(
            applied=True,
            allowed=not blocked,
            action=config.action if blocked else None,
            count=result.count,
            threshold=config.repeat_threshold,
            window_seconds=config.window_seconds,
            cooldown_until=cooldown_until,
            available=True,
            fingerprint=fingerprint,
            retry_after_seconds=max(1, result.ttl_seconds) if blocked else 1,
        )
