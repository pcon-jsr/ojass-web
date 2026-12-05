from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import current_staff
from app.models import (
    ActorType, Candidate, Event, EventCoordinator, EventStatus, Registration, RegistrationMember,
    RegistrationStatus, Staff, StaffRole, Team,
)
from app.routers.admin_events import _brief
from app.routers.auth import client_ip
from app.schemas.admin import CheckInIn, CheckInOut
from app.schemas.events import AdminTeamOut

router = APIRouter(prefix="/admin/events", tags=["admin-checkin"])


async def _event_for_checkin(db: AsyncSession, staff: Staff, event_id: int) -> Event:
    """Desk volunteers and superadmins can check in at any event; coordinators only at their own."""
    event = await db.scalar(select(Event).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    if staff.role in (StaffRole.SUPERADMIN, StaffRole.DESK_VOLUNTEER):
        pass
    elif staff.role == StaffRole.EVENT_COORDINATOR:
        mine = await db.scalar(select(exists().where(
            EventCoordinator.event_id == event_id, EventCoordinator.staff_id == staff.id)))
        if not mine:
            raise HTTPException(status_code=403, detail="You do not have permission for this event")
    else:
        raise HTTPException(status_code=403, detail="You do not have permission for this")
    if event.status in (EventStatus.DRAFT, EventStatus.CANCELLED):
        raise HTTPException(status_code=409, detail="Check-in is not available for this event")
    return event


async def _team_out(db: AsyncSession, reg: Registration) -> AdminTeamOut:
    team = await db.get(Team, reg.team_id)
    leader = await db.get(Candidate, team.leader_id)
    members = (await db.execute(
        select(Candidate).join(RegistrationMember, RegistrationMember.candidate_id == Candidate.id)
        .where(RegistrationMember.registration_id == reg.id).order_by(Candidate.id)
    )).scalars().all()
    return AdminTeamOut(id=team.id, name=team.name, team_username=team.team_username,
                        leader_username=leader.username, members=[_brief(m, m.college) for m in members])


async def _result(db: AsyncSession, reg: Registration, scanned: Candidate | None, already: bool) -> CheckInOut:
    return CheckInOut(
        registration_id=reg.id, already_checked_in=already, checked_in=reg.checked_in,
        scanned=_brief(scanned, scanned.college) if scanned else None,
        team=await _team_out(db, reg) if reg.team_id else None,
    )


@router.post("/{event_id}/check-in", response_model=CheckInOut)
async def check_in(
    event_id: int, body: CheckInIn, request: Request,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    """Mark a registration as present. Team entries are checked in as a whole when any member is scanned."""
    event = await _event_for_checkin(db, staff, event_id)
    scanned: Candidate | None = None
    if body.registration_id is not None:
        reg = await db.scalar(select(Registration).where(
            Registration.id == body.registration_id, Registration.event_id == event.id,
            Registration.status == RegistrationStatus.ACTIVE).with_for_update())
    else:
        scanned = await db.scalar(select(Candidate).where(Candidate.ojass_id == body.ojass_id))
        if scanned is None:
            raise HTTPException(status_code=404, detail="No candidate has that OJASS ID")
        reg = await db.scalar(select(Registration).where(
            Registration.event_id == event.id, Registration.status == RegistrationStatus.ACTIVE,
            (Registration.candidate_id == scanned.id) | Registration.id.in_(
                select(RegistrationMember.registration_id).where(
                    RegistrationMember.candidate_id == scanned.id, RegistrationMember.event_id == event.id)),
        ).with_for_update())
    if reg is None:
        raise HTTPException(status_code=404, detail="No active registration for that person in this event")

    already = reg.checked_in
    if not already:
        reg.checked_in = True
        audit(db, action="registration.checked_in", entity="registration", entity_id=reg.id,
              actor_type=ActorType.STAFF, actor_id=staff.id,
              after={"event_id": event.id, "scanned_ojass_id": scanned.ojass_id if scanned else None},
              ip=client_ip(request))
        await db.commit()
    if scanned is None and reg.candidate_id:
        scanned = await db.get(Candidate, reg.candidate_id)
    return await _result(db, reg, scanned, already)


@router.delete("/{event_id}/registrations/{registration_id}/check-in", response_model=CheckInOut)
async def undo_check_in(
    event_id: int, registration_id: int, request: Request,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    event = await _event_for_checkin(db, staff, event_id)
    reg = await db.scalar(select(Registration).where(
        Registration.id == registration_id, Registration.event_id == event.id).with_for_update())
    if reg is None:
        raise HTTPException(status_code=404, detail="Registration not found")
    if reg.checked_in:
        reg.checked_in = False
        audit(db, action="registration.check_in_undone", entity="registration", entity_id=reg.id,
              actor_type=ActorType.STAFF, actor_id=staff.id, after={"event_id": event.id}, ip=client_ip(request))
        await db.commit()
    scanned = await db.get(Candidate, reg.candidate_id) if reg.candidate_id else None
    return await _result(db, reg, scanned, False)
