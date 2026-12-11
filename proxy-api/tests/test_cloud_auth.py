"""Tests for cloud-mode gateway key authentication."""

from __future__ import annotations

import asyncio

import pytest

from app.cloud_auth import (
    CloudAuthUnavailable,
    CloudKeyStore,
    UnavailableKeyStore,
    hash_gateway_key,
)


class FakePool:
    def __init__(self, row=None, error: Exception | None = None):
        self.row = row
        self.error = error
        self.fetch_calls = 0
        self.executes: list[tuple] = []

    async def fetchrow(self, sql, *args):
        self.fetch_calls += 1
        if self.error:
            raise self.error
        return self.row

    async def execute(self, sql, *args):
        self.executes.append(args)


def _row(key_id="key_1", project_id="proj_1", name="CI key"):
    return {"id": key_id, "project_id": project_id, "name": name}


class TestHashing:
    def test_matches_the_web_app_hmac_sha256(self):
        # Generated with createHmac("sha256", "pepper").update("gate_live_abc")
        assert (
            hash_gateway_key("gate_live_abc", "pepper")
            == "d8d517703da43bcd84e95dc12b49a60a219b19bc4e1e166ef9f6222f21e3ac10"
        )

    def test_requires_a_pepper(self):
        with pytest.raises(ValueError):
            CloudKeyStore(FakePool(), "")


class TestCloudKeyStore:
    @pytest.mark.asyncio
    async def test_resolves_an_active_key(self):
        pool = FakePool(_row())
        store = CloudKeyStore(pool, "pepper", clock=lambda: 0.0)

        key = await store.lookup("gate_live_abc")
        await asyncio.sleep(0)

        assert key is not None
        assert key.api_key_id == "key_1"
        assert key.project_id == "proj_1"
        assert key.name == "CI key"
        assert pool.executes == [("key_1",)]

    @pytest.mark.asyncio
    async def test_unknown_or_revoked_key_returns_none(self):
        store = CloudKeyStore(FakePool(None), "pepper", clock=lambda: 0.0)

        assert await store.lookup("gate_live_revoked") is None

    @pytest.mark.asyncio
    async def test_empty_key_is_rejected_without_a_query(self):
        pool = FakePool(_row())
        store = CloudKeyStore(pool, "pepper")

        assert await store.lookup("") is None
        assert pool.fetch_calls == 0

    @pytest.mark.asyncio
    async def test_database_errors_raise_a_typed_error(self):
        store = CloudKeyStore(
            FakePool(error=ConnectionError("db down")), "pepper", clock=lambda: 0.0
        )

        with pytest.raises(CloudAuthUnavailable):
            await store.lookup("gate_live_abc")

    @pytest.mark.asyncio
    async def test_caches_positive_and_negative_lookups(self):
        clock = [0.0]
        pool = FakePool(_row())
        store = CloudKeyStore(
            pool, "pepper", cache_ttl_seconds=30, clock=lambda: clock[0]
        )

        await store.lookup("gate_live_abc")
        clock[0] = 10
        await store.lookup("gate_live_abc")
        assert pool.fetch_calls == 1

        clock[0] = 40
        await store.lookup("gate_live_abc")
        assert pool.fetch_calls == 2

        clock[0] = 100
        negative = CloudKeyStore(FakePool(None), "pepper", cache_ttl_seconds=30, clock=lambda: 100.0)
        assert await negative.lookup("gate_live_x") is None
        assert await negative.lookup("gate_live_x") is None
        assert negative._pool.fetch_calls == 1  # noqa: SLF001

    @pytest.mark.asyncio
    async def test_last_used_touch_is_throttled(self):
        clock = [0.0]
        pool = FakePool(_row())
        store = CloudKeyStore(
            pool, "pepper", cache_ttl_seconds=0, clock=lambda: clock[0]
        )

        await store.lookup("gate_live_abc")
        await asyncio.sleep(0)
        clock[0] = 1
        await store.lookup("gate_live_abc")
        await asyncio.sleep(0)

        assert len(pool.executes) == 1


class TestUnavailableKeyStore:
    @pytest.mark.asyncio
    async def test_fails_closed(self):
        with pytest.raises(CloudAuthUnavailable):
            await UnavailableKeyStore().lookup("gate_live_abc")
