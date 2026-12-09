from fastapi import APIRouter, Depends
from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import current_candidate
from app.utils.fees import fee_for
from app.models import Candidate, Payment, PaymentStatus, PointsLedger
from app.schemas.auth import MeOut

router = APIRouter(tags=["me"])

async def build_me(db: AsyncSession, c: Candidate) -> MeOut:
    paid = await db.scalar(
        select(exists().where(Payment.candidate_id == c.id, Payment.status == PaymentStatus.SUCCESS))
    )
    points = await db.scalar(select(func.coalesce(func.sum(PointsLedger.points), 0)).where(PointsLedger.candidate_id == c.id))
    return MeOut(
        id=c.id, username=c.username, name=c.name, email=c.email,
        email_verified=c.email_verified, gender=c.gender, phone=c.phone,
        college=c.college, is_nitjsr=c.is_nitjsr, ojass_id=c.ojass_id, paid=bool(paid),
        fee_paise=fee_for(c), points=int(points or 0),
    )


@router.get("/me", response_model=MeOut)
async def me(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    return await build_me(db, c)
