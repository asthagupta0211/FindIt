"""Shared response schemas."""

from typing import Any
from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: str
    app: str
    environment: str
    supabase: dict[str, Any]
    gemma: dict[str, Any]


class MessageResponse(BaseModel):
    message: str
