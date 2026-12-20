import re
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.models import Gender


def clean_referral_code(v):
    """Upper-case, trimmed; empty means "no code"."""
    if not isinstance(v, str):
        return v
    v = v.strip().upper()
    return v or None


class SignupCompleteIn(BaseModel):
    """Step 2 of signup: details the candidate fills in after verifying their email."""

    token: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=2, max_length=100)
    username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")
    password: str = Field(min_length=8, max_length=128)
    gender: Gender
    # not needed for @nitjsr.ac.in emails (set automatically); required for everyone else
    college: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, pattern=r"^\+?[0-9]{7,15}$")
    year_of_study: int | None = Field(default=None, ge=1, le=8)
    city: str | None = Field(default=None, max_length=60)
    referral_code: str | None = Field(default=None, max_length=30)  # a campus ambassador's code

    @field_validator("referral_code", mode="before")
    @classmethod
    def clean_code(cls, v):
        return clean_referral_code(v)

    @field_validator("username", mode="before")
    @classmethod
    def lowercase(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("college", mode="before")
    @classmethod
    def clean_college(cls, v):
        # trim and collapse repeated spaces so "NIT   Jamshedpur " and "NIT Jamshedpur" match
        return " ".join(v.split()) if isinstance(v, str) else v


class LoginIn(BaseModel):
    identifier: str = Field(min_length=1, max_length=254)  # username or email
    password: str = Field(min_length=1, max_length=128)


class EmailIn(BaseModel):
    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def lowercase(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


class SignupStartIn(EmailIn):
    """Step 1 of signup: the email, plus the referral code the visitor arrived with (if any)."""

    referral_code: str | None = Field(default=None, max_length=30)

    @field_validator("referral_code", mode="before")
    @classmethod
    def clean_code(cls, v):
        v = clean_referral_code(v)
        # only passed on inside the emailed link, so anything that is not a plain code is dropped
        return v if isinstance(v, str) and re.fullmatch(r"[A-Z0-9-]{3,20}", v) else None


class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class ResetPasswordIn(TokenIn):
    new_password: str = Field(min_length=8, max_length=128)


class MessageOut(BaseModel):
    message: str


class MeOut(BaseModel):
    id: int
    username: str
    name: str
    email: str
    email_verified: bool
    gender: Gender
    phone: str | None
    college: str
    is_nitjsr: bool
    ojass_id: str | None
    avatar_url: str | None = None  # profile picture (step 1 of activation)
    paid: bool
    fee_paise: int  # what this candidate has to pay


class LoginOut(BaseModel):
    token: str
    expires_at: datetime
    candidate: MeOut
