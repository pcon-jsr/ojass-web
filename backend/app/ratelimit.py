"""smoll ratelimited postgres"""
import hashlib
import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RateLimitHit


def _key(key: str) -> str:
    """The column holds 200 characters; longer keys (long logins or emails) are stored as a digest."""
    return key if len(key) <= 200 else "sha256:" + hashlib.sha256(key.encode()).hexdigest()


async def reserve(db: AsyncSession, limits: dict[str, int], window_seconds: int) -> list[int] | None:
    """Check the limits and count this attempt in one locked step, so parallel requests cannot slip through.

    Returns the ids of the new rows (pass them to release() if the attempt should not count),
    or None if a limit is already reached.
    """
    for key in sorted(limits):  # fixed order, so two requests cannot deadlock
        await db.execute(select(func.pg_advisory_xact_lock(func.hashtext(_key(key)))))
    for key, limit in limits.items():
        if await too_many(db, key, limit, window_seconds):
            await db.rollback()  # releases the locks
            return None
    hits = [RateLimitHit(key=_key(key)) for key in limits]
    db.add_all(hits)
    await db.commit()  # releases the locks
    return [h.id for h in hits]


async def release(db: AsyncSession, ids: list[int]) -> None:
    """Forget reserved attempts. The caller commits."""
    await db.execute(delete(RateLimitHit).where(RateLimitHit.id.in_(ids)))


async def too_many(db: AsyncSession, key: str, limit: int, window_seconds: int) -> bool:
    since = datetime.now(timezone.utc) - timedelta(seconds=window_seconds)
    count = await db.scalar(
        select(func.count()).select_from(RateLimitHit).where(
            RateLimitHit.key == _key(key), RateLimitHit.created_at > since
        )
    )
    return (count or 0) >= limit


async def record(db: AsyncSession, *keys: str) -> None:
    for key in keys:
        db.add(RateLimitHit(key=_key(key)))
    if random.random() < 0.01:  # occasional cleanup of old rows
        cutoff = datetime.now(timezone.utc) - timedelta(days=1)
        await db.execute(delete(RateLimitHit).where(RateLimitHit.created_at < cutoff))
    await db.commit()
