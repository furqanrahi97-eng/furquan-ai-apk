from __future__ import annotations

import os
from typing import Iterator, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from .custom_model_lab import CustomModelRegisterRequest, DatasetCreateRequest
from .video_manager import VideoManager
from .video_storage import StorageValidationError, sanitize_job_id

app = FastAPI(title="FURQUAN AI Free Video Engine", version="1.0.0")
manager = VideoManager()


@app.get("/api/video/health")
def video_health() -> dict:
    return {
        "ok": True,
        "service": "furquan-fastapi-video",
        "hf_token_configured": bool(os.environ.get("HF_TOKEN", "").strip()),
    }


@app.get("/api/video/providers")
def list_providers(
    ltx_space: Optional[str] = Query(default=None),
    wan_space: Optional[str] = Query(default=None),
    refresh: bool = Query(default=False),
) -> dict:
    try:
        return manager.get_providers(
            ltx_space=ltx_space,
            wan_space=wan_space,
            force_refresh=refresh,
        )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.get("/api/video/jobs")
def list_jobs() -> dict:
    return {"jobs": manager.list_jobs()}


@app.post("/api/video/generate")
async def generate_video(
    provider: str = Form("ltx"),
    mode: str = Form("t2v"),
    prompt: str = Form(...),
    negative_prompt: str = Form(""),
    aspect_ratio: str = Form("16:9"),
    duration_sec: int = Form(2),
    resolution: str = Form("512p"),
    space_id: Optional[str] = Form(None),
    image: Optional[UploadFile] = File(None),
) -> dict:
    try:
        job = await manager.start_generation(
            provider_id=provider,
            mode=mode,
            prompt=prompt,
            negative_prompt=negative_prompt,
            aspect_ratio=aspect_ratio,
            duration_sec=duration_sec,
            resolution=resolution,
            space_id=space_id,
            image_file=image,
        )
        return {"job": job.to_public_dict()}
    except (ValueError, StorageValidationError) as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.get("/api/video/status/{job_id}")
def get_job_status(job_id: str) -> dict:
    try:
        safe_id = sanitize_job_id(job_id)
    except StorageValidationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err

    status = manager.get_status(safe_id)
    if not status:
        raise HTTPException(status_code=404, detail="Video job not found.")
    return {"job": status}


@app.post("/api/video/cancel/{job_id}")
def cancel_job(job_id: str) -> dict:
    try:
        safe_id = sanitize_job_id(job_id)
    except StorageValidationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err

    status = manager.cancel(safe_id)
    if not status:
        raise HTTPException(status_code=404, detail="Video job not found.")
    return {"ok": True, "job": status}


@app.post("/api/video/retry/{job_id}")
def retry_job(job_id: str, switch_provider: bool = Query(default=False)) -> dict:
    try:
        safe_id = sanitize_job_id(job_id)
        job = manager.retry_job(safe_id, switch_provider=switch_provider)
        return {"job": job.to_public_dict()}
    except StorageValidationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    except KeyError as err:
        raise HTTPException(status_code=404, detail=str(err)) from err
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


def _iter_file_range(path: str, start: int, end: int, chunk_size: int = 65536) -> Iterator[bytes]:
    with open(path, "rb") as f:
        f.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = f.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


@app.get("/api/video/download/{job_id}")
def download_video(job_id: str, request: Request, download: bool = Query(default=False)):
    try:
        safe_id = sanitize_job_id(job_id)
    except StorageValidationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err

    mp4_path = manager.get_download_path(safe_id)
    if not mp4_path:
        raise HTTPException(status_code=404, detail="Generated MP4 file not found.")

    file_size = mp4_path.stat().st_size
    disposition = f'attachment; filename="furquan-{safe_id}.mp4"' if download else f'inline; filename="furquan-{safe_id}.mp4"'

    range_header = request.headers.get("range")
    if range_header and range_header.startswith("bytes="):
        parts = range_header[6:].split("-", 1)
        try:
            start = int(parts[0]) if parts[0] else 0
            end = int(parts[1]) if len(parts) > 1 and parts[1] else file_size - 1
        except ValueError:
            raise HTTPException(status_code=416, detail="Invalid Range header.")
        start = max(0, start)
        end = min(file_size - 1, end)
        if start > end:
            raise HTTPException(status_code=416, detail="Requested range not satisfiable.")

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
            "Content-Disposition": disposition,
        }
        return StreamingResponse(
            _iter_file_range(str(mp4_path), start, end),
            status_code=206,
            media_type="video/mp4",
            headers=headers,
        )

    return FileResponse(
        path=str(mp4_path),
        media_type="video/mp4",
        filename=f"furquan-{safe_id}.mp4",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Disposition": disposition,
        },
    )


@app.get("/api/video/custom-models")
def get_custom_models() -> dict:
    return manager.get_custom_lab()


@app.post("/api/video/custom-models/datasets")
def create_custom_dataset(req: DatasetCreateRequest) -> dict:
    return {"dataset": manager.add_custom_dataset(req)}


@app.post("/api/video/custom-models/register")
def register_custom_model(req: CustomModelRegisterRequest) -> dict:
    return {"model": manager.add_custom_model_spec(req)}
