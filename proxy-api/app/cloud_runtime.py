"""Cloud-mode runtime wiring.

Builds and tears down the Postgres pool, Redis client, key store, budget
service, and audit sink. Everything here is opt-in: with ``CLOUD_MODE_ENABLED``
off the gateway never imports these dependencies at runtime.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import structlog

from .audit_sink import AuditSink
from .budget import BudgetService, PostgresBudgetLoader, RedisBudgetStore
from .cloud_auth import CloudKeyStore, UnavailableKeyStore
from .config import Settings
from .loop_protection import LoopService, PostgresLoopLoader, RedisLoopStore
from .project_config import (
    PostgresDlpPolicyLoader,
    PostgresProviderCredentialLoader,
    ProjectConfigService,
    load_encryption_key,
)

log = structlog.get_logger()

# Prisma/Neon pooler parameters that libpq/asyncpg reject as server settings.
# Keep sslmode (asyncpg understands it); strip Prisma-only pooling hints so a
# copied DATABASE_URL does not crash the gateway at startup.
_UNSUPPORTED_DSN_PARAMS = {
    "schema",
    "connection_limit",
    "pool_timeout",
    "pgbouncer",
    "connect_timeout",
}


def sanitize_dsn(url: str) -> str:
    """Drop Prisma-only query parameters so asyncpg can use the same URL.

    ``DATABASE_URL`` in ``web/.env`` typically ends with ``?schema=public``,
    which Postgres treats as an unknown server parameter.
    """
    parts = urlsplit(url)
    if not parts.query:
        return url

    query = [
        (key, value)
        for key, value in parse_qsl(parts.query, keep_blank_values=True)
        if key.lower() not in _UNSUPPORTED_DSN_PARAMS
    ]
    return urlunsplit(parts._replace(query=urlencode(query)))


@dataclass
class CloudRuntime:
    pool: Any
    redis: Any
    key_store: CloudKeyStore | UnavailableKeyStore
    budget_service: BudgetService
    loop_service: LoopService
    audit_sink: AuditSink | None
    project_config: ProjectConfigService | None = None


async def build_cloud_runtime(settings: Settings) -> CloudRuntime | None:
    """Return a runtime, or ``None`` when cloud mode is misconfigured."""
    if not settings.cloud_database_url or not settings.gateway_key_pepper:
        log.error(
            "cloud_mode_misconfigured",
            database_configured=bool(settings.cloud_database_url),
            pepper_configured=bool(settings.gateway_key_pepper),
        )
        return None

    pool: Any = None
    key_store: CloudKeyStore | UnavailableKeyStore

    try:
        import asyncpg  # local import keeps self-hosted installs dependency-free
    except ImportError:
        log.error("cloud_mode_missing_dependency", dependency="asyncpg")
        return None

    try:
        pool = await asyncpg.create_pool(
            dsn=sanitize_dsn(settings.cloud_database_url),
            min_size=1,
            max_size=5,
            command_timeout=5,
        )
        key_store = CloudKeyStore(
            pool,
            settings.gateway_key_pepper,
            cache_ttl_seconds=settings.budget_cache_ttl_seconds,
        )
        log.info("cloud_database_ready")
    except Exception:
        log.error("cloud_database_unavailable", exc_info=True)
        pool = None
        key_store = UnavailableKeyStore()

    redis_client: Any = None
    store: RedisBudgetStore | None = None
    loop_store: RedisLoopStore | None = None

    if settings.redis_url:
        try:
            import redis.asyncio as redis_asyncio

            redis_client = redis_asyncio.from_url(
                settings.redis_url, decode_responses=True
            )
            store = RedisBudgetStore(redis_client)
            loop_store = RedisLoopStore(redis_client)
            log.info("cloud_redis_ready")
        except Exception:
            log.error("cloud_redis_init_failed", exc_info=True)
            redis_client = None
            store = None
    else:
        log.warning("cloud_redis_not_configured")

    loader = PostgresBudgetLoader(
        pool, cache_ttl_seconds=settings.budget_cache_ttl_seconds
    )
    budget_service = BudgetService(
        loader,
        store,
        key_prefix=settings.budget_key_prefix,
        logger=log,
    )

    loop_loader = PostgresLoopLoader(
        pool, cache_ttl_seconds=settings.budget_cache_ttl_seconds
    )
    loop_service = LoopService(
        loop_loader,
        loop_store,
        pepper=settings.gateway_key_pepper,
        key_prefix=settings.loop_key_prefix,
        logger=log,
    )

    audit_sink: AuditSink | None = None
    if settings.control_plane_url and settings.audit_ingest_secret:
        audit_sink = AuditSink(
            settings.control_plane_url, settings.audit_ingest_secret
        )
        audit_sink.start()
        log.info("audit_sink_ready", url=settings.control_plane_url)
    else:
        log.warning("audit_sink_not_configured")

    # Provider credentials and DLP policy are per project in cloud mode. Without
    # the shared encryption key the gateway cannot decrypt tenant keys, so the
    # service stays disabled and the proxy fails closed (never YAML fallback).
    project_config: ProjectConfigService | None = None
    if pool is not None:
        if settings.app_encryption_key:
            try:
                encryption_key = load_encryption_key(settings.app_encryption_key)
            except ValueError:
                log.error("cloud_project_config_disabled", reason="invalid_encryption_key")
            else:
                project_config = ProjectConfigService(
                    PostgresProviderCredentialLoader(
                        pool,
                        cache_ttl_seconds=settings.cloud_config_cache_ttl_seconds,
                    ),
                    PostgresDlpPolicyLoader(
                        pool,
                        cache_ttl_seconds=settings.cloud_config_cache_ttl_seconds,
                    ),
                    encryption_key,
                )
                log.info("cloud_project_config_ready")
        else:
            log.warning("cloud_project_config_disabled", reason="missing_encryption_key")

    return CloudRuntime(
        pool=pool,
        redis=redis_client,
        key_store=key_store,
        budget_service=budget_service,
        loop_service=loop_service,
        audit_sink=audit_sink,
        project_config=project_config,
    )


async def close_cloud_runtime(runtime: CloudRuntime) -> None:
    if runtime.audit_sink is not None:
        await runtime.audit_sink.stop()

    if runtime.redis is not None:
        try:
            await runtime.redis.aclose()
        except Exception:
            log.warning("cloud_redis_close_failed", exc_info=True)

    if runtime.pool is not None:
        try:
            await runtime.pool.close()
        except Exception:
            log.warning("cloud_database_close_failed", exc_info=True)
