from datetime import datetime

from pydantic import AwareDatetime, BaseModel, Field, HttpUrl, field_validator, model_validator

from app.models import EventCategory, EventStatus, Gender, RegistrationStatus, StaffRole


def event_rule_error(*, start_at, end_at, registration_deadline, is_team_event,
                     team_size_min, team_size_max) -> str | None:
    """Business rules shared by create and update. Returns an error message or None."""
    if end_at <= start_at:
        return "end_at must be after start_at"
    if registration_deadline > end_at:
        return "registration_deadline must not be after end_at"
    if is_team_event:
        if team_size_min is None or team_size_max is None:
            return "team events need team_size_min and team_size_max"
        if team_size_min > team_size_max:
            return "team_size_min cannot be larger than team_size_max"
    elif team_size_min is not None or team_size_max is not None:
        return "team sizes only apply to team events"
    return None


class PrizeIn(BaseModel):
    position: int = Field(ge=1, le=100)
    points: int = Field(ge=0, le=100000)


class PrizeOut(PrizeIn):
    pass


def _unique_positions(prizes: list[PrizeIn]) -> list[PrizeIn]:
    if len({p.position for p in prizes}) != len(prizes):
        raise ValueError("each prize position can appear only once")
    return prizes


class EventCreate(BaseModel):
    slug: str = Field(min_length=3, max_length=80, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    name: str = Field(min_length=2, max_length=120)
    category: EventCategory
    description: str = Field(default="", max_length=20000)
    venue: str = Field(min_length=1, max_length=120)
    start_at: AwareDatetime
    end_at: AwareDatetime
    registration_deadline: AwareDatetime
    rulebook_url: HttpUrl | None = None
    is_team_event: bool = False
    team_size_min: int | None = Field(default=None, ge=1, le=50)
    team_size_max: int | None = Field(default=None, ge=1, le=50)
    max_participants: int | None = Field(default=None, ge=1)
    status: EventStatus = EventStatus.DRAFT
    prizes: list[PrizeIn] = []
    coordinator_ids: list[int] = []

    _prizes_ok = field_validator("prizes")(_unique_positions)

    @model_validator(mode="after")
    def rules(self):
        err = event_rule_error(
            start_at=self.start_at, end_at=self.end_at, registration_deadline=self.registration_deadline,
            is_team_event=self.is_team_event, team_size_min=self.team_size_min, team_size_max=self.team_size_max,
        )
        if err:
            raise ValueError(err)
        return self


class EventUpdate(BaseModel):
    """PATCH: send only the fields to change."""

    name: str | None = Field(default=None, min_length=2, max_length=120)
    category: EventCategory | None = None
    description: str | None = Field(default=None, max_length=20000)
    venue: str | None = Field(default=None, min_length=1, max_length=120)
    start_at: AwareDatetime | None = None
    end_at: AwareDatetime | None = None
    registration_deadline: AwareDatetime | None = None
    rulebook_url: HttpUrl | None = None
    is_team_event: bool | None = None
    team_size_min: int | None = Field(default=None, ge=1, le=50)
    team_size_max: int | None = Field(default=None, ge=1, le=50)
    max_participants: int | None = Field(default=None, ge=1)
    status: EventStatus | None = None


class PrizesIn(BaseModel):
    prizes: list[PrizeIn]

    _ok = field_validator("prizes")(_unique_positions)


class CoordinatorsIn(BaseModel):
    staff_ids: list[int]


class EventSummaryOut(BaseModel):
    id: int
    slug: str
    name: str
    category: EventCategory
    venue: str
    start_at: datetime
    end_at: datetime
    registration_deadline: datetime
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
    prizes: list[PrizeOut]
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
