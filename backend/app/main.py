"""FastAPI application entrypoint for the FindIt backend."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.api import admin, auth, claims, items, matches, notifications
from app.core.config import get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.database.supabase import check_supabase_health
from app.schemas.common import HealthResponse
from app.services.gemma_service import get_gemma_status

settings = get_settings()
configure_logging(debug=settings.debug)

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="AI-powered multi-college campus lost-and-found platform API.",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

# Register API routers
api_prefix = settings.api_v1_prefix
app.include_router(auth.router, prefix=api_prefix)
app.include_router(items.router, prefix=api_prefix)
app.include_router(matches.router, prefix=api_prefix)
app.include_router(claims.router, prefix=api_prefix)
app.include_router(notifications.router, prefix=api_prefix)
app.include_router(admin.router, prefix=api_prefix)


@app.get("/", tags=["Health"])
async def root() -> dict[str, str]:
    return {"name": settings.app_name, "version": "0.1.0", "docs": "/docs"}


@app.get("/health", response_model=HealthResponse, tags=["Health"])
async def health_check() -> HealthResponse:
    """Report API, Supabase, and Gemma 4 configuration health."""
    return HealthResponse(
        status="ok",
        app=settings.app_name,
        environment=settings.app_env,
        supabase=check_supabase_health(),
        gemma=get_gemma_status(),
    )
