import enum
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from sqlalchemy import Sequence

ojass_id_seq = Sequence("ojass_id_seq", metadata=Base.metadata)

def _enum(e: type[enum.Enum]) -> Enum:
    # stored as VARCHAR + CHECK, so adding values later is a simple migration
    return Enum(e, native_enum=False, length=24, create_constraint=True,
                values_callable=lambda x: [i.value for i in x])

class Gender(str, enum.Enum):
    M = "M"
    F = "F"
    OTHER = "OTHER"
    NA = "NA"

class PaymentStatus(str, enum.Enum):
    PENDING = "PENDING"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"
    REFUNDED = "REFUNDED"

# Suggested categories. Any other name the superadmin types is accepted too.
EVENT_CATEGORIES = (
    "AeroBlitz", "CodeStorm", "Departmental", "Entreprenia", "Genesis", "Hydrobotica",
    "Pixelverse", "Quizchronicals", "Reverberate", "RoboRealm", "Verve",
)

class EventStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    OPEN = "OPEN"
    CLOSED = "CLOSED"
    ONGOING = "ONGOING"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"

class TeamStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    DISBANDED = "DISBANDED"

class MemberStatus(str, enum.Enum):
    INVITED = "INVITED"
    ACTIVE = "ACTIVE"

class RegistrationStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    WITHDRAWN = "WITHDRAWN"
    DISQUALIFIED = "DISQUALIFIED"

class MaterialKind(str, enum.Enum):
    RULEBOOK = "RULEBOOK"
    MATERIAL = "MATERIAL"

class StaffRole(str, enum.Enum):
    SUPERADMIN = "SUPERADMIN"
    EVENT_COORDINATOR = "EVENT_COORDINATOR"
    VOLUNTEER = "VOLUNTEER"
    VIEWER = "VIEWER"

class ActorType(str, enum.Enum):
    STAFF = "STAFF"
    CANDIDATE = "CANDIDATE"
    SYSTEM = "SYSTEM"

class TokenPurpose(str, enum.Enum):
    VERIFY_EMAIL = "VERIFY_EMAIL"
    RESET_PASSWORD = "RESET_PASSWORD"

def _created() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())

