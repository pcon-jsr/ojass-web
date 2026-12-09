from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import current_candidate
from app.utils.events import active_count_subquery, detail, registered_count, summary
from app.models import (
    Candidate, Event, EventCategory, EventStatus, Registration, RegistrationMember,
    RegistrationStatus, Team,
)
from app.schemas.events import (
    EventDetailOut,
    EventSummaryOut,
    MyRegistrationOut,
    RegistrationOut,
    TeamRefOut,
)

router = APIRouter(tags=["events"])


@router.get("/events", response_model=list[EventSummaryOut])
async def list_events(
    category: EventCategory | None = None,
    status: EventStatus | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_session),
):
    counts = active_count_subquery()
    q = (
        select(Event, func.coalesce(counts.c.n, 0))
        .outerjoin(counts, counts.c.event_id == Event.id)
        .where(Event.status != EventStatus.DRAFT)  # drafts are never public
        .order_by(Event.start_at, Event.id)
        .limit(limit).offset(offset)
    )
    if category:
        q = q.where(Event.category == category)
    if status:
        q = q.where(Event.status == status)
    return [summary(e, n) for e, n in (await db.execute(q)).all()]


@router.get("/events/{slug}", response_model=EventDetailOut)
async def get_event(slug: str, db: AsyncSession = Depends(get_session)):
    event = await db.scalar(select(Event).where(Event.slug == slug, Event.status != EventStatus.DRAFT))
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return await detail(db, event)


@router.post("/events/{event_id}/registration", status_code=201, response_model=RegistrationOut)
async def register_for_event(
    event_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)
):
    if not c.email_verified:
        raise HTTPException(status_code=403, detail="Verify your email first")
    if c.ojass_id is None:
        raise HTTPException(status_code=403, detail="Complete your payment before registering for events")

    # Lock the event row: concurrent registrations for the same event queue up here,
    # so the capacity check below can never be raced past.
    event = await db.scalar(select(Event).where(Event.id == event_id).with_for_update())
    if event is None or event.status == EventStatus.DRAFT:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.status != EventStatus.OPEN:
        raise HTTPException(status_code=409, detail="Registrations are not open for this event")
    if datetime.now(timezone.utc) > event.registration_deadline:
        raise HTTPException(status_code=409, detail="The registration deadline has passed")
    if event.is_team_event:
        raise HTTPException(status_code=409, detail="This is a team event. Register through a team.")

    reg = await db.scalar(
        select(Registration).where(Registration.event_id == event.id, Registration.candidate_id == c.id)
    )
    if reg and reg.status == RegistrationStatus.ACTIVE:
        raise HTTPException(status_code=409, detail="Already registered")
    if reg and reg.status == RegistrationStatus.DISQUALIFIED:
        raise HTTPException(status_code=403, detail="You cannot register for this event")

    if event.max_participants is not None and await registered_count(db, event.id) >= event.max_participants:
        raise HTTPException(status_code=409, detail="This event is full")

    if reg:  # was withdrawn earlier: bring the same row back
        reg.status = RegistrationStatus.ACTIVE
        reg.registered_at = func.now()
    else:
        reg = Registration(event_id=event.id, candidate_id=c.id)
        db.add(reg)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Already registered")
    await db.refresh(reg)
    return RegistrationOut(id=reg.id, event_id=reg.event_id, status=reg.status, registered_at=reg.registered_at)


@router.delete("/events/{event_id}/registration", status_code=204)
async def withdraw_from_event(
    event_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)
):
    row = (await db.execute(
        select(Registration, Event)
        .join(Event, Event.id == Registration.event_id)
        .where(Registration.event_id == event_id, Registration.candidate_id == c.id,
               Registration.status == RegistrationStatus.ACTIVE)
        .with_for_update(of=Registration)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="You are not registered for this event")
    reg, event = row
    if reg.position is not None or datetime.now(timezone.utc) > event.registration_deadline:
        raise HTTPException(status_code=409, detail="Withdrawal is closed. Contact the organisers.")
    reg.status = RegistrationStatus.WITHDRAWN
    reg.checked_in = False
    await db.commit()
    return Response(status_code=204)


@router.get("/me/registrations", response_model=list[MyRegistrationOut])
async def my_registrations(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    """Individual entries, plus entries of every team I was on when it registered."""
    counts = active_count_subquery()
    individual = (await db.execute(
        select(Registration, Event, func.coalesce(counts.c.n, 0))
        .join(Event, Event.id == Registration.event_id)
        .outerjoin(counts, counts.c.event_id == Event.id)
        .where(Registration.candidate_id == c.id, Registration.status != RegistrationStatus.WITHDRAWN)
    )).all()
    as_team_member = (await db.execute(
        select(Registration, Event, func.coalesce(counts.c.n, 0), Team)
        .join(RegistrationMember, RegistrationMember.registration_id == Registration.id)
        .join(Event, Event.id == Registration.event_id)
        .join(Team, Team.id == Registration.team_id)
        .outerjoin(counts, counts.c.event_id == Event.id)
        .where(RegistrationMember.candidate_id == c.id, Registration.status != RegistrationStatus.WITHDRAWN)
    )).all()
    items = [(r, e, n, None) for r, e, n in individual] + list(as_team_member)
    items.sort(key=lambda x: (x[1].start_at, x[0].id))
    return [
        MyRegistrationOut(
            id=r.id, status=r.status, position=r.position, checked_in=r.checked_in,
            registered_at=r.registered_at, event=summary(e, n),
            team=TeamRefOut(id=t.id, name=t.name, team_username=t.team_username) if t else None,
        )
        for r, e, n, t in items
    ]
