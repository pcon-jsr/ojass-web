from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Event, EventMaterial, EventStatus, Registration, RegistrationStatus
from app.schemas.events import (
    AdminEventOut,
    EventDetailOut,
    EventSummaryOut,
    MaterialOut,
)

SUMMARY_FIELDS = (
    "id slug name category venue coordinator_name prize_pool rulebook_url "
    "is_team_event team_size_min team_size_max max_participants status"
).split()

def is_public():
    """An event shows on the website once it is out of DRAFT and has its banner."""
    return and_(Event.status != EventStatus.DRAFT, Event.banner_file.is_not(None))


def banner_url(e: Event) -> str | None:
    return f"{settings.files_base_url}/{e.id}/{e.banner_file}" if e.banner_file else None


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
        **{f: getattr(e, f) for f in SUMMARY_FIELDS}, banner_url=banner_url(e),
        registered_count=registered, spots_left=spots
    )


async def registered_count(db: AsyncSession, event_id: int) -> int:
    return await db.scalar(
        select(func.count()).select_from(Registration).where(
            Registration.event_id == event_id, Registration.status == RegistrationStatus.ACTIVE
        )
    ) or 0


def material_url(m: EventMaterial) -> str:
    return f"{settings.files_base_url}/{m.event_id}/{m.stored_name}"


async def materials_of(db: AsyncSession, event_id: int) -> list[MaterialOut]:
    rows = await db.scalars(select(EventMaterial).where(EventMaterial.event_id == event_id).order_by(EventMaterial.kind, EventMaterial.id))
    return [MaterialOut(id=m.id, kind=m.kind.value, title=m.title, url=material_url(m), original_name=m.original_name,
                        size=m.size, created_at=m.created_at) for m in rows]


async def detail(db: AsyncSession, e: Event) -> EventDetailOut:
    base = summary(e, await registered_count(db, e.id))
    return EventDetailOut(
        **base.model_dump(), description=e.description, results_published=e.results_published, materials=await materials_of(db, e.id),
    )


async def admin_detail(db: AsyncSession, e: Event, coordinator_ids: list[int]) -> AdminEventOut:
    d = await detail(db, e)
    return AdminEventOut(**d.model_dump(), coordinator_ids=sorted(coordinator_ids))
