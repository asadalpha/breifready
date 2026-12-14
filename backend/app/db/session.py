"""Async SQLAlchemy engine and session management for NeonDB Serverless Postgres."""

from collections.abc import AsyncGenerator
from typing import Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.config import get_settings

_engine: Optional[AsyncEngine] = None
_session_factory: Optional[async_sessionmaker[AsyncSession]] = None


def get_engine() -> Optional[AsyncEngine]:
    """Lazily create the async SQLAlchemy engine if DATABASE_URL is configured."""
    global _engine, _session_factory
    if _engine is not None:
        return _engine

    settings = get_settings()
    db_url = settings.async_database_url
    if not db_url:
        return None

    engine_kwargs: dict = {
        "echo": False,
        "pool_pre_ping": True,
        "connect_args": {"ssl": "require"} if "neon.tech" in settings.database_url or "sslmode=require" in settings.database_url else {},
    }
    if settings.db_use_null_pool:
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs["pool_size"] = 5
        engine_kwargs["max_overflow"] = 5
        engine_kwargs["pool_recycle"] = 300

    _engine = create_async_engine(db_url, **engine_kwargs)
    _session_factory = async_sessionmaker(
        bind=_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    return _engine


def get_session_factory() -> Optional[async_sessionmaker[AsyncSession]]:
    if _session_factory is None:
        get_engine()
    return _session_factory


async def get_db() -> AsyncGenerator[Optional[AsyncSession], None]:
    """FastAPI dependency yielding an AsyncSession, or None if DB is unconfigured."""
    factory = get_session_factory()
    if factory is None:
        yield None
        return

    async with factory() as session:
        yield session


async def check_db_health() -> str:
    """Ping NeonDB; returns 'connected', 'unconfigured', or 'unreachable'."""
    engine = get_engine()
    if engine is None:
        return "unconfigured"
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return "connected"
    except Exception:
        return "unreachable"


async def dispose_engine() -> None:
    """Close connection pool cleanly on shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None
