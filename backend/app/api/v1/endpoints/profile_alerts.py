"""Notification-channel endpoints: external channels and Web Push.

Split out of ``profile.py``; the paths and behaviour are unchanged.
"""

import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_admin_user, get_current_user, load_profile_columns
from app.api.v1.endpoints.profile_shared import _GENERAL_LIMIT
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.url_safety import UnsafeURLError, ensure_public_http_url
from app.domain.dashboard_widgets import get_enabled_widgets
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.notification_dispatcher import absolute_app_link, format_telegram_html
from app.schemas.user import (
    ExternalNotificationDispatchRequest,
    ExternalNotificationTestRequest,
    ExternalNotificationsUpdate,
    WebPushSubscriptionRequest,
)

router = APIRouter()
profile_logger = logging.getLogger(__name__)


@router.get("/external-notifications")
@limiter.limit(_GENERAL_LIMIT)
async def get_external_notifications(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    import json
    raw = getattr(current_user, "external_notifications", None)
    try:
        data = json.loads(raw) if raw else {}
    except Exception:
        data = {}
    events = data.get("events") or {}
    schedule = data.get("schedule") if isinstance(data.get("schedule"), dict) else {}
    daily_hour = schedule.get("daily_summary_hour", 8)
    market_hour = schedule.get("market_alert_hour", 17)
    if not isinstance(daily_hour, int) or isinstance(daily_hour, bool) or not (0 <= daily_hour <= 23):
        daily_hour = 8
    if not isinstance(market_hour, int) or isinstance(market_hour, bool) or not (0 <= market_hour <= 23):
        market_hour = 17
    return {
        "result": "success",
        "data": {
            "line_token": data.get("line_token", ""),
            "line_webhook_url": data.get("line_webhook_url", ""),
            "telegram_bot_token": data.get("telegram_bot_token", ""),
            "telegram_chat_id": data.get("telegram_chat_id", ""),
            "webhook_url": data.get("webhook_url", ""),
            "events": {
                "all_web_alerts": bool(events.get("all_web_alerts", data.get("all_web_alerts", True))),
                "oil_alert": bool(events.get("oil_alert", data.get("oil_alert", True))),
                "market_alert": bool(events.get("market_alert", data.get("market_alert", True))),
                "daily_summary": bool(events.get("daily_summary", data.get("daily_summary", True))),
            },
            "schedule": {
                "daily_summary_hour": daily_hour,
                "market_alert_hour": market_hour,
            },
        },
    }


@router.patch("/external-notifications")
@limiter.limit(_GENERAL_LIMIT)
async def update_external_notifications(
    request: Request,
    payload: ExternalNotificationsUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    import json
    # This column is shared with the daily-briefing settings. Writing a fresh
    # object (the previous behaviour) deleted "daily_briefing" every time a user
    # saved their channels, so the two settings now merge instead of replacing.
    try:
        data = json.loads(current_user.external_notifications or "{}")
    except Exception:
        data = {}
    if not isinstance(data, dict):
        data = {}

    supplied = payload.model_fields_set
    for field in (
        "line_token",
        "line_webhook_url",
        "telegram_bot_token",
        "telegram_chat_id",
        "webhook_url",
    ):
        if field in supplied:
            data[field] = getattr(payload, field) or ""

    event_keys = ("all_web_alerts", "oil_alert", "market_alert", "daily_summary")
    incoming_events = payload.events if payload.events is not None else {}
    if payload.events is not None or supplied.intersection(event_keys):
        events = dict(data.get("events") or {})
        if payload.events is not None:
            events.update({k: bool(v) for k, v in incoming_events.items() if k in event_keys})
        for key in event_keys:
            if key in supplied:
                events[key] = bool(getattr(payload, key))
        data["events"] = events

    schedule_keys = ("daily_summary_hour", "market_alert_hour")
    if supplied.intersection(schedule_keys):
        schedule = dict(data.get("schedule") if isinstance(data.get("schedule"), dict) else {})
        for key in schedule_keys:
            if key in supplied:
                val = getattr(payload, key)
                if val is not None:
                    schedule[key] = int(val)
        data["schedule"] = schedule

    current_user.external_notifications = json.dumps(data, ensure_ascii=False)
    db.add(current_user)
    # Record which channel fields changed — never the token values themselves.
    changed = sorted(
        field
        for field in (
            "line_token",
            "line_webhook_url",
            "telegram_bot_token",
            "telegram_chat_id",
            "webhook_url",
            "events",
        )
        if field in supplied or (field == "events" and payload.events is not None)
    )
    await AuditService(db).log_action(
        action="UPDATE_EXTERNAL_NOTIFICATIONS",
        user_id=current_user.id,
        details=f"channels changed: {', '.join(changed) or 'none'}",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    await db.refresh(current_user)
    return {
        "result": "success",
        "message": "บันทึกการตั้งค่าการแจ้งเตือนภายนอกเรียบร้อยแล้ว",
        "data": data,
    }


@router.post("/external-notifications/test")
@limiter.limit(_GENERAL_LIMIT)
async def test_external_notification(
    request: Request,
    payload: ExternalNotificationTestRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    import httpx
    channel = payload.channel
    user_name = current_user.display_name or current_user.username or "ผู้ใช้งาน"
    test_msg = f"🔔 ทดสอบการแจ้งเตือนสำหรับคุณ {user_name} สำเร็จเรียบร้อยแล้ว!"
    # The Test button shows a preview tailored to the user's enabled widgets so
    # it matches what scheduled digests will actually deliver.
    user_with_layout = await load_profile_columns(db, current_user, "dashboard_layout")
    enabled_widgets = get_enabled_widgets(user_with_layout)
    preview_items: list[str] = []
    if "oilprice" in enabled_widgets:
        preview_items.append("  • ⚠️ แจ้งเตือนราคาน้ำมันล่วงหน้า")
    if enabled_widgets.intersection({"market", "watchlist", "finance"}):
        parts = []
        if "market" in enabled_widgets:
            parts.append("SET · ค่าเงิน · ทอง")
        if "watchlist" in enabled_widgets:
            parts.append("Watchlist")
        if "finance" in enabled_widgets:
            parts.append("รายจ่าย")
        preview_items.append(f"  • 📈 สรุปตลาด ({' · '.join(parts)})")
    if enabled_widgets.intersection({"weather", "holidays", "calendar", "notes"}):
        parts = []
        if "weather" in enabled_widgets:
            parts.append("อากาศ/PM2.5")
        if "holidays" in enabled_widgets:
            parts.append("วันหยุด")
        if "calendar" in enabled_widgets:
            parts.append("นัดหมาย")
        if "notes" in enabled_widgets:
            parts.append("To-do")
        preview_items.append(f"  • ☀️ สรุปประจำวัน ({' · '.join(parts)})")
    if "epl" in enabled_widgets:
        preview_items.append("  • ⚽ ผล/โปรแกรมพรีเมียร์ลีก")
    if not preview_items:
        preview_items.append("  • (ยังไม่ได้เปิดวิดเจ็ตที่รองรับการแจ้งเตือน)")

    test_preview = "\n".join(
        [
            "🔔 ทดสอบการแจ้งเตือน",
            "",
            f"สวัสดีคุณ {user_name}",
            "ช่องทาง Telegram เชื่อมต่อและพร้อมส่งรายงานแล้ว",
            "",
            "📋 สิ่งที่จะได้รับ (อิงจากวิดเจ็ตที่เปิดใช้งาน):",
            *preview_items,
        ]
    )

    # The card's Test button posts only `{channel}` and relies on the saved
    # settings. Without this fallback the endpoint demanded credentials in the
    # body and answered 400 forever, even for a correctly saved bot token and
    # chat id. A value typed into the form still wins over the stored one, so an
    # unsaved edit can be tested before saving.
    try:
        stored = json.loads(current_user.external_notifications or "{}")
    except Exception:
        stored = {}
    if not isinstance(stored, dict):
        stored = {}

    def setting(supplied: str | None, key: str) -> str:
        return (supplied or stored.get(key) or "").strip()

    try:
        # Redirects stay off: the SSRF check below resolves the host before the
        # request, and a redirect could point it back at an internal address.
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            if channel == "line":
                token = setting(payload.line_token, "line_token")
                webhook = setting(payload.line_webhook_url, "line_webhook_url")
                target_url = webhook if webhook.startswith(("http://", "https://")) else (
                    token if token.startswith(("http://", "https://")) else ""
                )
                if not target_url and not token:
                    raise HTTPException(status_code=400, detail="กรุณาระบุ LINE Webhook URL หรือ LINE Token")
                if target_url:
                    safe_url = await ensure_public_http_url(target_url)
                    res = await client.post(safe_url, json={"message": test_msg})
                else:
                    res = await client.post(
                        "https://notify-api.line.me/api/notify",
                        headers={"Authorization": f"Bearer {token}"},
                        data={"message": test_msg},
                    )
                if res.status_code not in (200, 204):
                    err = f"LINE API ตอบกลับสถานะ {res.status_code}"
                    return JSONResponse(status_code=400, content={"result": "error", "message": err})

            elif channel == "telegram":
                bot_token = setting(payload.telegram_bot_token, "telegram_bot_token")
                chat_id = setting(payload.telegram_chat_id, "telegram_chat_id")
                if not bot_token or not chat_id:
                    raise HTTPException(status_code=400, detail="กรุณาระบุ Telegram Bot Token และ Chat ID")
                url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
                payload_json: dict[str, Any] = {
                    "chat_id": chat_id,
                    "text": format_telegram_html(test_preview),
                    "parse_mode": "HTML",
                    "link_preview_options": {"is_disabled": True},
                }
                dashboard = absolute_app_link("/dashboard")
                if dashboard:
                    payload_json["reply_markup"] = {
                        "inline_keyboard": [[{"text": "เปิด Workspace", "url": dashboard}]]
                    }
                res = await client.post(url, json=payload_json)
                if res.status_code == 400:
                    # Same fallback as the dispatcher: markup must never cost the
                    # message.
                    res = await client.post(url, json={"chat_id": chat_id, "text": test_preview})
                if res.status_code not in (200, 204):
                    # Telegram's own description is the only way to tell a wrong
                    # token from a chat that never started the bot ("chat not
                    # found") or a bot removed from the group.
                    description = ""
                    try:
                        description = str((res.json() or {}).get("description") or "")
                    except Exception:
                        description = ""
                    err = "Telegram API: " + (
                        description or f"ตอบกลับสถานะ {res.status_code}"
                    )
                    return JSONResponse(status_code=400, content={"result": "error", "message": err})

            elif channel == "webhook":
                webhook_url = setting(payload.webhook_url, "webhook_url")
                if not webhook_url or not (webhook_url.startswith("http://") or webhook_url.startswith("https://")):
                    raise HTTPException(status_code=400, detail="กรุณาระบุ Webhook URL ที่ถูกต้อง")
                safe_url = await ensure_public_http_url(webhook_url)
                res = await client.post(safe_url, json={"content": test_msg, "text": test_msg})
                if res.status_code not in (200, 204):
                    err = f"Webhook ตอบกลับสถานะ {res.status_code}"
                    return JSONResponse(status_code=400, content={"result": "error", "message": err})

        return {"result": "success", "message": f"ส่งข้อความทดสอบไปยัง {channel.upper()} สำเร็จแล้ว!"}

    except HTTPException:
        raise
    except UnsafeURLError as e:
        return JSONResponse(status_code=400, content={"result": "error", "message": str(e)})
    except Exception as e:
        err = f"ส่งข้อความทดสอบไม่สำเร็จ: {str(e)[:100]}"
        return JSONResponse(status_code=400, content={"result": "error", "message": err})


@router.post("/external-notifications/dispatch")
@limiter.limit(_GENERAL_LIMIT)
async def dispatch_external_notification(
    request: Request,
    payload: ExternalNotificationDispatchRequest,
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    from app.services.notification_dispatcher import dispatch_event_notifications
    count = await dispatch_event_notifications(db, payload.event_type, payload.message)
    return {"result": "success", "sent_count": count}


@router.get("/web-push/vapid-key")
@limiter.limit(_GENERAL_LIMIT)
async def get_web_push_vapid_key(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.services.web_push_service import ensure_persistent_vapid_keys
    _, pub_key = await ensure_persistent_vapid_keys(db)
    return {"result": "success", "public_key": pub_key}


@router.get("/web-push")
@limiter.limit(_GENERAL_LIMIT)
async def get_web_push_subscription(
    request: Request,
    endpoint: str = "",
    current_user: User = Depends(get_current_user),
):
    raw = getattr(current_user, "web_push_subscription", None)
    subs: list[dict[str, Any]] = []
    if raw and raw.strip():
        try:
            parsed = json.loads(raw)
            subs = parsed if isinstance(parsed, list) else [parsed]
        except Exception:
            subs = []
    has_sub = bool(subs)
    target = endpoint.strip()
    device_subscribed = (
        any(isinstance(s, dict) and s.get("endpoint") == target for s in subs)
        if target
        else has_sub
    )
    return {
        "result": "success",
        "has_subscription": has_sub,
        "device_subscribed": device_subscribed,
    }


@router.post("/web-push")
@limiter.limit(_GENERAL_LIMIT)
async def save_web_push_subscription(
    request: Request,
    payload: WebPushSubscriptionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    import json
    endpoint = (payload.endpoint or "").strip()
    keys = payload.keys or {}
    if not endpoint.startswith(("http://", "https://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Push endpoint ไม่ถูกต้อง",
        )
    try:
        endpoint = await ensure_public_http_url(endpoint)
    except UnsafeURLError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    if not (keys.get("p256dh") and keys.get("auth")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ข้อมูลกุญแจของ push subscription ไม่ครบถ้วน",
        )

    # One browser per row used to be overwritten by the next device. Keep a
    # bounded list so a phone and a laptop can both receive notifications.
    existing: list[dict[str, Any]] = []
    if current_user.web_push_subscription:
        try:
            parsed = json.loads(current_user.web_push_subscription)
            existing = parsed if isinstance(parsed, list) else [parsed]
        except Exception:
            existing = []
    remaining = [sub for sub in existing if sub.get("endpoint") != endpoint]
    remaining.append({"endpoint": endpoint, "keys": keys})
    current_user.web_push_subscription = json.dumps(remaining[-5:], ensure_ascii=False)
    db.add(current_user)
    await db.commit()
    return {"result": "success", "message": "บันทึกการสมัครรับแจ้งเตือนเบราว์เซอร์สำเร็จ"}


@router.delete("/web-push")
@limiter.limit(_GENERAL_LIMIT)
async def remove_web_push_subscription(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    endpoint = ""
    try:
        body = await request.json()
        if isinstance(body, dict) and isinstance(body.get("endpoint"), str):
            endpoint = body["endpoint"].strip()
    except Exception:
        endpoint = ""

    if endpoint and current_user.web_push_subscription:
        try:
            parsed = json.loads(current_user.web_push_subscription)
            existing = parsed if isinstance(parsed, list) else [parsed]
        except Exception:
            existing = []
        remaining = [sub for sub in existing if isinstance(sub, dict) and sub.get("endpoint") != endpoint]
        current_user.web_push_subscription = (
            json.dumps(remaining, ensure_ascii=False) if remaining else None
        )
    else:
        current_user.web_push_subscription = None
    db.add(current_user)
    await db.commit()
    return {"result": "success", "message": "ยกเลิกการรับแจ้งเตือนเบราว์เซอร์สำเร็จ"}


@router.post("/web-push/test")
@limiter.limit(_GENERAL_LIMIT)
async def test_web_push(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.services.web_push_service import send_web_push_to_user

    user_name = current_user.display_name or current_user.username or "ผู้ใช้"
    title = "การแจ้งเตือน"
    body = f"ทดสอบการแจ้งเตือนสำหรับคุณ {user_name} สำเร็จ!"
    url = "/dashboard"

    sent = await send_web_push_to_user(
        db=db,
        user=current_user,
        title=title,
        body=body,
        url=url,
    )

    return {
        "result": "success",
        "message": "ส่งข้อความทดสอบแจ้งเตือนบนเบราว์เซอร์เรียบร้อยแล้ว",
        "sent_via_push_service": sent,
        "notification": {
            "title": title,
            "body": body,
            "url": url,
        },
    }
