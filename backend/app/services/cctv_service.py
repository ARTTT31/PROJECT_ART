"""RTSP URL builder, connection/codec probe, and MediaMTX Control API client."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import re
import time
from dataclasses import dataclass
from urllib.parse import quote, unquote, urlencode, urlsplit, urlunsplit

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

_DEFAULT_ASYNC_CLIENT = httpx.AsyncClient
_shared_client: httpx.AsyncClient | None = None
_SYNC_CACHE: dict[str, tuple[str, float]] = {}
_SYNC_CACHE_TTL_SECONDS = 300.0

_H265_RE = re.compile(r"\b(?:H265|HEVC)\b", re.IGNORECASE)
_H264_RE = re.compile(r"\bH264\b", re.IGNORECASE)
_FRAMESIZE_RE = re.compile(r"a=framesize:\d+\s+(\d+-\d+)", re.IGNORECASE)
_DIGEST_RE = re.compile(r'(\w+)="([^"]*)"')


@dataclass(slots=True)
class RtspProbeResult:
    """Outcome of probing an RTSP stream before saving or playing."""

    reachable: bool
    authenticated: bool
    codec: str | None = None
    resolution: str | None = None
    warning: str | None = None
    error: str | None = None


def build_rtsp_url(
    host: str,
    port: int = 554,
    username: str = "",
    password: str = "",
    path: str = "/stream2",
    scheme: str = "rtsp",
) -> str:
    """Build a properly percent-encoded RTSP URL from structured fields."""
    clean_host = host.strip()
    clean_path = path.strip() or "/stream2"
    if not clean_path.startswith("/"):
        clean_path = f"/{clean_path}"

    auth_part = ""
    if username or password:
        user_enc = quote(username.strip(), safe="")
        pass_enc = quote(password, safe="")
        auth_part = f"{user_enc}:{pass_enc}@" if password else f"{user_enc}@"

    host_part = f"[{clean_host}]" if ":" in clean_host and not clean_host.startswith("[") else clean_host
    return f"{scheme}://{auth_part}{host_part}:{port}{clean_path}"


def mask_rtsp_host(rtsp_url: str) -> str:
    """Return ``host:port/path`` without username or password for UI display."""
    parts = urlsplit(rtsp_url)
    host = parts.hostname or ""
    port = parts.port
    port_suffix = f":{port}" if port else ""
    return f"{host}{port_suffix}{parts.path or ''}"


def _clean_rtsp_uri(rtsp_url: str) -> str:
    """Return the RTSP URI without embedded userinfo for RTSP request lines."""
    parts = urlsplit(rtsp_url)
    host = parts.hostname or ""
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    netloc = f"{host}:{parts.port}" if parts.port else host
    return urlunsplit((parts.scheme, netloc, parts.path or "/", parts.query, ""))


def _parse_rtsp_response(raw: bytes) -> tuple[int, dict[str, str], str]:
    """Parse an RTSP response head and optional SDP body."""
    text = raw.decode("utf-8", errors="replace")
    head, _, body = text.partition("\r\n\r\n")
    lines = head.splitlines()
    status_code = 0
    if lines and lines[0].startswith("RTSP/"):
        tokens = lines[0].split()
        if len(tokens) >= 2 and tokens[1].isdigit():
            status_code = int(tokens[1])
    headers: dict[str, str] = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return status_code, headers, body


def _build_auth_header(
    challenge: str,
    method: str,
    uri: str,
    username: str,
    password: str,
) -> str | None:
    """Build a Basic or Digest Authorization header from WWW-Authenticate."""
    if not username and not password:
        return None
    lower = challenge.lower()
    if lower.startswith("digest "):
        params = dict(_DIGEST_RE.findall(challenge))
        realm = params.get("realm", "")
        nonce = params.get("nonce", "")
        ha1 = hashlib.md5(f"{username}:{realm}:{password}".encode("utf-8")).hexdigest()
        ha2 = hashlib.md5(f"{method}:{uri}".encode("utf-8")).hexdigest()
        resp = hashlib.md5(f"{ha1}:{nonce}:{ha2}".encode("utf-8")).hexdigest()
        return (
            f'Digest username="{username}", realm="{realm}", '
            f'nonce="{nonce}", uri="{uri}", response="{resp}"'
        )
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return f"Basic {token}"


async def _send_rtsp(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    method: str,
    uri: str,
    cseq: int,
    extra_headers: dict[str, str] | None = None,
    timeout: float = 6.0,
) -> tuple[int, dict[str, str], str]:
    lines = [f"{method} {uri} RTSP/1.0", f"CSeq: {cseq}", "User-Agent: WorkspaceCCTV/1.0"]
    if extra_headers:
        for key, val in extra_headers.items():
            lines.append(f"{key}: {val}")
    payload = ("\r\n".join(lines) + "\r\n\r\n").encode("utf-8")
    writer.write(payload)
    await asyncio.wait_for(writer.drain(), timeout=timeout)

    head_bytes = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=timeout)
    status_code, headers, _ = _parse_rtsp_response(head_bytes)
    content_len = int(headers.get("content-length", "0") or "0")
    body_bytes = b""
    if content_len > 0:
        body_bytes = await asyncio.wait_for(reader.readexactly(min(content_len, 16384)), timeout=timeout)
    return status_code, headers, body_bytes.decode("utf-8", errors="replace")


async def probe_rtsp_stream(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
    """Test TCP reachability, RTSP credentials, and video codec (H.264 vs H.265)."""
    parts = urlsplit(rtsp_url)
    host = parts.hostname or ""
    port = parts.port or 554
    username = unquote(parts.username or "")
    password = unquote(parts.password or "")
    clean_uri = _clean_rtsp_uri(rtsp_url)

    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout=timeout
        )
    except OSError as exc:
        return RtspProbeResult(
            reachable=False,
            authenticated=False,
            error=f"เชื่อมต่อ {host}:{port} ไม่ได้ ({exc}) — ตรวจสอบ Port Forward / TrueDDNS",
        )

    try:
        status, headers, _ = await _send_rtsp(
            reader, writer, "OPTIONS", clean_uri, cseq=1, timeout=timeout
        )
        if status == 0:
            return RtspProbeResult(
                reachable=True,
                authenticated=False,
                error="ปลายทางไม่ได้ตอบกลับแบบ RTSP",
            )

        desc_headers = {"Accept": "application/sdp"}
        status, headers, body = await _send_rtsp(
            reader, writer, "DESCRIBE", clean_uri, cseq=2, extra_headers=desc_headers, timeout=timeout
        )
        if status == 401 and "www-authenticate" in headers:
            auth = _build_auth_header(
                headers["www-authenticate"], "DESCRIBE", clean_uri, username, password
            )
            if not auth:
                return RtspProbeResult(
                    reachable=True,
                    authenticated=False,
                    error="กล้องต้องการ Username และ Password",
                )
            desc_headers["Authorization"] = auth
            status, headers, body = await _send_rtsp(
                reader, writer, "DESCRIBE", clean_uri, cseq=3, extra_headers=desc_headers, timeout=timeout
            )

        if status == 401:
            return RtspProbeResult(
                reachable=True,
                authenticated=False,
                error="Username หรือ Password ของกล้องไม่ถูกต้อง (401)",
            )
        if status >= 400:
            return RtspProbeResult(
                reachable=True,
                authenticated=True,
                error=f"กล้องปฏิเสธ path นี้ (RTSP {status}) — ตรวจสอบ /stream2 หรือ path ของกล้อง",
            )

        codec: str | None = None
        warning: str | None = None
        if _H265_RE.search(body):
            codec = "H265"
            warning = (
                "กล้องส่งภาพเป็น H.265 ซึ่งเบราว์เซอร์ส่วนใหญ่เล่นไม่ได้ (จอดำ) "
                "— แนะนำใช้ /stream2 หรือเปลี่ยนการตั้งค่ากล้องเป็น H.264"
            )
        elif _H264_RE.search(body):
            codec = "H264"

        resolution: str | None = None
        if match := _FRAMESIZE_RE.search(body):
            resolution = match.group(1).replace("-", "x")

        return RtspProbeResult(
            reachable=True,
            authenticated=True,
            codec=codec,
            resolution=resolution,
            warning=warning,
        )
    except (asyncio.TimeoutError, asyncio.IncompleteReadError, OSError) as exc:
        return RtspProbeResult(
            reachable=True,
            authenticated=False,
            error=f"การสื่อสารกับกล้องขาดหายระหว่างตรวจสอบ ({exc})",
        )
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except OSError:
            pass


def mediamtx_configured() -> bool:
    """True when both the MediaMTX edge URL and control secret are configured."""
    return bool(settings.CCTV_MEDIAMTX_URL.strip() and settings.CCTV_CONTROL_SECRET.strip())


def build_hls_url(stream_key: str) -> str:
    """Build the public HLS manifest URL served by MediaMTX for ``stream_key``."""
    base = settings.CCTV_MEDIAMTX_URL.strip().rstrip("/")
    return f"{base}/{stream_key}/index.m3u8" if base else ""


def build_loopback_rtsp_url(owner_stream_key: str) -> str:
    """Internal MediaMTX loopback URL so shared copies reuse one RTSP pull."""
    return f"rtsp://127.0.0.1:8554/{owner_stream_key}"


def invalidate_mediamtx_cache(stream_key: str | None = None) -> None:
    """Drop cached MediaMTX sync state for one key or all keys."""
    if stream_key is None:
        _SYNC_CACHE.clear()
    else:
        _SYNC_CACHE.pop(stream_key, None)


def _get_shared_client() -> httpx.AsyncClient | None:
    """Return a warm pooled client unless ``httpx.AsyncClient`` was patched in tests."""
    global _shared_client
    if httpx.AsyncClient is not _DEFAULT_ASYNC_CLIENT:
        return None
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = httpx.AsyncClient(
            timeout=15.0,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _shared_client


def _control_auth_headers() -> list[dict[str, str]]:
    """Authorization headers to try against the MediaMTX control API, in order.

    MediaMTX authenticates its API with Basic ``user:pass`` from
    ``authInternalUsers``, while a JWT-enabled deployment expects ``Bearer``.
    The secret is one string, so a value containing ``:`` is read as
    ``user:pass`` (Basic) and anything else is tried as a Bearer token first,
    with an empty-user Basic attempt after it — the two shapes MediaMTX accepts.
    """
    secret = settings.CCTV_CONTROL_SECRET.strip()
    if ":" in secret:
        token = base64.b64encode(secret.encode("utf-8")).decode("ascii")
        return [{"Authorization": f"Basic {token}"}]
    empty_user = base64.b64encode(f":{secret}".encode("utf-8")).decode("ascii")
    return [
        {"Authorization": f"Bearer {secret}"},
        {"Authorization": f"Basic {empty_user}"},
    ]


async def _control_call(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    **kwargs: object,
) -> httpx.Response | None:
    """Send one control request, retrying once with the other auth scheme."""
    last: httpx.Response | None = None
    for headers in _control_auth_headers():
        try:
            res = await client.request(method, url, headers=headers, **kwargs)  # type: ignore[arg-type]
        except httpx.HTTPError as exc:
            logger.warning("MediaMTX control request failed for %s: %s", url, exc)
            return None
        if res.status_code not in (401, 403):
            return res
        last = res
    return last


async def sync_mediamtx_path(stream_key: str, rtsp_url: str) -> bool:
    """Register or update ``stream_key`` on MediaMTX over /_control/v3."""
    if not mediamtx_configured():
        return False
    now = time.monotonic()
    cached = _SYNC_CACHE.get(stream_key)
    if cached is not None and cached[0] == rtsp_url and (now - cached[1]) < _SYNC_CACHE_TTL_SECONDS:
        return True
    base = settings.CCTV_MEDIAMTX_URL.strip().rstrip("/")
    # Recording is what makes the wall replayable, and MediaMTX defaults every
    # path to `record: no`. The static path in mediamtx/start.sh turned it on for
    # its one camera, but a camera added in the app was registered through this
    # payload only — so it produced no segments and "ภาพย้อนหลัง" stayed empty
    # with no error to explain why.
    payload = {
        "source": rtsp_url,
        # Playback can only replay what the edge recorded, and MediaMTX records
        # only while the source is running. With `sourceOnDemand` a camera
        # produced footage only when somebody happened to be watching live, so
        # "ภาพย้อนหลัง" was empty for every hour nobody watched.
        "sourceOnDemand": not settings.CCTV_RECORD_ALWAYS,
        "sourceOnDemandCloseAfter": "30s",
        "rtspTransport": "tcp",
        "record": True,
        "recordPath": "/recordings/%path/%Y-%m-%d_%H-%M-%S-%f",
        "recordFormat": "fmp4",
        "recordSegmentDuration": "10m",
        "recordDeleteAfter": "168h",
    }

    async def _do_sync(client: httpx.AsyncClient) -> bool:
        res = await _control_call(
            client,
            "POST",
            f"{base}/_control/v3/config/paths/add/{stream_key}",
            json=payload,
        )
        if res is not None and res.status_code == 400 and "already exists" in res.text.lower():
            res = await _control_call(
                client,
                "PATCH",
                f"{base}/_control/v3/config/paths/patch/{stream_key}",
                json=payload,
            )
        if res is not None and res.is_success:
            _SYNC_CACHE[stream_key] = (rtsp_url, time.monotonic())
            return True
        if res is not None:
            logger.warning(
                "MediaMTX sync failed for %s: %s %s",
                stream_key,
                res.status_code,
                res.text[:200],
            )
        return False

    shared = _get_shared_client()
    if shared is not None:
        return await _do_sync(shared)
    async with httpx.AsyncClient(timeout=15.0) as client:
        return await _do_sync(client)


def build_playback_url(stream_key: str, start: str, duration: float) -> str:
    """URL that streams a recorded window back as fragmented MP4.

    MediaMTX's playback server exposes exactly two routes — ``/list`` and
    ``/get``. It has no HLS manifest for recordings (the HLS listener serves the
    live path only), so the old ``{path}/index.m3u8`` URL answered 404 and the
    dialog could never start a picture. ``/get`` answers fMP4 that a plain
    ``<video>`` element plays, which is the usage MediaMTX documents.

    The edge proxies playback under ``/_playback`` (see mediamtx/start.sh), so
    the browser requests the same origin it already trusts for live video.
    """
    base = settings.CCTV_MEDIAMTX_URL.strip().rstrip("/")
    if not base:
        return ""
    query = urlencode(
        {
            "path": stream_key,
            "start": start,
            "duration": round(duration, 3),
            "format": "fmp4",
        }
    )
    return f"{base}/_playback/get?{query}"


async def list_playback_segments(
    stream_key: str, start: str, end: str
) -> list[dict[str, object]] | None:
    """Recorded segments for ``stream_key`` between two RFC 3339 timestamps.

    MediaMTX's playback server answers ``/list`` with ``{"segments": [{start,
    duration}]}``. ``None`` means the request failed (unreachable, refused, or a
    body we cannot read) — the caller reports "recording unavailable" instead of
    an empty list, which would read as "nothing was recorded".
    """
    base = settings.CCTV_MEDIAMTX_URL.strip().rstrip("/")
    if not base:
        return None
    query = urlencode({"path": stream_key, "start": start, "end": end})
    shared = _get_shared_client()
    if shared is not None:
        res = await _control_call(shared, "GET", f"{base}/_playback/list?{query}")
    else:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await _control_call(client, "GET", f"{base}/_playback/list?{query}")
    if res is None or not res.is_success:
        logger.warning(
            "MediaMTX playback list failed for %s: %s",
            stream_key,
            res.status_code if res is not None else "no response",
        )
        return None
    try:
        payload = res.json()
    except ValueError:
        logger.warning("MediaMTX playback list for %s was not JSON", stream_key)
        return None

    raw = payload.get("segments") if isinstance(payload, dict) else payload
    if not isinstance(raw, list):
        return None

    segments: list[dict[str, object]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        segment_start = str(item.get("start") or "")
        try:
            duration = float(item.get("duration") or 0)
        except (TypeError, ValueError):
            continue
        if not segment_start or duration <= 0:
            continue
        segments.append(
            {
                "start": segment_start,
                "duration": duration,
                "url": build_playback_url(stream_key, segment_start, duration),
            }
        )
    return segments


async def delete_mediamtx_path(stream_key: str) -> bool:
    """Remove ``stream_key`` from MediaMTX; False means it may still be there.

    The caller logs the failure: a path that outlives its camera keeps pulling
    the RTSP source, which is a real (if quiet) cost the operator has to know
    about.
    """
    if not mediamtx_configured():
        return False
    invalidate_mediamtx_cache(stream_key)
    base = settings.CCTV_MEDIAMTX_URL.strip().rstrip("/")
    shared = _get_shared_client()
    if shared is not None:
        res = await _control_call(
            shared, "DELETE", f"{base}/_control/v3/config/paths/delete/{stream_key}"
        )
    else:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await _control_call(
                client, "DELETE", f"{base}/_control/v3/config/paths/delete/{stream_key}"
            )
    if res is None or not res.is_success:
        logger.warning(
            "MediaMTX delete failed for %s: %s",
            stream_key,
            res.status_code if res is not None else "no response",
        )
        return False
    return True
