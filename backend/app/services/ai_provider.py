"""Server-side AI provider resolution for vision/document helpers."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Dict, Optional

import httpx

from app.core.config import settings
from app.core.secret_box import decrypt_secret
from app.core.url_safety import UnsafeURLError, ensure_public_http_url
from app.models.user import User

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
AI_MAX_OUTPUT_TOKENS = 1800
AI_TIMEOUT_SECONDS = 25.0


_GEMINI_FALLBACK_MODELS = ("gemini-2.5-flash-lite", "gemini-2.0-flash")


def _friendly_upstream_error(status_code: int, body_text: str) -> str:
    """Turn a provider error payload into a safe, actionable Thai message."""
    lower = body_text.lower()
    if status_code == 400 and ("api_key_invalid" in lower or "api key not valid" in lower):
        return "คีย์ AI (GEMINI_API_KEY) ไม่ถูกต้อง กรุณาตรวจสอบหรือสร้างคีย์ใหม่"
    if status_code in (401, 403):
        return "คีย์ AI ไม่มีสิทธิ์ใช้งานโมเดลนี้ (401/403)"
    if status_code == 404:
        return "ไม่พบโมเดล AI ที่กำหนด (404) — ลองตรวจสอบ GEMINI_MODEL"
    if status_code == 429:
        return "โควตาเรียกใช้ AI เต็มชั่วคราว (429) กรุณารอสักครู่แล้วลองใหม่"
    if status_code in (500, 502, 503, 504):
        return f"เซิร์ฟเวอร์ AI กำลังหนาแน่นชั่วคราว (HTTP {status_code}) กรุณาลองใหม่อีกครั้ง"
    return f"ผู้ให้บริการ AI ตอบกลับผิดพลาด (HTTP {status_code})"


def _candidate_urls(url: str) -> list[str]:
    """Return primary URL plus fallback Gemini model URLs when capacity is 503."""
    urls = [url]
    if "generativelanguage.googleapis.com" in url and ":generateContent" in url:
        for fallback in _GEMINI_FALLBACK_MODELS:
            alt = GEMINI_ENDPOINT.format(model=fallback)
            if alt not in urls:
                urls.append(alt)
    return urls


async def _post_json(
    url: str,
    payload: Dict[str, Any],
    headers: Optional[Dict[str, str]] = None,
) -> Optional[Dict[str, Any]]:
    last_error: Optional[ValueError] = None
    candidates = _candidate_urls(url)
    for idx, target_url in enumerate(candidates):
        is_fallback = idx > 0
        request_payload = payload
        if is_fallback and isinstance(payload, dict) and "generationConfig" in payload:
            # Strip 2.5 thinkingConfig when falling back to non-thinking models like 2.0-flash.
            gen = dict(payload["generationConfig"])
            if "2.0" in target_url:
                gen.pop("thinkingConfig", None)
            request_payload = {**payload, "generationConfig": gen}

        for attempt in range(2):
            try:
                safe_url = await ensure_public_http_url(target_url)
                async with httpx.AsyncClient(timeout=AI_TIMEOUT_SECONDS) as client:
                    res = await client.post(safe_url, json=request_payload, headers=headers)
                    if res.status_code in (429, 500, 502, 503, 504):
                        logger.warning(
                            "AI provider returned %s on %s (attempt %s): %s",
                            res.status_code,
                            target_url,
                            attempt + 1,
                            res.text[:200],
                        )
                        last_error = ValueError(_friendly_upstream_error(res.status_code, res.text))
                        if attempt == 0:
                            await asyncio.sleep(1.0)
                            continue
                        break
                    if res.status_code >= 400:
                        logger.warning(
                            "AI provider returned %s: %s", res.status_code, res.text[:300]
                        )
                        raise ValueError(_friendly_upstream_error(res.status_code, res.text))
                    data = res.json()
                    return data if isinstance(data, dict) else None
            except UnsafeURLError as exc:
                logger.warning("AI provider URL blocked: %s", exc)
                raise ValueError(str(exc)) from exc
            except httpx.TimeoutException as exc:
                logger.warning("AI provider timed out: %s", exc)
                last_error = ValueError("การเชื่อมต่อ AI ใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง")
                break
            except httpx.HTTPError as exc:
                logger.warning("AI provider request failed: %s", exc)
                last_error = ValueError("ไม่สามารถเชื่อมต่อผู้ให้บริการ AI ได้ในขณะนี้")
                break

    if last_error is not None:
        raise last_error
    return None


@dataclass(frozen=True)
class AIProvider:
    """A configured provider. ``name == "none"`` means none is configured."""

    name: str
    api_key: str = ""
    base_url: str = ""
    model: str = ""


def _provider_from_user(user: User) -> Optional[AIProvider]:
    """The account's own provider, or ``None`` when it has not configured one."""
    name = (getattr(user, "ai_provider", None) or "").strip().lower()
    key = decrypt_secret(getattr(user, "ai_api_key_enc", None))
    if not name or not key:
        return None
    model = (getattr(user, "ai_model", None) or "").strip()
    if name == "gemini":
        return AIProvider(
            "gemini", key, model=model or (settings.GEMINI_MODEL or DEFAULT_GEMINI_MODEL).strip()
        )
    if name == "openai":
        base = (
            getattr(user, "ai_base_url", None) or settings.AI_BASE_URL or DEFAULT_OPENAI_BASE_URL
        ).strip().rstrip("/")
        return AIProvider(
            "openai",
            key,
            base_url=base,
            model=model or (settings.AI_MODEL or DEFAULT_OPENAI_MODEL).strip(),
        )
    return None


def resolve_ai_provider(user: Optional[User] = None) -> AIProvider:
    """Pick the configured provider without ever inventing a key."""
    if user is not None:
        personal = _provider_from_user(user)
        if personal is not None:
            return personal

    provider = (settings.AI_PROVIDER or "auto").strip().lower()
    gemini_key = (settings.GEMINI_API_KEY or "").strip()
    generic_key = (settings.AI_API_KEY or "").strip()

    if provider in ("auto", "gemini") and gemini_key:
        model = (settings.GEMINI_MODEL or DEFAULT_GEMINI_MODEL).strip()
        return AIProvider("gemini", gemini_key, model=model)

    if provider in ("auto", "openai") and generic_key:
        base = (settings.AI_BASE_URL or DEFAULT_OPENAI_BASE_URL).strip().rstrip("/")
        model = (settings.AI_MODEL or DEFAULT_OPENAI_MODEL).strip()
        return AIProvider("openai", generic_key, base_url=base, model=model)

    return AIProvider("none")
