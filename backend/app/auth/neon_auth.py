"""Neon Auth (Better Auth) JWT verification via JWKS for FastAPI."""

from dataclasses import dataclass
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import get_settings

_bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client: Optional[PyJWKClient] = None
_jwks_client_url: Optional[str] = None


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified user identity extracted from a Neon Auth (Better Auth) JWT."""

    user_id: str
    email: Optional[str] = None
    name: Optional[str] = None


def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    """Return a cached PyJWKClient with 5-minute key caching."""
    global _jwks_client, _jwks_client_url
    if _jwks_client is None or _jwks_client_url != jwks_url:
        _jwks_client = PyJWKClient(jwks_url, cache_jwk_set=True, lifespan=300)
        _jwks_client_url = jwks_url
    return _jwks_client


def verify_neon_auth_token(token: str) -> AuthenticatedUser:
    """Verify a Better Auth / Neon Auth JWT against the branch JWKS endpoint."""
    settings = get_settings()
    jwks_url = settings.effective_jwks_url
    if not jwks_url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Neon Auth is not configured on the server.",
        )

    try:
        jwk_client = _get_jwks_client(jwks_url)
        signing_key = jwk_client.get_signing_key_from_jwt(token)

        decode_kwargs: dict = {
            "algorithms": ["EdDSA", "ES256", "RS256"],
            "options": {"verify_aud": bool(settings.neon_auth_audience)},
        }
        if settings.neon_auth_audience:
            decode_kwargs["audience"] = settings.neon_auth_audience
        if settings.neon_auth_issuer:
            decode_kwargs["issuer"] = settings.neon_auth_issuer

        payload = jwt.decode(token, signing_key.key, **decode_kwargs)
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired.",
        ) from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unable to verify authentication token.",
        ) from exc

    user_id = payload.get("sub") or payload.get("id")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing subject identifier.",
        )

    return AuthenticatedUser(
        user_id=str(user_id),
        email=payload.get("email"),
        name=payload.get("name"),
    )


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> Optional[AuthenticatedUser]:
    """Return AuthenticatedUser if a valid Bearer token is provided; None if anonymous."""
    if credentials is None or not credentials.credentials:
        return None
    return verify_neon_auth_token(credentials.credentials)


async def get_required_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    """Require a valid Neon Auth (Better Auth) Bearer JWT."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return verify_neon_auth_token(credentials.credentials)
