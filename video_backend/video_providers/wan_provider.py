from __future__ import annotations

import base64
import mimetypes
import os
import threading
import time
from pathlib import Path
from typing import Any, Optional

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


class WanVideoProvider(VideoProvider):
    id = "wan"
    name = "Wan 2.2 (Alibaba Wan-AI)"
    default_space_id = os.environ.get("WAN_HF_SPACE", "").strip() or "Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom"

    def _inspect_endpoint_caps(self, api_info: dict[str, Any]) -> tuple[bool, bool, str, list[str]]:
        named = api_info.get("named_endpoints") or {}
        endpoints = list(named.keys())
        target_ep = None
        for candidate in ("/generate_video", "/text_to_video", "/image_to_video", "/predict", "/generate"):
            if candidate in named:
                target_ep = candidate
                break
        if not target_ep and endpoints:
            target_ep = endpoints[0]

        if not target_ep:
            return False, False, "", []

        params = named[target_ep].get("parameters") or []
        param_names = {p.get("parameter_name", "") for p in params}
        has_image_input = any(
            name in param_names for name in ("input_image", "image_b64", "image", "first_frame", "input_image_filepath")
        )
        # Check if space has explicit text-to-video endpoint or image param is optional with default
        has_t2v = "/text_to_video" in named or not has_image_input
        for p in params:
            if p.get("parameter_name") in ("input_image", "image_b64", "image") and p.get("parameter_has_default"):
                # Many Wan 2.2 I2V Spaces mark default=None in schema but raise if None at runtime
                if "i2v" in target_ep.lower():
                    has_t2v = False
        return has_t2v, has_image_input, target_ep, endpoints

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
                    status_message=f"Hugging Face Space is {stage}. Switch to LTX Video or try prashant-AI-ML/Wan-2.2-pro-Superb.",
                    text_to_video=False,
                    image_to_video=True,
                    supported_aspect_ratios=["16:9", "9:16", "1:1"],
                    supported_resolutions=["480p", "720p"],
                    supported_durations=[3, 4, 5],
                )

            client = self.create_gradio_client(space_id)
            api_info = client.view_api(return_format="dict", print_info=False)
            has_t2v, has_i2v, _, named = self._inspect_endpoint_caps(api_info)
            # If the Space ID itself indicates I2V-only, advertise honestly
            if "i2v" in space_id.lower() or "wan2.2-fast" in space_id.lower():
                has_t2v = False
                has_i2v = True

            return ProviderCapability(
                id=self.id,
                name=self.name,
                default_space_id=self.default_space_id,
                active_space_id=space_id,
                available=True,
                stage=stage,
                status_message=(
                    f"Online via {space_id} ({stage})"
                    + (" · Image-to-Video ready" if has_i2v and not has_t2v else "")
                ),
                text_to_video=has_t2v,
                image_to_video=has_i2v,
                supported_aspect_ratios=["16:9", "9:16", "1:1"],
                supported_resolutions=["480p", "720p"],
                supported_durations=[3, 4, 5],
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
                text_to_video=False,
                image_to_video=True,
                supported_aspect_ratios=["16:9", "9:16", "1:1"],
                supported_resolutions=["480p", "720p"],
                supported_durations=[3, 4, 5],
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
        on_progress(10, f"Connecting to Wan 2.2 Space ({space_id})...")

        try:
            client = self.create_gradio_client(space_id)
            api_info = client.view_api(return_format="dict", print_info=False)
        except Exception as err:
            raise classify_hf_error(str(err), space_id, self.name) from err

        if cancel_event.is_set():
            raise ProviderQuotaOrQueueError("Cancelled by user.", retryable=False)

        has_t2v, has_i2v, target_ep, _ = self._inspect_endpoint_caps(api_info)
        if "i2v" in space_id.lower() or "wan2.2-fast" in space_id.lower():
            has_t2v = False
            has_i2v = True

        if mode == "t2v" and not has_t2v:
            raise ValueError(
                f"Active Wan 2.2 Space ({space_id}) supports Image-to-Video only. "
                "Upload a reference image, switch to LTX Video for Text-to-Video, or provide a Wan 2.2 T2V Space ID."
            )
        if mode == "i2v" and not image_path:
            raise ValueError("Wan 2.2 Image-to-Video requires a reference image upload.")

        named_endpoints = api_info.get("named_endpoints") or {}
        if mode == "t2v" and "/text_to_video" in named_endpoints:
            target_ep = "/text_to_video"
        if not target_ep or target_ep not in named_endpoints:
            raise ProviderQuotaOrQueueError(
                f"Wan 2.2 Space ({space_id}) has no active generation endpoint.",
                retryable=True,
            )

        ep_params = named_endpoints[target_ep].get("parameters") or []
        param_map = {p.get("parameter_name"): p for p in ep_params}
        neg = negative_prompt.strip() or "blurry, low quality, chaotic, deformed, watermark, bad anatomy, static frame"
        clamped_duration = float(max(2.0, min(6.0, duration_sec)))

        kwargs: dict[str, Any] = {}
        # Pre-fill defaults from inspected schema so required fields never miss
        for p in ep_params:
            pname = p.get("parameter_name")
            if pname and p.get("parameter_has_default"):
                kwargs[pname] = p.get("parameter_default")

        if "prompt" in param_map:
            kwargs["prompt"] = prompt
        if "negative_prompt" in param_map:
            kwargs["negative_prompt"] = neg
        if "duration_seconds" in param_map:
            kwargs["duration_seconds"] = clamped_duration
        if "duration" in param_map:
            kwargs["duration"] = clamped_duration
        if "steps" in param_map and kwargs.get("steps") is None:
            kwargs["steps"] = 4
        if "guidance_scale" in param_map and kwargs.get("guidance_scale") is None:
            kwargs["guidance_scale"] = 1.0
        if "guidance_scale_2" in param_map and kwargs.get("guidance_scale_2") is None:
            kwargs["guidance_scale_2"] = 1.0
        if "seed" in param_map:
            kwargs["seed"] = 42
        if "randomize_seed" in param_map:
            kwargs["randomize_seed"] = True
        if "quality" in param_map:
            kwargs["quality"] = 6 if resolution == "720p" else 5
        if "scheduler" in param_map and kwargs.get("scheduler") is None:
            kwargs["scheduler"] = "UniPCMultistep"
        if "flow_shift" in param_map and kwargs.get("flow_shift") is None:
            kwargs["flow_shift"] = 3.0
        if "frame_multiplier" in param_map and kwargs.get("frame_multiplier") is None:
            kwargs["frame_multiplier"] = "16"
        if "safe_mode" in param_map and kwargs.get("safe_mode") is None:
            kwargs["safe_mode"] = False
        if "video_component" in param_map and kwargs.get("video_component") is None:
            kwargs["video_component"] = True

        if image_path:
            if "input_image" in param_map:
                kwargs["input_image"] = handle_file(str(image_path))
                if "last_image" in param_map:
                    kwargs["last_image"] = None
            elif "image" in param_map:
                kwargs["image"] = handle_file(str(image_path))
            elif "image_b64" in param_map:
                mime, _ = mimetypes.guess_type(str(image_path))
                b64 = base64.b64encode(image_path.read_bytes()).decode("ascii")
                kwargs["image_b64"] = f"data:{mime or 'image/png'};base64,{b64}"

        on_progress(22, f"Submitting Wan 2.2 job to {space_id} ({clamped_duration:.1f}s)...")
        try:
            job = client.submit(**kwargs, api_name=target_ep)
        except Exception as err:
            raise classify_hf_error(str(err), space_id, self.name) from err

        started = time.monotonic()
        timeout_sec = 260.0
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
                    f"Wan 2.2 Space ({space_id}) timed out after {int(timeout_sec)}s.",
                    retryable=True,
                )

            try:
                st = job.status()
                code_str = str(getattr(st.code, "value", st.code))
                if st.rank is not None and st.queue_size:
                    on_progress(
                        28,
                        f"Waiting in Wan 2.2 Space queue (position {st.rank + 1}/{st.queue_size})...",
                    )
                elif "PROCESSING" in code_str.upper() or "PROGRESS" in code_str.upper():
                    elapsed = int(time.monotonic() - started)
                    pct = min(88, 35 + elapsed * 2)
                    on_progress(pct, f"Wan 2.2 synthesizing video frames on ZeroGPU ({elapsed}s elapsed)...")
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
                f"Wan 2.2 Space ({space_id}) finished without returning a valid video file.",
                retryable=True,
            )

        on_progress(92, "Downloading & verifying generated MP4 output...")
        return ProviderGenerationResult(
            artifact_source=artifact_path,
            space_id=space_id,
            endpoint_used=target_ep,
        )
