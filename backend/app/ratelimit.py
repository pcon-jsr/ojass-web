"""smoll ratelimited postgres"""
import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RateLimitHit


async def too_many(db: AsyncSession, key: str, limit: int, window_seconds: int) -> bool:
    since = datetime.now(timezone.utc) - timedelta(seconds=window_seconds)
    count = await db.scalar(
        select(func.count()).select_from(RateLimitHit).where(
            RateLimitHit.key == key, RateLimitHit.created_at > since
        )
    )
    return (count or 0) >= limit


async def record(db: AsyncSession, *keys: str) -> None:
    for key in keys:
        db.add(RateLimitHit(key=key))
    if random.random() < 0.01:  # occasional cleanup of old rows
        cutoff = datetime.now(timezone.utc) - timedelta(days=1)
        await db.execute(delete(RateLimitHit).where(RateLimitHit.created_at < cutoff))
    await db.commit()
