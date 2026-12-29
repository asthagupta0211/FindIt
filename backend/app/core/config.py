"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized settings for the FindIt FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # App
    app_name: str = "FindIt API"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    # CORS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,https://findit-campus-eov.pages.dev"

    # Supabase (supports both legacy anon/service_role and new publishable/secret key names)
    supabase_url: str = Field(default="", description="Supabase project URL")
    supabase_anon_key: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"),
        description="Supabase anon/publishable key",
    )
    supabase_service_role_key: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"),
        description="Supabase service role / secret key (backend only)",
    )
    supabase_storage_bucket: str = "item-images"

    # Google Gemma 4
    google_api_key: str = Field(default="", description="Google Gen AI API key")
    gemma_model_name: str = Field(
        default="gemma-4-26b-a4b-it",
        validation_alias=AliasChoices("GEMMA_MODEL_NAME", "GEMMA_MODEL"),
    )
    gemma_fallback_enabled: bool = False

    # Security & Uploads
    secret_key: str = Field(
        default="dev-insecure-change-me",
        validation_alias=AliasChoices("SECRET_KEY", "VERIFICATION_HASH_PEPPER"),
    )
    max_image_size_mb: int = 5
    allowed_image_types: str = "image/jpeg,image/png,image/webp"
    verification_max_attempts: int = Field(
        default=3,
        validation_alias=AliasChoices("VERIFICATION_MAX_ATTEMPTS", "MAX_VERIFICATION_ATTEMPTS"),
    )
    verification_cooldown_minutes: int = 15
    signed_url_expiry_seconds: int = 3600

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]
        # Always allow the deployed FindIt Cloudflare Pages frontend
        deployed = "https://findit-campus-eov.pages.dev"
        if deployed not in origins:
            origins.append(deployed)
        return origins

    @property
    def allowed_image_type_list(self) -> List[str]:
        return [t.strip() for t in self.allowed_image_types.split(",") if t.strip()]

    @property
    def supabase_configured(self) -> bool:
        return bool(
            self.supabase_url
            and "YOUR_PROJECT_REF" not in self.supabase_url
            and self.supabase_anon_key
            and "YOUR_SUPABASE_ANON_KEY" not in self.supabase_anon_key
        )

    @property
    def supabase_admin_configured(self) -> bool:
        return bool(
            self.supabase_configured
            and self.supabase_service_role_key
            and "YOUR_SUPABASE_SERVICE_ROLE_KEY" not in self.supabase_service_role_key
        )

    @property
    def gemma_configured(self) -> bool:
        return bool(
            self.google_api_key and "YOUR_GOOGLE_API_KEY" not in self.google_api_key
        )


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
