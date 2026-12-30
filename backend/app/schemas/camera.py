"""Pydantic schemas for per-account RTSP cameras."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

CameraPreset = Literal["tapo", "hikvision", "dahua", "reolink", "custom"]


class RtspConnectionInput(BaseModel):
    """Structured or raw RTSP connection details."""

    rtsp_url: str | None = Field(default=None, max_length=512)
    host: str | None = Field(default=None, max_length=255)
    port: int = Field(default=554, ge=1, le=65535)
    username: str = Field(default="", max_length=128)
    password: str = Field(default="", max_length=128)
    path: str = Field(default="/stream2", max_length=255)

    @model_validator(mode="after")
    def validate_source(self) -> "RtspConnectionInput":
        has_raw = bool((self.rtsp_url or "").strip())
        has_host = bool((self.host or "").strip())
        if not has_raw and not has_host:
            raise ValueError("กรุณาระบุ rtsp_url หรือ host ของกล้อง")
        return self


class CameraProbeRequest(RtspConnectionInput):
    """Test RTSP connectivity, optionally reusing saved credentials for ``camera_id``."""

    camera_id: int | None = Field(default=None, ge=1)


class CameraCreateRequest(RtspConnectionInput):
    """Create a per-account RTSP camera."""

    name: str = Field(..., min_length=1, max_length=100)
    location: str = Field(default="", max_length=120)
    preset: CameraPreset = "custom"
    fps: int | None = Field(default=25, ge=1, le=120)


class CameraUpdateRequest(BaseModel):
    """Edit a saved camera's fields and optionally its RTSP connection."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    location: str | None = Field(default=None, max_length=120)
    preset: CameraPreset | None = None
    fps: int | None = Field(default=None, ge=1, le=120)
    rtsp_url: str | None = Field(default=None, max_length=512)
    host: str | None = Field(default=None, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    username: str | None = Field(default=None, max_length=128)
    password: str | None = Field(default=None, max_length=128)
    path: str | None = Field(default=None, max_length=255)


class CameraShareRequest(BaseModel):
    """Share a camera with another account.

    ``user_id`` is what the picker sends (it works for accounts registered
    without an email); ``email`` stays for a manually typed address.
    """

    user_id: int | None = Field(default=None, ge=1)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    expires_in_hours: int | None = Field(default=None, ge=1, le=24 * 365)

    @model_validator(mode="after")
    def require_a_target(self) -> "CameraShareRequest":
        if self.user_id is None and not (self.email or "").strip():
            raise ValueError("กรุณาเลือกผู้ใช้หรือระบุอีเมล")
        return self


class CameraProbeResponse(BaseModel):
    """Result of probing an RTSP camera."""

    reachable: bool
    authenticated: bool
    codec: str | None = None
    resolution: str | None = None
    warning: str | None = None
    error: str | None = None


class UserCameraResponse(BaseModel):
    """Public camera payload returned to the owning account (never includes credentials)."""

    id: int
    stream_key: str
    name: str
    location: str
    preset: str
    masked_host: str
    hls_url: str
    codec: str | None = None
    resolution: str | None = None
    fps: int | None = None
    mediamtx_ready: bool = False
    # Set when another account shared this camera: the UI shows the general
    # details only and hides the edit/share actions.
    shared_by: str | None = None
    share_expires_at: str | None = None
