from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db import get_session
from app.deps import require_roles
from app.models import (
    ActorType, AuditLog, Candidate, Event, Payment, PaymentStatus, Registration, RegistrationStatus,
    Staff, StaffRole,
)
from app.schemas.admin import AuditOut, EventStat, StatsOut

router = APIRouter(prefix="/admin", tags=["admin-overview"])

SEE = require_roles(StaffRole.SUPERADMIN, StaffRole.VIEWER)
SUPER = require_roles(StaffRole.SUPERADMIN)


@router.get("/stats", response_model=StatsOut)
async def stats(staff: Staff = Depends(SEE), db: AsyncSession = Depends(get_session)):
    live = Candidate.deleted_at.is_(None)
    row = (await db.execute(
        select(
            func.count(),
            func.count().filter(Candidate.email_verified.is_(True)),
            func.count().filter(Candidate.ojass_id.is_not(None)),
            func.count().filter(Candidate.ojass_id.is_not(None), Candidate.is_nitjsr.is_(True)),
        ).where(live)
    )).one()
    revenue = await db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.status == PaymentStatus.SUCCESS))

    events = (await db.execute(
        select(Event, func.count(Registration.id),
               func.count(Registration.id).filter(Registration.checked_in.is_(True)))
        .outerjoin(Registration, and_(Registration.event_id == Event.id,
                                      Registration.status == RegistrationStatus.ACTIVE))
        .group_by(Event.id).order_by(Event.start_at, Event.id)
    )).all()

    return StatsOut(
        candidates_total=row[0], candidates_verified=row[1], candidates_paid=row[2],
        candidates_paid_nitjsr=row[3], candidates_paid_others=row[2] - row[3], revenue_paise=int(revenue),
        events=[EventStat(id=e.id, slug=e.slug, name=e.name, status=e.status,
                          max_participants=e.max_participants, registered=r, checked_in=c)
                for e, r, c in events],
    )


@router.get("/audit-log", response_model=list[AuditOut])
async def audit_log(
    entity: str | None = None, action: str | None = None, actor_id: int | None = None,
    entity_id: str | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    actor = aliased(Staff)
    q = (select(AuditLog, actor.username)
         .outerjoin(actor, and_(AuditLog.actor_type == ActorType.STAFF, actor.id == AuditLog.actor_id)))
    if entity:
        q = q.where(AuditLog.entity == entity)
    if entity_id:
        q = q.where(AuditLog.entity_id == entity_id)
    if action:
        q = q.where(AuditLog.action == action)
    if actor_id:
        q = q.where(AuditLog.actor_id == actor_id, AuditLog.actor_type == ActorType.STAFF)
    rows = (await db.execute(q.order_by(AuditLog.id.desc()).limit(limit).offset(offset))).all()
    return [AuditOut(id=a.id, actor_type=a.actor_type, actor_id=a.actor_id, actor_username=u, action=a.action,
                     entity=a.entity, entity_id=a.entity_id, before=a.before, after=a.after, ip=a.ip,
                     created_at=a.created_at) for a, u in rows]
