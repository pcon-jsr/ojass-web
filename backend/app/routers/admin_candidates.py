from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import require_roles
from app.models import (
    ActorType, AuthSession, Candidate, Event, Payment, Registration, RegistrationMember, Staff,
    StaffRole, Team,
)
from app.routers.auth import client_ip
from app.schemas.admin import (
    CandidateAdminOut,
    CandidateDetailOut,
    CandidatePatch,
    PaymentBrief,
    RegistrationBrief,
)
from app.utils.text import like_escape

router = APIRouter(prefix="/admin/candidates", tags=["admin-candidates"])

LOOKUP = require_roles(StaffRole.SUPERADMIN, StaffRole.DESK_VOLUNTEER, StaffRole.VIEWER)
SUPER = require_roles(StaffRole.SUPERADMIN)


def _out(c: Candidate) -> dict:
    return dict(
        id=c.id, username=c.username, name=c.name, email=c.email, phone=c.phone, gender=c.gender,
        college=c.college, is_nitjsr=c.is_nitjsr, email_verified=c.email_verified, ojass_id=c.ojass_id,
        is_active=c.is_active, created_at=c.created_at,
    )


@router.get("", response_model=list[CandidateAdminOut])
async def search_candidates(
    q: str = Query("", max_length=100),
    is_nitjsr: bool | None = None,
    paid: bool | None = None,
    verified: bool | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    staff: Staff = Depends(LOOKUP),
    db: AsyncSession = Depends(get_session),
):
    """Find people at the help desk: by OJASS ID, username, name, email, phone or college."""
    query = select(Candidate).where(Candidate.deleted_at.is_(None))
    needle = " ".join(q.split())
    if needle:
        like = f"%{like_escape(needle)}%"
        query = query.where(or_(*[
            col.ilike(like, escape="\\")
            for col in (Candidate.username, Candidate.name, Candidate.email, Candidate.phone,
                        Candidate.ojass_id, Candidate.college)
        ]))
    if is_nitjsr is not None:
        query = query.where(Candidate.is_nitjsr.is_(is_nitjsr))
    if paid is not None:
        query = query.where(Candidate.ojass_id.is_not(None) if paid else Candidate.ojass_id.is_(None))
    if verified is not None:
        query = query.where(Candidate.email_verified.is_(verified))
    rows = await db.scalars(query.order_by(Candidate.id.desc()).limit(limit).offset(offset))
    return [CandidateAdminOut(**_out(c)) for c in rows]


@router.get("/{candidate_id}", response_model=CandidateDetailOut)
async def candidate_detail(candidate_id: int, staff: Staff = Depends(LOOKUP), db: AsyncSession = Depends(get_session)):
    c = await db.scalar(select(Candidate).where(Candidate.id == candidate_id, Candidate.deleted_at.is_(None)))
    if c is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    payments = await db.scalars(select(Payment).where(Payment.candidate_id == c.id).order_by(Payment.created_at))
    individual = (await db.execute(
        select(Registration, Event).join(Event, Event.id == Registration.event_id)
        .where(Registration.candidate_id == c.id)
    )).all()
    as_member = (await db.execute(
        select(Registration, Event, Team.name)
        .join(RegistrationMember, RegistrationMember.registration_id == Registration.id)
        .join(Event, Event.id == Registration.event_id).join(Team, Team.id == Registration.team_id)
        .where(RegistrationMember.candidate_id == c.id)
    )).all()
    items = [(r, e, None) for r, e in individual] + list(as_member)
    items.sort(key=lambda x: (x[1].start_at, x[0].id))
    return CandidateDetailOut(
        **_out(c),
        payments=[PaymentBrief(
            id=p.id, status=p.status, amount=p.amount, currency=p.currency, gateway_order_id=p.gateway_order_id,
            gateway_payment_id=p.gateway_payment_id, failure_reason=p.failure_reason, created_at=p.created_at,
        ) for p in payments],
        registrations=[RegistrationBrief(
            id=r.id, event_id=e.id, event_slug=e.slug, event_name=e.name, status=r.status,
            checked_in=r.checked_in, position=r.position, team_name=team, registered_at=r.registered_at,
        ) for r, e, team in items],
    )


@router.patch("/{candidate_id}", response_model=CandidateAdminOut)
async def set_candidate_active(
    candidate_id: int, body: CandidatePatch, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    """Block or unblock an account. Blocking signs the person out everywhere."""
    c = await db.scalar(select(Candidate).where(Candidate.id == candidate_id, Candidate.deleted_at.is_(None)).with_for_update())
    if c is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    before = {"is_active": c.is_active}
    c.is_active = body.is_active
    if not body.is_active:
        await db.execute(delete(AuthSession).where(AuthSession.candidate_id == c.id))
    audit(db, action="candidate.unblocked" if body.is_active else "candidate.blocked", entity="candidate",
          entity_id=c.id, actor_type=ActorType.STAFF, actor_id=staff.id, before=before,
          after={"is_active": c.is_active, "username": c.username}, ip=client_ip(request))
    await db.commit()
    return CandidateAdminOut(**_out(c))
