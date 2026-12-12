import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.audit import audit
from app.config import settings
from app.db import get_session
from app.deps import current_staff, require_roles
from app.models import ActorType, Sponsor, Staff, StaffRole
from app.routers.auth import client_ip
from app.routers.sponsors import TIER_ORDER, sponsor_admin_out
from app.schemas.sponsors import SponsorAdminOut, SponsorCreate, SponsorUpdate

router = APIRouter(tags=["admin-sponsors"])

SUPER = require_roles(StaffRole.SUPERADMIN)
MAX_LOGO = 2 * 1024 * 1024


def logo_folder() -> Path:
    return Path(settings.upload_dir) / "sponsors"


def sniff(data: bytes) -> str | None:
    """Decide the file type from its bytes, not from what the client says."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def remove_logo(name: str | None) -> None:
    if name:
        try:
            (logo_folder() / name).unlink(missing_ok=True)
        except OSError:
            pass


async def get_or_404(db: AsyncSession, sponsor_id: int) -> Sponsor:
    s = await db.get(Sponsor, sponsor_id)
    if s is None:
        raise HTTPException(status_code=404, detail="Sponsor not found")
    return s


@router.get("/admin/sponsors", response_model=list[SponsorAdminOut])
async def list_all(staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session)):
    rows = (await db.scalars(select(Sponsor))).all()
    rows.sort(key=lambda s: (TIER_ORDER[s.tier], s.display_order, s.id))
    return [sponsor_admin_out(s) for s in rows]


@router.post("/admin/sponsors", status_code=201, response_model=SponsorAdminOut)
async def create(body: SponsorCreate, request: Request,
                 staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session)):
    s = Sponsor(name=body.name.strip(), tier=body.tier,
                website_url=str(body.website_url) if body.website_url else None,
                logo_file=None, display_order=body.display_order, is_visible=body.is_visible)
    db.add(s)
    await db.flush()
    audit(db, action="sponsor.create", entity="sponsor", entity_id=str(s.id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    await db.commit()
    await db.refresh(s)
    return sponsor_admin_out(s)


@router.patch("/admin/sponsors/{sponsor_id}", response_model=SponsorAdminOut)
async def update(sponsor_id: int, body: SponsorUpdate, request: Request,
                 staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session)):
    s = await get_or_404(db, sponsor_id)
    data = body.model_dump(exclude_unset=True)
    if "website_url" in data:  # null clears it
        s.website_url = str(data["website_url"]) if data["website_url"] else None
    if data.get("name") is not None:
        s.name = data["name"].strip()
    for key in ("tier", "display_order", "is_visible"):
        if data.get(key) is not None:
            setattr(s, key, data[key])
    audit(db, action="sponsor.update", entity="sponsor", entity_id=str(s.id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    await db.commit()
    await db.refresh(s)
    return sponsor_admin_out(s)


@router.post("/admin/sponsors/{sponsor_id}/logo", response_model=SponsorAdminOut)
async def upload_logo(sponsor_id: int, request: Request, file: UploadFile = File(...),
                      staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session)):
    s = await get_or_404(db, sponsor_id)
    data = await file.read(MAX_LOGO + 1)
    if len(data) > MAX_LOGO:
        raise HTTPException(status_code=413, detail="Logo must be 2 MB or smaller")
    ext = sniff(data)
    if ext is None:
        raise HTTPException(status_code=422, detail="Logo must be a PNG, JPEG or WebP image")

    name = f"{secrets.token_hex(12)}.{ext}"

    def _write() -> None:
        logo_folder().mkdir(parents=True, exist_ok=True)
        (logo_folder() / name).write_bytes(data)

    await run_in_threadpool(_write)
    old, s.logo_file = s.logo_file, name
    audit(db, action="sponsor.logo", entity="sponsor", entity_id=str(s.id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    await db.commit()
    await db.refresh(s)
    remove_logo(old)
    return sponsor_admin_out(s)


@router.delete("/admin/sponsors/{sponsor_id}", status_code=204)
async def delete(sponsor_id: int, request: Request,
                 staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session)):
    s = await get_or_404(db, sponsor_id)
    old = s.logo_file
    audit(db, action="sponsor.delete", entity="sponsor", entity_id=str(s.id),
          actor_type=ActorType.STAFF, actor_id=staff.id, ip=client_ip(request))
    await db.delete(s)
    await db.commit()
    remove_logo(old)
    return Response(status_code=204)