"""Tests for DB-backed provider credentials and DLP policy (cloud mode)."""

from __future__ import annotations

import base64
import json

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.project_config import (
    PostgresDlpPolicyLoader,
    PostgresProviderCredentialLoader,
    ProjectConfigService,
    ProjectConfigUnavailable,
    SecretDecryptError,
    decrypt_secret,
    ensure_prompt_injection,
    load_encryption_key,
)

# 32-byte key in hex form, matching what web/ accepts for APP_ENCRYPTION_KEY.
HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

# Produced by Node with node:crypto using the key above and a fixed IV, in the
# exact `v1:<iv>:<tag>:<ciphertext>` format `web/src/lib/crypto.ts` writes.
NODE_PAYLOAD = "v1:AAECAwQFBgcICQoL:QHnEzu9G75+CiLQMU5rHOw==:8m+3aWOUViXprqphEsuP8Xr/IIvt"
NODE_PLAINTEXT = "sk-test-secret-123456"


def _encrypt(plaintext: str, key: bytes) -> str:
    iv = bytes(range(12))
    ciphertext_and_tag = AESGCM(key).encrypt(iv, plaintext.encode("utf-8"), None)
    ciphertext, tag = ciphertext_and_tag[:-16], ciphertext_and_tag[-16:]
    return ":".join(
        [
            "v1",
            base64.b64encode(iv).decode(),
            base64.b64encode(tag).decode(),
            base64.b64encode(ciphertext).decode(),
        ]
    )


class TestLoadEncryptionKey:
    def test_accepts_hex(self):
        assert load_encryption_key(HEX_KEY) == bytes.fromhex(HEX_KEY)

    def test_accepts_base64(self):
        key = bytes(range(32))
        assert load_encryption_key(base64.b64encode(key).decode()) == key

    def test_rejects_empty(self):
        with pytest.raises(ValueError):
            load_encryption_key("")

    def test_rejects_wrong_length(self):
        with pytest.raises(ValueError):
            load_encryption_key(base64.b64encode(b"short").decode())

    def test_rejects_non_base64(self):
        with pytest.raises(ValueError):
            load_encryption_key("not-a-valid-key!")


class TestDecryptSecret:
    def test_decrypts_payload_written_by_the_web_app(self):
        key = load_encryption_key(HEX_KEY)
        assert decrypt_secret(NODE_PAYLOAD, key) == NODE_PLAINTEXT

    def test_round_trip(self):
        key = bytes(range(32))
        payload = _encrypt("sk-another-secret", key)
        assert decrypt_secret(payload, key) == "sk-another-secret"

    def test_rejects_unknown_version(self):
        key = load_encryption_key(HEX_KEY)
        with pytest.raises(SecretDecryptError):
            decrypt_secret("v2:" + NODE_PAYLOAD.split(":", 1)[1], key)

    def test_rejects_short_iv(self):
        key = load_encryption_key(HEX_KEY)
        _, _, tag, ciphertext = NODE_PAYLOAD.split(":")
        with pytest.raises(SecretDecryptError):
            decrypt_secret(f"v1:AAEC:{tag}:{ciphertext}", key)

    def test_rejects_tampered_ciphertext(self):
        key = load_encryption_key(HEX_KEY)
        version, iv, tag, ciphertext = NODE_PAYLOAD.split(":")
        tampered = "^" + ciphertext[1:]
        with pytest.raises(SecretDecryptError):
            decrypt_secret(f"{version}:{iv}:{tag}:{tampered}", key)

    def test_rejects_wrong_key(self):
        key = bytes(range(32))
        with pytest.raises(SecretDecryptError):
            decrypt_secret(NODE_PAYLOAD, key)

    def test_rejects_malformed_payload(self):
        key = load_encryption_key(HEX_KEY)
        with pytest.raises(SecretDecryptError):
            decrypt_secret("not-an-encrypted-secret", key)


class FakePool:
    def __init__(self, row=None, error=None):
        self.row = row
        self.error = error
        self.calls = 0

    async def fetchrow(self, sql, *args):
        self.calls += 1
        if self.error:
            raise self.error
        return self.row


class TestProviderCredentialLoader:
    def test_caches_hits(self):
        pool = FakePool(row={"encrypted_api_key": "x", "default_model": None, "status": "active"})
        clock = _Clock()
        loader = PostgresProviderCredentialLoader(pool, cache_ttl_seconds=30, clock=clock)

        async def run():
            first = await loader.load("proj_1", "openai")
            second = await loader.load("proj_1", "openai")
            return first, second

        first, second = _run(run())
        assert first is second
        assert pool.calls == 1

    def test_caches_misses(self):
        pool = FakePool(row=None)
        loader = PostgresProviderCredentialLoader(pool, cache_ttl_seconds=30, clock=_Clock())

        async def run():
            assert await loader.load("proj_1", "openai") is None
            assert await loader.load("proj_1", "openai") is None

        _run(run())
        assert pool.calls == 1

    def test_cache_expires(self):
        pool = FakePool(row=None)
        clock = _Clock()
        loader = PostgresProviderCredentialLoader(pool, cache_ttl_seconds=10, clock=clock)

        async def run():
            await loader.load("proj_1", "openai")
            clock.advance(11)
            await loader.load("proj_1", "openai")

        _run(run())
        assert pool.calls == 2

    def test_raises_when_database_fails(self):
        loader = PostgresProviderCredentialLoader(
            FakePool(error=RuntimeError("db down")), clock=_Clock()
        )

        with pytest.raises(ProjectConfigUnavailable):
            _run(loader.load("proj_1", "openai"))


