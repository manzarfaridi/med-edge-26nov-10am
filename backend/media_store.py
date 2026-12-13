# Safe handling of files companies upload (product images, brochures, IFU PDFs).
# Everything here is pure or touches only the disk, so it is unit-tested without a server.
#
# Rules: only JPEG / PNG / WEBP images and PDFs, detected from the file's real first bytes (never from its
# name or the browser's claim). Images are decoded and re-saved (this strips hidden data and proves they are
# real images) and shrunk to MAX_SIDE. File names on disk are random; the uploaded name is only a label.
import io
import os
import re
from pathlib import Path
from typing import Optional

MEDIA_DIR = Path(os.environ.get("MEDIA_DIR") or (Path(__file__).resolve().parent / "local_uploads" / "media"))

IMAGE_MAX_BYTES = 5 * 1024 * 1024
PDF_MAX_BYTES = 15 * 1024 * 1024
MAX_SIDE = 2000
MAX_PIXELS = 50_000_000          # refuse "decompression bomb" images
MEDIA_MAX_FILES = 300            # per company
MEDIA_MAX_TOTAL_BYTES = 1024 ** 3  # per company

MEDIA_ID_RE = re.compile(r"^[0-9a-f]{32}$")
COMPANY_ID_RE = re.compile(r"^[0-9a-f]{24}$")
ALLOWED_EXTS = {"jpg", "png", "webp", "pdf"}
_PDF_RISKY = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/RichMedia")


def detect_kind(head: bytes) -> Optional[tuple[str, str, str]]:
    """(kind, extension, content type) from the first bytes of a file, or None if it is not allowed."""
    if head[:3] == b"\xff\xd8\xff":
        return "image", "jpg", "image/jpeg"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "image", "png", "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image", "webp", "image/webp"
    if head[:5] == b"%PDF-":
        return "pdf", "pdf", "application/pdf"
    return None


def clean_filename(name: Optional[str]) -> str:
    """A harmless display label: no path, no control or odd characters, at most 100 characters."""
    base = re.split(r"[\\/]", name or "")[-1]
    base = re.sub(r"[^A-Za-z0-9._ -]+", "", base).strip(" .")
    base = re.sub(r"\s+", " ", base)[:100].strip(" .")
    return base or "file"


def pdf_is_risky(data: bytes) -> bool:
    """A basic screen for PDFs that ask to run scripts or open other programs. Not a full scan."""
    return any(token in data for token in _PDF_RISKY)


def is_safe_media_url(value: str) -> bool:
    """A link a company may put on a product: empty, a web link, or a file uploaded through the portal."""
    v = (value or "").strip()
    if not v:
        return True
    if re.match(r"^https?://[^\s<>\"']+$", v, re.I):
        return True
    return re.match(r"^/api/media/[0-9a-f]{32}$", v) is not None


def media_path(company_id: str, media_id: str, ext: str) -> Path:
    """Where a file lives on disk. Built only from validated pieces, so it can never leave MEDIA_DIR."""
    if not (COMPANY_ID_RE.match(company_id or "") and MEDIA_ID_RE.match(media_id or "") and ext in ALLOWED_EXTS):
        raise ValueError("invalid media reference")
    return MEDIA_DIR / company_id / f"{media_id}.{ext}"


def process_image(data: bytes, ext: str) -> tuple[bytes, int, int]:
    """Decode, drop hidden metadata, shrink to MAX_SIDE and re-save. Raises ValueError if it is not a real image."""
    from PIL import Image, ImageOps, UnidentifiedImageError  # imported here so the rest works without Pillow

    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        Image.open(io.BytesIO(data)).verify()
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError, ValueError):
        raise ValueError("This file is not a valid image")
    img = ImageOps.exif_transpose(img)
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    if ext == "jpg":
        img.convert("RGB").save(out, "JPEG", quality=85, optimize=True)
    elif ext == "png":
        img.save(out, "PNG", optimize=True)
    else:
        img.save(out, "WEBP", quality=85)
    return out.getvalue(), img.width, img.height


def write_file(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def remove_file(path: Path) -> None:
    try:
        path.unlink()
    except FileNotFoundError:
        pass
