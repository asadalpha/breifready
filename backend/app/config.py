"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for BriefReady backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "BriefReady API"
    app_env: str = "development"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Rate limits
    rate_limit_analyze_per_min: int = Field(default=30, ge=1)
    rate_limit_briefs_per_min: int = Field(default=15, ge=1)

    # OpenRouter / OpenAI-compatible inference
    llm_base_url: str = "https://openrouter.ai/api/v1"
    llm_api_key: str = ""
    llm_model: str = "qwen/qwen-2.5-7b-instruct"
    llm_timeout_seconds: float = 4.5
    llm_retry_timeout_seconds: float = 1.5
    openrouter_site_url: str = "http://localhost:5173"
    openrouter_app_name: str = "BriefReady"

    # NeonDB Postgres
    database_url: str = ""
    direct_database_url: str = ""
    db_use_null_pool: bool = False

    # Neon Auth (Better Auth)
    neon_auth_base_url: str = ""
    neon_auth_jwks_url: str = ""
    neon_auth_audience: str = ""
    neon_auth_issuer: str = ""

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def effective_jwks_url(self) -> str:
        if self.neon_auth_jwks_url:
            return self.neon_auth_jwks_url.rstrip("/")
        if self.neon_auth_base_url:
            return f"{self.neon_auth_base_url.rstrip('/')}/.well-known/jwks.json"
        return ""

    @property
    def async_database_url(self) -> str:
        """Normalize Postgres URL to SQLAlchemy asyncpg driver (compatible with Windows & Linux)."""
        from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

        url = self.database_url.strip()
        if not url:
            return ""
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+asyncpg" not in url:
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)

        parsed = urlparse(url)
        query = parse_qs(parsed.query)
        query.pop("sslmode", None)
        query.pop("channel_binding", None)
        clean_query = urlencode(query, doseq=True)
        return urlunparse(parsed._replace(query=clean_query))

    @property
    def sync_direct_database_url(self) -> str:
        """Normalize direct URL for synchronous Alembic migrations with psycopg."""
        url = (self.direct_database_url or self.database_url).strip()
        if not url:
            return ""
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg" not in url:
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
