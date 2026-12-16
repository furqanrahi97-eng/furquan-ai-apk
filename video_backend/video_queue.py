from __future__ import annotations

import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from .video_providers.base import ProviderQuotaOrQueueError, VideoProvider, get_hf_token
from .video_storage import VideoStorage


@dataclass
class VideoJobRecord:
    job_id: str
    provider: str
    space_id: str
    mode: str
    prompt: str
    negative_prompt: str
    aspect_ratio: str
    duration_sec: int
    resolution: str
    status: str = "queued"  # queued | running | completed | failed | cancelled
    progress_pct: int = 5
    status_detail: str = "Queued for processing..."
    error_message: str = ""
    alternate_provider: Optional[str] = None
    file_size_bytes: int = 0
    seed: Optional[int] = None
    endpoint_used: str = ""
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    upload_path: Optional[Path] = None
    cancel_event: threading.Event = field(default_factory=threading.Event, repr=False)

    def to_public_dict(self) -> dict:
        return {
            "job_id": self.job_id,
            "provider": self.provider,
            "space_id": self.space_id,
            "mode": self.mode,
            "prompt": self.prompt,
            "negative_prompt": self.negative_prompt,
            "aspect_ratio": self.aspect_ratio,
            "duration_sec": self.duration_sec,
            "resolution": self.resolution,
            "status": self.status,
            "progress_pct": self.progress_pct,
            "status_detail": self.status_detail,
            "error_message": self.error_message,
            "alternate_provider": self.alternate_provider,
            "file_size_bytes": self.file_size_bytes,
            "has_video": self.status == "completed",
            "download_url": f"/api/video/download/{self.job_id}" if self.status == "completed" else None,
            "seed": self.seed,
            "endpoint_used": self.endpoint_used,
            "created_at": int(self.created_at * 1000),
            "updated_at": int(self.updated_at * 1000),
        }


class VideoJobQueue:
    def __init__(self, storage: VideoStorage, max_workers: int = 2) -> None:
        self.storage = storage
        self.executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="furquan-video")
        self._lock = threading.Lock()
        self._jobs: dict[str, VideoJobRecord] = {}

    def create_job_id(self) -> str:
        return f"vid_{uuid.uuid4().hex[:12]}"

    def get_job(self, job_id: str) -> Optional[VideoJobRecord]:
        with self._lock:
            return self._jobs.get(job_id)

    def list_jobs(self, limit: int = 25) -> list[dict]:
        with self._lock:
            ordered = sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)
            return [j.to_public_dict() for j in ordered[:limit]]

    def submit_job(
        self,
        job: VideoJobRecord,
        provider: VideoProvider,
        alternate_provider_id: Optional[str],
    ) -> VideoJobRecord:
        job.alternate_provider = alternate_provider_id
        with self._lock:
            self._jobs[job.job_id] = job
            # Keep bounded memory history
            if len(self._jobs) > 100:
                oldest = sorted(self._jobs.values(), key=lambda j: j.created_at)[:-100]
                for item in oldest:
                    self._jobs.pop(item.job_id, None)

        self.executor.submit(self._run_job, job, provider)
        return job

    def cancel_job(self, job_id: str) -> Optional[VideoJobRecord]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if job.status in ("completed", "failed", "cancelled"):
                return job
            job.cancel_event.set()
            job.status = "cancelled"
            job.status_detail = "Cancellation requested..."
            job.updated_at = time.time()
            return job

    def _update_progress(self, job: VideoJobRecord) -> Callable[[int, str], None]:
        def callback(pct: int, detail: str) -> None:
            with self._lock:
                if job.cancel_event.is_set():
                    return
                job.status = "running"
                job.progress_pct = max(5, min(98, pct))
                job.status_detail = detail
                job.updated_at = time.time()

        return callback

    def _run_job(self, job: VideoJobRecord, provider: VideoProvider) -> None:
        try:
            self.storage.cleanup_old_temp_files()
            with self._lock:
                if job.cancel_event.is_set():
                    job.status = "cancelled"
                    job.status_detail = "Cancelled before starting."
                    job.updated_at = time.time()
                    return
                job.status = "running"
                job.progress_pct = 8
                job.status_detail = f"Initializing {provider.name}..."
                job.updated_at = time.time()

            result = provider.generate(
                mode=job.mode,
                prompt=job.prompt,
                negative_prompt=job.negative_prompt,
                aspect_ratio=job.aspect_ratio,
                duration_sec=job.duration_sec,
                resolution=job.resolution,
                image_path=job.upload_path,
                space_id_override=job.space_id,
                cancel_event=job.cancel_event,
                on_progress=self._update_progress(job),
            )

            if job.cancel_event.is_set():
                with self._lock:
                    job.status = "cancelled"
                    job.status_detail = "Cancelled by user."
                    job.updated_at = time.time()
                return

            _, size_bytes = self.storage.save_generated_video_from_source(
                result.artifact_source,
                job.job_id,
                hf_token=get_hf_token(),
            )

            with self._lock:
                job.status = "completed"
                job.progress_pct = 100
                job.status_detail = "Real MP4 video ready for playback & download."
                job.file_size_bytes = size_bytes
                job.seed = result.seed
                job.endpoint_used = result.endpoint_used
                job.updated_at = time.time()

        except ProviderQuotaOrQueueError as err:
            with self._lock:
                if job.cancel_event.is_set():
                    job.status = "cancelled"
                    job.status_detail = "Generation cancelled by user."
                else:
                    job.status = "failed"
                    job.status_detail = "Provider queue/quota limit or Space error."
                    job.error_message = str(err)
                job.updated_at = time.time()
        except Exception as err:
            with self._lock:
                job.status = "failed"
                job.status_detail = "Video generation failed."
                job.error_message = str(err)[:350]
                job.updated_at = time.time()
        finally:
            # Remove uploaded reference image after execution unless needed for immediate inspection
            if job.status in ("completed", "cancelled"):
                self.storage.remove_upload(job.upload_path)
                job.upload_path = None
