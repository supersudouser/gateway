"""Per-project provider credentials and DLP policy for cloud mode.

With cloud mode enabled the control plane is the source of truth for a
project's upstream provider keys and DLP policy. This module reads those rows
from Postgres, decrypts provider keys with the same AES-256-GCM format the web
app writes (``APP_ENCRYPTION_KEY``), and caches results briefly so the hot
request path does not hit the database every time.

Self-hosted mode never imports this module at runtime: ``gateway.yaml`` remains
the source of truth when ``CLOUD_MODE_ENABLED`` is off.
"""

from __future__ import annotations

import base64
import binascii
import json
import re
import time
from dataclasses import dataclass
from typing import Any, Callable

import structlog
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

log = structlog.get_logger()

_SECRET_VERSION = "v1"
_IV_BYTES = 12
_TAG_BYTES = 16
_KEY_BYTES = 32
_HEX_KEY_RE = re.compile(r"^[0-9a-fA-F]{64}$")

PROMPT_INJECTION_ENTITY = "PROMPT_INJECTION"


class ProjectConfigUnavailable(Exception):
    """Raised when a provider/policy lookup cannot be completed safely."""


class SecretDecryptError(Exception):
    """Raised when an encrypted secret is malformed or fails authentication."""


@dataclass(frozen=True)
class ProviderCredential:
    """An active, decrypted provider credential for one project."""

    provider: str
    api_key: str
    default_model: str | None
    status: str


@dataclass(frozen=True)
class ProjectDlpPolicy:
    """The stored DLP policy for one project."""

    action: str
    confidence_threshold: float
    entities: tuple[str, ...]
    version: int


@dataclass(frozen=True)
class _CredentialRow:
    encrypted_api_key: str
    default_model: str | None
    status: str


