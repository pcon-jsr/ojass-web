from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models import RegistrationStatus, TeamStatus
from app.schemas.events import EventSummaryOut


class TeamCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    team_username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")

    @field_validator("team_username", mode="before")
    @classmethod
    def lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("name", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v


class TeamRename(BaseModel):
    name: str = Field(min_length=2, max_length=80)

    @field_validator("name", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v


class InviteIn(BaseModel):
    username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")

    @field_validator("username", mode="before")
    @classmethod
    def lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


class MemberOut(BaseModel):
    username: str
    name: str
    is_leader: bool
    joined_at: datetime | None


class PendingInviteOut(BaseModel):
    username: str
    name: str
    invited_at: datetime


class TeamEventEntryOut(BaseModel):
    event_id: int
    event_slug: str
    event_name: str
    status: RegistrationStatus
    position: int | None
    # False when the team's members changed after it registered (withdraw and register again to update)
    roster_in_sync: bool


class TeamOut(BaseModel):
    id: int
    name: str
    team_username: str
    status: TeamStatus
    leader_username: str
    is_leader: bool
    members: list[MemberOut]
    pending_invites: list[PendingInviteOut]  # only filled in for the leader
    events: list[TeamEventEntryOut]


class TeamSummaryOut(BaseModel):
    id: int
    name: str
    team_username: str
    leader_username: str
    is_leader: bool
    member_count: int


class InviteOut(BaseModel):
    team_id: int
    team_name: str
    team_username: str
    invited_by: str
    invited_at: datetime


class EligibilityOut(BaseModel):
    event: EventSummaryOut
    eligible: bool
    registered: bool
    reasons: list[str]
