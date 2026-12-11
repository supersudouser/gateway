"""Best-effort audit event emission to the cloud control plane.

The request path never waits for the control plane: events go onto a bounded
queue and a background task posts them. If the queue is full or the sink is not
configured, the event is dropped and counted — a control-plane outage must not
break gateway traffic.

Payloads are metadata only. Raw prompts, responses, and PII values are never
included by construction.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

import httpx

log = logging.getLogger(__name__)

DEFAULT_QUEUE_SIZE = 1000
DEFAULT_TIMEOUT_SECONDS = 2.0


def _trim(value: str | None, limit: int) -> str | None:
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed[:limit] if trimmed else None


def build_audit_event(
    *,
    project_id: str,
    request_id: str,
    outcome: str,
    status_code: int,
    api_key_id: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    pii_detected: bool = False,
    dlp_action: str | None = None,
    violation_count: int = 0,
    entity_types: list[str] | tuple[str, ...] = (),
    latency_ms: int | None = None,
    dlp_latency_ms: int | None = None,
    upstream_latency_ms: int | None = None,
    error_code: str | None = None,
    budget_period: str | None = None,
    budget_limit: int | None = None,
    budget_used: int | None = None,
    loop_fingerprint: str | None = None,
    loop_action: str | None = None,
    loop_repeat_count: int | None = None,
    loop_window_seconds: int | None = None,
    loop_cooldown_until: datetime | None = None,
    created_at: datetime | None = None,
) -> dict[str, Any]:
    """Build a metadata-only event accepted by ``auditIngestSchema``."""
    entities = sorted({e for e in entity_types if e})[:50]

    return {
        "projectId": project_id,
        "requestId": request_id,
        "apiKeyId": api_key_id,
        "provider": _trim(provider, 50),
        "model": _trim(model, 120),
        "outcome": outcome,
        "statusCode": int(status_code),
        "piiDetected": bool(pii_detected),
        "dlpAction": dlp_action,
        "violationCount": max(0, int(violation_count)),
        "entityTypes": entities,
        "latencyMs": latency_ms,
        "dlpLatencyMs": dlp_latency_ms,
        "upstreamLatencyMs": upstream_latency_ms,
        "errorCode": _trim(error_code, 80),
        "budgetPeriod": budget_period,
        "budgetLimit": budget_limit,
        "budgetUsed": budget_used,
        "loopFingerprint": _trim(loop_fingerprint, 64),
        "loopAction": loop_action,
        "loopRepeatCount": loop_repeat_count,
        "loopWindowSeconds": loop_window_seconds,
        "loopCooldownUntil": loop_cooldown_until.isoformat()
        if loop_cooldown_until is not None
        else None,
        "createdAt": (created_at or datetime.now(timezone.utc)).isoformat(),
    }


class AuditSink:
    """Bounded, non-blocking audit emitter."""

    def __init__(
        self,
        control_plane_url: str,
        secret: str,
        *,
        queue_size: int = DEFAULT_QUEUE_SIZE,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._url = control_plane_url.rstrip("/")
        self._secret = secret
        self._timeout = timeout_seconds
        self._client = client
        self._owns_client = client is None
        self._queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue(
            maxsize=max(1, queue_size)
        )
        self._worker: asyncio.Task[None] | None = None
        self.dropped = 0
        self.sent = 0
        self.failed = 0

    @property
    def enabled(self) -> bool:
        return bool(self._url and self._secret)

    def start(self) -> None:
        if not self.enabled or self._worker is not None:
            return
        self._worker = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._worker is None:
            if self._client is not None and self._owns_client:
                await self._client.aclose()
                self._client = None
            return

        # Sentinel wakes the worker; wait briefly for in-flight posts.
        try:
            self._queue.put_nowait(None)
        except asyncio.QueueFull:
            pass

        try:
            await asyncio.wait_for(self._worker, timeout=self._timeout + 1)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            self._worker.cancel()

        self._worker = None
        if self._client is not None and self._owns_client:
            await self._client.aclose()
            self._client = None

    def emit(self, event: dict[str, Any]) -> bool:
        """Queue one event. Never blocks and never raises."""
        if not self.enabled:
            return False

        try:
            self._queue.put_nowait(event)
            return True
        except asyncio.QueueFull:
            self.dropped += 1
            if self.dropped == 1 or self.dropped % 100 == 0:
                log.warning("audit_sink_full", extra={"dropped": self.dropped})
            return False

    async def _run(self) -> None:
        while True:
            event = await self._queue.get()
            if event is None:
                self._queue.task_done()
                return

            await self._send(event)
            self._queue.task_done()

    async def _send(self, event: dict[str, Any]) -> None:
        client = self._get_client()
        try:
            response = await client.post(
                f"{self._url}/api/internal/audit-events",
                json={"events": [event]},
                headers={"Authorization": f"Bearer {self._secret}"},
                timeout=self._timeout,
            )
            if response.status_code >= 400:
                self.failed += 1
                log.warning(
                    "audit_sink_rejected",
                    extra={"status": response.status_code},
                )
            else:
                self.sent += 1
        except Exception:
            self.failed += 1
            log.warning("audit_sink_request_failed", exc_info=True)

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self._timeout)
        return self._client
