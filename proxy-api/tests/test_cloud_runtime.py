"""Tests for cloud runtime wiring helpers."""

from __future__ import annotations

import pytest

from app.cloud_runtime import sanitize_dsn
from app.config import Settings


class TestSanitizeDsn:
    def test_strips_prisma_schema_parameter(self):
        assert (
            sanitize_dsn("postgresql://u:p@localhost:5432/db?schema=public")
            == "postgresql://u:p@localhost:5432/db"
        )

    def test_keeps_supported_parameters(self):
        url = "postgresql://u:p@localhost:5432/db?sslmode=require&application_name=x"
        out = sanitize_dsn(url)
        assert "sslmode=require" in out
        assert "application_name=x" in out

    def test_strips_pooling_parameters(self):
        out = sanitize_dsn(
            "postgresql://u:p@localhost:5432/db?schema=public&connection_limit=5&pool_timeout=10"
        )
        assert out == "postgresql://u:p@localhost:5432/db"

    def test_strips_neon_pooler_parameters(self):
        out = sanitize_dsn(
            "postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db"
            "?sslmode=require&pgbouncer=true&connect_timeout=15"
        )
        assert out == (
            "postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db"
            "?sslmode=require"
        )

    def test_returns_url_unchanged_without_query(self):
        url = "postgresql://u:p@localhost:5432/db"
        assert sanitize_dsn(url) == url


class TestCloudModeConfig:
    def test_cloud_mode_defaults_off(self, monkeypatch):
        monkeypatch.delenv("CLOUD_MODE_ENABLED", raising=False)
        monkeypatch.delenv("BUDGET_CACHE_TTL_SECONDS", raising=False)

        settings = Settings(_env_file=None)
        assert settings.cloud_mode_enabled is False
        assert settings.budget_cache_ttl_seconds == 30
        assert settings.app_encryption_key == ""
        assert settings.cloud_config_cache_ttl_seconds == 30
