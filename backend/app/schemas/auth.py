"""Authentication and college schemas."""

from typing import Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class CollegeSummary(BaseModel):
    id: UUID
    name: str
    slug: str
    domain: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    country: str = "India"


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    college_id: UUID
    student_id: Optional[str] = Field(default=None, max_length=64)
    department: Optional[str] = Field(default=None, max_length=100)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class UserProfileResponse(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    role: str
    college_id: Optional[UUID] = None
    student_id: Optional[str] = None
    department: Optional[str] = None
    is_verified: bool = False
    is_active: bool = True


class AuthSessionResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: Optional[int] = None
    user: UserProfileResponse
