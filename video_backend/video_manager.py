from __future__ import annotations

import threading
import time
from dataclasses import asdict
from pathlib import Path
from typing import Optional

from fastapi import UploadFile

from .custom_model_lab import (
    CustomModelLab,
    CustomModelRegisterRequest,
    DatasetCreateRequest,
)
from .video_providers import (
    LTXVideoProvider,
    ProviderCapability,
    VideoProvider,
    WanVideoProvider,
    validate_space_id,
)
from .video_queue import VideoJobQueue, VideoJobRecord
from .video_storage import VideoStorage


class VideoManager:
    def __init__(self) -> None:
        self.storage = VideoStorage()
        self.queue = VideoJobQueue(self.storage, max_workers=2)
        self.custom_lab = CustomModelLab(self.storage.metadata_dir)
        self.providers: dict[str, VideoProvider] = {
            "ltx": LTXVideoProvider(),
            "wan": WanVideoProvider(),
        }
        self._caps_lock = threading.Lock()
        self._caps_cache: dict[str, tuple[float, ProviderCapability]] = {}

    def get_providers(
        self,
        *,
        ltx_space: Optional[str] = None,
        wan_space: Optional[str] = None,
        force_refresh: bool = False,
    ) -> dict:
        overrides = {"ltx": ltx_space, "wan": wan_space}
        results = []
        for pid, provider in self.providers.items():
            override = overrides.get(pid)
            safe_override = validate_space_id(override) if override else None
            cache_key = f"{pid}:{safe_override or provider.default_space_id}"

            cap: Optional[ProviderCapability] = None
            if not force_refresh:
                with self._caps_lock:
                    cached = self._caps_cache.get(cache_key)
                    if cached and (time.time() - cached[0]) < 60.0:
                        cap = cached[1]

            if cap is None:
                cap = provider.inspect_capabilities(safe_override)
                with self._caps_lock:
                    self._caps_cache[cache_key] = (time.time(), cap)

            results.append(asdict(cap))

        return {
            "providers": results,
            "custom_model_lab_available": True,
        }

    async def start_generation(
        self,
        *,
        provider_id: str,
        mode: str,
        prompt: str,
        negative_prompt: str,
        aspect_ratio: str,
        duration_sec: int,
        resolution: str,
        space_id: Optional[str],
        image_file: Optional[UploadFile],
    ) -> VideoJobRecord:
        pid = (provider_id or "").strip().lower()
        if pid not in self.providers:
            raise ValueError(f"Unsupported video provider '{provider_id}'. Choose 'ltx' or 'wan'.")

        provider = self.providers[pid]
        clean_mode = (mode or "t2v").strip().lower()
        if clean_mode not in ("t2v", "i2v"):
            raise ValueError("Generation mode must be 't2v' or 'i2v'.")

        clean_prompt = (prompt or "").strip()
        if not clean_prompt or len(clean_prompt) > 1500:
            raise ValueError("Prompt is required (1–1500 characters).")

        safe_space_id = validate_space_id(space_id) if (space_id and space_id.strip()) else provider.default_space_id
        job_id = self.queue.create_job_id()

        upload_path: Optional[Path] = None
        if clean_mode == "i2v":
            if not image_file:
                raise ValueError("Image-to-Video mode requires a reference image file.")
            upload_path = await self.storage.save_validated_upload(image_file, job_id)
        elif image_file and image_file.filename:
            upload_path = await self.storage.save_validated_upload(image_file, job_id)

        # Honest capability pre-check for Wan I2V-only Spaces before queuing
        if pid == "wan" and clean_mode == "t2v" and ("i2v" in safe_space_id.lower() or "wan2.2-fast" in safe_space_id.lower()):
            self.storage.remove_upload(upload_path)
            raise ValueError(
                f"Selected Wan 2.2 Space ({safe_space_id}) supports Image-to-Video only. "
                "Upload a reference image, switch to LTX Video for Text-to-Video, or enter a Wan 2.2 Text-to-Video Space ID."
            )

        alternate = "wan" if pid == "ltx" else "ltx"
        job = VideoJobRecord(
            job_id=job_id,
            provider=pid,
            space_id=safe_space_id,
            mode=clean_mode,
            prompt=clean_prompt,
            negative_prompt=(negative_prompt or "").strip()[:500],
            aspect_ratio=aspect_ratio if aspect_ratio in ("16:9", "9:16", "1:1") else "16:9",
            duration_sec=max(1, min(8, int(duration_sec))),
            resolution=resolution.strip()[:16] or "512p",
            upload_path=upload_path,
        )
        return self.queue.submit_job(job, provider, alternate)

    def retry_job(self, job_id: str, switch_provider: bool = False) -> VideoJobRecord:
        old = self.queue.get_job(job_id)
        if not old:
            raise KeyError("Video job not found.")

        next_pid = (old.alternate_provider or ("wan" if old.provider == "ltx" else "ltx")) if switch_provider else old.provider
        if next_pid not in self.providers:
            raise ValueError("Alternate provider unavailable.")
        next_provider = self.providers[next_pid]

        if old.mode == "i2v" and (not old.upload_path or not old.upload_path.exists()):
            raise ValueError("Original reference image was cleaned up. Re-upload the image and submit again.")

        new_job_id = self.queue.create_job_id()
        next_space = next_provider.default_space_id if switch_provider else old.space_id
        new_job = VideoJobRecord(
            job_id=new_job_id,
            provider=next_pid,
            space_id=next_space,
            mode=old.mode,
            prompt=old.prompt,
            negative_prompt=old.negative_prompt,
            aspect_ratio=old.aspect_ratio,
            duration_sec=old.duration_sec,
            resolution=old.resolution,
            upload_path=old.upload_path,
        )
        alt = "wan" if next_pid == "ltx" else "ltx"
        return self.queue.submit_job(new_job, next_provider, alt)

    def get_status(self, job_id: str) -> Optional[dict]:
        job = self.queue.get_job(job_id)
        return job.to_public_dict() if job else None

    def cancel(self, job_id: str) -> Optional[dict]:
        job = self.queue.cancel_job(job_id)
        return job.to_public_dict() if job else None

    def list_jobs(self) -> list[dict]:
        return self.queue.list_jobs()

    def get_download_path(self, job_id: str) -> Optional[Path]:
        if not self.storage.output_exists(job_id):
            return None
        return self.storage.get_output_path(job_id)

    def get_custom_lab(self) -> dict:
        return self.custom_lab.get_overview()

    def add_custom_dataset(self, req: DatasetCreateRequest) -> dict:
        return self.custom_lab.register_dataset(req)

    def add_custom_model_spec(self, req: CustomModelRegisterRequest) -> dict:
        return self.custom_lab.register_model_spec(req)
