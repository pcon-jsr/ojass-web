from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import (
    Candidate, Event, EventPrize, EventStatus, PointsLedger, Registration, RegistrationMember,
    RegistrationStatus, Team,
)
from app.schemas.results import LeaderboardRow, PublicResultRow

router = APIRouter(tags=["results"])


def _ranked(rows: list, points_of) -> list[int]:
    """Competition ranking: equal points share a rank (1, 2, 2, 4)."""
    ranks, last, last_rank = [], None, 0
    for i, row in enumerate(rows, 1):
        p = points_of(row)
        last_rank = last_rank if p == last else i
        last = p
        ranks.append(last_rank)
    return ranks


@router.get("/events/{slug}/results", response_model=list[PublicResultRow])
async def event_results(slug: str, db: AsyncSession = Depends(get_session)):
    event = await db.scalar(select(Event).where(Event.slug == slug, Event.status != EventStatus.DRAFT))
    if event is None or not event.results_published:
        raise HTTPException(status_code=404, detail="Results are not published yet")
    prizes = {p: pts for p, pts in await db.execute(select(EventPrize.position, EventPrize.points).where(EventPrize.event_id == event.id))}
    regs = (await db.execute(
        select(Registration, Candidate, Team)
        .outerjoin(Candidate, Candidate.id == Registration.candidate_id)
        .outerjoin(Team, Team.id == Registration.team_id)
        .where(Registration.event_id == event.id, Registration.status == RegistrationStatus.ACTIVE,
               Registration.position.is_not(None))
        .order_by(Registration.position, Registration.id)
    )).all()
    names: dict[int, list[str]] = {}
    team_ids = [r.id for r, _, t in regs if t]
    if team_ids:
        for reg_id, name in await db.execute(
            select(RegistrationMember.registration_id, Candidate.name)
            .join(Candidate, Candidate.id == RegistrationMember.candidate_id)
            .where(RegistrationMember.registration_id.in_(team_ids)).order_by(Candidate.id)
        ):
            names.setdefault(reg_id, []).append(name)
    return [
        PublicResultRow(position=r.position, name=t.name if t else c.name, college=None if t else c.college,
                        members=names.get(r.id, []), points=prizes.get(r.position, 0))
        for r, c, t in regs
    ]


@router.get("/leaderboard/individual", response_model=list[LeaderboardRow])
async def individual_leaderboard(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                                 db: AsyncSession = Depends(get_session)):
    total = func.sum(PointsLedger.points)
    rows = (await db.execute(
        select(Candidate.username, Candidate.name, Candidate.college, total)
        .join(PointsLedger, PointsLedger.candidate_id == Candidate.id)
        .where(Candidate.deleted_at.is_(None), Candidate.is_active.is_(True))
        .group_by(Candidate.id).having(total > 0)
        .order_by(total.desc(), Candidate.name, Candidate.id)
    )).all()
    ranks = _ranked(rows, lambda r: r[3])
    page = list(zip(ranks, rows))[offset:offset + limit]
    return [LeaderboardRow(rank=k, username=u, name=n, college=c, points=int(p)) for k, (u, n, c, p) in page]
