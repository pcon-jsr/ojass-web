from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.models import Sponsor, SponsorTier
from app.schemas.sponsors import SponsorAdminOut, SponsorOut

router = APIRouter(tags=["sponsors"])

TIER_ORDER = {t: i for i, t in enumerate(SponsorTier)}  # TITLE first, PARTNER last


def sponsor_out(s: Sponsor) -> SponsorOut:
    logo = f"{settings.files_base_url}/sponsors/{s.logo_file}" if s.logo_file else None
    return SponsorOut(id=s.id, name=s.name, tier=s.tier, website_url=s.website_url,
                      logo_url=logo, display_order=s.display_order)


def sponsor_admin_out(s: Sponsor) -> SponsorAdminOut:
    return SponsorAdminOut(**sponsor_out(s).model_dump(), is_visible=s.is_visible, created_at=s.created_at)


@router.get("/sponsors", response_model=list[SponsorOut])
async def list_sponsors(db: AsyncSession = Depends(get_session)):
    rows = (await db.scalars(select(Sponsor).where(Sponsor.is_visible.is_(True)))).all()
    rows.sort(key=lambda s: (TIER_ORDER[s.tier], s.display_order, s.id))
    return [sponsor_out(s) for s in rows]