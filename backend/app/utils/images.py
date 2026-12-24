"""One place for image uploads, so every image in the app has the same size limit and the same checks."""
import io

from fastapi import HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_IMAGE_MB = 3
MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024
MAX_BANNER_MB = 10


def sniff_image(data: bytes) -> str | None:
    """Decide the file type from its bytes, not from what the client says."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def check_image_size(data: bytes, max_mb: int = MAX_IMAGE_MB) -> None:
    if len(data) > max_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Image must be {max_mb} MB or smaller")

async def read_image(file: UploadFile, max_side: int = 1200) -> tuple[bytes, str]:
    """Read an uploaded PNG/JPEG/WebP (at most 3 MB), shrink it to max_side and return (bytes, extension without dot)."""
    data = await file.read(MAX_IMAGE_BYTES + 1)
    check_image_size(data)
    ext = sniff_image(data)
    if ext is None:
        raise HTTPException(status_code=422, detail="The image must be a PNG, JPEG or WebP file")
    return await run_in_threadpool(optimize_image, data, ext, max_side)  # CPU work: keep it off the event loop


# Longest side, in pixels, that each kind of image is shrunk to. Phones upload 3-12 MB photos;
# shown at these sizes nobody can tell, and the pages load far faster.
BANNER_MAX = 1200
LOGO_MAX = 400
AVATAR_MAX = 512

Image.MAX_IMAGE_PIXELS = 40_000_000  # refuse decompression bombs (Pillow raises instead of decoding)


def optimize_image(data: bytes, ext: str, max_side: int) -> tuple[bytes, str]:
    """Shrink to max_side, apply EXIF rotation, strip metadata and re-encode as WebP.

    Returns (bytes, extension without dot). If Pillow cannot decode the bytes (or the result would
    be larger than the original), the original is returned unchanged, so an upload never fails here.
    """
    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im)
            im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)  # only ever shrinks
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA" if "transparency" in im.info or im.mode in ("LA", "PA") else "RGB")
            out = io.BytesIO()
            im.save(out, "WEBP", quality=82, method=4)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        return data, ext
    smaller = out.getvalue()
    return (smaller, "webp") if len(smaller) < len(data) else (data, ext)
