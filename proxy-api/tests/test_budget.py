"""Tests for request-budget period math and admission behavior."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.budget import (
    BudgetConfig,
    BudgetService,
    PostgresBudgetLoader,
    period_bucket,
    period_ttl_seconds,
    period_window,
)

NOW = datetime(2026, 12, 10, 13, 37, 45, tzinfo=timezone.utc)


class FakeLoader:
    def __init__(self, config: BudgetConfig | None = None, error: Exception | None = None):
        self.config = config
        self.error = error
        self.calls: list[str] = []

    async def load(self, project_id: str) -> BudgetConfig | None:
        self.calls.append(project_id)
        if self.error:
            raise self.error
        return self.config


class FakeStore:
    def __init__(self, results: list[int] | None = None, error: Exception | None = None):
        self.results = results or []
        self.error = error
        self.calls: list[tuple[str, int, int]] = []

    async def admit(self, key: str, limit: int, ttl_seconds: int) -> int:
        self.calls.append((key, limit, ttl_seconds))
        if self.error:
            raise self.error
        return self.results.pop(0)


def _service(loader, store=None):
    return BudgetService(loader, store, clock=lambda: NOW)


class TestPeriodMath:
    def test_hourly_window_and_ttl(self):
        start, end = period_window("hourly", NOW)
        assert start.isoformat() == "2026-12-10T13:00:00+00:00"
        assert end.isoformat() == "2026-12-10T14:00:00+00:00"
        assert period_ttl_seconds("hourly", NOW) == 1635

    def test_daily_window_and_ttl(self):
        start, end = period_window("daily", NOW)
        assert start.isoformat() == "2026-12-10T00:00:00+00:00"
        assert end.isoformat() == "2026-12-11T00:00:00+00:00"
        assert period_ttl_seconds("daily", NOW) == 37635

    def test_monthly_window_crosses_year_boundary(self):
        start, end = period_window("monthly", NOW)
        assert start.isoformat() == "2026-12-01T00:00:00+00:00"
        assert end.isoformat() == "2027-01-01T00:00:00+00:00"
        assert period_ttl_seconds("monthly", NOW) == 1852035

    def test_buckets_match_control_plane(self):
        assert period_bucket("hourly", NOW) == "2026121013"
        assert period_bucket("daily", NOW) == "20261210"
        assert period_bucket("monthly", NOW) == "202612"

    def test_unknown_period_rejected(self):
        with pytest.raises(ValueError):
            period_window("weekly", NOW)
        with pytest.raises(ValueError):
            period_bucket("weekly", NOW)


class TestBudgetService:
    @pytest.mark.asyncio
    async def test_disabled_budget_never_touches_redis(self):
        loader = FakeLoader(BudgetConfig(enabled=False, period="daily", limit_value=5))
        store = FakeStore(results=[1])

        decision = await _service(loader, store).check("proj_1")

        assert decision.applied is False
        assert decision.allowed is True
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_missing_budget_never_touches_redis(self):
        store = FakeStore(results=[1])

        decision = await _service(FakeLoader(None), store).check("proj_1")

        assert decision.applied is False
        assert decision.allowed is True
        assert decision.available is True
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_admits_and_reports_the_new_count(self):
        loader = FakeLoader(BudgetConfig(enabled=True, period="daily", limit_value=3))
        store = FakeStore(results=[1, 2, 3])
        service = _service(loader, store)

        first = await service.check("proj_1")
        second = await service.check("proj_1")

        assert first.allowed is True and first.used == 1
        assert second.allowed is True and second.used == 2
        assert first.period == "daily"
        assert first.period_start.isoformat() == "2026-12-10T00:00:00+00:00"

    @pytest.mark.asyncio
    async def test_blocks_at_the_limit_and_keeps_used_at_limit(self):
        loader = FakeLoader(BudgetConfig(enabled=True, period="hourly", limit_value=3))
        store = FakeStore(results=[-1])

        decision = await _service(loader, store).check("proj_1")

        assert decision.applied is True
        assert decision.allowed is False
        assert decision.used == 3
        assert decision.limit == 3

    @pytest.mark.asyncio
    async def test_uses_project_scoped_key_and_ttl(self):
        loader = FakeLoader(BudgetConfig(enabled=True, period="daily", limit_value=10))
        store = FakeStore(results=[1])

        await _service(loader, store).check("proj_abc")

        key, limit, ttl = store.calls[0]
        assert key == "occludra:budget:proj_abc:daily:20261210"
        assert limit == 10
        assert ttl == 37635

    @pytest.mark.asyncio
    async def test_redis_outage_fails_open(self):
        loader = FakeLoader(BudgetConfig(enabled=True, period="daily", limit_value=3))
        store = FakeStore(error=ConnectionError("redis down"))

        decision = await _service(loader, store).check("proj_1")

        assert decision.applied is True
        assert decision.allowed is True
        assert decision.available is False

    @pytest.mark.asyncio
    async def test_missing_store_fails_open(self):
        loader = FakeLoader(BudgetConfig(enabled=True, period="daily", limit_value=3))

        decision = await _service(loader, None).check("proj_1")

        assert decision.allowed is True
        assert decision.available is False

    @pytest.mark.asyncio
    async def test_config_outage_fails_open(self):
        loader = FakeLoader(error=RuntimeError("db down"))

        decision = await _service(loader, FakeStore()).check("proj_1")

        assert decision.applied is False
        assert decision.allowed is True
        assert decision.available is False


class TestBudgetConfigCache:
    class FakePool:
        def __init__(self, row):
            self.row = row
            self.calls = 0

        async def fetchrow(self, sql, *args):
            self.calls += 1
            return self.row

    @pytest.mark.asyncio
    async def test_caches_configs_for_the_ttl(self):
        pool = self.FakePool(
            {"enabled": True, "period": "daily", "limit_value": 25}
        )
        clock = [100.0]
        loader = PostgresBudgetLoader(pool, cache_ttl_seconds=30, clock=lambda: clock[0])

        first = await loader.load("proj_1")
        clock[0] += 10
        second = await loader.load("proj_1")

        assert first == second
        assert first is not None and first.limit_value == 25
        assert pool.calls == 1

        clock[0] += 30
        await loader.load("proj_1")
        assert pool.calls == 2

    @pytest.mark.asyncio
    async def test_caches_negative_lookups(self):
        pool = self.FakePool(None)
        loader = PostgresBudgetLoader(pool, cache_ttl_seconds=30, clock=lambda: 1.0)

        assert await loader.load("proj_1") is None
        assert await loader.load("proj_1") is None
        assert pool.calls == 1
