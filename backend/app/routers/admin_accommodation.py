from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import current_staff, require_roles
from app.models import (
    Accommodation, ActorType, Candidate, Payment, PaymentStatus, Staff, StaffRole,
)
import secrets

from app.routers.accommodation import is_paid
from app.routers.auth import client_ip, now
from app.schemas.accommodation import AccommodationRow, AccommodationScanOut, RoomAllotIn

router = APIRouter(tags=["admin-accommodation"])

WRITE = require_roles(StaffRole.SUPERADMIN, StaffRole.DESK_VOLUNTEER)


def to_row(c: Candidate, a: Accommodation | None) -> AccommodationRow:
    return AccommodationRow(
        candidate_id=c.id, username=c.username, name=c.name, ojass_id=c.ojass_id, college=c.college,
        phone=c.phone, hostel=a.hostel if a else None, room_number=a.room_number if a else None,
        notes=a.notes if a else None, allotted=bool(a and a.room_number),
        allotted_at=a.allotted_at if a else None,
    )


@router.get("/admin/accommodation", response_model=list[AccommodationRow])
async def list_accommodation(
        q: str | None = Query(default=None, max_length=100),
        hostel: str | None = Query(default=None, max_length=60),
        assigned: bool | None = None,  # false = paid outside candidates still waiting for a room
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
        staff: Staff = Depends(current_staff),
        db: AsyncSession = Depends(get_session),
):
    stmt = (
        select(Candidate, Accommodation)
        .outerjoin(Accommodation, Accommodation.candidate_id == Candidate.id)
        .where(
            Candidate.is_nitjsr.is_(False),
            Candidate.deleted_at.is_(None),
            exists().where(Payment.candidate_id == Candidate.id, Payment.status == PaymentStatus.SUCCESS),
        )
    )
    if assigned is True:
        stmt = stmt.where(Accommodation.room_number.is_not(None))
    elif assigned is False:
        stmt = stmt.where(Accommodation.room_number.is_(None))
    if hostel:
        stmt = stmt.where(Accommodation.hostel == hostel.strip())
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Candidate.name.ilike(like), Candidate.username.ilike(like),
                              Candidate.email.ilike(like), Candidate.ojass_id.ilike(like)))
    rows = (await db.execute(stmt.order_by(Candidate.id).limit(limit).offset(offset))).all()
    return [to_row(c, a) for c, a in rows]


@router.put("/admin/candidates/{candidate_id}/accommodation", response_model=AccommodationRow)
async def allot_room(
        candidate_id: int, body: RoomAllotIn, request: Request,
        staff: Staff = Depends(WRITE), db: AsyncSession = Depends(get_session),
):
    c = await db.scalar(select(Candidate).where(Candidate.id == candidate_id, Candidate.deleted_at.is_(None)))
    if c is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if c.is_nitjsr:
        raise HTTPException(status_code=422, detail="NIT Jamshedpur students do not get accommodation")
    if not await is_paid(db, c.id):
        raise HTTPException(status_code=409, detail="This candidate has not paid yet")

    acc = await db.scalar(select(Accommodation).where(Accommodation.candidate_id == c.id).with_for_update())
    if acc is None:
        acc = Accommodation(candidate_id=c.id, qr_token=secrets.token_urlsafe(16),
                            hostel=None, room_number=None, notes=None)
        db.add(acc)
    acc.hostel, acc.room_number, acc.notes = body.hostel, body.room_number, body.notes
    acc.allotted_by, acc.allotted_at = staff.id, now()
    audit(db, action="accommodation.allot", entity="candidate", entity_id=str(c.id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Someone else just changed this. Try again.")
    return to_row(c, acc)


@router.delete("/admin/candidates/{candidate_id}/accommodation", status_code=204)
async def remove_room(
        candidate_id: int, request: Request,
        staff: Staff = Depends(WRITE), db: AsyncSession = Depends(get_session),
):
    acc = await db.scalar(select(Accommodation).where(Accommodation.candidate_id == candidate_id).with_for_update())
    if acc is None or acc.room_number is None:
        raise HTTPException(status_code=404, detail="No room allotted")
    # keep the row so the candidate's QR code stays valid
    acc.hostel = acc.room_number = acc.notes = acc.allotted_at = None
    acc.allotted_by = staff.id
    audit(db, action="accommodation.remove", entity="candidate", entity_id=str(candidate_id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    await db.commit()
    return Response(status_code=204)


@router.get("/admin/accommodation/scan/{token}", response_model=AccommodationScanOut)
async def scan(token: str, staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    """Staff scan a candidate's QR code to see their room."""
    res = (await db.execute(
        select(Candidate, Accommodation)
        .join(Accommodation, Accommodation.candidate_id == Candidate.id)
        .where(Accommodation.qr_token == token)
    )).first()
    if res is None:
        raise HTTPException(status_code=404, detail="Unknown QR code")
    c, a = res
    return AccommodationScanOut(
        allotted=bool(a.room_number), name=c.name, username=c.username, ojass_id=c.ojass_id,
        college=c.college, phone=c.phone, hostel=a.hostel, room_number=a.room_number, notes=a.notes,
    )