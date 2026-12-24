import csv
import io
import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from sqlalchemy import delete, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import current_staff, require_roles
from app.utils.events import active_count_subquery, admin_detail, summary
from app.config import settings
from app.models import (
    ActorType, Candidate, Event, EventCoordinator, EventStatus, Registration,
    RegistrationMember, RegistrationStatus, Staff, StaffRole, Team,
)
from app.routers.auth import client_ip
from app.schemas.events import (
    AdminEventOut,
    AdminRegistrationOut,
    AdminTeamOut,
    CandidateBrief,
    CoordinatorsIn,
    EventCreate,
    EventSummaryOut,
    EventUpdate,
    team_rule_error,
)

router = APIRouter(prefix="/admin/events", tags=["admin-events"])

READ_ALL = (StaffRole.SUPERADMIN, StaffRole.VIEWER)
NO_CHECKIN = (EventStatus.DRAFT, EventStatus.CANCELLED)
SUPERADMIN_FIELDS = {"name", "category", "status"}
SUPER = require_roles(StaffRole.SUPERADMIN)


async def _coordinator_ids(db: AsyncSession, event_id: int) -> list[int]:
    return list(await db.scalars(select(EventCoordinator.staff_id).where(EventCoordinator.event_id == event_id)))


async def _load(db: AsyncSession, staff: Staff, event_id: int, *, write: bool, lock: bool = False) -> Event:
    """Fetch an event the staff member is allowed to see (or change, if write=True)."""
    q = select(Event).where(Event.id == event_id)
    if lock:
        q = q.with_for_update()
    event = await db.scalar(q)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    if staff.role == StaffRole.SUPERADMIN:
        return event
    if staff.role == StaffRole.EVENT_COORDINATOR:
        mine = await db.scalar(select(exists().where(
            EventCoordinator.event_id == event_id, EventCoordinator.staff_id == staff.id)))
        if mine:
            return event
    elif staff.role in READ_ALL and not write:
        return event
    raise HTTPException(status_code=403, detail="You do not have permission for this event")


async def _check_coordinators(db: AsyncSession, staff_ids: list[int]) -> list[int]:
    ids = sorted(set(staff_ids))
    if not ids:
        return ids
    found = set(await db.scalars(
        select(Staff.id).where(Staff.id.in_(ids), Staff.role == StaffRole.EVENT_COORDINATOR, Staff.is_active.is_(True))
    ))
    if found != set(ids):
        raise HTTPException(status_code=422, detail="coordinator_ids must be active EVENT_COORDINATOR staff")
    return ids


def _snapshot(e: Event) -> dict:
    return jsonable_encoder({
        f: getattr(e, f) for f in
        "name category description venue coordinator_name prize_pool banner_file rulebook_url "
        "is_team_event team_size_min team_size_max max_participants status".split()
    })


async def _existing_spelling(db: AsyncSession, category: str) -> str:
    """So a typed "gaming" joins an existing "Gaming" instead of making a second category."""
    found = await db.scalar(select(Event.category).where(func.lower(Event.category) == category.lower()).limit(1))
    return found or category


@router.post("", status_code=201, response_model=AdminEventOut)
async def create_event(
    body: EventCreate, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    coordinators = await _check_coordinators(db, body.coordinator_ids)
    data = body.model_dump(exclude={"coordinator_ids"})
    data["category"] = await _existing_spelling(db, data["category"])
    event = Event(**data)
    db.add(event)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="An event with this slug already exists")
    for sid in coordinators:
        db.add(EventCoordinator(event_id=event.id, staff_id=sid))
    audit(db, action="event.created", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, after=_snapshot(event), ip=client_ip(request))
    await db.commit()
    return await admin_detail(db, event, coordinators)


@router.get("", response_model=list[EventSummaryOut])
async def list_events(
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
    limit: int = Query(100, ge=1, le=200), offset: int = Query(0, ge=0),
):
    counts = active_count_subquery()
    q = (select(Event, func.coalesce(counts.c.n, 0))
         .outerjoin(counts, counts.c.event_id == Event.id)
         .order_by(Event.name, Event.id).limit(limit).offset(offset))
    if staff.role == StaffRole.EVENT_COORDINATOR:
        q = q.join(EventCoordinator, EventCoordinator.event_id == Event.id).where(EventCoordinator.staff_id == staff.id)
    elif staff.role == StaffRole.VOLUNTEER:  # only events that can be checked in
        q = q.where(Event.status.not_in(NO_CHECKIN))
    elif staff.role not in READ_ALL:
        raise HTTPException(status_code=403, detail="You do not have permission for this")
    return [summary(e, n) for e, n in (await db.execute(q)).all()]


