"""One place for image uploads, so every image in the app has the same size limit and the same checks."""
from fastapi import HTTPException, UploadFile

MAX_IMAGE_MB = 3
MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024


def sniff_image(data: bytes) -> str | None:
    """Decide the file type from its bytes, not from what the client says."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def check_image_size(data: bytes) -> None:
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail=f"Image must be {MAX_IMAGE_MB} MB or smaller")


async def read_image(file: UploadFile) -> tuple[bytes, str]:
    """Read an uploaded PNG/JPEG/WebP (at most 3 MB) and return (bytes, extension without dot)."""
    data = await file.read(MAX_IMAGE_BYTES + 1)
    check_image_size(data)
    ext = sniff_image(data)
    if ext is None:
        raise HTTPException(status_code=422, detail="The image must be a PNG, JPEG or WebP file")
    return data, ext