def load_encryption_key(raw: str) -> bytes:
    """Parse ``APP_ENCRYPTION_KEY`` (base64 or 64-char hex, 32 bytes)."""
    if not raw or not raw.strip():
        raise ValueError("APP_ENCRYPTION_KEY is not configured.")

    trimmed = raw.strip()
    try:
        if _HEX_KEY_RE.match(trimmed):
            key = bytes.fromhex(trimmed)
        else:
            key = base64.b64decode(trimmed, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("APP_ENCRYPTION_KEY must be base64 or 64-character hex.") from exc

    if len(key) != _KEY_BYTES:
        raise ValueError("APP_ENCRYPTION_KEY must decode to 32 bytes.")
    return key


def decrypt_secret(payload: str, key: bytes) -> str:
    """Decrypt a ``v1:<iv>:<tag>:<ciphertext>`` payload written by ``web``."""
    if len(key) != _KEY_BYTES:
        raise SecretDecryptError("Encryption key must be 32 bytes.")

    parts = payload.split(":")
    if len(parts) != 4 or parts[0] != _SECRET_VERSION:
        raise SecretDecryptError("Unsupported encrypted secret format.")

    _, iv_b64, tag_b64, ciphertext_b64 = parts
    try:
        iv = base64.b64decode(iv_b64, validate=True)
        tag = base64.b64decode(tag_b64, validate=True)
        ciphertext = base64.b64decode(ciphertext_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise SecretDecryptError("Encrypted secret is not valid base64.") from exc

    if len(iv) != _IV_BYTES:
        raise SecretDecryptError("Encrypted secret has an invalid IV.")
    if len(tag) != _TAG_BYTES:
        raise SecretDecryptError("Encrypted secret has an invalid authentication tag.")

    try:
        plaintext = AESGCM(key).decrypt(iv, ciphertext + tag, None)
    except InvalidTag as exc:
        raise SecretDecryptError("Encrypted secret failed authentication.") from exc
    except ValueError as exc:
        raise SecretDecryptError("Encrypted secret could not be decrypted.") from exc

    try:
        return plaintext.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise SecretDecryptError("Encrypted secret is not valid UTF-8.") from exc


def ensure_prompt_injection(entities: list[str] | tuple[str, ...] | None) -> list[str] | None:
    """Return the entity list with PROMPT_INJECTION guaranteed to be present.

    ``None`` means "no entity scoping" (Presidio checks everything), which
    already covers injection detection; it is passed through unchanged.
    """
    if entities is None:
        return None

    result = [entity for entity in entities if entity]
    if PROMPT_INJECTION_ENTITY not in result:
        result.append(PROMPT_INJECTION_ENTITY)
    return result


_CREDENTIAL_SQL = """
    SELECT encrypted_api_key, default_model, status
    FROM provider_credentials
    WHERE project_id = $1 AND provider = $2 AND status = 'active'
"""

_POLICY_SQL = """
    SELECT action::text AS action,
           confidence_threshold,
           entities_json,
           version
    FROM dlp_policies
    WHERE project_id = $1
"""


def _parse_entities(value: Any) -> tuple[str, ...] | None:
    """Normalize ``entities_json``; malformed values fall back to defaults."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return None
    if not isinstance(value, list):
        return None
    return tuple(item for item in value if isinstance(item, str) and item)


class PostgresProviderCredentialLoader:
    """Read provider credentials from Postgres with a short TTL cache."""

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
        self._cache: dict[tuple[str, str], tuple[float, _CredentialRow | None]] = {}

    async def load(self, project_id: str, provider: str) -> _CredentialRow | None:
        """Return the active credential row, or ``None`` when none is stored."""
        cache_key = (project_id, provider)
        now = self._clock()
        cached = self._cache.get(cache_key)
        if cached is not None and cached[0] > now:
            return cached[1]

        try:
            row = await self._pool.fetchrow(_CREDENTIAL_SQL, project_id, provider)
        except Exception as exc:  # pragma: no cover - exercised via fakes
            raise ProjectConfigUnavailable("Provider credential lookup failed.") from exc

        record: _CredentialRow | None
        if row is None:
            record = None
        else:
            record = _CredentialRow(
                encrypted_api_key=str(row["encrypted_api_key"] or ""),
                default_model=(
                    str(row["default_model"]) if row["default_model"] else None
                ),
                status=str(row["status"]),
            )

        self._cache[cache_key] = (now + self._cache_ttl, record)
        return record

    def clear_cache(self) -> None:
        self._cache.clear()


class PostgresDlpPolicyLoader:
    """Read the project DLP policy from Postgres with a short TTL cache."""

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
        self._cache: dict[str, tuple[float, ProjectDlpPolicy | None]] = {}

    async def load(self, project_id: str) -> ProjectDlpPolicy | None:
        """Return the stored policy, or ``None`` when the project has none."""
        now = self._clock()
        cached = self._cache.get(project_id)
        if cached is not None and cached[0] > now:
            return cached[1]

        try:
            row = await self._pool.fetchrow(_POLICY_SQL, project_id)
        except Exception as exc:  # pragma: no cover - exercised via fakes
            raise ProjectConfigUnavailable("DLP policy lookup failed.") from exc

        policy: ProjectDlpPolicy | None
        if row is None:
            policy = None
        else:
            entities = _parse_entities(row["entities_json"])
            policy = ProjectDlpPolicy(
                action=str(row["action"]),
                confidence_threshold=float(row["confidence_threshold"]),
                entities=entities or (),
                version=int(row["version"]),
            )

        self._cache[project_id] = (now + self._cache_ttl, policy)
        return policy

    def clear_cache(self) -> None:
        self._cache.clear()


class ProjectConfigService:
    """Resolve a project's provider credential and DLP policy."""

    def __init__(
        self,
        credential_loader: PostgresProviderCredentialLoader,
        policy_loader: PostgresDlpPolicyLoader,
        encryption_key: bytes,
    ) -> None:
        if len(encryption_key) != _KEY_BYTES:
            raise ValueError("Encryption key must be 32 bytes.")
        self._credentials = credential_loader
        self._policies = policy_loader
        self._key = encryption_key

    async def credential(
        self, project_id: str, provider: str
    ) -> ProviderCredential | None:
        """Return the decrypted credential, or ``None`` when unusable."""
        row = await self._credentials.load(project_id, provider)
        if row is None or row.status != "active":
            return None

        if not row.encrypted_api_key:
            log.warning(
                "provider_credential_empty",
                project_id=project_id,
                provider=provider,
            )
            return None

        try:
            api_key = decrypt_secret(row.encrypted_api_key, self._key)
        except SecretDecryptError:
            # Never log the payload or the key; surface only the identifiers.
            log.error(
                "provider_credential_decrypt_failed",
                project_id=project_id,
                provider=provider,
            )
            return None

        if not api_key:
            return None

        return ProviderCredential(
            provider=provider,
            api_key=api_key,
            default_model=row.default_model,
            status=row.status,
        )

    async def dlp_policy(self, project_id: str) -> ProjectDlpPolicy | None:
        """Return the stored policy, or ``None`` to use gateway defaults."""
        return await self._policies.load(project_id)
