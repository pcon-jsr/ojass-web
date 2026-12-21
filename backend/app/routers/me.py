import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, File, Request, UploadFile
from starlette.concurrency import run_in_threadpool
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.config import settings
from app.db import get_session
from app.deps import current_candidate
from app.utils.images import AVATAR_MAX, read_image
from app.utils.fees import fee_for
from app.models import ActorType, Candidate, Payment, PaymentStatus
from app.schemas.auth import MeOut

router = APIRouter(tags=["me"])


def avatar_folder() -> Path:
    return Path(settings.upload_dir) / "avatars"


def avatar_url(c: Candidate) -> str | None:
    return f"{settings.files_base_url}/avatars/{c.avatar_file}" if c.avatar_file else None


async def build_me(db: AsyncSession, c: Candidate) -> MeOut:
    paid = await db.scalar(
        select(exists().where(Payment.candidate_id == c.id, Payment.status == PaymentStatus.SUCCESS))
    )
    return MeOut(
        id=c.id, username=c.username, name=c.name, email=c.email,
        email_verified=c.email_verified, gender=c.gender, phone=c.phone,
        college=c.college, is_nitjsr=c.is_nitjsr, ojass_id=c.ojass_id, avatar_url=avatar_url(c), paid=bool(paid),
        fee_paise=fee_for(c),
    )


@router.get("/me", response_model=MeOut)
async def me(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    return await build_me(db, c)



@router.put("/me/avatar", response_model=MeOut)
async def upload_avatar(request: Request, file: UploadFile = File(...),
                        c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    """Profile picture, shown on the OJASS ticket. Step 1 of activation: payment needs it first.
    PNG, JPEG or WebP, at most 3 MB. A new upload replaces the old one."""
    from app.routers.auth import client_ip  # here, not at the top: auth.py imports build_me from this file
    data, ext = await read_image(file, AVATAR_MAX)
    name = f"{secrets.token_hex(12)}.{ext}"

    def _write() -> None:
        avatar_folder().mkdir(parents=True, exist_ok=True)
        (avatar_folder() / name).write_bytes(data)

    await run_in_threadpool(_write)
    old, c.avatar_file = c.avatar_file, name
    try:
        audit(db, action="candidate.avatar", entity="candidate", entity_id=str(c.id),
              actor_type=ActorType.CANDIDATE, actor_id=c.id, ip=client_ip(request))
        await db.commit()
    except Exception:
        await db.rollback()
        (avatar_folder() / name).unlink(missing_ok=True)
        raise
    if old:
        (avatar_folder() / old).unlink(missing_ok=True)
    return await build_me(db, c)
