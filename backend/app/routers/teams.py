from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from sqlalchemy import and_, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app import ratelimit
from app.config import settings
from app.db import get_session
from app.deps import current_candidate
from app.email import send_email
from app.utils.events import active_count_subquery, summary
from app.models import (
    Candidate, Event, EventStatus, MemberStatus, Registration, RegistrationMember,
    RegistrationStatus, Team, TeamMember, TeamStatus,
)
from app.schemas.events import RegistrationOut
from app.schemas.teams import (
    EligibilityOut,
    InviteIn,
    InviteOut,
    MemberOut,
    PendingInviteOut,
    TeamCreate,
    TeamEventEntryOut,
    TeamOut,
    TeamRename,
    TeamSummaryOut,
)
from app.utils.teams import active_members, team_event_problems

router = APIRouter(tags=["teams"])

MAX_TEAMS_LED = 10
MAX_ROWS_PER_TEAM = 50  # members + pending invites


# ---------- helpers ----------

async def _team_for_member(db: AsyncSession, team_id: int, c: Candidate, *, lock: bool = False) -> Team:
    """The team, if the caller is an ACTIVE member. Otherwise 404 (do not reveal that it exists)."""
    q = select(Team).where(Team.id == team_id)
    if lock:
        q = q.with_for_update()
    team = await db.scalar(q)
    is_member = team is not None and await db.scalar(
        select(TeamMember.candidate_id).where(
            TeamMember.team_id == team_id, TeamMember.candidate_id == c.id,
            TeamMember.status == MemberStatus.ACTIVE)
    )
    if not is_member:
        raise HTTPException(status_code=404, detail="Team not found")
    return team


def _leader_only(team: Team, c: Candidate) -> None:
    if team.leader_id != c.id:
        raise HTTPException(status_code=403, detail="Only the team leader can do this")


def _writable(team: Team) -> None:
    if team.status != TeamStatus.ACTIVE:
        raise HTTPException(status_code=409, detail="This team has been disbanded")


async def _team_out(db: AsyncSession, team: Team, c: Candidate) -> TeamOut:
    rows = (await db.execute(
        select(Candidate, TeamMember)
        .join(TeamMember, TeamMember.candidate_id == Candidate.id)
        .where(TeamMember.team_id == team.id)
        .order_by(TeamMember.invited_at, Candidate.id)
    )).all()
    active = [(cand, tm) for cand, tm in rows if tm.status == MemberStatus.ACTIVE]
    is_leader = team.leader_id == c.id
    leader_username = next(cand.username for cand, _ in active if cand.id == team.leader_id)
    pending = [
        PendingInviteOut(username=cand.username, name=cand.name, invited_at=tm.invited_at)
        for cand, tm in rows if tm.status == MemberStatus.INVITED
    ] if is_leader else []

    regs = (await db.execute(
        select(Registration, Event).join(Event, Event.id == Registration.event_id)
        .where(Registration.team_id == team.id, Registration.status != RegistrationStatus.WITHDRAWN)
        .order_by(Event.start_at, Registration.id)
    )).all()
    snapshots: dict[int, set[int]] = {}
    if regs:
        snap = await db.execute(
            select(RegistrationMember.registration_id, RegistrationMember.candidate_id)
            .where(RegistrationMember.registration_id.in_([r.id for r, _ in regs]))
        )
        for reg_id, cand_id in snap:
            snapshots.setdefault(reg_id, set()).add(cand_id)
    active_ids = {cand.id for cand, _ in active}
    return TeamOut(
        id=team.id, name=team.name, team_username=team.team_username, status=team.status,
        leader_username=leader_username, is_leader=is_leader,
        members=[MemberOut(username=cand.username, name=cand.name, is_leader=cand.id == team.leader_id,
                           joined_at=tm.joined_at) for cand, tm in active],
        pending_invites=pending,
        events=[TeamEventEntryOut(
            event_id=e.id, event_slug=e.slug, event_name=e.name, status=r.status, position=r.position,
            roster_in_sync=snapshots.get(r.id, set()) == active_ids) for r, e in regs],
    )


# ---------- creating and listing teams ----------

