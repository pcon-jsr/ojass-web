from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.utils.events import registered_count
from app.models import (
    Candidate, Event, EventStatus, MemberStatus, Registration, RegistrationMember,
    RegistrationStatus, Team, TeamMember, TeamStatus,
)


async def active_members(db: AsyncSession, team_id: int) -> list[Candidate]:
    rows = await db.scalars(
        select(Candidate)
        .join(TeamMember, TeamMember.candidate_id == Candidate.id)
        .where(TeamMember.team_id == team_id, TeamMember.status == MemberStatus.ACTIVE)
        .order_by(TeamMember.joined_at, Candidate.id)
    )
    return list(rows)


async def team_event_problems(
    db: AsyncSession, team: Team, event: Event, members: list[Candidate], *, check_open: bool = True
) -> list[str]:
    """Why this team cannot enter this event. An empty list means it is eligible."""
    problems: list[str] = []
    if team.status != TeamStatus.ACTIVE:
        problems.append("This team has been disbanded")
    if not event.is_team_event:
        problems.append("This is an individual event")
        return problems
    if check_open:
        if event.status != EventStatus.OPEN:
            problems.append("Registrations are not open for this event")
        if datetime.now(timezone.utc) > event.registration_deadline:
            problems.append("The registration deadline has passed")

    n = len(members)
    if event.team_size_min is not None and n < event.team_size_min:
        problems.append(f"Needs at least {event.team_size_min} members (the team has {n})")
    if event.team_size_max is not None and n > event.team_size_max:
        problems.append(f"Allows at most {event.team_size_max} members (the team has {n})")

    for m in members:
        if not m.is_active or m.deleted_at is not None:
            problems.append(f"{m.username} has a disabled account")
        if not m.email_verified:
            problems.append(f"{m.username} has not verified their email")
        if m.ojass_id is None:
            problems.append(f"{m.username} has not completed payment")

    if members:
        clash = await db.scalars(
            select(Candidate.username)
            .join(RegistrationMember, RegistrationMember.candidate_id == Candidate.id)
            .join(Registration, Registration.id == RegistrationMember.registration_id)
            .where(
                RegistrationMember.event_id == event.id,
                Registration.status == RegistrationStatus.ACTIVE,
                Registration.team_id != team.id,
                Candidate.id.in_([m.id for m in members]),
            )
        )
        for username in clash:
            problems.append(f"{username} is already registered with another team for this event")

    own = await db.scalar(
        select(Registration).where(Registration.event_id == event.id, Registration.team_id == team.id)
    )
    registered = own is not None and own.status == RegistrationStatus.ACTIVE
    if event.max_participants is not None and not registered:
        if await registered_count(db, event.id) >= event.max_participants:
            problems.append("This event is full")
    return problems
