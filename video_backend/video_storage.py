from __future__ import annotations

import os
import re
import shutil
import time
import uuid
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

import httpx
from fastapi import UploadFile

SAFE_JOB_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")
ALLOWED_UPLOAD_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_HF_HOST_SUFFIXES = (".hf.space", "huggingface.co", ".huggingface.co")

DEFAULT_BASE_DIR = Path(
    os.environ.get("VIDEO_STORAGE_DIR")
    or Path(__file__).resolve().parent.parent / "video_storage_data"
).resolve()


class StorageValidationError(ValueError):
    """Raised when an upload or file path fails security validation."""


def sanitize_job_id(job_id: str) -> str:
    cleaned = (job_id or "").strip()
    if not SAFE_JOB_ID_RE.match(cleaned):
        raise StorageValidationError("Invalid video job identifier.")
    return cleaned


def _safe_child(base_dir: Path, filename: str) -> Path:
    resolved = (base_dir / filename).resolve()
    if not resolved.is_relative_to(base_dir):
        raise StorageValidationError("Blocked unsafe storage path traversal.")
    return resolved


def _detect_image_extension(header: bytes) -> Optional[str]:
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    return None


def _is_valid_video_bytes(head: bytes) -> bool:
    if len(head) < 12:
        return False
    # ISO Base Media File Format (MP4/MOV): box size + 'ftyp'
    if head[4:8] == b"ftyp":
        return True
    # WebM / Matroska EBML header (fallback if a Space outputs webm)
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return True
    return False


class VideoStorage:
    def __init__(self, base_dir: Path = DEFAULT_BASE_DIR) -> None:
        self.base_dir = base_dir.resolve()
        self.uploads_dir = (self.base_dir / "uploads").resolve()
        self.outputs_dir = (self.base_dir / "outputs").resolve()
        self.metadata_dir = (self.base_dir / "metadata").resolve()
        self.uploads_dir.mkdir(parents=True, exist_ok=True)
        self.outputs_dir.mkdir(parents=True, exist_ok=True)
        self.metadata_dir.mkdir(parents=True, exist_ok=True)

    async def save_validated_upload(self, file: UploadFile, job_id: str) -> Path:
        safe_id = sanitize_job_id(job_id)
        raw_name = file.filename or "reference.png"
        ext = Path(raw_name).suffix.lower()
        if ext not in ALLOWED_UPLOAD_EXTENSIONS:
            raise StorageValidationError(
                "Unsupported reference image type. Upload PNG, JPG, or WEBP."
            )

        data = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) == 0:
            raise StorageValidationError("Uploaded image file is empty.")
        if len(data) > MAX_UPLOAD_BYTES:
            raise StorageValidationError("Uploaded image exceeds the 10 MB size limit.")

        detected_ext = _detect_image_extension(data[:16])
        if not detected_ext:
            raise StorageValidationError(
                "Uploaded file signature is not a valid PNG, JPEG, or WebP image."
            )

        dest = _safe_child(self.uploads_dir, f"{safe_id}_{uuid.uuid4().hex[:8]}{detected_ext}")
        dest.write_bytes(data)
        return dest

    def get_output_path(self, job_id: str) -> Path:
        safe_id = sanitize_job_id(job_id)
        return _safe_child(self.outputs_dir, f"{safe_id}.mp4")

    def output_exists(self, job_id: str) -> bool:
        try:
            path = self.get_output_path(job_id)
            return path.is_file() and path.stat().st_size > 1024
        except StorageValidationError:
            return False

    def save_generated_video_from_source(
        self,
        source: str,
        job_id: str,
        hf_token: Optional[str] = None,
    ) -> tuple[Path, int]:
        dest = self.get_output_path(job_id)
        tmp_dest = _safe_child(self.outputs_dir, f"{sanitize_job_id(job_id)}.tmp.mp4")

        parsed = urlparse(source)
        if parsed.scheme in ("http", "https"):
            if parsed.scheme != "https" or not parsed.hostname:
                raise StorageValidationError("Remote video artifact must use HTTPS.")
            host = parsed.hostname.lower()
            if not any(host == suffix.lstrip(".") or host.endswith(suffix) for suffix in ALLOWED_HF_HOST_SUFFIXES):
                raise StorageValidationError(f"Blocked untrusted remote video host: {host}")

            headers = {"Authorization": f"Bearer {hf_token}"} if hf_token else {}
            with httpx.Client(timeout=90.0, follow_redirects=True) as client:
                with client.stream("GET", source, headers=headers) as resp:
                    resp.raise_for_status()
                    with tmp_dest.open("wb") as out_f:
                        for chunk in resp.iter_bytes(chunk_size=65536):
                            out_f.write(chunk)
        else:
            src_path = Path(source).resolve()
            if not src_path.is_file():
                raise StorageValidationError("Provider did not produce a local video file.")
            shutil.copy2(src_path, tmp_dest)

        size = tmp_dest.stat().st_size if tmp_dest.exists() else 0
        if size < 1024:
            tmp_dest.unlink(missing_ok=True)
            raise StorageValidationError("Provider returned an empty or invalid MP4 output.")

        with tmp_dest.open("rb") as f:
            head = f.read(32)
        if not _is_valid_video_bytes(head):
            tmp_dest.unlink(missing_ok=True)
            raise StorageValidationError("Downloaded file is not a valid MP4/WebM video stream.")

        tmp_dest.replace(dest)
        return dest, size

    def remove_upload(self, upload_path: Optional[Path]) -> None:
        if not upload_path:
            return
        try:
            resolved = upload_path.resolve()
            if resolved.is_relative_to(self.uploads_dir) and resolved.is_file():
                resolved.unlink(missing_ok=True)
        except OSError:
            pass

    def cleanup_old_temp_files(self, max_age_seconds: int = 3600) -> int:
        now = time.time()
        removed = 0
        for folder in (self.uploads_dir,):
            for entry in folder.iterdir():
                try:
                    if entry.is_file() and (now - entry.stat().st_mtime) > max_age_seconds:
                        entry.unlink(missing_ok=True)
                        removed += 1
                except OSError:
                    continue
        return removed
