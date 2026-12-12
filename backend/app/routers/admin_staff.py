from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import bearer, current_staff, require_roles
from app.models import ActorType, EventCoordinator, Staff, StaffRole, StaffSession
from app.routers.admin_auth import staff_out
from app.routers.auth import client_ip
from app.schemas.admin import PasswordChangeIn, StaffCreate, StaffPatch
from app.schemas.auth import MessageOut
from app.schemas.events import StaffOut
from app.security import hash_password, hash_token, verify_password

router = APIRouter(prefix="/admin", tags=["admin-staff"])
SUPER = require_roles(StaffRole.SUPERADMIN)


@router.get("/staff", response_model=list[StaffOut])
async def list_staff(staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session)):
    return [staff_out(s) for s in await db.scalars(select(Staff).order_by(Staff.id))]


@router.post("/staff", status_code=201, response_model=StaffOut)
async def create_staff(body: StaffCreate, request: Request, staff: Staff = Depends(SUPER),
                       db: AsyncSession = Depends(get_session)):
    new = Staff(username=body.username, role=body.role,
                password_hash=await hash_password(body.password))
    db.add(new)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="A staff member with that username already exists")
    audit(db, action="staff.created", entity="staff", entity_id=new.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, after={"username": new.username, "role": new.role.value}, ip=client_ip(request))
    await db.commit()
    return staff_out(new)


@router.patch("/staff/{staff_id}", response_model=StaffOut)
async def update_staff(staff_id: int, body: StaffPatch, request: Request, staff: Staff = Depends(SUPER),
                       db: AsyncSession = Depends(get_session)):
    # One staff update at a time, so the "at least one SUPERADMIN" count below cannot be raced.
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext("staff-update"))))
    target = await db.scalar(select(Staff).where(Staff.id == staff_id).with_for_update())
    if target is None:
        raise HTTPException(status_code=404, detail="Staff member not found")
    if target.id == staff.id and (
        (body.role is not None and body.role != target.role) or body.is_active is False
    ):
        raise HTTPException(status_code=409, detail="You cannot change your own role or deactivate yourself")

    before = {"role": target.role.value, "is_active": target.is_active}
    if body.role is not None:
        target.role = body.role
        if body.role != StaffRole.EVENT_COORDINATOR:  # only coordinators are attached to events
            await db.execute(delete(EventCoordinator).where(EventCoordinator.staff_id == target.id))
    if body.is_active is not None:
        target.is_active = body.is_active
    await db.flush()
    supers = await db.scalar(select(func.count()).select_from(Staff).where(
        Staff.role == StaffRole.SUPERADMIN, Staff.is_active.is_(True)))
    if not supers:
        await db.rollback()
        raise HTTPException(status_code=409, detail="At least one active SUPERADMIN is required")

    password_changed = body.password is not None
    if password_changed:
        target.password_hash = await hash_password(body.password)
    if password_changed or body.is_active is False:  # sign them out everywhere
        await db.execute(delete(StaffSession).where(StaffSession.staff_id == target.id))
    audit(db, action="staff.updated", entity="staff", entity_id=target.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before=before,
          after={"role": target.role.value, "is_active": target.is_active, "password_changed": password_changed},
          ip=client_ip(request))
    await db.commit()
    return staff_out(target)


@router.post("/me/password", response_model=MessageOut)
async def change_my_password(
    body: PasswordChangeIn, request: Request,
    me: Staff = Depends(current_staff),
    creds: HTTPAuthorizationCredentials = Depends(bearer),
    db: AsyncSession = Depends(get_session),
):
    if not await verify_password(me.password_hash, body.current_password):
        raise HTTPException(status_code=403, detail="Current password is wrong")
    me.password_hash = await hash_password(body.new_password)
    # sign out every other device, keep this one
    await db.execute(delete(StaffSession).where(
        StaffSession.staff_id == me.id, StaffSession.token_hash != hash_token(creds.credentials)))
    audit(db, action="staff.password_changed", entity="staff", entity_id=me.id, actor_type=ActorType.STAFF,
          actor_id=me.id, ip=client_ip(request))
    await db.commit()
    return MessageOut(message="Password updated.")
