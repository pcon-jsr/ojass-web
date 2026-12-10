from datetime import datetime

from pydantic import BaseModel, Field, HttpUrl

from app.models import SponsorTier


class SponsorCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    tier: SponsorTier
    website_url: HttpUrl | None = None
    display_order: int = Field(default=0, ge=0, le=10000)
    is_visible: bool = True


class SponsorUpdate(BaseModel):
    """PATCH: send only what changes. Send website_url: null to clear it."""

    name: str | None = Field(default=None, min_length=2, max_length=120)
    tier: SponsorTier | None = None
    website_url: HttpUrl | None = None
    display_order: int | None = Field(default=None, ge=0, le=10000)
    is_visible: bool | None = None


class SponsorOut(BaseModel):
    id: int
    name: str
    tier: SponsorTier
    website_url: str | None
    logo_url: str | None
    display_order: int


class SponsorAdminOut(SponsorOut):
    is_visible: bool
    created_at: datetime