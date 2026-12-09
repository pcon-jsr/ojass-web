from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActorType, AuditLog


def audit(
    db: AsyncSession,
    *,
    action: str,
    entity: str,
    entity_id: str | int | None = None,
    actor_type: ActorType = ActorType.SYSTEM,
    actor_id: int | None = None,
    before: dict | None = None,
    after: dict | None = None,
    ip: str | None = None,
) -> None:
    """Queue an audit row. It is saved in the same transaction as the change it describes."""
    db.add(AuditLog(
        actor_type=actor_type, actor_id=actor_id, action=action, entity=entity,
        entity_id=None if entity_id is None else str(entity_id),
        before=before, after=after, ip=ip,
    ))
