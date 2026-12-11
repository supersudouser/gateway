"""Tests for best-effort audit emission to the control plane."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone

import pytest

from app.audit_sink import AuditSink, build_audit_event


class FakeResponse:
    def __init__(self, status_code: int):
        self.status_code = status_code


class FakeClient:
    def __init__(self, status_code: int = 202, error: Exception | None = None):
        self.status_code = status_code
        self.error = error
        self.calls: list[tuple[str, dict]] = []
        self.closed = False

    async def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        if self.error:
            raise self.error
        return FakeResponse(self.status_code)

    async def aclose(self):
        self.closed = True


def _event(**overrides):
    base = {
        "project_id": "proj_1",
        "request_id": "req_1",
        "outcome": "allowed",
        "status_code": 200,
    }
    base.update(overrides)
    return build_audit_event(**base)


class TestBuildAuditEvent:
    def test_payload_is_metadata_only(self):
        event = build_audit_event(
            project_id="proj_1",
            request_id="req_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            outcome="blocked_pii",
            status_code=400,
            pii_detected=True,
            dlp_action="block",
            violation_count=2,
            entity_types=["EMAIL_ADDRESS", "PROMPT_INJECTION", "EMAIL_ADDRESS"],
            latency_ms=120,
            dlp_latency_ms=40,
            upstream_latency_ms=None,
            error_code="pii_detected",
            created_at=datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc),
        )

        assert event["projectId"] == "proj_1"
        assert event["requestId"] == "req_1"
        assert event["apiKeyId"] == "key_1"
        assert event["outcome"] == "blocked_pii"
        assert event["entityTypes"] == ["EMAIL_ADDRESS", "PROMPT_INJECTION"]
        assert event["createdAt"].startswith("2026-12-10T12:00:00")
        assert "prompt" not in event
        assert "response" not in event
        assert "content" not in event

    def test_budget_snapshot_is_included(self):
        event = _event(
            outcome="blocked_budget",
            status_code=429,
            error_code="budget_exhausted",
            budget_period="daily",
            budget_limit=3,
            budget_used=3,
        )

        assert event["budgetPeriod"] == "daily"
        assert event["budgetLimit"] == 3
        assert event["budgetUsed"] == 3

    def test_loop_snapshot_is_included(self):
        cooldown_until = datetime(2026, 12, 10, 13, 47, tzinfo=timezone.utc)
        event = _event(
            outcome="blocked_loop",
            status_code=429,
            error_code="loop_detected",
            loop_fingerprint="deadbeef01234567",
            loop_action="cooldown",
            loop_repeat_count=5,
            loop_window_seconds=60,
            loop_cooldown_until=cooldown_until,
        )

        assert event["loopFingerprint"] == "deadbeef01234567"
        assert event["loopAction"] == "cooldown"
        assert event["loopRepeatCount"] == 5
        assert event["loopWindowSeconds"] == 60
        assert event["loopCooldownUntil"].startswith("2026-12-10T13:47:00")

    def test_values_are_trimmed_and_bounded(self):
        event = _event(provider="  openai  ", model="m" * 200, error_code="x" * 200)

        assert event["provider"] == "openai"
        assert len(event["model"]) == 120
        assert len(event["errorCode"]) == 80


class TestAuditSink:
    @pytest.mark.asyncio
    async def test_disabled_sink_drops_events(self):
        sink = AuditSink("", "secret")
        assert sink.enabled is False
        assert sink.emit(_event()) is False

        sink = AuditSink("http://cp.example", "")
        assert sink.emit(_event()) is False

    @pytest.mark.asyncio
    async def test_full_queue_drops_instead_of_blocking(self):
        client = FakeClient()
        sink = AuditSink("http://cp.example", "secret", queue_size=1, client=client)

        assert sink.emit(_event()) is True
        assert sink.emit(_event()) is False
        assert sink.dropped == 1

    @pytest.mark.asyncio
    async def test_send_posts_the_bearer_secret_and_payload(self):
        client = FakeClient(status_code=202)
        sink = AuditSink("http://cp.example/", "secret", client=client)

        await sink._send(_event())  # noqa: SLF001

        url, kwargs = client.calls[0]
        assert url == "http://cp.example/api/internal/audit-events"
        assert kwargs["headers"]["Authorization"] == "Bearer secret"
        assert kwargs["json"]["events"][0]["requestId"] == "req_1"
        assert sink.sent == 1

    @pytest.mark.asyncio
    async def test_rejections_and_network_errors_are_counted_not_raised(self):
        rejected = AuditSink(
            "http://cp.example", "secret", client=FakeClient(status_code=500)
        )
        await rejected._send(_event())  # noqa: SLF001
        assert rejected.failed == 1

        broken = AuditSink(
            "http://cp.example", "secret", client=FakeClient(error=ConnectionError())
        )
        await broken._send(_event())  # noqa: SLF001
        assert broken.failed == 1

    @pytest.mark.asyncio
    async def test_worker_flushes_queued_events_on_stop(self):
        client = FakeClient()
        sink = AuditSink("http://cp.example", "secret", client=client)
        sink.start()

        assert sink.emit(_event(request_id="req_a")) is True

        for _ in range(50):
            if sink.sent == 1:
                break
            await asyncio.sleep(0.01)

        await sink.stop()

        assert sink.sent == 1
        assert client.closed is False  # injected clients are owned by the caller
