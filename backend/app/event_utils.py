from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Event, EventMaterial, EventPrize, Registration, RegistrationStatus
from app.schemas.events import (
    AdminEventOut,
    EventDetailOut,
    EventSummaryOut,
    MaterialOut,
    PrizeOut,
)

SUMMARY_FIELDS = (
    "id slug name category venue start_at end_at registration_deadline rulebook_url "
    "is_team_event team_size_min team_size_max max_participants status"
).split()


def active_count_subquery():
    return (
        select(Registration.event_id, func.count().label("n"))
        .where(Registration.status == RegistrationStatus.ACTIVE)
        .group_by(Registration.event_id)
        .subquery()
    )


def summary(e: Event, registered: int) -> EventSummaryOut:
    spots = None if e.max_participants is None else max(e.max_participants - registered, 0)
    return EventSummaryOut(
        **{f: getattr(e, f) for f in SUMMARY_FIELDS}, registered_count=registered, spots_left=spots
    )


async def registered_count(db: AsyncSession, event_id: int) -> int:
    return await db.scalar(
        select(func.count()).select_from(Registration).where(
            Registration.event_id == event_id, Registration.status == RegistrationStatus.ACTIVE
        )
    ) or 0


async def prizes_of(db: AsyncSession, event_id: int) -> list[PrizeOut]:
    rows = await db.scalars(select(EventPrize).where(EventPrize.event_id == event_id).order_by(EventPrize.position))
    return [PrizeOut(position=r.position, points=r.points) for r in rows]


def material_url(m: EventMaterial) -> str:
    return f"{settings.files_base_url}/{m.event_id}/{m.stored_name}"


async def materials_of(db: AsyncSession, event_id: int) -> list[MaterialOut]:
    rows = await db.scalars(select(EventMaterial).where(EventMaterial.event_id == event_id).order_by(EventMaterial.kind, EventMaterial.id))
    return [MaterialOut(id=m.id, kind=m.kind.value, title=m.title, url=material_url(m), original_name=m.original_name,
                        size=m.size, created_at=m.created_at) for m in rows]


async def detail(db: AsyncSession, e: Event) -> EventDetailOut:
    base = summary(e, await registered_count(db, e.id))
    return EventDetailOut(
        **base.model_dump(), description=e.description, prizes=await prizes_of(db, e.id),
        results_published=e.results_published, materials=await materials_of(db, e.id),
    )


async def admin_detail(db: AsyncSession, e: Event, coordinator_ids: list[int]) -> AdminEventOut:
    d = await detail(db, e)
    return AdminEventOut(**d.model_dump(), coordinator_ids=sorted(coordinator_ids))
