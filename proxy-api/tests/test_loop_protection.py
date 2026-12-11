"""Tests for loop-protection fingerprinting, config loading, and decisions."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.loop_protection import (
    LoopConfig,
    LoopService,
    LoopStoreResult,
    PostgresLoopLoader,
    RedisLoopStore,
    build_fingerprint,
    canonical_tools,
    cooldown_key,
    normalize_messages,
    window_key,
)

NOW = datetime(2026, 12, 10, 13, 37, 45, tzinfo=timezone.utc)
PEPPER = "test-pepper-with-enough-entropy"


class FakeLoader:
    def __init__(self, config: LoopConfig | None = None, error: Exception | None = None):
        self.config = config
        self.error = error
        self.calls: list[str] = []

    async def load(self, project_id: str) -> LoopConfig | None:
        self.calls.append(project_id)
        if self.error:
            raise self.error
        return self.config

class FakeStore:
    def __init__(self, result: LoopStoreResult | None = None, error: Exception | None = None):
        self.result = result or LoopStoreResult(blocked=False, count=1, ttl_seconds=0)
        self.error = error
        self.calls: list[tuple] = []

    async def check(self, window, cooldown, threshold, window_seconds, action, cooldown_seconds):
        self.calls.append(
            (window, cooldown, threshold, window_seconds, action, cooldown_seconds)
        )
        if self.error:
            raise self.error
        return self.result


def _config(**overrides) -> LoopConfig:
    base = dict(
        enabled=True,
        window_seconds=60,
        repeat_threshold=3,
        action="block",
        cooldown_seconds=300,
        dimensions=("api_key", "provider", "model", "prompt"),
        allowlist_models=(),
    )
    base.update(overrides)
    return LoopConfig(**base)


def _service(loader, store=None):
    return LoopService(loader, store, pepper=PEPPER, clock=lambda: NOW)


def _messages(content: str = "Hello there"):
    return [{"role": "user", "content": content}]


class TestNormalization:
    def test_collapses_whitespace_and_preserves_case(self):
        text = normalize_messages(
            [{"role": "user", "content": "  Hello   World \n\n"}]
        )
        assert text == "user:Hello World"

    def test_joins_messages_in_order(self):
        text = normalize_messages(
            [
                {"role": "system", "content": "Be brief"},
                {"role": "user", "content": "Hi"},
            ]
        )
        assert text == "system:Be brief\nuser:Hi"

    def test_list_content_contributes_text_parts_only(self):
        text = normalize_messages(
            [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": "first"},
                        {"type": "image_url", "image_url": {"url": "http://x"}},
                        {"type": "text", "text": "second"},
                    ],
                }
            ]
        )
        assert text == "user:first second"

    def test_accepts_objects_with_attributes(self):
        class Message:
            role = "user"
            content = "Hi"

        assert normalize_messages([Message()]) == "user:Hi"

    def test_tools_are_canonicalised_with_sorted_keys(self):
        left = canonical_tools([{"b": 1, "a": 2}])
        right = canonical_tools([{"a": 2, "b": 1}])
        assert left == right
        assert canonical_tools([]) is None
        assert canonical_tools(None) is None


class TestFingerprints:
    def _fingerprint(self, **overrides):
        base = dict(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            normalized_prompt="user:Hello",
            tools_json=None,
            dimensions=("api_key", "provider", "model", "prompt"),
            pepper=PEPPER,
        )
        base.update(overrides)
        return build_fingerprint(**base)

    def test_is_deterministic_and_truncated_hex(self):
        first = self._fingerprint()
        assert first == self._fingerprint()
        assert len(first) == 16
        int(first, 16)

    def test_prompt_content_never_leaves_the_function(self):
        fingerprint = self._fingerprint(normalized_prompt="user:my secret prompt")
        assert "secret" not in fingerprint
        assert "prompt" not in fingerprint

    def test_each_selected_dimension_changes_the_fingerprint(self):
        base = self._fingerprint()
        assert self._fingerprint(api_key_id="key_2") != base
        assert self._fingerprint(provider="groq") != base
        assert self._fingerprint(model="other-model") != base
        assert self._fingerprint(normalized_prompt="user:Different") != base

    def test_excluded_dimensions_do_not_change_the_fingerprint(self):
        dimensions = ("provider", "model")
        base = self._fingerprint(dimensions=dimensions, api_key_id="key_1")
        assert (
            self._fingerprint(dimensions=dimensions, api_key_id="key_2") == base
        )
        assert (
            self._fingerprint(dimensions=dimensions, normalized_prompt="other") == base
        )

    def test_tools_dimension_only_applies_when_tools_exist(self):
        dimensions = ("provider", "tools")
        without = self._fingerprint(dimensions=dimensions)
        with_tools = self._fingerprint(dimensions=dimensions, tools_json='[{"a":1}]')
        assert without != with_tools

    def test_case_is_meaningful(self):
        assert self._fingerprint(normalized_prompt="user:Hello") != self._fingerprint(
            normalized_prompt="user:hello"
        )

    def test_requires_a_pepper(self):
        with pytest.raises(ValueError):
            self._fingerprint(pepper="")


class TestPostgresLoader:
    class Pool:
        def __init__(self, row):
            self.row = row
            self.calls = 0

        async def fetchrow(self, sql, project_id):
            self.calls += 1
            return self.row

    @pytest.mark.asyncio
    async def test_parses_and_caches_config(self):
        row = {
            "enabled": True,
            "window_seconds": 120,
            "repeat_threshold": 4,
            "action": "cooldown",
            "cooldown_seconds": 600,
            "fingerprint_dimensions_json": '["provider", "model", "prompt"]',
            "allowlist_models_json": '["Llama-3.3"]',
        }
        pool = self.Pool(row)
        loader = PostgresLoopLoader(pool, cache_ttl_seconds=30)

        first = await loader.load("proj_1")
        second = await loader.load("proj_1")

        assert first is not None
        assert first.window_seconds == 120
        assert first.repeat_threshold == 4
        assert first.action == "cooldown"
        assert first.dimensions == ("provider", "model", "prompt")
        assert first.allowlist_models == ("llama-3.3",)
        assert second is first
        assert pool.calls == 1

    @pytest.mark.asyncio
    async def test_missing_row_returns_none(self):
        loader = PostgresLoopLoader(self.Pool(None))
        assert await loader.load("proj_1") is None

    @pytest.mark.asyncio
    async def test_invalid_dimensions_fall_back_to_defaults(self):
        row = {
            "enabled": True,
            "window_seconds": 60,
            "repeat_threshold": 5,
            "action": "block",
            "cooldown_seconds": 300,
            "fingerprint_dimensions_json": "[]",
            "allowlist_models_json": "[]",
        }
        loader = PostgresLoopLoader(self.Pool(row))
        config = await loader.load("proj_1")
        assert config is not None
        assert config.dimensions == ("api_key", "provider", "model", "prompt")


class TestLoopService:
    @pytest.mark.asyncio
    async def test_disabled_config_never_touches_redis(self):
        store = FakeStore()
        service = _service(FakeLoader(_config(enabled=False)), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.applied is False
        assert decision.allowed is True
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_missing_config_never_touches_redis(self):
        store = FakeStore()
        service = _service(FakeLoader(None), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id=None,
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.allowed is True
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_allowlisted_model_bypasses_the_check(self):
        store = FakeStore()
        service = _service(
            FakeLoader(_config(allowlist_models=("gpt-4.1-mini",))), store
        )

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="GPT-4.1-MINI",
            messages=_messages(),
        )

        assert decision.applied is False
        assert decision.allowed is True
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_threshold_is_counted_by_the_store(self):
        store = FakeStore(LoopStoreResult(blocked=True, count=3, ttl_seconds=17))
        service = _service(FakeLoader(_config()), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.applied is True
        assert decision.allowed is False
        assert decision.action == "block"
        assert decision.count == 3
        assert decision.retry_after_seconds == 17
        assert decision.fingerprint is not None

        window, cooldown, threshold, window_seconds, action, cooldown_seconds = store.calls[0]
        assert window == window_key("occludra:loop", "proj_1", decision.fingerprint)
        assert cooldown == cooldown_key("occludra:loop", "proj_1", decision.fingerprint)
        assert (threshold, window_seconds, action, cooldown_seconds) == (3, 60, "block", 300)

    @pytest.mark.asyncio
    async def test_cooldown_sets_a_cooldown_deadline(self):
        store = FakeStore(LoopStoreResult(blocked=True, count=3, ttl_seconds=600))
        service = _service(FakeLoader(_config(action="cooldown")), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.action == "cooldown"
        assert decision.cooldown_until == datetime(
            2026, 12, 10, 13, 47, 45, tzinfo=timezone.utc
        )

    @pytest.mark.asyncio
    async def test_allowed_repeat_has_no_action(self):
        store = FakeStore(LoopStoreResult(blocked=False, count=2, ttl_seconds=0))
        service = _service(FakeLoader(_config()), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.allowed is True
        assert decision.action is None
        assert decision.count == 2
        assert decision.cooldown_until is None

    @pytest.mark.asyncio
    async def test_redis_outage_fails_open(self):
        store = FakeStore(error=ConnectionError("redis down"))
        service = _service(FakeLoader(_config()), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.allowed is True
        assert decision.available is False
        assert decision.applied is True

    @pytest.mark.asyncio
    async def test_config_outage_fails_open(self):
        store = FakeStore()
        service = _service(FakeLoader(error=RuntimeError("db down")), store)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.allowed is True
        assert decision.available is False
        assert decision.applied is False
        assert store.calls == []

    @pytest.mark.asyncio
    async def test_missing_redis_fails_open(self):
        service = _service(FakeLoader(_config()), None)

        decision = await service.check(
            project_id="proj_1",
            api_key_id="key_1",
            provider="openai",
            model="gpt-4.1-mini",
            messages=_messages(),
        )

        assert decision.allowed is True
        assert decision.available is False


class TestRedisLoopStore:
    class ScriptClient:
        def __init__(self, result):
            self.result = result
            self.calls = []

        def register_script(self, script):
            async def _call(keys, args):
                self.calls.append((keys, args))
                return self.result

            return _call

    @pytest.mark.asyncio
    async def test_decodes_the_lua_result(self):
        client = self.ScriptClient([1, 3, 42])
        store = RedisLoopStore(client)

        result = await store.check("w", "c", 3, 60, "cooldown", 300)

        assert result == LoopStoreResult(blocked=True, count=3, ttl_seconds=42)
        keys, args = client.calls[0]
        assert keys == ["w", "c"]
        assert args == [3, 60, "cooldown", 300]
PY
echo done