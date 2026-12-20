"""Build test data directly in the database (fast; no signup emails, no password hashing per user)."""
from dataclasses import dataclass

from sqlalchemy import text, update

from app.config import settings
from app.db import SessionLocal
from app.models import (
    Ambassador, AuthSession, Candidate, Event, EventCoordinator, EventStatus, Gender,
    MemberStatus, Payment, PaymentStatus, Registration, RegistrationMember,
    Referral, RegistrationStatus, Staff, StaffRole, StaffSession, Team, TeamMember,
)
from app.security import hash_token, new_token
from tests.util import HOST_COLLEGE, when


@dataclass
class Actor:
    id: int
    username: str
    token: str
    email: str = ""

    @property
    def headers(self) -> dict:
        return {"authorization": f"Bearer {self.token}"}


@dataclass
class EventRef:
    id: int
    slug: str


@dataclass
class TeamRef:
    id: int
    username: str


async def rows(stmt):
    async with SessionLocal() as db:
        return (await db.execute(stmt)).all()


async def scalars(stmt):
    async with SessionLocal() as db:
        return list((await db.scalars(stmt)).all())


async def scalar(stmt):
    async with SessionLocal() as db:
        return await db.scalar(stmt)


async def execute(stmt):
    async with SessionLocal() as db:
        await db.execute(stmt)
        await db.commit()


class Factory:
    def __init__(self, pw_hash: str):
        self.pw_hash = pw_hash
        self._seq = 0

    def _n(self) -> int:
        self._seq += 1
        return self._seq

    # ---------- people ----------
    async def candidate(self, username=None, *, email=None, college="XYZ College", is_nitjsr=False,
                        paid=False, verified=True, active=True, gender=Gender.M, phone=None, avatar=True) -> Actor:
        username = username or f"user{self._n()}"
        email = email or (f"{username}@nitjsr.ac.in" if is_nitjsr else f"{username}@gmail.com")
        async with SessionLocal() as db:
            c = Candidate(
                username=username, name=username.replace("_", " ").title(), gender=gender, email=email,
                email_verified=verified, phone=phone, password_hash=self.pw_hash,
                college=HOST_COLLEGE if is_nitjsr else college, is_nitjsr=is_nitjsr, is_active=active,
                avatar_file="seed-avatar.jpg" if avatar else None,
            )
            db.add(c)
            await db.flush()
            token = new_token()
            db.add(AuthSession(candidate_id=c.id, token_hash=hash_token(token), expires_at=when(days=7)))
            if paid:
                await self._pay(db, c)
            await db.commit()
            return Actor(c.id, username, token, email)

    async def _pay(self, db, c: Candidate) -> None:
        if c.ojass_id is not None:
            return
        n = await db.scalar(text("SELECT nextval('ojass_id_seq')"))
        c.ojass_id = f"OJASS{settings.fest_year % 100:02d}{n:05d}"
        db.add(Payment(
            candidate_id=c.id, gateway_order_id=f"order_seed{c.id}", gateway_payment_id=f"pay_seed{c.id}",
            amount=settings.nitjsr_fee_paise if c.is_nitjsr else settings.registration_fee_paise,
            currency="INR", status=PaymentStatus.SUCCESS,
        ))

    async def mark_paid(self, actor: Actor) -> None:
        async with SessionLocal() as db:
            c = await db.get(Candidate, actor.id)
            await self._pay(db, c)
            await db.commit()

    async def staff(self, role=StaffRole.SUPERADMIN, username=None, *, active=True) -> Actor:
        username = username or f"staff{self._n()}"
        async with SessionLocal() as db:
            s = Staff(username=username, password_hash=self.pw_hash, role=role, is_active=active)
            db.add(s)
            await db.flush()
            token = new_token()
            db.add(StaffSession(staff_id=s.id, token_hash=hash_token(token), expires_at=when(hours=12)))
            await db.commit()
            return Actor(s.id, username, token)

    # ---------- campus ambassadors ----------
    async def ambassador(self, who: Actor, code="OJ27-TEST01", *, commission=None, active=True) -> int:
        async with SessionLocal() as db:
            a = Ambassador(candidate_id=who.id, referral_code=code, commission_paise=commission, is_active=active)
            db.add(a)
            await db.commit()
            return a.id

    async def refer(self, ambassador_id: int, who: Actor) -> None:
        async with SessionLocal() as db:
            db.add(Referral(ambassador_id=ambassador_id, candidate_id=who.id))
            await db.commit()

    # ---------- events ----------
    async def event(self, slug=None, *, team=False, size=(2, 3), status=EventStatus.OPEN, max_participants=None,
                    coordinators=(),
                    category="RoboRealm", banner="banner.png") -> EventRef:
        slug = slug or f"event-{self._n()}"
        async with SessionLocal() as db:
            e = Event(
                slug=slug, name=slug.replace("-", " ").title(), category=category, description="", venue="Hall",
                banner_file=banner, is_team_event=team,
                team_size_min=size[0] if team else None, team_size_max=size[1] if team else None,
                max_participants=max_participants, status=status, results_published=False,
            )
            db.add(e)
            await db.flush()
            for staff_id in coordinators:
                db.add(EventCoordinator(event_id=e.id, staff_id=staff_id))
            await db.commit()
            return EventRef(e.id, slug)

    # ---------- teams ----------
    async def team(self, leader: Actor, *members: Actor, username=None) -> TeamRef:
        username = username or f"team_{self._n()}"
        async with SessionLocal() as db:
            t = Team(name=username.replace("_", " ").title(), team_username=username, leader_id=leader.id)
            db.add(t)
            await db.flush()
            for a in (leader, *members):
                db.add(TeamMember(team_id=t.id, candidate_id=a.id, status=MemberStatus.ACTIVE,
                                  invited_by=leader.id, joined_at=when()))
            await db.commit()
            return TeamRef(t.id, username)

    async def invite(self, team: TeamRef, leader: Actor, candidate: Actor) -> None:
        async with SessionLocal() as db:
            db.add(TeamMember(team_id=team.id, candidate_id=candidate.id, status=MemberStatus.INVITED,
                              invited_by=leader.id))
            await db.commit()

    # ---------- registrations ----------
    async def register(self, candidate: Actor, event: EventRef, *, status=RegistrationStatus.ACTIVE) -> int:
        async with SessionLocal() as db:
            r = Registration(event_id=event.id, candidate_id=candidate.id, status=status, checked_in=False)
            db.add(r)
            await db.commit()
            return r.id

    async def register_team(self, team: TeamRef, event: EventRef, members: list[Actor], *,
                            status=RegistrationStatus.ACTIVE) -> int:
        async with SessionLocal() as db:
            r = Registration(event_id=event.id, team_id=team.id, status=status, checked_in=False)
            db.add(r)
            await db.flush()
            for m in members:
                db.add(RegistrationMember(registration_id=r.id, candidate_id=m.id, event_id=event.id))
            await db.commit()
            return r.id

    # ---------- misc ----------
    async def age_pending_payments(self, hours=2) -> None:
        await execute(update(Payment).where(Payment.status == PaymentStatus.PENDING)
                      .values(created_at=when(hours=-hours)))
