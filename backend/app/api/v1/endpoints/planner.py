"""Planner API: each account's holiday calendar and reminders.

Two surfaces that belong together because the dashboard shows them side by side:

- ``/planner/holidays`` — each account's own holiday calendar. The account
  imports a PDF or image, the extracted dates come back as a *draft*, and only
  the reviewed list is saved onto that account's row.
- ``/planner/reminders`` — personal entries (ธุระ, ลาหยุด, อื่น ๆ) stored in
  ``user_reminders``.

Both are private to the signed-in account.
"""

import io
import asyncio
import logging
from datetime import date
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_user, load_profile_columns
from app.domain.company_holidays import (
    MAX_HOLIDAYS_PER_YEAR,
    MAX_IMAGE_PIXELS,
    MAX_PDF_BYTES,
    MAX_PDF_IMAGES,
    MAX_TITLE_LENGTH,
    extract_pdf_images,
    extract_pdf_text,
    parse_company_calendar,
    parse_holiday_candidates,
    serialize_company_calendar,
)
from app.core.config import settings
from app.core.database import get_db
from app.domain.personal_reminders import (
    MAX_NOTE,
    MAX_REMINDERS,
)
from app.services.ai_provider import resolve_ai_provider
from app.services.holiday_vision import read_holiday_image
from app.services.personal_items_service import PersonalItemsService
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.utils import utcnow
from app.models.user import User
from app.services.audit_service import AuditService

router = APIRouter()
logger = logging.getLogger(__name__)

_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"
_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
_UPLOAD_LIMIT = f"{settings.RATE_LIMIT_UPLOAD_PER_MINUTE}/minute"


# ── Company holiday calendar ─────────────────────────────────────────────────


class CompanyHolidayItem(BaseModel):
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str = Field(..., min_length=1, max_length=MAX_TITLE_LENGTH)
    description: Optional[str] = Field(None, max_length=300)

    @field_validator("date")
    @classmethod
    def validate_calendar_date(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("date must be a real calendar day") from exc
        return value


class CompanyCalendarResponse(BaseModel):
    years: dict[int, list[CompanyHolidayItem]] = Field(default_factory=dict)
    updated_at: Optional[str] = None


class CalendarYearUpdate(BaseModel):
    year: int = Field(..., ge=2000, le=2200)
    items: list[CompanyHolidayItem] = Field(
        default_factory=list, max_length=MAX_HOLIDAYS_PER_YEAR
    )


class HolidayImportResponse(BaseModel):
    year: Optional[int] = None
    items: list[CompanyHolidayItem] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    text_length: int = 0


def _is_supported_image(data: bytes) -> bool:
    """A real JPEG/PNG/WebP within pixel limits, checked by decoding the header."""
    try:
        from PIL import Image

        with Image.open(io.BytesIO(data)) as image:
            if image.format not in {"JPEG", "PNG", "WEBP"}:
                return False
            return image.width * image.height <= MAX_IMAGE_PIXELS
    except Exception:
        return False


def _dominant_year(items: list[dict]) -> tuple[list[dict], Optional[int]]:
    """The most common year wins: a calendar is a single-year document."""
    years = [int(item["date"][:4]) for item in items]
    year = max(set(years), key=years.count) if years else None
    if year is None:
        return items, None
    return [item for item in items if item["date"].startswith(f"{year}-")], year


async def _import_from_images(
    images: list[bytes], user: User, filename: str | None
) -> HolidayImportResponse:
    """Read photo(s) or scanned PDF pages with a vision-capable model."""
    provider = resolve_ai_provider()
    if provider.name == "none":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "อ่านไฟล์รูปภาพหรือ PDF แบบสแกนต้องใช้ AI — "
                "กรุณาตั้งค่าคีย์ AI ของเซิร์ฟเวอร์ หรืออัปโหลด PDF ที่มีข้อความ"
            ),
        )
    merged: dict[str, dict] = {}
    warnings: list[str] = []
    limited_images = images[:MAX_PDF_IMAGES]
    if len(images) > MAX_PDF_IMAGES:
        warnings.append(
            f"เอกสารมีภาพมากกว่า {MAX_PDF_IMAGES} หน้า ระบบอ่านเฉพาะ {MAX_PDF_IMAGES} หน้าแรก"
        )
    semaphore = asyncio.Semaphore(2)

    async def _bounded_read(image_bytes: bytes):
        async with semaphore:
            return await read_holiday_image(image_bytes, provider)

    results = await asyncio.gather(
        *(_bounded_read(image_bytes) for image_bytes in limited_images),
        return_exceptions=True,
    )

    first_error: ValueError | None = None
    succeeded = 0
    for result in results:
        if isinstance(result, BaseException):
            if isinstance(result, ValueError) and first_error is None:
                first_error = result
            continue
        succeeded += 1
        page_items, page_warnings = result
        for item in page_items:
            merged.setdefault(item["date"], item)
        for warning in page_warnings:
            if warning not in warnings:
                warnings.append(warning)

    if succeeded == 0 and first_error is not None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(first_error)
        ) from first_error
    if first_error is not None and not merged:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(first_error)
        ) from first_error
    if first_error is not None:
        warnings.append(f"อ่านบางหน้าของ PDF ไม่สำเร็จ ({first_error}) — กรุณาตรวจรายการให้ครบ")

    items = sorted(merged.values(), key=lambda item: item["date"])
    items, year = _dominant_year(items)
    logger.info(
        "holiday image import: %s (%s pages), %s dates via %s, user %s",
        filename,
        len(images),
        len(items),
        provider.name,
        user.id,
    )
    return HolidayImportResponse(
        year=year,
        items=[CompanyHolidayItem(**item) for item in items],
        warnings=warnings,
        text_length=0,
    )


