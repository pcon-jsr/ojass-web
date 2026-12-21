from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.ambassadors import new_code, rate_for, referral_page, stats_for
from app.audit import audit
from app.db import get_session
from app.deps import require_roles
from app.models import ActorType, Ambassador, Candidate, Staff, StaffRole
from app.routers.auth import client_ip
from app.schemas.ambassador import (
    AdminReferralOut, AdminReferralPage, AmbassadorAdminOut, AmbassadorCreate, AmbassadorPatch,
)
from app.utils.text import like_escape

router = APIRouter(prefix="/admin/ambassadors", tags=["admin-ambassadors"])

LOOKUP = require_roles(StaffRole.SUPERADMIN, StaffRole.VIEWER)
SUPER = require_roles(StaffRole.SUPERADMIN)


def _out(a: Ambassador, c: Candidate, stats: dict[int, tuple[int, int]]) -> AmbassadorAdminOut:
    total, paid = stats.get(a.id, (0, 0))
    rate = rate_for(a)
    return AmbassadorAdminOut(
        id=a.id, candidate_id=c.id, name=c.name, username=c.username, college=c.college,
        referral_code=a.referral_code, commission_paise=a.commission_paise, rate_paise=rate,
        is_active=a.is_active, referrals=total, paid=paid, earnings_paise=paid * rate, created_at=a.created_at,
    )


def _snapshot(a: Ambassador) -> dict:
    return {"referral_code": a.referral_code, "commission_paise": a.commission_paise, "is_active": a.is_active}


async def _get(db: AsyncSession, ambassador_id: int) -> tuple[Ambassador, Candidate]:
    row = (await db.execute(
        select(Ambassador, Candidate).join(Candidate, Candidate.id == Ambassador.candidate_id)
        .where(Ambassador.id == ambassador_id)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Ambassador not found")
    return row


@router.get("", response_model=list[AmbassadorAdminOut])
async def list_ambassadors(
    q: str = Query("", max_length=100),
    active: bool | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    staff: Staff = Depends(LOOKUP),
    db: AsyncSession = Depends(get_session),
):
    query = select(Ambassador, Candidate).join(Candidate, Candidate.id == Ambassador.candidate_id)
    needle = " ".join(q.split())
    if needle:
        like = f"%{like_escape(needle)}%"
        query = query.where(or_(*[
            col.ilike(like, escape="\\")
            for col in (Candidate.name, Candidate.username, Candidate.college, Ambassador.referral_code)
        ]))
    if active is not None:
        query = query.where(Ambassador.is_active.is_(active))
    rows = (await db.execute(query.order_by(Ambassador.id.desc()).limit(limit).offset(offset))).all()
    stats = await stats_for(db, [a.id for a, _ in rows])
    return [_out(a, c, stats) for a, c in rows]


@router.post("", status_code=201, response_model=AmbassadorAdminOut)
async def create_ambassador(
    body: AmbassadorCreate, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    """Make an existing participant a campus ambassador. Find them by OJASS ID, username or email."""
    ident = body.candidate.lower()
    candidate = await db.scalar(select(Candidate).where(
        or_(Candidate.username == ident, Candidate.email == ident, Candidate.ojass_id == body.candidate.upper()),
        Candidate.deleted_at.is_(None),
    ))
    if candidate is None:
        raise HTTPException(status_code=404, detail="No participant with that OJASS ID, username or email")
    if await db.scalar(select(Ambassador.id).where(Ambassador.candidate_id == candidate.id)):
        raise HTTPException(status_code=409, detail="This participant is already an ambassador")

    if body.referral_code:
        code = body.referral_code
        if await db.scalar(select(Ambassador.id).where(Ambassador.referral_code == code)):
            raise HTTPException(status_code=409, detail="That referral code is already used")
    else:
        for _ in range(10):
            code = new_code()
            if not await db.scalar(select(Ambassador.id).where(Ambassador.referral_code == code)):
                break
        else:
            raise HTTPException(status_code=503, detail="Could not make a free referral code. Try again.")

    ambassador = Ambassador(candidate_id=candidate.id, referral_code=code,
                            commission_paise=body.commission_paise, created_by=staff.id)
    db.add(ambassador)
    try:
        await db.flush()
    except IntegrityError:  # someone took the code or the person a moment ago
        await db.rollback()
        raise HTTPException(status_code=409, detail="That referral code is already used")
    audit(db, action="ambassador.created", entity="ambassador", entity_id=ambassador.id,
          actor_type=ActorType.STAFF, actor_id=staff.id,
          after={"candidate_id": candidate.id, **_snapshot(ambassador)}, ip=client_ip(request))
    await db.commit()
    return _out(ambassador, candidate, {})


@router.get("/{ambassador_id}", response_model=AmbassadorAdminOut)
async def ambassador_detail(ambassador_id: int, staff: Staff = Depends(LOOKUP), db: AsyncSession = Depends(get_session)):
    a, c = await _get(db, ambassador_id)
    return _out(a, c, await stats_for(db, [a.id]))


@router.patch("/{ambassador_id}", response_model=AmbassadorAdminOut)
async def update_ambassador(
    ambassador_id: int, body: AmbassadorPatch, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    """Change the code, the rate (null = default rate) or switch the ambassador on or off.
    Changing a code stops old links with the previous code from working."""
    a, c = await _get(db, ambassador_id)
    before = _snapshot(a)
    sent = body.model_fields_set
    if "referral_code" in sent:
        if body.referral_code is None:
            raise HTTPException(status_code=422, detail="Referral code cannot be empty")
        if body.referral_code != a.referral_code and await db.scalar(
                select(Ambassador.id).where(Ambassador.referral_code == body.referral_code)):
            raise HTTPException(status_code=409, detail="That referral code is already used")
        a.referral_code = body.referral_code
    if "commission_paise" in sent:
        a.commission_paise = body.commission_paise
    if "is_active" in sent:
        if body.is_active is None:
            raise HTTPException(status_code=422, detail="is_active must be true or false")
        a.is_active = body.is_active
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That referral code is already used")
    audit(db, action="ambassador.updated", entity="ambassador", entity_id=a.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before=before, after=_snapshot(a), ip=client_ip(request))
    await db.commit()
    return _out(a, c, await stats_for(db, [a.id]))


@router.get("/{ambassador_id}/referrals", response_model=AdminReferralPage)
async def ambassador_referrals(
    ambassador_id: int,
    status: Literal["all", "paid", "unpaid"] = "all",
    q: str = Query("", max_length=100),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    staff: Staff = Depends(LOOKUP),
    db: AsyncSession = Depends(get_session),
):
    a, _ = await _get(db, ambassador_id)
    total, rows = await referral_page(db, a.id, status=status, q=q, limit=limit, offset=offset, staff_view=True)
    return AdminReferralPage(total=total, items=[
        AdminReferralOut(candidate_id=c.id, username=c.username, ojass_id=c.ojass_id, name=c.name, college=c.college,
                         joined_at=joined, paid=paid_at is not None, paid_at=paid_at)
        for c, joined, paid_at in rows
    ])
