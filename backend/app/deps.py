from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import Ambassador, AuthSession, Candidate, Staff, StaffRole, StaffSession
from app.security import hash_token

bearer = HTTPBearer(auto_error=False)


async def current_candidate(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: AsyncSession = Depends(get_session),
) -> Candidate:
    if creds is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    candidate = await db.scalar(
        select(Candidate)
        .join(AuthSession, AuthSession.candidate_id == Candidate.id)
        .where(
            AuthSession.token_hash == hash_token(creds.credentials),
            AuthSession.expires_at > func.now(),
            Candidate.is_active.is_(True),
            Candidate.deleted_at.is_(None),
        )
    )
    if candidate is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return candidate


async def current_staff(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: AsyncSession = Depends(get_session),
) -> Staff:
    if creds is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    staff = await db.scalar(
        select(Staff)
        .join(StaffSession, StaffSession.staff_id == Staff.id)
        .where(
            StaffSession.token_hash == hash_token(creds.credentials),
            StaffSession.expires_at > func.now(),
            Staff.is_active.is_(True),
        )
    )
    if staff is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return staff


def require_roles(*roles: StaffRole):
    """Dependency: the logged-in staff member must have one of these roles."""

    async def check(staff: Staff = Depends(current_staff)) -> Staff:
        if staff.role not in roles:
            raise HTTPException(status_code=403, detail="You do not have permission for this")
        return staff

    return check


async def current_ambassador(
    candidate: Candidate = Depends(current_candidate),
    db: AsyncSession = Depends(get_session),
) -> Ambassador:
    """The logged-in candidate must also be an active campus ambassador."""
    ambassador = await db.scalar(select(Ambassador).where(Ambassador.candidate_id == candidate.id))
    if ambassador is None:
        raise HTTPException(status_code=403, detail="This account is not an OJASS campus ambassador.")
    if not ambassador.is_active:
        raise HTTPException(status_code=403, detail="Your ambassador access has been switched off. Please contact the OJASS team.")
    return ambassador
