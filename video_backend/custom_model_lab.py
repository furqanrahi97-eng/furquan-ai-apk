from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from pydantic import BaseModel, Field


class DatasetCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str = Field(default="", max_length=400)
    clip_count: int = Field(default=0, ge=0, le=50000)
    target_resolution: str = Field(default="704x512", max_length=24)
    target_fps: int = Field(default=24, ge=8, le=60)
    crop_mode: str = Field(default="center-crop", max_length=32)


class CustomModelRegisterRequest(BaseModel):
    model_name: str = Field(default="FURQUAN-Video-v1-LoRA", min_length=2, max_length=80)
    base_architecture: str = Field(default="LTX-Video-DiT", max_length=48)
    dataset_id: str = Field(min_length=2, max_length=64)
    lora_rank: int = Field(default=16, ge=4, le=128)
    lora_alpha: int = Field(default=16, ge=4, le=128)
    learning_rate: float = Field(default=1e-4, gt=0.0, lt=0.1)
    train_steps: int = Field(default=1500, ge=100, le=50000)
    version_tag: str = Field(default="v0.1.0-prep", max_length=32)


class CustomModelLab:
    """
    Preparation & registry module for the future FURQUAN Video Model.
    Never claims a model has already been trained; tracks dataset specs,
    preprocessing settings, LoRA configs, and version metadata honestly.
    """

    def __init__(self, metadata_dir: Path) -> None:
        self.state_file = (metadata_dir / "furquan_custom_lab.json").resolve()
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        if not self.state_file.exists():
            self._write_state({"datasets": [], "models": []})

    def _read_state(self) -> dict[str, Any]:
        try:
            data = json.loads(self.state_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {
                    "datasets": list(data.get("datasets") or []),
                    "models": list(data.get("models") or []),
                }
        except Exception:
            pass
        return {"datasets": [], "models": []}

    def _write_state(self, data: dict[str, Any]) -> None:
        self.state_file.write_text(json.dumps(data, indent=2), encoding="utf-8")

    def get_overview(self) -> dict[str, Any]:
        state = self._read_state()
        return {
            "module_status": "preparation_only",
            "trained_models_count": 0,
            "notice": (
                "Custom FURQUAN Video Model module is prepared for dataset curation, "
                "preprocessing rules, LoRA hyperparameters, and version registration. "
                "No custom weights have been trained yet."
            ),
            "preprocessing_presets": [
                {"id": "ltx-512", "label": "LTX Standard (704x512 @ 24fps, center-crop)"},
                {"id": "wan-720", "label": "Wan 2.2 HD (1280x720 @ 16fps, aspect-fit)"},
                {"id": "portrait-916", "label": "Shorts Vertical (512x704 @ 24fps, smart-crop)"},
            ],
            "datasets": state["datasets"],
            "models": state["models"],
        }

    def register_dataset(self, req: DatasetCreateRequest) -> dict[str, Any]:
        state = self._read_state()
        entry = {
            "id": f"ds_{uuid.uuid4().hex[:8]}",
            "name": req.name.strip(),
            "description": req.description.strip(),
            "clip_count": req.clip_count,
            "preprocessing": {
                "target_resolution": req.target_resolution,
                "target_fps": req.target_fps,
                "crop_mode": req.crop_mode,
            },
            "status": "prepared_manifest",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        state["datasets"].insert(0, entry)
        state["datasets"] = state["datasets"][:30]
        self._write_state(state)
        return entry

    def register_model_spec(self, req: CustomModelRegisterRequest) -> dict[str, Any]:
        state = self._read_state()
        entry = {
            "id": f"fqm_{uuid.uuid4().hex[:8]}",
            "model_name": req.model_name.strip(),
            "base_architecture": req.base_architecture,
            "dataset_id": req.dataset_id,
            "version_tag": req.version_tag,
            "lora_config": {
                "rank": req.lora_rank,
                "alpha": req.lora_alpha,
                "learning_rate": req.learning_rate,
                "train_steps": req.train_steps,
            },
            "training_state": "not_trained",
            "checkpoint_available": False,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        state["models"].insert(0, entry)
        state["models"] = state["models"][:30]
        self._write_state(state)
        return entry
