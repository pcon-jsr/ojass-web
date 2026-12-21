import re
from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

HOST_EMAIL_DOMAIN = "nitjsr.ac.in"
HOST_COLLEGE_NAME = "National Institute of Technology Jamshedpur"


def _norm(s: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())

_HOST_ALIASES = {
    _norm(a) for a in (
        HOST_COLLEGE_NAME, "NIT Jamshedpur", "NIT Jamshedpur Jharkhand", "NIT JSR",
        "NITJSR", "NITJ", "NIT-Jamshedpur", "National Institute of Technology, Jamshedpur",
    )
}


def is_host_college_name(name: str) -> bool:
    """True if a typed college name means the host college (so those students must use their institute email)."""
    return _norm(name) in _HOST_ALIASES


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_ignore_empty=True)

    database_url: str
    env: str = "dev"  # dev | prod | test
    fest_year: int = 27
    cors_origins: str = ""  # comma separated
    frontend_url: str = "https://localhost"  # used in email links

    # email (if smtp_host is empty, emails are printed to the log instead)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "OJASS <no-reply@ojass.org>"

    # payments (Razorpay). Fees are in paise: 50000 = Rs 500. SET THESE to your real fees (minimum 100 = Rs 1).
    registration_fee_paise: int = Field(default=50000, ge=100)  # everyone else
    nitjsr_fee_paise: int = Field(default=30000, ge=100)  # NIT Jamshedpur students
    # campus ambassadors: paise earned per referral that paid (a superadmin can set a different rate per person)
    ambassador_commission_paise: int = Field(default=5000, ge=0)
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    # uploaded event materials (rulebooks etc.). In Docker this is a volume shared with the proxy.
    upload_dir: str = "uploads"
    max_upload_mb: int = Field(default=10, ge=1, le=50)

    # first admin login, created on startup while no staff account exists (see app/bootstrap.py)
    admin_username: str = ""
    admin_password: str = ""

    session_days: int = 7
    staff_session_hours: int = 12
    verify_token_hours: int = 24
    reset_token_minutes: int = 60

    @property
    def files_base_url(self) -> str:
        return self.frontend_url.rstrip("/") + "/files"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
