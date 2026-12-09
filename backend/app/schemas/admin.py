from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.models import ActorType, Gender, PaymentStatus, RegistrationStatus, StaffRole
from app.models import EventStatus
from app.schemas.events import AdminTeamOut, CandidateBrief


class CandidateAdminOut(BaseModel):
    id: int
    username: str
    name: str
    email: str
    phone: str | None
    gender: Gender
    college: str
    is_nitjsr: bool
    email_verified: bool
    ojass_id: str | None
    is_active: bool
    created_at: datetime


class PaymentBrief(BaseModel):
    id: int
    status: PaymentStatus
    amount: int
    currency: str
    gateway_order_id: str
    gateway_payment_id: str | None
    failure_reason: str | None
    created_at: datetime


class RegistrationBrief(BaseModel):
    id: int
    event_id: int
    event_slug: str
    event_name: str
    status: RegistrationStatus
    checked_in: bool
    position: int | None
    team_name: str | None
    registered_at: datetime


class CandidateDetailOut(CandidateAdminOut):
    payments: list[PaymentBrief]
    registrations: list[RegistrationBrief]


class CandidatePatch(BaseModel):
    is_active: bool


class CheckInIn(BaseModel):
    """Scan or type an OJASS ID, or pick a registration from the list."""

    ojass_id: str | None = Field(default=None, min_length=3, max_length=16)
    registration_id: int | None = None

    @field_validator("ojass_id", mode="before")
    @classmethod
    def clean(cls, v):
        return v.strip().upper() if isinstance(v, str) else v

    @model_validator(mode="after")
    def exactly_one(self):
        if (self.ojass_id is None) == (self.registration_id is None):
            raise ValueError("send either ojass_id or registration_id")
        return self


class CheckInOut(BaseModel):
    registration_id: int
    already_checked_in: bool
    checked_in: bool
    scanned: CandidateBrief | None  # the person (individual events) or the team member that was scanned
    team: AdminTeamOut | None  # team events: the whole team is checked in together


class CandidateRef(BaseModel):
    id: int
    username: str
    name: str
    ojass_id: str | None
    is_nitjsr: bool


class PaymentAdminOut(PaymentBrief):
    candidate: CandidateRef


class StaffCreate(BaseModel):
    username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")
    role: StaffRole
    password: str = Field(min_length=1, max_length=128)  # no length rule for staff

    @field_validator("username", mode="before")
    @classmethod
    def lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


class StaffPatch(BaseModel):
    role: StaffRole | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=1, max_length=128)


class PasswordChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class EventStat(BaseModel):
    id: int
    slug: str
    name: str
    status: EventStatus
    max_participants: int | None
    registered: int  # teams count as one entry
    checked_in: int


class StatsOut(BaseModel):
    candidates_total: int
    candidates_verified: int
    candidates_paid: int
    candidates_paid_nitjsr: int
    candidates_paid_others: int
    revenue_paise: int
    events: list[EventStat]


class AuditOut(BaseModel):
    id: int
    actor_type: ActorType
    actor_id: int | None
    actor_username: str | None
    action: str
    entity: str
    entity_id: str | None
    before: dict | None
    after: dict | None
    ip: str | None
    created_at: datetime
