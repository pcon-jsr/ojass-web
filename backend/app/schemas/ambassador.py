import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

CODE_RE = re.compile(r"[A-Z0-9-]{4,20}")


def _code(v):
    if isinstance(v, str):
        v = v.strip().upper()
        if not CODE_RE.fullmatch(v):
            raise ValueError("Use 4 to 20 letters, numbers or dashes")
    return v


class AmbassadorStats(BaseModel):
    total: int
    paid: int
    unpaid: int
    earnings_paise: int


class AmbassadorMeOut(BaseModel):
    name: str
    username: str
    referral_code: str
    share_url: str
    rate_paise: int  # earned per paid referral
    stats: AmbassadorStats


class ReferralOut(BaseModel):
    """What an ambassador may see about a referred person: no email, phone, username or OJASS ID."""

    name: str
    college: str
    joined_at: datetime
    paid: bool
    paid_at: datetime | None


class ReferralPage(BaseModel):
    total: int  # matching the filters, for "load more"
    items: list[ReferralOut]


# ---------- staff ----------
class AdminReferralOut(ReferralOut):
    candidate_id: int
    username: str
    ojass_id: str | None


class AdminReferralPage(BaseModel):
    total: int
    items: list[AdminReferralOut]


class AmbassadorAdminOut(BaseModel):
    id: int
    candidate_id: int
    name: str
    username: str
    college: str
    referral_code: str
    commission_paise: int | None  # None = the default rate
    rate_paise: int  # the rate actually used
    is_active: bool
    referrals: int
    paid: int
    earnings_paise: int
    created_at: datetime


class AmbassadorCreate(BaseModel):
    candidate: str = Field(min_length=1, max_length=254)  # OJASS ID, username or email
    referral_code: str | None = None  # empty: made up automatically
    commission_paise: int | None = Field(default=None, ge=0, le=1_000_000)

    @field_validator("candidate", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("referral_code", mode="before")
    @classmethod
    def clean_code(cls, v):
        return None if v is None or (isinstance(v, str) and not v.strip()) else _code(v)


class AmbassadorPatch(BaseModel):
    referral_code: str | None = None
    commission_paise: int | None = Field(default=None, ge=0, le=1_000_000)  # null puts the default rate back
    is_active: bool | None = None

    @field_validator("referral_code", mode="before")
    @classmethod
    def clean_code(cls, v):
        return None if v is None else _code(v)
