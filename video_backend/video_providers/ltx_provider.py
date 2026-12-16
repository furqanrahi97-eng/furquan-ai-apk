from __future__ import annotations

import os
import threading
import time
from pathlib import Path
from typing import Optional

from gradio_client import handle_file

from .base import (
    ProgressCallback,
    ProviderCapability,
    ProviderGenerationResult,
    ProviderQuotaOrQueueError,
    VideoProvider,
    classify_hf_error,
    extract_video_artifact_path,
    validate_space_id,
)


def _aspect_to_ltx_dims(aspect_ratio: str, resolution: str) -> tuple[int, int]:
    """Maps UI aspect ratio & resolution preset to LTX-compatible multiples of 32."""
    high = resolution == "768p"
    if aspect_ratio == "9:16":
        return (544, 960) if high else (512, 704)
    if aspect_ratio == "1:1":
        return (640, 640) if high else (512, 512)
    # Default 16:9
    return (960, 544) if high else (704, 512)


class LTXVideoProvider(VideoProvider):
    id = "ltx"
    name = "LTX Video (Lightricks)"
    default_space_id = os.environ.get("LTX_HF_SPACE", "").strip() or "Lightricks/ltx-video-distilled"

    def inspect_capabilities(self, space_id_override: Optional[str] = None) -> ProviderCapability:
        space_id = validate_space_id(space_id_override or self.default_space_id)
        try:
            runtime_info = self.probe_space_runtime(space_id)
            stage = str((runtime_info.get("runtime") or {}).get("stage") or "UNKNOWN")
            if stage not in ("RUNNING", "RUNNING_APP_STARTING"):
                return ProviderCapability(
                    id=self.id,
                    name=self.name,
                    default_space_id=self.default_space_id,
                    active_space_id=space_id,
                    available=False,
                    stage=stage,
                    status_message=f"Hugging Face Space is {stage}. Switch to Wan 2.2 or enter another LTX Space ID.",
                    text_to_video=True,
                    image_to_video=True,
                    supported_aspect_ratios=["16:9", "9:16", "1:1"],
                    supported_resolutions=["512p", "768p"],
                    supported_durations=[2, 3, 4, 5],
                )

            client = self.create_gradio_client(space_id)
            api_info = client.view_api(return_format="dict", print_info=False)
            named = list((api_info.get("named_endpoints") or {}).keys())
            has_t2v = "/text_to_video" in named or "/generate" in named or len(named) > 0
            has_i2v = "/image_to_video" in named

            return ProviderCapability(
                id=self.id,
                name=self.name,
                default_space_id=self.default_space_id,
                active_space_id=space_id,
                available=True,
                stage=stage,
                status_message=f"Online via {space_id} ({stage})",
                text_to_video=has_t2v,
                image_to_video=has_i2v,
                supported_aspect_ratios=["16:9", "9:16", "1:1"],
                supported_resolutions=["512p", "768p"],
                supported_durations=[2, 3, 4, 5],
                endpoints=named,
            )
        except Exception as err:
            classified = classify_hf_error(str(err), space_id, self.name)
            return ProviderCapability(
                id=self.id,
                name=self.name,
                default_space_id=self.default_space_id,
                active_space_id=space_id,
                available=False,
                stage="UNAVAILABLE",
                status_message=str(classified),
                text_to_video=True,
                image_to_video=True,
                supported_aspect_ratios=["16:9", "9:16", "1:1"],
                supported_resolutions=["512p", "768p"],
                supported_durations=[2, 3, 4, 5],
            )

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
        space_id = validate_space_id(space_id_override or self.default_space_id)
        if mode == "i2v" and not image_path:
            raise ValueError("Image-to-Video mode requires an uploaded reference image.")

        on_progress(10, f"Connecting to LTX Video Space ({space_id})...")
        try:
            client = self.create_gradio_client(space_id)
            api_info = client.view_api(return_format="dict", print_info=False)
            named_endpoints = api_info.get("named_endpoints") or {}
        except Exception as err:
            raise classify_hf_error(str(err), space_id, self.name) from err

        if cancel_event.is_set():
            raise ProviderQuotaOrQueueError("Cancelled by user.", retryable=False)

        width, height = _aspect_to_ltx_dims(aspect_ratio, resolution)
        clamped_duration = float(max(1.0, min(8.0, duration_sec)))
        neg = negative_prompt.strip() or "low quality, worst quality, deformed, watermark, blurry, jittery"

        endpoint = "/image_to_video" if mode == "i2v" else "/text_to_video"
        if endpoint not in named_endpoints:
            # Inspect fallback endpoints on custom LTX Spaces
            candidates = [k for k in named_endpoints.keys() if "video" in k or "generate" in k or "predict" in k]
            if not candidates:
                raise ProviderQuotaOrQueueError(
                    f"LTX Space ({space_id}) does not expose a compatible generation endpoint.",
                    retryable=True,
                )
            endpoint = candidates[0]

        ep_params = {
            p.get("parameter_name"): p for p in (named_endpoints[endpoint].get("parameters") or [])
        }

        kwargs: dict = {}
        if "prompt" in ep_params:
            kwargs["prompt"] = prompt
        if "negative_prompt" in ep_params:
            kwargs["negative_prompt"] = neg
        if "input_image_filepath" in ep_params:
            kwargs["input_image_filepath"] = handle_file(str(image_path)) if (mode == "i2v" and image_path) else None
        if "input_video_filepath" in ep_params:
            kwargs["input_video_filepath"] = None
        if "height_ui" in ep_params:
            kwargs["height_ui"] = height
        if "width_ui" in ep_params:
            kwargs["width_ui"] = width
        if "mode" in ep_params:
            kwargs["mode"] = "image-to-video" if mode == "i2v" else "text-to-video"
        if "duration_ui" in ep_params:
            kwargs["duration_ui"] = clamped_duration
        if "ui_frames_to_use" in ep_params:
            kwargs["ui_frames_to_use"] = 9
        if "seed_ui" in ep_params:
            kwargs["seed_ui"] = 42
        if "randomize_seed" in ep_params:
            kwargs["randomize_seed"] = True
        if "ui_guidance_scale" in ep_params:
            kwargs["ui_guidance_scale"] = 1.0
        if "improve_texture_flag" in ep_params:
            kwargs["improve_texture_flag"] = True

        on_progress(20, f"Submitting {mode.upper()} job to {space_id} ({width}x{height}, {clamped_duration:.1f}s)...")
        try:
            job = client.submit(**kwargs, api_name=endpoint)
        except Exception as err:
            raise classify_hf_error(str(err), space_id, self.name) from err

        started = time.monotonic()
        timeout_sec = 240.0
        while not job.done():
            if cancel_event.is_set():
                try:
                    job.cancel()
                except Exception:
                    pass
                raise ProviderQuotaOrQueueError("Generation cancelled by user.", retryable=False)

            if time.monotonic() - started > timeout_sec:
                try:
                    job.cancel()
                except Exception:
                    pass
                raise ProviderQuotaOrQueueError(
                    f"LTX Video Space ({space_id}) timed out after {int(timeout_sec)}s in queue.",
                    retryable=True,
                )

            try:
                st = job.status()
                code_str = str(getattr(st.code, "value", st.code))
                if st.rank is not None and st.queue_size:
                    on_progress(
                        28,
                        f"Waiting in Hugging Face Space queue (position {st.rank + 1}/{st.queue_size})...",
                    )
                elif "PROCESSING" in code_str.upper() or "PROGRESS" in code_str.upper():
                    elapsed = int(time.monotonic() - started)
                    pct = min(88, 35 + elapsed * 2)
                    on_progress(pct, f"LTX Video generating frames on ZeroGPU ({elapsed}s elapsed)...")
            except Exception:
                pass

            time.sleep(1.5)

        try:
            raw_result = job.result()
        except Exception as err:
            raise classify_hf_error(str(err), space_id, self.name) from err

        artifact_path = extract_video_artifact_path(raw_result)
        if not artifact_path:
            raise ProviderQuotaOrQueueError(
                f"LTX Video Space ({space_id}) completed without returning an MP4 video file.",
                retryable=True,
            )

        seed_val: Optional[int] = None
        if isinstance(raw_result, (list, tuple)) and len(raw_result) > 1 and isinstance(raw_result[1], int):
            seed_val = raw_result[1]

        on_progress(92, "Downloading & verifying generated MP4 output...")
        return ProviderGenerationResult(
            artifact_source=artifact_path,
            seed=seed_val,
            space_id=space_id,
            endpoint_used=endpoint,
        )
