"""FastAPI TestClient contract tests and Neon Auth JWT verification tests."""

from datetime import datetime, timedelta, timezone

import jwt
from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
from fastapi.testclient import TestClient

from app.auth import neon_auth
from app.config import get_settings
from app.main import create_app


def test_health_and_samples_endpoints():
    with TestClient(create_app()) as client:
        health = client.get("/api/v1/health")
        assert health.status_code == 200
        body = health.json()
        assert body["status"] == "ok"
        assert body["llm_mode"] == "fallback_only"
        assert body["database"] == "unconfigured"

        samples = client.get("/api/v1/samples")
        assert samples.status_code == 200
        assert len(samples.json()) == 3


def test_analyze_input_boundaries():
    with TestClient(create_app()) as client:
        # Empty / whitespace rejected
        assert client.post("/api/v1/analyze", json={"text": "   "}).status_code == 422
        # > 10,000 chars rejected
        assert client.post("/api/v1/analyze", json={"text": "a" * 10001}).status_code == 422
        # Exactly 10,000 chars accepted
        ok_resp = client.post("/api/v1/analyze", json={"text": "Build a website. " + ("x" * 9983)})
        assert ok_resp.status_code == 200


def test_neon_auth_jwt_verification_with_rsa_key(monkeypatch):
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()

    monkeypatch.setenv("NEON_AUTH_BASE_URL", "https://auth.example.neon.tech/neondb/auth")
    get_settings.cache_clear()

    class _FakeSigningKey:
        key = public_key

    class _FakeJWKClient:
        def get_signing_key_from_jwt(self, token: str):
            return _FakeSigningKey()

    monkeypatch.setattr(neon_auth, "_get_jwks_client", lambda url: _FakeJWKClient())

    token = jwt.encode(
        {
            "sub": "user_neon_123",
            "email": "asad@example.com",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="RS256",
    )

    user = neon_auth.verify_neon_auth_token(token)
    assert user.user_id == "user_neon_123"
    assert user.email == "asad@example.com"


def test_neon_auth_jwt_verification_with_ed25519_key(monkeypatch):
    private_key = ed25519.Ed25519PrivateKey.generate()
    public_key = private_key.public_key()

    monkeypatch.setenv("NEON_AUTH_BASE_URL", "https://auth.example.neon.tech/neondb/auth")
    monkeypatch.setenv("NEON_AUTH_ISSUER", "https://auth.example.neon.tech")
    monkeypatch.setenv("NEON_AUTH_AUDIENCE", "https://auth.example.neon.tech")
    get_settings.cache_clear()

    class _FakeSigningKey:
        key = public_key

    class _FakeJWKClient:
        def get_signing_key_from_jwt(self, token: str):
            return _FakeSigningKey()

    monkeypatch.setattr(neon_auth, "_get_jwks_client", lambda url: _FakeJWKClient())

    token = jwt.encode(
        {
            "sub": "user_eddsa_456",
            "email": "builder@example.com",
            "iss": "https://auth.example.neon.tech",
            "aud": "https://auth.example.neon.tech",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="EdDSA",
    )

    user = neon_auth.verify_neon_auth_token(token)
    assert user.user_id == "user_eddsa_456"
    assert user.email == "builder@example.com"


def test_briefs_mine_requires_authentication():
    with TestClient(create_app()) as client:
        resp = client.get("/api/v1/briefs/mine")
        assert resp.status_code == 401
