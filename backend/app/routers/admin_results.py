from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import current_staff
from app.models import (
    ActorType, Event, EventPrize, PointsLedger, Registration, RegistrationMember, RegistrationStatus, Staff,
)
from app.routers.admin_events import _load, _registration_rows
from app.routers.auth import client_ip
from app.schemas.results import Person, ResultRow, ResultsIn, ResultsOut

router = APIRouter(prefix="/admin/events", tags=["admin-results"])


async def _result_event(db: AsyncSession, staff: Staff, event_id: int) -> Event:
    """Superadmins and the event's coordinators may enter, publish and correct results."""
    return await _load(db, staff, event_id, write=True, lock=True)


async def _prize_map(db: AsyncSession, event_id: int) -> dict[int, int]:
    rows = await db.execute(select(EventPrize.position, EventPrize.points).where(EventPrize.event_id == event_id))
    return {p: pts for p, pts in rows}


async def _results_out(db: AsyncSession, event: Event) -> ResultsOut:
    rows, teams, rosters = await _registration_rows(db, event.id, RegistrationStatus.ACTIVE)
    prizes = await _prize_map(db, event.id)
    out = []
    for r, c, _college in rows:
        people = [m for m, _ in rosters.get(r.id, [])] if r.team_id else [c]
        who = teams[r.team_id][0].name if r.team_id else c.name
        out.append(ResultRow(
            registration_id=r.id, who=who, team_name=who if r.team_id else None, members=[m.username for m in people],
            people=[Person(name=m.name, username=m.username, ojass_id=m.ojass_id) for m in people], checked_in=r.checked_in,
            draft_position=r.draft_position, position=r.position,
            points=prizes.get(r.draft_position, 0) if r.draft_position else None,
        ))
    out.sort(key=lambda x: (x.draft_position is None, x.draft_position or 0, x.registration_id))
    return ResultsOut(event_id=event.id, results_published=event.results_published, rows=out)


@router.get("/{event_id}/results", response_model=ResultsOut)
async def get_results(event_id: int, staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    event = await _load(db, staff, event_id, write=False)
    return await _results_out(db, event)


@router.put("/{event_id}/results", response_model=ResultsOut)
async def save_results(event_id: int, body: ResultsIn, request: Request,
                       staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    """Save positions as a draft. Nothing is public and no points move until the results are published.

    Several entries may share a position (a tie); each one gets the prize points of that position.
    """
    event = await _result_event(db, staff, event_id)
    regs = {r.id: r for r in await db.scalars(select(Registration).where(
        Registration.event_id == event.id, Registration.status == RegistrationStatus.ACTIVE,
        Registration.id.in_([e.registration_id for e in body.entries])).with_for_update())}
    missing = [e.registration_id for e in body.entries if e.registration_id not in regs]
    if missing:
        raise HTTPException(status_code=422, detail=f"Not active registrations of this event: {missing}")
    before, after = {}, {}
    for e in body.entries:
        r = regs[e.registration_id]
        before[r.id], after[r.id] = r.draft_position, e.position
        r.draft_position = e.position
    audit(db, action="results.saved", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before={"draft_positions": before}, after={"draft_positions": after}, ip=client_ip(request))
    await db.commit()
    return await _results_out(db, event)


@router.post("/{event_id}/results/publish", response_model=ResultsOut)
async def publish_results(event_id: int, request: Request,
                          staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    """Make the draft positions public and award points.

    Safe to run again after a correction: only the difference is written to the points ledger,
    so earlier rows are never edited and every change leaves a trail.
    """
    event = await _result_event(db, staff, event_id)
    regs = list(await db.scalars(select(Registration).where(
        Registration.event_id == event.id, Registration.status == RegistrationStatus.ACTIVE).with_for_update()))
    if not event.results_published and not any(r.draft_position for r in regs):
        raise HTTPException(status_code=409, detail="Enter at least one position before publishing")

    prizes = await _prize_map(db, event.id)
    team_regs = [r.id for r in regs if r.team_id]
    members: dict[int, list[int]] = {}
    if team_regs:
        for reg_id, cand_id in await db.execute(select(RegistrationMember.registration_id, RegistrationMember.candidate_id)
                                                .where(RegistrationMember.registration_id.in_(team_regs))):
            members.setdefault(reg_id, []).append(cand_id)

    desired: dict[int, int] = {}
    for r in regs:
        pts = prizes.get(r.draft_position, 0) if r.draft_position else 0
        for cand in ([r.candidate_id] if r.candidate_id else members.get(r.id, [])):
            desired[cand] = desired.get(cand, 0) + pts
        r.position = r.draft_position

    current = {c: int(p) for c, p in await db.execute(
        select(PointsLedger.candidate_id, func.sum(PointsLedger.points))
        .where(PointsLedger.event_id == event.id).group_by(PointsLedger.candidate_id))}
    reason = "correction" if event.results_published else "results published"
    rows = 0
    for cand in set(desired) | set(current):
        delta = desired.get(cand, 0) - current.get(cand, 0)
        if delta:
            db.add(PointsLedger(candidate_id=cand, event_id=event.id, points=delta, reason=reason))
            rows += 1
    audit(db, action="results.corrected" if event.results_published else "results.published", entity="event",
          entity_id=event.id, actor_type=ActorType.STAFF, actor_id=staff.id,
          after={"entries": sum(1 for r in regs if r.position), "ledger_rows": rows}, ip=client_ip(request))
    event.results_published = True
    await db.commit()
    return await _results_out(db, event)