@router.post("/teams", status_code=201, response_model=TeamOut)
async def create_team(body: TeamCreate, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    if not c.email_verified:
        raise HTTPException(status_code=403, detail="Verify your email first")
    if c.ojass_id is None:
        raise HTTPException(status_code=403, detail="Complete your payment before creating a team")
    await db.execute(select(Candidate.id).where(Candidate.id == c.id).with_for_update())
    led = await db.scalar(select(func.count()).select_from(Team).where(
        Team.leader_id == c.id, Team.status == TeamStatus.ACTIVE))
    if (led or 0) >= MAX_TEAMS_LED:
        raise HTTPException(status_code=409, detail=f"You can lead at most {MAX_TEAMS_LED} teams")
    team = Team(name=body.name, team_username=body.team_username, leader_id=c.id)
    db.add(team)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Team username already taken")
    db.add(TeamMember(team_id=team.id, candidate_id=c.id, status=MemberStatus.ACTIVE,
                      invited_by=c.id, joined_at=datetime.now(timezone.utc)))
    await db.commit()
    return await _team_out(db, team, c)


@router.get("/me/teams", response_model=list[TeamSummaryOut])
async def my_teams(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    counts = (select(TeamMember.team_id, func.count().label("n"))
              .where(TeamMember.status == MemberStatus.ACTIVE).group_by(TeamMember.team_id).subquery())
    leader = aliased(Candidate)
    rows = (await db.execute(
        select(Team, leader.username, counts.c.n)
        .join(TeamMember, and_(TeamMember.team_id == Team.id, TeamMember.candidate_id == c.id,
                               TeamMember.status == MemberStatus.ACTIVE))
        .join(leader, leader.id == Team.leader_id)
        .join(counts, counts.c.team_id == Team.id)
        .where(Team.status == TeamStatus.ACTIVE)
        .order_by(Team.created_at, Team.id)
    )).all()
    return [TeamSummaryOut(id=t.id, name=t.name, team_username=t.team_username, leader_username=lu,
                           is_leader=t.leader_id == c.id, member_count=n) for t, lu, n in rows]


@router.get("/teams/{team_id}", response_model=TeamOut)
async def get_team(team_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    return await _team_out(db, await _team_for_member(db, team_id, c), c)


@router.patch("/teams/{team_id}", response_model=TeamOut)
async def rename_team(team_id: int, body: TeamRename, c: Candidate = Depends(current_candidate),
                      db: AsyncSession = Depends(get_session)):
    team = await _team_for_member(db, team_id, c, lock=True)
    _leader_only(team, c)
    _writable(team)
    team.name = body.name.strip()
    await db.commit()
    return await _team_out(db, team, c)


@router.delete("/teams/{team_id}", status_code=204)
async def disband_team(team_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    team = await _team_for_member(db, team_id, c, lock=True)
    _leader_only(team, c)
    _writable(team)
    live = await db.scalar(
        select(func.count()).select_from(Registration).join(Event, Event.id == Registration.event_id)
        .where(Registration.team_id == team.id, Registration.status == RegistrationStatus.ACTIVE,
               Event.status.notin_([EventStatus.COMPLETED, EventStatus.CANCELLED]))
    )
    if live:
        raise HTTPException(status_code=409, detail="Withdraw the team from its events before disbanding it")
    team.status = TeamStatus.DISBANDED
    await db.execute(delete(TeamMember).where(TeamMember.team_id == team.id, TeamMember.status == MemberStatus.INVITED))
    await db.commit()
    return Response(status_code=204)


# ---------- invites and members ----------

@router.post("/teams/{team_id}/invites", status_code=201, response_model=PendingInviteOut)
async def invite_member(team_id: int, body: InviteIn, bg: BackgroundTasks,
                        c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    # rate limit first: recording it commits, which would release the team lock taken below
    if await ratelimit.too_many(db, f"invite:{c.id}", 30, 3600):
        raise HTTPException(status_code=429, detail="Too many invites. Try again later.")
    await ratelimit.record(db, f"invite:{c.id}")

    team = await _team_for_member(db, team_id, c, lock=True)
    _leader_only(team, c)
    _writable(team)
    target = await db.scalar(select(Candidate).where(
        Candidate.username == body.username, Candidate.is_active.is_(True), Candidate.deleted_at.is_(None)))
    if target is None:
        raise HTTPException(status_code=404, detail="No candidate with that username")
    existing = await db.scalar(select(TeamMember).where(
        TeamMember.team_id == team.id, TeamMember.candidate_id == target.id))
    if existing:
        detail = "Already a member of this team" if existing.status == MemberStatus.ACTIVE else "Already invited"
        raise HTTPException(status_code=409, detail=detail)
    rows = await db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.team_id == team.id))
    if (rows or 0) >= MAX_ROWS_PER_TEAM:
        raise HTTPException(status_code=409, detail="This team has reached the member limit")

    member = TeamMember(team_id=team.id, candidate_id=target.id, status=MemberStatus.INVITED, invited_by=c.id)
    db.add(member)
    await db.commit()
    await db.refresh(member)
    bg.add_task(
        send_email, target.email, f"{c.username} invited you to join team {team.name} on OJASS",
        f"Hi {target.name},\n\n{c.name} (@{c.username}) invited you to join the team \"{team.name}\".\n"
        f"Accept or decline here: {settings.frontend_url}/invites\n",
    )
    return PendingInviteOut(username=target.username, name=target.name, invited_at=member.invited_at)


@router.get("/me/invites", response_model=list[InviteOut])
async def my_invites(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    inviter = aliased(Candidate)
    rows = (await db.execute(
        select(Team, TeamMember, inviter.username)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .join(inviter, inviter.id == TeamMember.invited_by)
        .where(TeamMember.candidate_id == c.id, TeamMember.status == MemberStatus.INVITED,
               Team.status == TeamStatus.ACTIVE)
        .order_by(TeamMember.invited_at)
    )).all()
    return [InviteOut(team_id=t.id, team_name=t.name, team_username=t.team_username,
                      invited_by=by, invited_at=tm.invited_at) for t, tm, by in rows]


async def _pending_invite(db: AsyncSession, team_id: int, c: Candidate) -> TeamMember:
    invite = await db.scalar(select(TeamMember).where(
        TeamMember.team_id == team_id, TeamMember.candidate_id == c.id, TeamMember.status == MemberStatus.INVITED))
    if invite is None:
        raise HTTPException(status_code=404, detail="Invite not found")
    return invite


@router.post("/me/invites/{team_id}/accept", response_model=TeamSummaryOut)
async def accept_invite(team_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    team = await db.scalar(select(Team).where(Team.id == team_id).with_for_update())
    if team is None:
        raise HTTPException(status_code=404, detail="Invite not found")
    invite = await _pending_invite(db, team_id, c)
    if team.status != TeamStatus.ACTIVE:
        raise HTTPException(status_code=409, detail="This team has been disbanded")
    invite.status = MemberStatus.ACTIVE
    invite.joined_at = datetime.now(timezone.utc)
    await db.commit()
    leader = await db.get(Candidate, team.leader_id)
    count = await db.scalar(select(func.count()).select_from(TeamMember).where(
        TeamMember.team_id == team.id, TeamMember.status == MemberStatus.ACTIVE))
    return TeamSummaryOut(id=team.id, name=team.name, team_username=team.team_username,
                          leader_username=leader.username, is_leader=False, member_count=count)


@router.post("/me/invites/{team_id}/decline", status_code=204)
async def decline_invite(team_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    invite = await _pending_invite(db, team_id, c)
    await db.delete(invite)
    await db.commit()
    return Response(status_code=204)


@router.delete("/teams/{team_id}/members/{username}", status_code=204)
async def remove_member(team_id: int, username: str, c: Candidate = Depends(current_candidate),
                        db: AsyncSession = Depends(get_session)):
    """Leader removes a member, or cancels a pending invite."""
    team = await _team_for_member(db, team_id, c, lock=True)
    _leader_only(team, c)
    _writable(team)
    row = await db.scalar(
        select(TeamMember).join(Candidate, Candidate.id == TeamMember.candidate_id)
        .where(TeamMember.team_id == team.id, Candidate.username == username.lower())
    )
    if row is None:
        raise HTTPException(status_code=404, detail="That person is not in this team")
    if row.candidate_id == team.leader_id:
        raise HTTPException(status_code=409, detail="The leader cannot be removed. Disband the team instead.")
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)


@router.delete("/teams/{team_id}/membership", status_code=204)
async def leave_team(team_id: int, c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    team = await _team_for_member(db, team_id, c, lock=True)
    _writable(team)
    if team.leader_id == c.id:
        raise HTTPException(status_code=409, detail="The leader cannot leave. Disband the team instead.")
    await db.execute(delete(TeamMember).where(TeamMember.team_id == team.id, TeamMember.candidate_id == c.id))
    await db.commit()
    return Response(status_code=204)


# ---------- eligibility and event registration ----------

@router.get("/teams/{team_id}/eligibility", response_model=list[EligibilityOut])
async def team_eligibility(team_id: int, c: Candidate = Depends(current_candidate),
                           db: AsyncSession = Depends(get_session)):
    """For each open team event: can this team enter it, and if not, why not."""
    team = await _team_for_member(db, team_id, c)
    members = await active_members(db, team.id)
    counts = active_count_subquery()
    events = (await db.execute(
        select(Event, func.coalesce(counts.c.n, 0)).outerjoin(counts, counts.c.event_id == Event.id)
        .where(Event.is_team_event.is_(True), Event.status == EventStatus.OPEN)
        .order_by(Event.start_at, Event.id)
    )).all()
    entered = set(await db.scalars(select(Registration.event_id).where(
        Registration.team_id == team.id, Registration.status == RegistrationStatus.ACTIVE)))
    out = []
    for e, n in events:
        if e.id in entered:
            out.append(EligibilityOut(event=summary(e, n), eligible=False, registered=True, reasons=[]))
            continue
        problems = await team_event_problems(db, team, e, members)
        out.append(EligibilityOut(event=summary(e, n), eligible=not problems, registered=False, reasons=problems))
    return out


@router.post("/teams/{team_id}/events/{event_id}/registration", status_code=201, response_model=RegistrationOut)
async def register_team(team_id: int, event_id: int, c: Candidate = Depends(current_candidate),
                        db: AsyncSession = Depends(get_session)):
    # Lock order is always event, then team. Two teams entering the same event queue up on the
    # event row, so capacity and the "one team per person per event" rule cannot be raced past.
    event = await db.scalar(select(Event).where(Event.id == event_id).with_for_update())
    if event is None or event.status == EventStatus.DRAFT:
        raise HTTPException(status_code=404, detail="Event not found")
    team = await _team_for_member(db, team_id, c, lock=True)
    _leader_only(team, c)

    reg = await db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.team_id == team.id))
    if reg and reg.status == RegistrationStatus.ACTIVE:
        raise HTTPException(status_code=409, detail="This team is already registered")
    if reg and reg.status == RegistrationStatus.DISQUALIFIED:
        raise HTTPException(status_code=403, detail="This team cannot register for this event")

    members = await active_members(db, team.id)
    problems = await team_event_problems(db, team, event, members)
    if problems:
        raise HTTPException(status_code=409, detail={"message": "This team is not eligible for the event", "reasons": problems})

    if reg:  # withdrawn earlier: bring the row back
        reg.status = RegistrationStatus.ACTIVE
        reg.registered_at = func.now()
    else:
        reg = Registration(event_id=event.id, team_id=team.id)
        db.add(reg)
        await db.flush()
    for m in members:  # save the roster as it is right now
        db.add(RegistrationMember(registration_id=reg.id, candidate_id=m.id, event_id=event.id))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="A member is already registered with another team for this event")
    await db.refresh(reg)
    return RegistrationOut(id=reg.id, event_id=reg.event_id, status=reg.status, registered_at=reg.registered_at)


@router.delete("/teams/{team_id}/events/{event_id}/registration", status_code=204)
async def withdraw_team(team_id: int, event_id: int, c: Candidate = Depends(current_candidate),
                        db: AsyncSession = Depends(get_session)):
    team = await _team_for_member(db, team_id, c)
    _leader_only(team, c)
    row = (await db.execute(
        select(Registration, Event).join(Event, Event.id == Registration.event_id)
        .where(Registration.event_id == event_id, Registration.team_id == team.id,
               Registration.status == RegistrationStatus.ACTIVE)
        .with_for_update(of=Registration)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="This team is not registered for that event")
    reg, event = row
    if reg.position is not None or datetime.now(timezone.utc) > event.registration_deadline:
        raise HTTPException(status_code=409, detail="Withdrawal is closed. Contact the organisers.")
    reg.status = RegistrationStatus.WITHDRAWN
    reg.checked_in = False
    await db.execute(delete(RegistrationMember).where(RegistrationMember.registration_id == reg.id))
    await db.commit()
    return Response(status_code=204)
