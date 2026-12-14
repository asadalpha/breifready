"""FastAPI application entrypoint with zero-body logging, global error handlers, CORS, and rate limiting."""

import logging
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.db.session import dispose_engine
from app.routers import analyze, briefs, health, metrics

logger = logging.getLogger("briefready.access")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

_RATE_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def _check_rate_limit(client_ip: str, bucket: str, limit_per_min: int) -> bool:
    now = time.monotonic()
    window = _RATE_BUCKETS[(client_ip, bucket)]
    while window and now - window[0] > 60.0:
        window.popleft()
    if len(window) >= limit_per_min:
        return False
    window.append(now)
    return True


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http_client = httpx.AsyncClient()
    try:
        yield
    finally:
        await app.state.http_client.aclose()
        await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = exc.errors()
        first_msg = errors[0].get("msg", "Invalid request payload.") if errors else "Invalid request payload."
        return JSONResponse(
            status_code=422,
            content={"detail": first_msg, "code": "validation_error"},
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_exception_handler(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        logger.error("Database error on path=%s type=%s", request.url.path, type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content={"detail": "Database temporarily unavailable. Please try again.", "code": "db_unavailable"},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.error("Unhandled server error on path=%s type=%s", request.url.path, type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={"detail": "An unexpected server error occurred.", "code": "internal_error"},
        )

    @app.middleware("http")
    async def privacy_logging_and_rate_limit(request: Request, call_next) -> Response:
        req_id = uuid.uuid4().hex[:12]
        client_ip = request.client.host if request.client else "unknown"
        path = request.url.path

        if request.method == "POST" and path == "/api/v1/analyze":
            if not _check_rate_limit(client_ip, "analyze", settings.rate_limit_analyze_per_min):
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded for /analyze. Please wait a moment."},
                )
        elif request.method == "POST" and path == "/api/v1/briefs":
            if not _check_rate_limit(client_ip, "briefs", settings.rate_limit_briefs_per_min):
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded for saving briefs. Please wait a moment."},
                )

        start = time.perf_counter()
        response = await call_next(request)
        latency_ms = int((time.perf_counter() - start) * 1000)

        # Explicitly log ONLY metadata—never request bodies or pasted client messages.
        logger.info(
            "req_id=%s method=%s path=%s status=%s latency_ms=%s",
            req_id,
            request.method,
            path,
            response.status_code,
            latency_ms,
        )
        return response

    api_prefix = "/api/v1"
    app.include_router(health.router, prefix=api_prefix)
    app.include_router(analyze.router, prefix=api_prefix)
    app.include_router(briefs.router, prefix=api_prefix)
    app.include_router(metrics.router, prefix=api_prefix)

    return app


app = create_app()
