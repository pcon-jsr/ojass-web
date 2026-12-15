from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import (
    Candidate, Event, Registration, RegistrationMember, RegistrationStatus, Team,
)
from app.utils.events import is_public
from app.schemas.results import PublicResultRow

router = APIRouter(tags=["results"])


@router.get("/events/{slug}/results", response_model=list[PublicResultRow])
async def event_results(slug: str, db: AsyncSession = Depends(get_session)):
    event = await db.scalar(select(Event).where(Event.slug == slug, is_public()))
    if event is None or not event.results_published:
        raise HTTPException(status_code=404, detail="Results are not published yet")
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
                        members=names.get(r.id, []))
        for r, c, t in regs
    ]
