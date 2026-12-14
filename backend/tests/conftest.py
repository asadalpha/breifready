"""Pytest configuration and shared fixtures."""

import pytest

from app.config import get_settings


@pytest.fixture(autouse=True)
def reset_settings_cache(monkeypatch):
    """Ensure each test runs with isolated env settings and no accidental external calls."""
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("NEON_AUTH_BASE_URL", "")
    monkeypatch.setenv("NEON_AUTH_JWKS_URL", "")
    monkeypatch.setenv("NEON_AUTH_ISSUER", "")
    monkeypatch.setenv("NEON_AUTH_AUDIENCE", "")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
