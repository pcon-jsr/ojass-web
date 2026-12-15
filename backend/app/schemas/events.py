from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, Field, HttpUrl

from app.models import EVENT_CATEGORIES, EventStatus, Gender, RegistrationStatus, StaffRole

_KNOWN = {c.lower(): c for c in EVENT_CATEGORIES}


def _category(v):
    """Tidy the typed name, and use the standard spelling for the suggested categories."""
    if not isinstance(v, str):
        return v
    v = " ".join(v.split())
    return _KNOWN.get(v.lower(), v)


Category = Annotated[str, BeforeValidator(_category), Field(min_length=2, max_length=60)]


def team_rule_error(*, is_team_event, team_size_min, team_size_max) -> str | None:
    if is_team_event:
        if team_size_min is None or team_size_max is None:
            return "team events need team_size_min and team_size_max"
        if team_size_min > team_size_max:
            return "team_size_min cannot be larger than team_size_max"
    elif team_size_min is not None or team_size_max is not None:
        return "team sizes only apply to team events"
    return None


class EventCreate(BaseModel):
    """What the superadmin fills in. The coordinator adds everything else later."""

    slug: str = Field(min_length=3, max_length=80, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    name: str = Field(min_length=2, max_length=120)
    category: Category
    status: EventStatus = EventStatus.DRAFT
    coordinator_ids: list[int] = []


class EventUpdate(BaseModel):
    """PATCH: send only the fields to change."""

    # superadmin only
    name: str | None = Field(default=None, min_length=2, max_length=120)
    category: Category | None = None
    status: EventStatus | None = None
    # event coordinator (and superadmin)
    description: str | None = Field(default=None, max_length=20000)
    venue: str | None = Field(default=None, min_length=1, max_length=120)
    coordinator_name: str | None = Field(default=None, max_length=120)  # null or blank clears it
    prize_pool: int | None = Field(default=None, ge=0, le=100_000_000)
    rulebook_url: HttpUrl | None = None
    is_team_event: bool | None = None
    team_size_min: int | None = Field(default=None, ge=1, le=50)
    team_size_max: int | None = Field(default=None, ge=1, le=50)
    max_participants: int | None = Field(default=None, ge=1)


class CoordinatorsIn(BaseModel):
    staff_ids: list[int]


class EventSummaryOut(BaseModel):
    id: int
    slug: str
    name: str
    category: str
    venue: str
    coordinator_name: str | None
    prize_pool: int | None
    banner_url: str | None
    rulebook_url: str | None
    is_team_event: bool
    team_size_min: int | None
    team_size_max: int | None
    max_participants: int | None
    status: EventStatus
    registered_count: int
    spots_left: int | None


class MaterialOut(BaseModel):
    id: int
    kind: str
    title: str
    url: str
    original_name: str
    size: int
    created_at: datetime


class EventDetailOut(EventSummaryOut):
    description: str
    results_published: bool
    materials: list[MaterialOut] = []


class AdminEventOut(EventDetailOut):
    coordinator_ids: list[int]


class RegistrationOut(BaseModel):
    id: int
    event_id: int
    status: RegistrationStatus
    registered_at: datetime


class TeamRefOut(BaseModel):
    id: int
    name: str
    team_username: str


class MyRegistrationOut(BaseModel):
    id: int
    status: RegistrationStatus
    position: int | None
    checked_in: bool
    registered_at: datetime
    event: EventSummaryOut
    team: TeamRefOut | None = None  # set for team events


class CandidateBrief(BaseModel):
    id: int
    username: str
    name: str
    email: str
    phone: str | None
    gender: Gender
    ojass_id: str | None
    college: str | None
    is_nitjsr: bool


class AdminTeamOut(BaseModel):
    id: int
    name: str
    team_username: str
    leader_username: str
    members: list[CandidateBrief]  # the roster saved when the team registered


class AdminRegistrationOut(BaseModel):
    id: int
    status: RegistrationStatus
    checked_in: bool
    position: int | None
    registered_at: datetime
    team_id: int | None
    candidate: CandidateBrief | None  # individual events
    team: AdminTeamOut | None = None  # team events


class StaffOut(BaseModel):
    id: int
    username: str
    role: StaffRole


class StaffLoginOut(BaseModel):
    token: str
    expires_at: datetime
    staff: StaffOut