class TestDlpPolicyLoader:
    def test_parses_entities(self):
        pool = FakePool(
            row={
                "action": "block",
                "confidence_threshold": 0.55,
                "entities_json": ["EMAIL_ADDRESS", "PROMPT_INJECTION"],
                "version": 3,
            }
        )
        loader = PostgresDlpPolicyLoader(pool, clock=_Clock())

        policy = _run(loader.load("proj_1"))

        assert policy is not None
        assert policy.action == "block"
        assert policy.confidence_threshold == 0.55
        assert policy.entities == ("EMAIL_ADDRESS", "PROMPT_INJECTION")
        assert policy.version == 3

    def test_malformed_entities_fall_back_to_defaults(self):
        pool = FakePool(
            row={
                "action": "redact",
                "confidence_threshold": 0.4,
                "entities_json": "not json",
                "version": 1,
            }
        )
        loader = PostgresDlpPolicyLoader(pool, clock=_Clock())

        policy = _run(loader.load("proj_1"))

        assert policy is not None
        assert policy.entities == ()

    def test_missing_policy_returns_none(self):
        loader = PostgresDlpPolicyLoader(FakePool(row=None), clock=_Clock())
        assert _run(loader.load("proj_1")) is None

    def test_raises_when_database_fails(self):
        loader = PostgresDlpPolicyLoader(
            FakePool(error=RuntimeError("db down")), clock=_Clock()
        )
        with pytest.raises(ProjectConfigUnavailable):
            _run(loader.load("proj_1"))


class TestProjectConfigService:
    def _service(self, credential_row=None, policy_row=None, key=None):
        return ProjectConfigService(
            PostgresProviderCredentialLoader(
                FakePool(row=credential_row), clock=_Clock()
            ),
            PostgresDlpPolicyLoader(FakePool(row=policy_row), clock=_Clock()),
            key if key is not None else load_encryption_key(HEX_KEY),
        )

    def test_returns_decrypted_credential(self):
        service = self._service(
            credential_row={
                "encrypted_api_key": NODE_PAYLOAD,
                "default_model": "gpt-4.1-mini",
                "status": "active",
            }
        )

        credential = _run(service.credential("proj_1", "openai"))

        assert credential is not None
        assert credential.api_key == NODE_PLAINTEXT
        assert credential.default_model == "gpt-4.1-mini"

    def test_returns_none_without_row(self):
        service = self._service(credential_row=None)
        assert _run(service.credential("proj_1", "openai")) is None

    def test_returns_none_for_empty_secret(self):
        service = self._service(
            credential_row={
                "encrypted_api_key": "",
                "default_model": None,
                "status": "active",
            }
        )
        assert _run(service.credential("proj_1", "openai")) is None

    def test_returns_none_when_decryption_fails(self):
        service = self._service(
            credential_row={
                "encrypted_api_key": NODE_PAYLOAD,
                "default_model": None,
                "status": "active",
            },
            key=bytes(range(32)),
        )
        assert _run(service.credential("proj_1", "openai")) is None

    def test_returns_none_for_disabled_credential(self):
        service = self._service(
            credential_row={
                "encrypted_api_key": NODE_PAYLOAD,
                "default_model": None,
                "status": "disabled",
            }
        )
        assert _run(service.credential("proj_1", "openai")) is None

    def test_policy_lookup(self):
        service = self._service(
            policy_row={
                "action": "redact",
                "confidence_threshold": 0.3,
                "entities_json": json.dumps(["EMAIL_ADDRESS"]),
                "version": 1,
            }
        )
        policy = _run(service.dlp_policy("proj_1"))
        assert policy is not None
        assert policy.action == "redact"


class TestEnsurePromptInjection:
    def test_appends_when_missing(self):
        assert ensure_prompt_injection(["EMAIL_ADDRESS"]) == [
            "EMAIL_ADDRESS",
            "PROMPT_INJECTION",
        ]

    def test_does_not_duplicate(self):
        assert ensure_prompt_injection(["PROMPT_INJECTION", "EMAIL_ADDRESS"]) == [
            "PROMPT_INJECTION",
            "EMAIL_ADDRESS",
        ]

    def test_none_stays_none(self):
        assert ensure_prompt_injection(None) is None

    def test_accepts_tuples(self):
        assert ensure_prompt_injection(("EMAIL_ADDRESS",)) == [
            "EMAIL_ADDRESS",
            "PROMPT_INJECTION",
        ]


def _run(coro):
    """Run a coroutine without pytest-asyncio."""
    import asyncio

    return asyncio.run(coro)


class _Clock:
    def __init__(self) -> None:
        self.value = 0.0

    def __call__(self) -> float:
        return self.value

    def advance(self, seconds: float) -> None:
        self.value += seconds
