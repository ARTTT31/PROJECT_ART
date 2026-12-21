"""Values shared by the profile endpoint modules.

The profile router was one 1,450-line file. It now has three: the core account
endpoints stay in ``profile.py``, the widget list endpoints live in
``profile_widgets.py`` and the notification-channel endpoints in
``profile_alerts.py``. The rate-limit strings and the optimistic-concurrency
guard are needed by more than one of them, so they are defined here once.
"""

from typing import Any, Optional, cast

from fastapi import HTTPException, status
from sqlalchemy import CursorResult, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.user import User

# SlowAPI "limit" strings are static decorator values, so they are built once at
# import.
_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"
_UPLOAD_LIMIT = f"{settings.RATE_LIMIT_UPLOAD_PER_MINUTE}/minute"


async def _claim_profile_version(
    user: User, base_version: Optional[int], db: AsyncSession
) -> None:
    """Refuse a whole-document write built on a version another device replaced.

    ``base_version`` is optional so an older client keeps saving; when it is sent
    and no longer matches, the write is refused with 409 plus the version to
    reload from — better than overwriting rows the caller never saw.
    """
    if base_version is not None:
        result = await db.execute(
            update(User)
            .where(User.id == user.id, User.profile_version == base_version)
            .values(profile_version=User.profile_version + 1)
        )
        if cast(CursorResult[Any], result).rowcount != 1:
            await db.refresh(user, attribute_names=["profile_version"])
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="มีข้อมูลใหม่จากอุปกรณ์อื่น กรุณาโหลดหน้าใหม่ก่อนบันทึก",
                headers={"X-Profile-Version": str(user.profile_version)},
            )
        user.profile_version = base_version + 1
        return

    user.profile_version += 1
    db.add(user)