@router.get("/{event_id}", response_model=AdminEventOut)
async def get_event(event_id: int, staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    event = await _load(db, staff, event_id, write=False)
    return await admin_detail(db, event, await _coordinator_ids(db, event.id))


@router.patch("/{event_id}", response_model=AdminEventOut)
async def update_event(
    event_id: int, body: EventUpdate, request: Request,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    event = await _load(db, staff, event_id, write=True, lock=True)
    changes = body.model_dump(exclude_unset=True)
    if staff.role != StaffRole.SUPERADMIN and SUPERADMIN_FIELDS & changes.keys():
        raise HTTPException(status_code=403, detail="Only a superadmin can change the name, category or status")
    if "rulebook_url" in changes and changes["rulebook_url"] is not None:
        changes["rulebook_url"] = str(changes["rulebook_url"])
    if "coordinator_name" in changes:
        changes["coordinator_name"] = " ".join((changes["coordinator_name"] or "").split()) or None
    for non_null in ("name", "category", "venue", "is_team_event", "status", "description"):
        if non_null in changes and changes[non_null] is None:
            raise HTTPException(status_code=422, detail=f"{non_null} cannot be null")
    if "category" in changes:
        changes["category"] = await _existing_spelling(db, changes["category"])

    if changes.get("is_team_event") is not None and changes["is_team_event"] != event.is_team_event:
        has_regs = await db.scalar(select(exists().where(Registration.event_id == event.id)))
        if has_regs:
            raise HTTPException(status_code=409, detail="Cannot switch between team and individual after registrations exist")

    before = _snapshot(event)
    for k, v in changes.items():
        setattr(event, k, v)
    err = team_rule_error(
        is_team_event=event.is_team_event, team_size_min=event.team_size_min, team_size_max=event.team_size_max,
    )
    if err:
        await db.rollback()
        raise HTTPException(status_code=422, detail=err)
    audit(db, action="event.updated", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before=before, after=_snapshot(event), ip=client_ip(request))
    await db.commit()
    return await admin_detail(db, event, await _coordinator_ids(db, event.id))

@router.delete("/{event_id}", status_code=204)
async def delete_event(
    event_id: int, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    """Delete an event and its files. Refused once anyone has registered: cancel it instead."""
    event = await _load(db, staff, event_id, write=True, lock=True)
    if await db.scalar(select(exists().where(Registration.event_id == event.id))):
        raise HTTPException(status_code=409, detail="This event has registrations. Set its status to CANCELLED instead.")
    audit(db, action="event.deleted", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before=_snapshot(event), ip=client_ip(request))
    await db.delete(event)  # coordinators and material rows go with it (ON DELETE CASCADE)
    await db.commit()
    shutil.rmtree(Path(settings.upload_dir) / str(event_id), ignore_errors=True)
    return Response(status_code=204)

@router.put("/{event_id}/coordinators", response_model=AdminEventOut)
async def set_coordinators(
    event_id: int, body: CoordinatorsIn, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
):
    event = await _load(db, staff, event_id, write=True, lock=True)
    ids = await _check_coordinators(db, body.staff_ids)
    before = await _coordinator_ids(db, event.id)
    await db.execute(delete(EventCoordinator).where(EventCoordinator.event_id == event.id))
    for sid in ids:
        db.add(EventCoordinator(event_id=event.id, staff_id=sid))
    audit(db, action="event.coordinators_set", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before={"staff_ids": sorted(before)}, after={"staff_ids": ids}, ip=client_ip(request))
    await db.commit()
    return await admin_detail(db, event, ids)


async def _registration_rows(db: AsyncSession, event_id: int, status: RegistrationStatus | None):
    """Registrations of an event with candidate (individual) or team + saved roster (team events)."""
    q = (select(Registration, Candidate, Candidate.college)
         .outerjoin(Candidate, Candidate.id == Registration.candidate_id)
         .where(Registration.event_id == event_id)
         .order_by(Registration.registered_at, Registration.id))
    if status:
        q = q.where(Registration.status == status)
    rows = (await db.execute(q)).all()

    team_ids = [r.team_id for r, _, _ in rows if r.team_id]
    teams: dict[int, tuple[Team, str]] = {}
    rosters: dict[int, list[tuple[Candidate, str | None]]] = {}
    if team_ids:
        leader = Candidate.__table__.alias("leader")
        for t, leader_username in (await db.execute(
            select(Team, leader.c.username).join(leader, leader.c.id == Team.leader_id).where(Team.id.in_(team_ids))
        )).all():
            teams[t.id] = (t, leader_username)
        reg_ids = [r.id for r, _, _ in rows if r.team_id]
        for reg_id, cand, college in (await db.execute(
            select(RegistrationMember.registration_id, Candidate, Candidate.college)
            .join(Candidate, Candidate.id == RegistrationMember.candidate_id)
            .where(RegistrationMember.registration_id.in_(reg_ids))
            .order_by(Candidate.id)
        )).all():
            rosters.setdefault(reg_id, []).append((cand, college))
    return rows, teams, rosters


def _brief(c: Candidate | None, college: str | None) -> CandidateBrief | None:
    if c is None:
        return None
    return CandidateBrief(id=c.id, username=c.username, name=c.name, email=c.email, phone=c.phone,
                          gender=c.gender, ojass_id=c.ojass_id, college=college, is_nitjsr=c.is_nitjsr)


@router.get("/{event_id}/registrations", response_model=list[AdminRegistrationOut])
async def list_registrations(
    event_id: int, status: RegistrationStatus | None = None,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    if staff.role == StaffRole.VOLUNTEER:  # the check-in screen needs the list of entries
        current = await db.scalar(select(Event.status).where(Event.id == event_id))
        if current is None:
            raise HTTPException(status_code=404, detail="Event not found")
        if current in NO_CHECKIN:
            raise HTTPException(status_code=403, detail="You do not have permission for this event")
    else:
        await _load(db, staff, event_id, write=False)
    rows, teams, rosters = await _registration_rows(db, event_id, status)
    out = []
    for r, c, college in rows:
        team = None
        if r.team_id:
            t, leader_username = teams[r.team_id]
            team = AdminTeamOut(
                id=t.id, name=t.name, team_username=t.team_username, leader_username=leader_username,
                members=[_brief(m, col) for m, col in rosters.get(r.id, [])],
            )
        out.append(AdminRegistrationOut(
            id=r.id, status=r.status, checked_in=r.checked_in, position=r.position,
            registered_at=r.registered_at, team_id=r.team_id, candidate=_brief(c, college), team=team,
        ))
    return out


def _csv_safe(value) -> str:
    """Stop spreadsheet formula injection: a cell starting with = + - @ would be run by Excel."""
    s = "" if value is None else str(value)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


@router.get("/{event_id}/registrations.csv")
async def export_registrations(
    event_id: int, status: RegistrationStatus | None = None,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    """One row per person. Team entries are expanded to one row per member of the saved roster."""
    event = await _load(db, staff, event_id, write=False)
    rows, teams, rosters = await _registration_rows(db, event_id, status)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["registration_id", "status", "checked_in", "position", "registered_at", "ojass_id",
                "name", "username", "email", "phone", "gender", "college", "is_nitjsr",
                "team_id", "team_name", "team_username", "is_team_leader"])

    def line(r, c, college, team_id=None, team_name=None, team_username=None, is_leader=None):
        w.writerow([_csv_safe(v) for v in (
            r.id, r.status.value, r.checked_in, r.position, r.registered_at.isoformat(),
            c.ojass_id if c else None, c.name if c else None, c.username if c else None,
            c.email if c else None, c.phone if c else None, c.gender.value if c else None, college,
            c.is_nitjsr if c else None, team_id, team_name, team_username, is_leader,
        )])

    for r, c, college in rows:
        if r.team_id:
            t, leader_username = teams[r.team_id]
            for m, col in rosters.get(r.id, []):
                line(r, m, col, t.id, t.name, t.team_username, m.username == leader_username)
        else:
            line(r, c, college)
    return Response(
        content=out.getvalue(), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{event.slug}-registrations.csv"'},
    )
