import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.audit import audit
from app.config import settings
from app.db import get_session
from app.deps import current_staff
from app.utils.events import material_url
from app.models import ActorType, EventMaterial, MaterialKind, Staff
from app.routers.admin_events import _load
from app.routers.auth import client_ip
from app.schemas.events import MaterialOut

router = APIRouter(prefix="/admin/events", tags=["admin-materials"])

OFFICE = b"PK\x03\x04"
# extension -> (content type, required first bytes). Only safe, non-scriptable types: no html, svg or js.
ALLOWED = {
    ".pdf": ("application/pdf", b"%PDF"), ".png": ("image/png", b"\x89PNG"),
    ".jpg": ("image/jpeg", b"\xff\xd8\xff"), ".jpeg": ("image/jpeg", b"\xff\xd8\xff"),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", OFFICE),
    ".pptx": ("application/vnd.openxmlformats-officedocument.presentationml.presentation", OFFICE),
    ".xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", OFFICE),
    ".txt": ("text/plain", None),
}
MAX_PER_EVENT = 20


def _path(m: EventMaterial) -> Path:
    return Path(settings.upload_dir) / str(m.event_id) / m.stored_name


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _out(m: EventMaterial) -> MaterialOut:
    return MaterialOut(id=m.id, kind=m.kind.value, title=m.title, url=material_url(m),
                       original_name=m.original_name, size=m.size, created_at=m.created_at)


@router.post("/{event_id}/materials", status_code=201, response_model=MaterialOut)
async def upload_material(
    event_id: int, request: Request,
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=120),
    kind: MaterialKind = Form(MaterialKind.MATERIAL),
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    """Superadmins and the event's coordinators upload the rulebook (PDF) and other material."""
    event = await _load(db, staff, event_id, write=True, lock=True)
    name = file.filename or ""
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(status_code=415, detail="File type not allowed. Use pdf, png, jpg, docx, pptx, xlsx or txt.")
    limit = settings.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"File is larger than {settings.max_upload_mb} MB")
    if not data:
        raise HTTPException(status_code=422, detail="The file is empty")
    content_type, magic = ALLOWED[ext]
    if magic and not data.startswith(magic):
        raise HTTPException(status_code=415, detail="The file content does not match its type")
    if ext == ".txt":
        try:
            data.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(status_code=415, detail="Text files must be UTF-8")
    if kind == MaterialKind.RULEBOOK and ext != ".pdf":
        raise HTTPException(status_code=422, detail="The rulebook must be a PDF")

    existing = list(await db.scalars(select(EventMaterial).where(EventMaterial.event_id == event.id)))
    old_rulebooks = [m for m in existing if m.kind == MaterialKind.RULEBOOK] if kind == MaterialKind.RULEBOOK else []
    if len(existing) - len(old_rulebooks) >= MAX_PER_EVENT:
        raise HTTPException(status_code=409, detail=f"An event can have at most {MAX_PER_EVENT} files")

    material = EventMaterial(
        event_id=event.id, kind=kind, title=title.strip(), stored_name=f"{secrets.token_hex(16)}{ext}",
        original_name=name[-200:], content_type=content_type, size=len(data), uploaded_by=staff.id,
    )
    await run_in_threadpool(_write, _path(material), data)
    try:
        for old in old_rulebooks:  # a new rulebook replaces the old one
            await db.delete(old)
        db.add(material)
        await db.flush()
        if kind == MaterialKind.RULEBOOK:
            event.rulebook_url = material_url(material)
        audit(db, action="material.uploaded", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
              actor_id=staff.id, after={"material_id": material.id, "title": material.title, "kind": kind.value,
                                        "file": material.original_name, "size": material.size}, ip=client_ip(request))
        await db.commit()
    except Exception:
        await db.rollback()
        _path(material).unlink(missing_ok=True)
        raise
    for old in old_rulebooks:
        _path(old).unlink(missing_ok=True)
    return _out(material)


@router.delete("/{event_id}/materials/{material_id}", status_code=204)
async def delete_material(
    event_id: int, material_id: int, request: Request,
    staff: Staff = Depends(current_staff), db: AsyncSession = Depends(get_session),
):
    event = await _load(db, staff, event_id, write=True, lock=True)
    m = await db.scalar(select(EventMaterial).where(EventMaterial.id == material_id, EventMaterial.event_id == event.id))
    if m is None:
        raise HTTPException(status_code=404, detail="File not found")
    if event.rulebook_url == material_url(m):
        event.rulebook_url = None
    audit(db, action="material.deleted", entity="event", entity_id=event.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, before={"material_id": m.id, "title": m.title, "file": m.original_name}, ip=client_ip(request))
    path = _path(m)
    await db.delete(m)
    await db.commit()
    path.unlink(missing_ok=True)
    return Response(status_code=204)
