"""Read a photographed or scanned holiday announcement with the account's model.

``pypdf`` can only read a text layer, so a phone photo or a scan of the company
announcement imports as zero dates. This deployment cannot install an OCR engine
(Render's Python runtime has no apt), but the workspace already resolves a
vision-capable provider for the AI copilot, so the image path reuses that key and
asks the model for strict JSON instead of free text.

The model is never trusted blindly: every entry goes through the same calendar
validation and de-duplication the PDF path uses, and the result is still only a
draft the user reviews before saving.
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
from datetime import date
from typing import Any

from app.services.ai_provider import (
    AI_MAX_OUTPUT_TOKENS,
    GEMINI_ENDPOINT,
    AIProvider,
    _post_json,
)
from app.domain.company_holidays import (
    MAX_HOLIDAYS_PER_YEAR,
    MAX_IMAGE_PIXELS,
    MAX_TITLE_LENGTH,
)

logger = logging.getLogger(__name__)

# A phone photo is far bigger than the model needs; 1,600 px keeps a full A4
# announcement readable while holding the request well under any provider limit.
MAX_IMAGE_EDGE = 1600

_IMAGE_PROMPT = (
    "อ่านภาพประกาศวันหยุดของบริษัทนี้ แล้วดึงรายการวันหยุดทั้งหมดออกมา "
    "ตอบเป็น JSON เท่านั้น ห้ามมีข้อความหรือ markdown อื่น รูปแบบคือ "
    '[{"date":"YYYY-MM-DD","title":"ชื่อวันหยุด"}]\n'
    "- ปีในประกาศเป็น พ.ศ. ให้แปลงเป็น ค.ศ. โดยลบ 543 (ยึดปีตามหัวเรื่องประกาศเป็นหลัก)\n"
    "- เก็บชื่อวันหยุดตามที่ประกาศเขียน รวมถึงคำว่า ชดเชย\n"
    "- ข้ามวันที่ที่อ่านไม่ชัดหรือไม่มีจริงในปฏิทิน ห้ามเดาวันที่ที่ไม่มีในภาพ\n"
    "- ถ้าไม่พบวันหยุดเลย ให้ตอบ []"
)


def _prepare_image(data: bytes) -> bytes:
    """Downscale and re-encode to JPEG so the upload stays small."""
    from PIL import Image

    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("รูปภาพมีความละเอียดสูงเกินไป")
        rgb = image.convert("RGB")
        rgb.thumbnail((MAX_IMAGE_EDGE, MAX_IMAGE_EDGE))
        buffer = io.BytesIO()
        rgb.save(buffer, format="JPEG", quality=85)
    return buffer.getvalue()


def _extract_json_array(text: str) -> list[Any] | None:
    """Decode the first valid JSON array in ``text`` without trailing brackets breaking it."""
    decoder = json.JSONDecoder()
    pos = 0
    while True:
        start = text.find("[", pos)
        if start == -1:
            return None
        try:
            value, _end = decoder.raw_decode(text, start)
        except ValueError:
            pos = start + 1
            continue
        if isinstance(value, list):
            return value
        pos = start + 1


def parse_vision_holidays(text: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Turn the model's JSON answer into validated calendar rows."""
    warnings: list[str] = []
    payload = _extract_json_array(text or "")
    if payload is None:
        return [], ["AI ตอบกลับในรูปแบบที่อ่านไม่ได้"]

    found: dict[str, dict[str, Any]] = {}
    for entry in payload:
        if not isinstance(entry, dict):
            continue
        raw_date = entry.get("date")
        raw_title = entry.get("title")
        if not isinstance(raw_date, str) or not isinstance(raw_title, str):
            continue
        try:
            value = date.fromisoformat(raw_date.strip())
        except ValueError:
            warnings.append(f"ข้ามวันที่ที่ AI อ่านมาไม่ถูกต้อง: {raw_date[:20]}")
            continue
        title = " ".join(raw_title.split())[:MAX_TITLE_LENGTH]
        if not title:
            continue
        existing = found.get(value.isoformat())
        if existing is None or len(title) > len(existing["title"]):
            found[value.isoformat()] = {"date": value.isoformat(), "title": title}
        if len(found) >= MAX_HOLIDAYS_PER_YEAR:
            break

    items = sorted(found.values(), key=lambda item: item["date"])
    return items, warnings


async def _ask_model(provider: AIProvider, image_b64: str, mime: str) -> str | None:
    if provider.name == "gemini":
        gen_config: dict[str, Any] = {
            "temperature": 0,
            "maxOutputTokens": AI_MAX_OUTPUT_TOKENS,
        }
        if "2.5" in provider.model:
            gen_config["thinkingConfig"] = {"thinkingBudget": 0}

        payload: dict[str, Any] = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": _IMAGE_PROMPT},
                        {"inline_data": {"mime_type": mime, "data": image_b64}},
                    ],
                }
            ],
            "generationConfig": gen_config,
        }
        data = await _post_json(
            GEMINI_ENDPOINT.format(model=provider.model),
            payload,
            {"x-goog-api-key": provider.api_key},
        )
        if not data:
            return None
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        texts = [
            str(part["text"])
            for part in parts
            if isinstance(part, dict) and not part.get("thought") and "text" in part
        ]
        joined = "\n".join(texts).strip()
        return joined or None

    if provider.name == "openai":
        payload = {
            "model": provider.model,
            "temperature": 0,
            "max_tokens": AI_MAX_OUTPUT_TOKENS,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _IMAGE_PROMPT},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:{mime};base64,{image_b64}"},
                        },
                    ],
                }
            ],
        }
        data = await _post_json(
            f"{provider.base_url}/chat/completions",
            payload,
            {"Authorization": f"Bearer {provider.api_key}"},
        )
        if not data:
            return None
        choices = data.get("choices") or []
        if not choices:
            return None
        content = (choices[0].get("message") or {}).get("content")
        return str(content) if content else None

    return None


async def read_holiday_image(
    data: bytes, provider: AIProvider
) -> tuple[list[dict[str, Any]], list[str]]:
    """Read the dates out of an announcement photo; raises ``ValueError`` on failure."""
    try:
        prepared = await asyncio.to_thread(_prepare_image, data)
    except ValueError as exc:
        raise exc
    except Exception as exc:  # unreadable or truncated image file
        raise ValueError("เปิดไฟล์รูปภาพนี้ไม่ได้") from exc

    reply = await _ask_model(
        provider, base64.b64encode(prepared).decode("ascii"), "image/jpeg"
    )
    if not reply:
        raise ValueError("AI อ่านรูปภาพไม่สำเร็จในครั้งนี้ ลองอีกครั้งหรืออัปโหลด PDF")

    items, warnings = parse_vision_holidays(reply)
    if not items and not warnings:
        warnings.append(
            "AI อ่านรูปได้แล้วแต่ไม่พบวันที่ในภาพ — ตรวจว่าเป็นหน้าประกาศวันหยุด หรือเพิ่มวันเองในตาราง"
        )
    return items, warnings
