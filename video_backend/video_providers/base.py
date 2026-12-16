from __future__ import annotations

import os
import re
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

import httpx
from gradio_client import Client

SPACE_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{1,80}/[a-zA-Z0-9._-]{1,100}$")


class ProviderQuotaOrQueueError(RuntimeError):
    """Raised when a free public Space queue/ZeroGPU quota or limit blocks generation."""

    def __init__(self, message: str, is_quota: bool = False, retryable: bool = True) -> None:
        super().__init__(message)
        self.is_quota = is_quota
        self.retryable = retryable


def validate_space_id(space_id: str) -> str:
    cleaned = (space_id or "").strip()
    if not SPACE_ID_RE.match(cleaned) or ".." in cleaned:
        raise ValueError(
            "Invalid Hugging Face Space ID. Expected format: owner/space-name (e.g. Lightricks/ltx-video-distilled)."
        )
    return cleaned


def get_hf_token() -> Optional[str]:
    token = os.environ.get("HF_TOKEN", "").strip()
    return token or None


def classify_hf_error(raw_msg: str, space_id: str, provider_label: str) -> ProviderQuotaOrQueueError:
    lower = (raw_msg or "").lower()
    if any(k in lower for k in ("zerogpu", "quota", "exceeded", "daily limit", "429", "too many requests")):
        return ProviderQuotaOrQueueError(
            f"{provider_label} ({space_id}) reached its free Hugging Face ZeroGPU / rate limit. "
            "Try switching to the alternate provider, waiting a moment, or adding an optional HF_TOKEN on the server.",
            is_quota=True,
            retryable=True,
        )
    if any(k in lower for k in ("paused", "sleeping", "building", "no space", "503", "502", "runtime error")):
        return ProviderQuotaOrQueueError(
            f"{provider_label} Space ({space_id}) is currently sleeping, restarting, or paused on Hugging Face. "
            "Switch providers or enter an active custom Space ID.",
            is_quota=False,
            retryable=True,
        )
    if "cancelled" in lower or "aborted" in lower:
        return ProviderQuotaOrQueueError("Generation cancelled by user.", is_quota=False, retryable=False)
    return ProviderQuotaOrQueueError(
        f"{provider_label} ({space_id}) failed: {raw_msg[:260]}",
        is_quota=False,
        retryable=True,
    )


def extract_video_artifact_path(result: Any) -> Optional[str]:
    """Recursively extracts a local video filepath or remote URL from Gradio return structures."""
    if result is None:
        return None
    if isinstance(result, str):
        s = result.strip()
        if s and (s.endswith(".mp4") or s.endswith(".webm") or "/file=" in s or os.path.isfile(s)):
            return s
        return None
    if isinstance(result, dict):
        if "video" in result:
            found = extract_video_artifact_path(result["video"])
            if found:
                return found
        if "path" in result and isinstance(result["path"], str) and result["path"].strip():
            return result["path"].strip()
        if "url" in result and isinstance(result["url"], str) and result["url"].strip():
            return result["url"].strip()
        for v in result.values():
            found = extract_video_artifact_path(v)
            if found:
                return found
    if isinstance(result, (list, tuple)):
        for item in result:
            found = extract_video_artifact_path(item)
            if found:
                return found
    return None


@dataclass
class ProviderCapability:
    id: str
    name: str
    default_space_id: str
    active_space_id: str
    available: bool
    stage: str
    status_message: str
    text_to_video: bool
    image_to_video: bool
    supported_aspect_ratios: list[str]
    supported_resolutions: list[str]
    supported_durations: list[int]
    endpoints: list[str] = field(default_factory=list)


@dataclass
class ProviderGenerationResult:
    artifact_source: str
    seed: Optional[int] = None
    space_id: str = ""
    endpoint_used: str = ""


ProgressCallback = Callable[[int, str], None]


class VideoProvider(ABC):
    id: str
    name: str
    default_space_id: str

    def probe_space_runtime(self, space_id: str) -> dict[str, Any]:
        safe_id = validate_space_id(space_id)
        token = get_hf_token()
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        url = f"https://huggingface.co/api/spaces/{safe_id}"
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(url, headers=headers)
            resp.raise_for_status()
            return resp.json()

    def create_gradio_client(self, space_id: str) -> Client:
        safe_id = validate_space_id(space_id)
        token = get_hf_token()
        return Client(safe_id, token=token, verbose=False)

    @abstractmethod
    def inspect_capabilities(self, space_id_override: Optional[str] = None) -> ProviderCapability:
        raise NotImplementedError

    @abstractmethod
    def generate(
        self,
        *,
        mode: str,
        prompt: str,
        negative_prompt: str,
        aspect_ratio: str,
        duration_sec: int,
        resolution: str,
        image_path: Optional[Path],
        space_id_override: Optional[str],
        cancel_event: threading.Event,
        on_progress: ProgressCallback,
    ) -> ProviderGenerationResult:
        raise NotImplementedError
