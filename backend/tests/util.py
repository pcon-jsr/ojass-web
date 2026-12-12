from datetime import datetime, timedelta, timezone

from app.config import HOST_COLLEGE_NAME as HOST_COLLEGE  # noqa: F401

PASSWORD = "correct-horse-battery"


def when(**delta) -> datetime:
    """Now (UTC) shifted by the given timedelta arguments."""
    return datetime.now(timezone.utc) + timedelta(**delta)