async def _read_calendar(db: AsyncSession, current_user: User) -> tuple[User, dict[int, list[dict]]]:
    user = await load_profile_columns(db, current_user, "company_holidays")
    return user, parse_company_calendar(user.company_holidays)


@router.get("/holidays", response_model=CompanyCalendarResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_company_calendar(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """This account's imported holiday calendar, every saved year."""
    user, calendar = await _read_calendar(db, current_user)
    return CompanyCalendarResponse(
        years={
            year: [CompanyHolidayItem(**item) for item in items]
            for year, items in calendar.items()
        },
        updated_at=user.updated_at.isoformat() if user.company_holidays and user.updated_at else None,
    )


@router.post("/holidays/import", response_model=HolidayImportResponse)
@limiter.limit(_UPLOAD_LIMIT)
async def import_company_holidays(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Read a holiday PDF or photo into a draft list. Nothing is saved here.

    Any signed-in account may import into its own calendar. The draft is
    confirmed through ``PUT /planner/holidays``; extraction is best-effort, so a
    preview keeps a bad parse from silently replacing a good calendar.

    A PDF is read from its text layer. A photo or screenshot has none, so it goes
    through the deployment's vision-capable AI provider instead.
    """
    name = (file.filename or "").lower()
    suffix = Path(name).suffix
    if suffix != ".pdf" and suffix not in _IMAGE_SUFFIXES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="รองรับไฟล์ PDF หรือรูปภาพ (JPG, PNG, WebP) ของประกาศวันหยุด",
        )

    # Bounded read: one byte past the cap rejects an oversized file without
    # pulling the whole body into memory first.
    contents = await file.read(MAX_PDF_BYTES + 1)
    if len(contents) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไฟล์ต้องมีขนาดไม่เกิน 5MB",
        )
    if suffix == ".pdf":
        if not contents.startswith(b"%PDF"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ไฟล์นี้ไม่ใช่ PDF ที่ถูกต้อง",
            )
        try:
            text = await asyncio.to_thread(extract_pdf_text, contents)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
            ) from exc
    else:
        if not await asyncio.to_thread(_is_supported_image, contents):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ไฟล์รูปภาพนี้ไม่ถูกต้องหรือมีขนาดใหญ่เกินไป (รองรับ JPG, PNG, WebP)",
            )
        return await _import_from_images([contents], current_user, file.filename)

    items, warnings = parse_holiday_candidates(text)
    if not items:
        pdf_images = await asyncio.to_thread(extract_pdf_images, contents)
        if pdf_images:
            return await _import_from_images(pdf_images, current_user, file.filename)
    items, year = _dominant_year(items)

    logger.info(
        "holiday PDF import: %s page text %s chars, %s dates, user %s",
        file.filename,
        len(text),
        len(items),
        current_user.id,
    )
    return HolidayImportResponse(
        year=year,
        items=[CompanyHolidayItem(**item) for item in items],
        warnings=warnings,
        text_length=len(text),
    )


@router.put("/holidays", response_model=CompanyCalendarResponse)
@limiter.limit(_GENERAL_LIMIT)
async def save_company_calendar_year(
    request: Request,
    payload: CalendarYearUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace one year of this account's holiday calendar with the confirmed list."""
    for item in payload.items:
        if not item.date.startswith(f"{payload.year}-"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"วันที่ {item.date} ไม่อยู่ในปี {payload.year}",
            )

    user, calendar = await _read_calendar(db, current_user)
    calendar[payload.year] = [item.model_dump() for item in payload.items]
    stored = serialize_company_calendar(calendar)

    current_time = utcnow()
    user.company_holidays = stored if stored != "{}" else None
    user.updated_at = current_time

    await AuditService(db).log_action(
        action="UPDATE_COMPANY_HOLIDAYS",
        user_id=current_user.id,
        details=f"บันทึกปฏิทินวันหยุดปี {payload.year} จำนวน {len(payload.items)} วัน",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    _, refreshed = await _read_calendar(db, user)
    return CompanyCalendarResponse(
        years={
            year: [CompanyHolidayItem(**item) for item in items]
            for year, items in refreshed.items()
        },
        updated_at=current_time.isoformat(),
    )


@router.delete("/holidays/{year}", response_model=CompanyCalendarResponse)
@limiter.limit(_GENERAL_LIMIT)
async def delete_company_calendar_year(
    year: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Drop one year from this account's holiday calendar."""
    user, calendar = await _read_calendar(db, current_user)
    if year not in calendar:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"ไม่พบปฏิทินวันหยุดปี {year}",
        )

    calendar.pop(year, None)
    current_time = utcnow()
    stored = serialize_company_calendar(calendar)
    user.company_holidays = stored if stored != "{}" else None
    user.updated_at = current_time

    await AuditService(db).log_action(
        action="DELETE_COMPANY_HOLIDAYS",
        user_id=current_user.id,
        details=f"ลบปฏิทินวันหยุดปี {year}",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return CompanyCalendarResponse(
        years={
            key: [CompanyHolidayItem(**item) for item in items]
            for key, items in calendar.items()
        },
        updated_at=current_time.isoformat(),
    )


# ── Personal reminders ───────────────────────────────────────────────────────


class ReminderItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str = Field(..., min_length=1, max_length=MAX_TITLE_LENGTH)
    kind: Literal["errand", "leave", "other"] = "errand"
    note: Optional[str] = Field(None, max_length=MAX_NOTE)
    done: bool = False

    @field_validator("date")
    @classmethod
    def validate_calendar_date(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("date must be a real calendar day") from exc
        return value


class RemindersUpdate(BaseModel):
    reminders: list[ReminderItem] = Field(default_factory=list, max_length=MAX_REMINDERS)


class RemindersResponse(BaseModel):
    reminders: list[ReminderItem] = Field(default_factory=list)


@router.get("/reminders", response_model=RemindersResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_reminders(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """This account's reminders, ordered by date (rows live in ``user_reminders``)."""
    reminders = await PersonalItemsService(db).read_reminders(current_user.id)
    return RemindersResponse(reminders=[ReminderItem(**item) for item in reminders])


@router.put("/reminders", response_model=RemindersResponse)
@limiter.limit(_GENERAL_LIMIT)
async def save_reminders(
    request: Request,
    payload: RemindersUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace this account's reminder list; last write wins."""
    saved = await PersonalItemsService(db).replace_reminders(
        current_user.id, payload.reminders
    )
    await db.commit()
    return RemindersResponse(reminders=[ReminderItem(**item) for item in saved])
