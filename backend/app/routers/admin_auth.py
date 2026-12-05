from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import ratelimit
from app.audit import audit
from app.config import settings
from app.db import get_session
from app.deps import bearer, current_staff
from app.models import ActorType, Staff, StaffSession
from app.routers.auth import TOO_MANY, client_ip, now
from app.schemas.auth import LoginIn
from app.schemas.events import StaffLoginOut, StaffOut
from app.security import DUMMY_HASH, hash_token, new_token, verify_password

router = APIRouter(prefix="/admin", tags=["admin"])


def staff_out(s: Staff) -> StaffOut:
    return StaffOut(id=s.id, username=s.username, role=s.role)


@router.post("/auth/login", response_model=StaffLoginOut)
async def staff_login(body: LoginIn, request: Request, db: AsyncSession = Depends(get_session)):
    ident = body.identifier.strip().lower()
    ip = client_ip(request)
    if await ratelimit.too_many(db, f"stafflogin:{ident}", 5, 900) or \
            await ratelimit.too_many(db, f"staffloginip:{ip}", 20, 900):
        raise TOO_MANY

    staff = await db.scalar(select(Staff).where(Staff.username == ident))
    ok = await verify_password(staff.password_hash if staff else DUMMY_HASH, body.password)
    if staff is None or not ok or not staff.is_active:
        audit(db, action="staff.login_failed", entity="staff", entity_id=ident[:40], ip=ip)
        await ratelimit.record(db, f"stafflogin:{ident}", f"staffloginip:{ip}")  # also saves the audit row
        raise HTTPException(status_code=401, detail="Invalid username/email or password")

    raw = new_token()
    expires = now() + timedelta(hours=settings.staff_session_hours)
    db.add(StaffSession(staff_id=staff.id, token_hash=hash_token(raw), expires_at=expires))
    audit(db, action="staff.login", entity="staff", entity_id=staff.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, ip=ip)
    await db.commit()
    return StaffLoginOut(token=raw, expires_at=expires, staff=staff_out(staff))


@router.post("/auth/logout", status_code=204)
async def staff_logout(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: AsyncSession = Depends(get_session)
):
    if creds:
        await db.execute(delete(StaffSession).where(StaffSession.token_hash == hash_token(creds.credentials)))
        await db.commit()
    return Response(status_code=204)


@router.get("/me", response_model=StaffOut)
async def staff_me(staff: Staff = Depends(current_staff)):
    return staff_out(staff)
