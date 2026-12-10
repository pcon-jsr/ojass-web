import secrets

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.deps import current_candidate
from app.models import Accommodation, Candidate, Payment, PaymentStatus
from app.schemas.accommodation import MyAccommodationOut

router = APIRouter(tags=["accommodation"])


def qr_payload(token: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}/stay/{token}"


async def is_paid(db: AsyncSession, candidate_id: int) -> bool:
    return bool(await db.scalar(
        select(exists().where(Payment.candidate_id == candidate_id, Payment.status == PaymentStatus.SUCCESS))
    ))


@router.get("/me/accommodation", response_model=MyAccommodationOut)
async def my_accommodation(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    if c.is_nitjsr:
        raise HTTPException(status_code=403, detail="Accommodation is only for students from other colleges")
    if not await is_paid(db, c.id):
        raise HTTPException(status_code=403, detail="Complete your payment to get your accommodation pass")

    acc = await db.scalar(select(Accommodation).where(Accommodation.candidate_id == c.id))
    if acc is None:
        acc = Accommodation(candidate_id=c.id, qr_token=secrets.token_urlsafe(16),
                            hostel=None, room_number=None, notes=None)
        db.add(acc)
        try:
            await db.commit()
        except IntegrityError:  # two requests at once: use the row the other one made
            await db.rollback()
            acc = await db.scalar(select(Accommodation).where(Accommodation.candidate_id == c.id))
    return MyAccommodationOut(
        allotted=bool(acc.room_number), hostel=acc.hostel, room_number=acc.room_number,
        qr_token=acc.qr_token, qr_payload=qr_payload(acc.qr_token),
    )