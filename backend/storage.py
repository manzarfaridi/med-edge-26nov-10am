import logging
import mimetypes
import os
from pathlib import Path
import shutil
import uuid

from fastapi import HTTPException, UploadFile
from database import db
from models import now_iso

LOCAL_STORAGE_DIR = Path(__file__).resolve().parent / "local_uploads"
MAX_BYTES = 5 * 1024 * 1024

ALLOWED = {
    "pdf": ("application/pdf", b"%PDF"),
    "png": ("image/png", b"\x89PNG"),
    "jpg": ("image/jpeg", b"\xff\xd8\xff"),
    "jpeg": ("image/jpeg", b"\xff\xd8\xff"),
}
logger = logging.getLogger(__name__)


async def read_kyc_upload(file: UploadFile, label: str) -> tuple[bytes, str, str]:
    """Validate type (by extension AND file signature) and size. Returns (data, ext, content_type)."""
    name = (file.filename or "").lower()
    ext = name.rsplit(".", 1)[-1] if "." in name else ""
    if ext not in ALLOWED:
        raise HTTPException(status_code=400, detail=f"{label}: only PDF, JPG or PNG files are allowed")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail=f"{label}: file is empty")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail=f"{label}: file is larger than 5 MB")
    content_type, signature = ALLOWED[ext]
    if not data.startswith(signature):
        raise HTTPException(status_code=400, detail=f"{label}: file content does not match a PDF/JPG/PNG")
    return data, ext, content_type


async def save_kyc_file(owner_id: str, doc_type: str, original_name: str, data: bytes, ext: str, content_type: str) -> str:
    """Save locally under local_uploads/kyc_docs/ and return the private download URL."""
    rel_path = f"kyc_docs/{owner_id}/{doc_type}-{uuid.uuid4()}.{ext}"
    full_path = LOCAL_STORAGE_DIR / rel_path
    try:
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(data)
    except Exception as exc:
        logger.error("Local KYC save failed: %s", exc)
        raise HTTPException(status_code=500, detail="Document upload failed, please try again")

    res = await db.files.insert_one({
        "owner_id": owner_id,
        "doc_type": doc_type,
        "storage_path": rel_path,
        "original_filename": original_name[:200],
        "content_type": content_type,
        "size": len(data),
        "is_deleted": False,
        "created_at": now_iso(),
    })
    return f"/api/files/{res.inserted_id}"


async def load_file(path: str) -> tuple[bytes, str]:
    full_path = LOCAL_STORAGE_DIR / path
    if not full_path.is_file():
        logger.error("KYC file not found locally: %s", full_path)
        raise HTTPException(status_code=404, detail="Could not load the document")
    content_type, _ = mimetypes.guess_type(str(full_path))
    return full_path.read_bytes(), content_type or "application/octet-stream"


async def delete_owner_kyc_files(owner_id: str) -> int:
    """Permanently delete all uploaded KYC files on disk and metadata in db.files for a user."""
    deleted_count = 0
    cursor = db.files.find({"owner_id": owner_id})
    async for doc in cursor:
        rel_path = doc.get("storage_path")
        if rel_path:
            full_path = LOCAL_STORAGE_DIR / rel_path
            try:
                if full_path.is_file():
                    full_path.unlink()
                    deleted_count += 1
            except Exception as exc:
                logger.warning("Failed deleting file %s: %s", full_path, exc)
    owner_dir = LOCAL_STORAGE_DIR / "kyc_docs" / owner_id
    if owner_dir.exists() and owner_dir.is_dir():
        shutil.rmtree(owner_dir, ignore_errors=True)
    await db.files.delete_many({"owner_id": owner_id})
    return deleted_count


def init_storage(force: bool = False) -> str:
    LOCAL_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    return "local"
