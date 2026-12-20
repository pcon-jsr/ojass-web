from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.ambassadors import rate_for, referral_page, share_url, stats_for
from app.db import get_session
from app.deps import current_ambassador
from app.models import Ambassador, Candidate
from app.schemas.ambassador import AmbassadorMeOut, AmbassadorStats, ReferralOut, ReferralPage

router = APIRouter(prefix="/ambassador", tags=["ambassador"])


@router.get("/me", response_model=AmbassadorMeOut)
async def ambassador_me(a: Ambassador = Depends(current_ambassador), db: AsyncSession = Depends(get_session)):
    """The ambassador's code, share link and totals. Logging in is the normal OJASS login."""
    candidate = await db.get(Candidate, a.candidate_id)
    total, paid = (await stats_for(db, [a.id])).get(a.id, (0, 0))
    rate = rate_for(a)
    return AmbassadorMeOut(
        name=candidate.name, username=candidate.username, referral_code=a.referral_code,
        share_url=share_url(a.referral_code), rate_paise=rate,
        stats=AmbassadorStats(total=total, paid=paid, unpaid=total - paid, earnings_paise=paid * rate),
    )


@router.get("/referrals", response_model=ReferralPage)
async def my_referrals(
    status: Literal["all", "paid", "unpaid"] = "all",
    q: str = Query("", max_length=100),
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    a: Ambassador = Depends(current_ambassador),
    db: AsyncSession = Depends(get_session),
):
    """People who signed up with this ambassador's code, newest first."""
    total, rows = await referral_page(db, a.id, status=status, q=q, limit=limit, offset=offset)
    return ReferralPage(total=total, items=[
        ReferralOut(name=c.name, college=c.college, joined_at=joined, paid=paid_at is not None, paid_at=paid_at)
        for c, joined, paid_at in rows
    ])