def _updated() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class Candidate(Base):
    __tablename__ = "candidate"
    __table_args__ = (
        # the NIT Jamshedpur flag is only allowed with an institute email
        CheckConstraint("NOT is_nitjsr OR lower(email) LIKE '%@nitjsr.ac.in'", name="ck_candidate_nitjsr_email"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    username: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    gender: Mapped[Gender] = mapped_column(_enum(Gender))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    phone: Mapped[str | None] = mapped_column(String(16))
    password_hash: Mapped[str] = mapped_column(Text)
    college: Mapped[str] = mapped_column(String(150), index=True)  # free text as typed
    is_nitjsr: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    year_of_study: Mapped[int | None] = mapped_column(SmallInteger)
    city: Mapped[str | None] = mapped_column(String(60))
    ojass_id: Mapped[str | None] = mapped_column(String(16), unique=True)
    avatar_file: Mapped[str | None] = mapped_column(String(80))  # file name inside uploads/avatars
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Payment(Base):
    __tablename__ = "payment"
    __table_args__ = (
        # at most one successful payment per candidate
        Index("one_success_per_candidate", "candidate_id", unique=True,
              postgresql_where=text("status = 'SUCCESS'")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), index=True)
    gateway_order_id: Mapped[str] = mapped_column(String(64), unique=True)
    gateway_payment_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    amount: Mapped[int] = mapped_column(Integer)  # smallest currency unit (paise)
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR")
    status: Mapped[PaymentStatus] = mapped_column(_enum(PaymentStatus), default=PaymentStatus.PENDING)
    failure_reason: Mapped[str | None] = mapped_column(Text)
    raw_webhook: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Event(Base):
    __tablename__ = "event"
    __table_args__ = (
        CheckConstraint(
            "NOT is_team_event OR (team_size_min IS NOT NULL AND team_size_max IS NOT NULL "
            "AND team_size_min <= team_size_max)",
            name="ck_event_team_size",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    venue: Mapped[str] = mapped_column(String(120), default="", server_default="")
    coordinator_name: Mapped[str | None] = mapped_column(String(120))  # shown on the event page; the coordinator fills it in
    prize_pool: Mapped[int | None] = mapped_column(Integer)  # whole rupees
    banner_file: Mapped[str | None] = mapped_column(String(80))  # file name inside uploads/<event id>
    rulebook_url: Mapped[str | None] = mapped_column(Text)
    is_team_event: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    team_size_min: Mapped[int | None] = mapped_column(SmallInteger)
    team_size_max: Mapped[int | None] = mapped_column(SmallInteger)
    max_participants: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[EventStatus] = mapped_column(_enum(EventStatus), default=EventStatus.DRAFT)
    results_published: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Staff(Base):
    __tablename__ = "staff"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(30), unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[StaffRole] = mapped_column(_enum(StaffRole))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class EventCoordinator(Base):
    __tablename__ = "event_coordinator"

    event_id: Mapped[int] = mapped_column(ForeignKey("event.id", ondelete="CASCADE"), primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey("staff.id", ondelete="CASCADE"), primary_key=True)


class Team(Base):
    """A standing group. One team can enter many events; a candidate can be in many teams."""

    __tablename__ = "team"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    team_username: Mapped[str] = mapped_column(String(30), unique=True)
    leader_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), index=True)
    status: Mapped[TeamStatus] = mapped_column(_enum(TeamStatus), default=TeamStatus.ACTIVE)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class TeamMember(Base):
    """Membership. INVITED until the candidate accepts, then ACTIVE."""

    __tablename__ = "team_member"

    team_id: Mapped[int] = mapped_column(ForeignKey("team.id", ondelete="CASCADE"), primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), primary_key=True, index=True)
    status: Mapped[MemberStatus] = mapped_column(_enum(MemberStatus), default=MemberStatus.INVITED)
    invited_by: Mapped[int] = mapped_column(ForeignKey("candidate.id"))
    invited_at: Mapped[datetime] = _created()
    joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Registration(Base):
    __tablename__ = "registration"
    __table_args__ = (
        CheckConstraint("(candidate_id IS NULL) <> (team_id IS NULL)", name="ck_registration_one_registrant"),
        UniqueConstraint("event_id", "candidate_id", name="uq_registration_event_candidate"),
        UniqueConstraint("event_id", "team_id", name="uq_registration_event_team"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("event.id"), index=True)
    candidate_id: Mapped[int | None] = mapped_column(ForeignKey("candidate.id"), index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("team.id"), index=True)
    position: Mapped[int | None] = mapped_column(SmallInteger)  # published result
    draft_position: Mapped[int | None] = mapped_column(SmallInteger)  # entered by a coordinator, not public yet
    checked_in: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    status: Mapped[RegistrationStatus] = mapped_column(
        _enum(RegistrationStatus), default=RegistrationStatus.ACTIVE
    )
    registered_at: Mapped[datetime] = _created()


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    actor_type: Mapped[ActorType] = mapped_column(_enum(ActorType))
    actor_id: Mapped[int | None] = mapped_column(BigInteger)
    action: Mapped[str] = mapped_column(String(60))
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str | None] = mapped_column(String(40))
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    ip: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = _created()


class EmailToken(Base):
    """Single-use tokens for email verification and password reset (stored hashed)."""

    __tablename__ = "email_token"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[TokenPurpose] = mapped_column(_enum(TokenPurpose))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class AuthSession(Base):
    """Login sessions. The client holds a random token; only its hash is stored."""

    __tablename__ = "auth_session"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class RateLimitHit(Base):
    __tablename__ = "rate_limit_hit"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    key: Mapped[str] = mapped_column(String(200), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class StaffSession(Base):
    """Admin panel login sessions (same idea as AuthSession, for staff)."""

    __tablename__ = "staff_session"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey("staff.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class RegistrationMember(Base):
    """Roster of a team registration, saved at the moment the team registers for an event.

    The unique constraint guarantees a candidate is on only one team per event, even under races.
    """

    __tablename__ = "registration_member"
    __table_args__ = (
        UniqueConstraint("event_id", "candidate_id", name="uq_registration_member_event_candidate"),
    )

    registration_id: Mapped[int] = mapped_column(
        ForeignKey("registration.id", ondelete="CASCADE"), primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), primary_key=True, index=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("event.id"))


class SignupToken(Base):
    """Proof that someone controls an email address. The account is created only AFTER this link is used,
    so an unverified address can never block (or be claimed by) anyone."""

    __tablename__ = "signup_token"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class EventMaterial(Base):
    """Files attached to an event: the rulebook and other material. Stored on disk, listed here."""

    __tablename__ = "event_material"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("event.id", ondelete="CASCADE"), index=True)
    kind: Mapped[MaterialKind] = mapped_column(_enum(MaterialKind))
    title: Mapped[str] = mapped_column(String(120))
    stored_name: Mapped[str] = mapped_column(String(80), unique=True)
    original_name: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(80))
    size: Mapped[int] = mapped_column(Integer)
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("staff.id"))
    created_at: Mapped[datetime] = _created()


class SponsorTier(str, enum.Enum):
    TITLE = "TITLE"
    PLATINUM = "PLATINUM"
    GOLD = "GOLD"
    SILVER = "SILVER"
    PARTNER = "PARTNER"


class Sponsor(Base):
    __tablename__ = "sponsor"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    tier: Mapped[SponsorTier] = mapped_column(_enum(SponsorTier))
    website_url: Mapped[str | None] = mapped_column(Text)
    logo_file: Mapped[str | None] = mapped_column(String(80))  # file name inside uploads/sponsors
    display_order: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    is_visible: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Accommodation(Base):
    """Hostel room for an outside-college candidate. The row also holds the QR token, so it exists
    (with no room yet) as soon as the candidate first opens their pass."""

    __tablename__ = "accommodation"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), unique=True)
    qr_token: Mapped[str] = mapped_column(String(32), unique=True)
    hostel: Mapped[str | None] = mapped_column(String(60))
    room_number: Mapped[str | None] = mapped_column(String(20))
    notes: Mapped[str | None] = mapped_column(String(200))
    allotted_by: Mapped[int | None] = mapped_column(ForeignKey("staff.id"))
    allotted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Ambassador(Base):
    """A campus ambassador: an ordinary candidate account plus a referral code. Made by a superadmin."""

    __tablename__ = "ambassador"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), unique=True)
    referral_code: Mapped[str] = mapped_column(String(20), unique=True)
    # paise earned per paid referral; NULL means "use the AMBASSADOR_COMMISSION_PAISE default"
    commission_paise: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("staff.id"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Referral(Base):
    """Who signed up with whose code. A candidate can be referred at most once (at signup)."""

    __tablename__ = "referral"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    ambassador_id: Mapped[int] = mapped_column(ForeignKey("ambassador.id"), index=True)
    candidate_id: Mapped[int] = mapped_column(ForeignKey("candidate.id"), unique=True)
    created_at: Mapped[datetime] = _created()