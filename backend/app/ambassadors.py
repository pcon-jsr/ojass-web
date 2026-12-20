import secrets

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Ambassador, Candidate, Payment, PaymentStatus, Referral
from app.utils.text import like_escape

# no 0/O or 1/I/L, so a code read out loud or copied by hand is hard to get wrong
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

# a referral counts as paid once the referred candidate has a successful payment (refunds drop out by themselves)
_paid = exists().where(Payment.candidate_id == Referral.candidate_id, Payment.status == PaymentStatus.SUCCESS)


def new_code() -> str:
    return f"OJ{settings.fest_year % 100:02d}-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))


def rate_for(ambassador: Ambassador) -> int:
    """Paise earned for each paid referral."""
    if ambassador.commission_paise is None:
        return settings.ambassador_commission_paise
    return ambassador.commission_paise


def share_url(code: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}/signup?ref={code}"


async def stats_for(db: AsyncSession, ambassador_ids: list[int]) -> dict[int, tuple[int, int]]:
    """{ambassador id: (referrals, paid referrals)}. Accounts that were deleted are not counted."""
    if not ambassador_ids:
        return {}
    rows = await db.execute(
        select(Referral.ambassador_id, func.count(Referral.id), func.count(Referral.id).filter(_paid))
        .join(Candidate, Candidate.id == Referral.candidate_id)
        .where(Referral.ambassador_id.in_(ambassador_ids), Candidate.deleted_at.is_(None))
        .group_by(Referral.ambassador_id)
    )
    return {aid: (total, paid) for aid, total, paid in rows}


def _referrals(columns, ambassador_id: int, status: str, q: str, *, staff_view: bool):
    query = (
        select(*columns).select_from(Referral)
        .join(Candidate, Candidate.id == Referral.candidate_id)
        .outerjoin(Payment, and_(Payment.candidate_id == Candidate.id, Payment.status == PaymentStatus.SUCCESS))
        .where(Referral.ambassador_id == ambassador_id, Candidate.deleted_at.is_(None))
    )
    if status == "paid":
        query = query.where(Payment.id.is_not(None))
    elif status == "unpaid":
        query = query.where(Payment.id.is_(None))
    needle = " ".join(q.split())
    if needle:
        like = f"%{like_escape(needle)}%"
        fields = [Candidate.name, Candidate.college]
        if staff_view:  # staff may also search by username and OJASS ID; ambassadors never see those
            fields += [Candidate.username, Candidate.ojass_id]
        query = query.where(or_(*[f.ilike(like, escape="\\") for f in fields]))
    return query


async def referral_page(db: AsyncSession, ambassador_id: int, *, status: str, q: str, limit: int, offset: int,
                        staff_view: bool = False):
    """(total matching, rows of (Candidate, joined_at, paid_at)), newest first."""
    total = await db.scalar(_referrals((func.count(Referral.id),), ambassador_id, status, q, staff_view=staff_view))
    rows = await db.execute(
        _referrals((Candidate, Referral.created_at, Payment.updated_at), ambassador_id, status, q, staff_view=staff_view)
        .order_by(Referral.id.desc()).limit(limit).offset(offset)
    )
    return total or 0, rows.all()