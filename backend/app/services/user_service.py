"""
User Service - Business logic for user management
"""

from datetime import datetime, timedelta
from typing import List, Optional, Union
from sqlalchemy import func, or_
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import defer
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.models.session import UserSession
from app.models.user import User
from app.schemas.user import UserCreate, UserRegister, UserUpdate, UserAdminUpdate, UserAdminCreate
from app.core.security import get_password_hash, verify_password
from app.core.utils import utcnow
from app.domain.quick_links import default_quick_links, parse_quick_links, serialize_quick_links


# Columns excluded from the per-request authentication lookup. They are larger
# profile payloads (avatar, preference JSON, and quick notes) only needed by the
# handful of endpoints that actually serve them.
AUTH_DEFERRED_COLUMNS = (
    "avatar",
    "quick_links",
    "dashboard_layout",
    "camera_config",
    "quick_notes",
    "finance_entries",
    "watchlist",
    "personal_reminders",
    # Both are in PROFILE_COLUMNS and were documented as deferred, but were
    # missing here: every authenticated request was dragging the (up to 400KB)
    # logo data URL and the sidebar JSON along. Endpoints that return them
    # re-select explicitly via ``load_profile_columns``.
    "workspace_logo",
    "main_menu",
    "company_holidays",
)


def _defer_profile_columns() -> list:
    """Loader options that leave the large profile columns out of the SELECT."""
    return [defer(getattr(User, name)) for name in AUTH_DEFERRED_COLUMNS]


def retention_days() -> int:
    """How long a deleted account can be restored before it is purged."""
    return max(0, settings.USER_DELETE_RETENTION_DAYS)


def purge_at(deleted_at: datetime) -> datetime:
    """When a given deletion date expires."""
    return deleted_at + timedelta(days=retention_days())


def _taken_message(base: str, existing: User) -> str:
    """Explain a taken email/username, including one that is only in the trash.

    A trashed account still owns its email and username (that is what makes a
    restore return the same identity), so the admin would otherwise see a
    plain "already in use" for a user they cannot even find in the list.
    """
    if existing.deleted_at is not None:
        return f"{base} (บัญชีอยู่ในถังขยะ — กู้คืนได้ในหน้า Admin Panel หรือรอให้ระบบลบถาวร)"
    return base


def _like_pattern(term: str) -> str:
    """Case-folded ``LIKE`` pattern for an admin search box.

    ``%`` and ``_`` are escaped so a term like ``a_b`` is a literal, not a
    wildcard, and the leading backslash is escaped first for the same reason.
    """
    escaped = (
        term.strip()
        .lower()
        .replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
    return f"%{escaped}%"


class UserService:
    """Service for user-related operations"""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_user_by_id(self, user_id: int) -> Optional[User]:
        """Get user by ID (full row, including the large profile columns)"""
        result = await self.db.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def get_user_for_auth(self, user_id: int) -> Optional[User]:
        """Get the columns authentication needs, without the large profile ones.

        ``resolve_user_from_token`` runs on every authenticated request but only
        reads ``is_active`` / ``is_locked`` / ``role``. Dragging the avatar and
        100KB JSON blobs along would transfer unnecessary data on every request,
        so they are deferred here and re-selected explicitly by the endpoints that serve
        them (see ``app.api.dependencies.load_profile_columns``).
        """
        result = await self.db.execute(
            select(User).options(*_defer_profile_columns()).where(User.id == user_id)
        )
        return result.scalar_one_or_none()

    async def get_user_for_auth_by_email(self, email: str) -> Optional[User]:
        """Email-keyed counterpart of :meth:`get_user_for_auth`."""
        result = await self.db.execute(
            select(User)
            .options(*_defer_profile_columns())
            .where(User.email == email.lower())
        )
        return result.scalar_one_or_none()

    async def get_user_for_auth_with_session(
        self, user_id: int, session_id: str
    ) -> Optional[User]:
        """Resolve the user only while its access-token session is still live.

        Access tokens carry the session id that issued them. Checking it here
        (in the same query as the user lookup, so logout does not add a second
        database round-trip) is what makes a logout, password change, or
        admin deactivation take effect immediately for an already-issued access
        token instead of waiting for its 30-minute expiry.
        """
        now = utcnow()
        result = await self.db.execute(
            select(User)
            .join(UserSession, UserSession.user_id == User.id)
            .options(*_defer_profile_columns())
            .where(
                User.id == user_id,
                UserSession.session_id == session_id,
                UserSession.user_id == user_id,
                UserSession.is_active.is_(True),
                or_(
                    UserSession.expires_at.is_(None),
                    UserSession.expires_at > now,
                ),
            )
        )
        return result.scalar_one_or_none()

    async def get_user_by_email(self, email: str) -> Optional[User]:
        """Get user by email"""
        result = await self.db.execute(select(User).where(User.email == email.lower()))
        return result.scalar_one_or_none()

    async def get_user_by_username(self, username: str) -> Optional[User]:
        """Get user by username"""
        result = await self.db.execute(select(User).where(User.username == username))
        return result.scalar_one_or_none()

    async def get_user_by_email_or_username(
        self, username_or_email: str
    ) -> Optional[User]:
        """Get user by email or username"""
        result = await self.db.execute(
            select(User).where(
                (User.email == username_or_email.lower())
                | (User.username == username_or_email)
            )
        )
        return result.scalar_one_or_none()

    def _user_filters(
        self,
        q: Optional[str] = None,
        role: Optional[str] = None,
        is_active: Optional[bool] = None,
        only_deleted: bool = False,
    ) -> list:
        """WHERE clauses shared by the admin list and its total count.

        Accounts in the trash are excluded by default — every listing has to
        agree on that, otherwise the paging numbers disagree with the rows.
        """
        conditions: List[ColumnElement[bool]] = (
            [User.deleted_at.is_not(None)] if only_deleted else [User.deleted_at.is_(None)]
        )

        if q and q.strip():
            pattern = _like_pattern(q)
            conditions.append(
                or_(
                    func.lower(User.email).like(pattern, escape="\\"),
                    func.lower(User.username).like(pattern, escape="\\"),
                    func.lower(User.name).like(pattern, escape="\\"),
                    func.lower(User.display_name).like(pattern, escape="\\"),
                )
            )

        if role:
            conditions.append(User.role == role)

        if is_active is not None:
            conditions.append(User.is_active == is_active)

        return conditions

    async def get_users(
        self,
        skip: int = 0,
        limit: int = 100,
        q: Optional[str] = None,
        role: Optional[str] = None,
        is_active: Optional[bool] = None,
        only_deleted: bool = False,
    ) -> List[User]:
        """Get list of users with search, filters and pagination."""
        result = await self.db.execute(
            select(User)
            .where(*self._user_filters(q=q, role=role, is_active=is_active, only_deleted=only_deleted))
            .order_by(User.id)
            .offset(skip)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def count_users(
        self,
        q: Optional[str] = None,
        role: Optional[str] = None,
        is_active: Optional[bool] = None,
        only_deleted: bool = False,
    ) -> int:
        """Total rows matching the same filters as :meth:`get_users`."""
        result = await self.db.execute(
            select(func.count(User.id)).where(
                *self._user_filters(q=q, role=role, is_active=is_active, only_deleted=only_deleted)
            )
        )
        return int(result.scalar() or 0)

    async def create_user(
        self,
        user_create: Union[UserCreate, UserRegister],
        role: str = "user",
        *,
        is_active: bool = True,
        status: Optional[str] = None,
    ) -> User:
        """
        Create new user

        Args:
            user_create: User creation data
            role: Role assigned by the SERVER — callers must not be able to
                choose it from unauthenticated endpoints (defaults to "user")
            is_active: Whether the account can sign in immediately. The approval
                flow creates the row inactive so no login path can reach it.
            status: Registration status (``pending`` / ``rejected`` / None).
                Only records *why* an inactive account is inactive.

        Returns:
            Created user

        Raises:
            ValueError: If email already exists
        """
        # Check if email already exists
        existing_user = await self.get_user_by_email(user_create.email)
        if existing_user:
            raise ValueError(_taken_message("อีเมลนี้ถูกใช้งานแล้ว", existing_user))

        # Create new user
        hashed_password = get_password_hash(user_create.password)

        db_user = User(
            email=user_create.email.lower(),
            hashed_password=hashed_password,
            name=user_create.name,
            role=role,
            is_active=is_active,
            status=status,
        )

        self.db.add(db_user)
        await self.db.commit()
        await self.db.refresh(db_user)

        return db_user

    async def resubmit_registration(
        self, user: User, payload: UserRegister
    ) -> User:
        """Put a refused sign-up request back in the approval queue.

        The row is reused (so the same person keeps one account) and the password
        is replaced: it is the only secret the new request carries.
        """
        user.name = payload.name
        user.hashed_password = get_password_hash(payload.password)
        user.is_active = False
        user.status = "pending"
        user.updated_at = utcnow()

        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def get_pending_users(self, skip: int = 0, limit: int = 100) -> List[User]:
        """Accounts waiting for an admin decision, oldest request first."""
        result = await self.db.execute(
            select(User)
            .where(User.status == "pending", User.deleted_at.is_(None))
            .order_by(User.created_at)
            .offset(skip)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def count_pending_users(self) -> int:
        """Total number of accounts waiting for an admin decision."""
        result = await self.db.execute(
            select(func.count(User.id)).where(
                User.status == "pending", User.deleted_at.is_(None)
            )
        )
        return int(result.scalar() or 0)

    async def get_active_admins(self) -> List[User]:
        """Admins who can still act — the audience for a new sign-up request.

        Trashed and deactivated admins are excluded: mailing someone who has
        already lost the permission only creates a support question.
        """
        result = await self.db.execute(
            select(User)
            .where(
                User.role == "admin",
                User.is_active.is_(True),
                User.deleted_at.is_(None),
            )
            .order_by(User.id)
        )
        return list(result.scalars().all())

    async def approve_user(self, user_id: int) -> Optional[User]:
        """Approve a sign-up request, making the account usable.

        Returns the updated user, or ``None`` when the request is not pending
        (unknown id, already decided, or in the trash).
        """
        user = await self.get_user_by_id(user_id)
        if not user or user.deleted_at is not None or user.status != "pending":
            return None

        user.status = "active"
        user.is_active = True
        user.updated_at = utcnow()
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def reject_user(self, user_id: int) -> Optional[User]:
        """Refuse a sign-up request. The row stays so the decision is visible and
        the address cannot be re-registered from under the admin.

        Returns the updated user, or ``None`` when the request is not pending.
        """
        user = await self.get_user_by_id(user_id)
        if not user or user.deleted_at is not None or user.status != "pending":
            return None

        user.status = "rejected"
        user.is_active = False
        user.updated_at = utcnow()
        # No session should exist yet, but refusing a request must never leave
        # one behind if it somehow does.
        await self.revoke_sessions(user_id)
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def count_active_admins(self, exclude_user_id: Optional[int] = None) -> int:
        """How many usable admins remain (optionally ignoring one account).

        Backs the "last admin" guard: demoting, disabling, locking or deleting
        the only remaining admin would leave the deployment with nobody able to
        manage it, and no way back in through the UI.
        """
        conditions: List[ColumnElement[bool]] = [
            User.role == "admin",
            User.is_active.is_(True),
            User.is_locked.is_(False),
            User.deleted_at.is_(None),
        ]
        if exclude_user_id is not None:
            conditions.append(User.id != exclude_user_id)

        result = await self.db.execute(
            select(func.count(User.id)).where(*conditions)
        )
        return int(result.scalar() or 0)

    async def admin_create_user(self, user_create: UserAdminCreate) -> User:
        """
        Create new user by administrator
        """
        # Every account needs an address. Refusing an empty one here (rather
        # than trusting the request schema alone) keeps the row reachable no
        # matter who calls this — an e-mail-less account has no password reset
        # and prints a gap everywhere its address is shown.
        email = (user_create.email or "").strip().lower()
        if not email:
            raise ValueError("ต้องระบุอีเมลสำหรับบัญชีใหม่")

        # Check if username already exists
        existing_username = await self.get_user_by_username(user_create.username)
        if existing_username:
            raise ValueError(_taken_message("ชื่อผู้ใช้นี้ถูกใช้งานแล้ว", existing_username))

        # Check if email already exists
        existing_email = await self.get_user_by_email(email)
        if existing_email:
            raise ValueError(_taken_message("อีเมลนี้ถูกใช้งานแล้ว", existing_email))

        hashed_password = get_password_hash(user_create.password)

        db_user = User(
            username=user_create.username,
            display_name=user_create.display_name,
            name=user_create.display_name,  # Set name to display_name as well for backward compatibility
            email=email,
            hashed_password=hashed_password,
            role=user_create.role or "user",
            accessible_pages=user_create.accessible_pages,
            # Start with the shortcuts this role can actually use instead of an
            # empty list (a browser gives a new profile nothing at all).
            quick_links=default_quick_links(
                user_create.role or "user", user_create.accessible_pages
            ),
        )

        try:
            self.db.add(db_user)
            await self.db.commit()
            await self.db.refresh(db_user)
        except IntegrityError:
            await self.db.rollback()
            raise ValueError("ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานแล้ว")

        return db_user

    async def update_user(self, user_id: int, user_update: UserUpdate) -> User:
        """
        Update user profile

        Args:
            user_id: User ID to update
            user_update: Update data

        Returns:
            Updated user

        Raises:
            ValueError: If user not found or email already exists
        """
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        # Check if new email already exists. Changing the address invalidates
        # its previous verification: the new mailbox has not proved ownership
        # yet, so password-reset/notification mail must not treat it as trusted.
        if user_update.email and user_update.email.lower() != (user.email or "").lower():
            existing_user = await self.get_user_by_email(user_update.email)
            if existing_user:
                raise ValueError("อีเมลนี้ถูกใช้งานแล้ว")
            user.email = user_update.email.lower()
            user.email_verified_at = None

        # Update fields
        if user_update.name is not None:
            user.name = user_update.name
        if user_update.avatar is not None:
            user.avatar = user_update.avatar
        if user_update.quick_links is not None:
            user.quick_links = serialize_quick_links(user_update.quick_links)
        if user_update.dashboard_layout is not None:
            user.dashboard_layout = user_update.dashboard_layout
        if user_update.camera_config is not None:
            user.camera_config = user_update.camera_config

        user.updated_at = utcnow()

        await self.db.commit()
        await self.db.refresh(user)

        return user

    async def change_password(
        self, user_id: int, old_password: str, new_password: str
    ) -> bool:
        """
        Change user password

        Args:
            user_id: User ID
            old_password: Current password
            new_password: New password

        Returns:
            True if successful, False if old password is incorrect
        """
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        # Verify old password
        if not verify_password(old_password, user.hashed_password):
            return False

        # Update password
        user.hashed_password = get_password_hash(new_password)
        user.updated_at = utcnow()

        await self.db.commit()

        return True

    async def update_avatar(self, user_id: int, avatar_base64: str) -> None:
        """Update user avatar"""
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        user.avatar = avatar_base64
        user.updated_at = utcnow()

        await self.db.commit()

    async def update_quick_links(self, user_id: int, quick_links: str) -> list[dict]:
        """Replace the account's shortcuts and return what was actually stored.

        Validation happens here rather than in the endpoint so the other writer
        (``update_user`` from ``PUT /profile/me``) cannot bypass it: both paths
        run the same sanitiser that drops unsupported URL schemes, duplicate
        ids and entries past the cap.
        """
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        cleaned = parse_quick_links(quick_links)
        user.quick_links = serialize_quick_links(cleaned)
        user.updated_at = utcnow()

        await self.db.commit()
        return cleaned

    async def update_main_menu(self, user_id: int, main_menu: str) -> None:
        """Replace the account's sidebar menu config (order + visibility)."""
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        user.main_menu = main_menu
        user.updated_at = utcnow()

        await self.db.commit()

    async def update_dashboard_layout(self, user_id: int, dashboard_layout: str) -> None:
        """Update user dashboard layout"""
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        user.dashboard_layout = dashboard_layout
        user.updated_at = utcnow()

        await self.db.commit()

    async def update_camera_config(self, user_id: int, camera_config: str) -> None:
        """Update user camera configuration"""
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")

        user.camera_config = camera_config
        user.updated_at = utcnow()

        await self.db.commit()

    async def delete_user(self, user_id: int) -> bool:
        """
        Delete user permanently

        Args:
            user_id: User ID to delete

        Returns:
            True if deleted, False if not found
        """
        user = await self.get_user_by_id(user_id)
        if not user:
            return False

        await self.db.delete(user)
        await self.db.commit()

        return True

    async def revoke_sessions(
        self, user_id: int, *, except_session_id: Optional[str] = None
    ) -> int:
        """Drop a user's session rows, optionally keeping the current one.

        Keeping ``except_session_id`` lets a password change revoke every other
        device while the tab that made the change keeps working. The access
        token embeds ``sid``, so the deleted rows stop working immediately.
        """
        statement = select(UserSession).where(UserSession.user_id == user_id)
        if except_session_id:
            statement = statement.where(UserSession.session_id != except_session_id)
        sessions = (await self.db.execute(statement)).scalars().all()

        for session in sessions:
            await self.db.delete(session)

        return len(sessions)

    async def soft_delete_user(self, user_id: int) -> Optional[User]:
        """Move a user to the trash.

        The account is hidden from every listing, locked out and its sessions
        are revoked, but the row survives so the admin can restore it inside
        the retention window and so ``audit_logs.user_id`` stays resolvable.

        Returns the updated user, or ``None`` when there is no live account
        with that ID (already deleted counts as absent).
        """
        user = await self.get_user_by_id(user_id)
        if not user or user.deleted_at is not None:
            return None

        now = utcnow()
        user.deleted_at = now
        # Being in the trash has to mean being locked out: ``is_active`` is what
        # the login flow and every authenticated request check, and a token
        # issued before the deletion must stop working.
        user.is_active = False
        user.updated_at = now
        await self.revoke_sessions(user_id)
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def restore_user(self, user_id: int) -> Optional[User]:
        """Bring a trashed account back.

        Returns the restored user, or ``None`` when it is not in the trash.
        """
        user = await self.get_user_by_id(user_id)
        if not user or user.deleted_at is None:
            return None

        user.deleted_at = None
        user.is_active = True
        user.updated_at = utcnow()
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def get_deleted_users(self, skip: int = 0, limit: int = 100) -> List[User]:
        """List trashed accounts, most recently deleted first."""
        result = await self.db.execute(
            select(User)
            .where(User.deleted_at.is_not(None))
            .order_by(User.deleted_at.desc())
            .offset(skip)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def purge_expired_users(self, retention: Optional[int] = None) -> int:
        """Permanently remove trashed accounts whose window has elapsed.

        Called from the admin endpoints (there is no cron in this deployment),
        so a trashed account leaves the database the next time an admin opens
        the panel. Returns how many rows were purged.
        """
        days = retention_days() if retention is None else max(0, retention)
        cutoff = utcnow() - timedelta(days=days)

        result = await self.db.execute(
            select(User).where(User.deleted_at.is_not(None), User.deleted_at <= cutoff)
        )
        expired = list(result.scalars().all())
        if not expired:
            return 0

        for user in expired:
            # ORM delete so the sessions relationship cascades: the sessions FK
            # has no ON DELETE rule, so a raw DELETE would violate it.
            await self.db.delete(user)
        await self.db.commit()
        return len(expired)

    async def update_last_login(
        self,
        user_id: int,
        ip_address: Optional[str] = None,
        device: Optional[str] = None,
    ) -> None:
        """Update user's last login timestamp and metadata"""
        user = await self.get_user_by_id(user_id)
        if user:
            user.last_login = utcnow()
            if ip_address:
                user.last_login_ip = ip_address
            if device:
                user.last_login_device = device
            await self.db.commit()

    async def admin_update_user(
        self, user_id: int, user_update: UserAdminUpdate
    ) -> User:
        """
        Update user information as admin
        """
        user = await self.get_user_by_id(user_id)
        if not user:
            raise ValueError("ไม่พบผู้ใช้")
        if user.deleted_at is not None:
            raise ValueError("บัญชีนี้อยู่ในถังขยะ — กู้คืนก่อนแก้ไขข้อมูล")

        # Check if new email already exists
        if user_update.email and user_update.email != user.email:
            existing_user = await self.get_user_by_email(user_update.email)
            if existing_user:
                raise ValueError(_taken_message("อีเมลนี้ถูกใช้งานแล้ว", existing_user))
            user.email = user_update.email.lower()

        # Update fields
        if user_update.name is not None:
            user.name = user_update.name
            user.display_name = user_update.name  # Sync display_name with name
        if user_update.role is not None:
            user.role = user_update.role
        if user_update.accessible_pages is not None:
            user.accessible_pages = user_update.accessible_pages
        if user_update.is_active is not None:
            user.is_active = user_update.is_active
            # Switching an account back on through the ordinary edit form is the
            # same decision as pressing approve: clear the sign-up state so the
            # badge stops claiming a usable account is still waiting.
            if user_update.is_active:
                user.status = "active"
        if user_update.is_locked is not None:
            user.is_locked = user_update.is_locked
            if not user_update.is_locked:
                user.locked_until = None
                user.failed_login_attempts = 0
        if user_update.password is not None and user_update.password != "":
            user.hashed_password = get_password_hash(user_update.password)

        should_revoke = (
            user_update.is_active is False
            or user_update.is_locked is True
            or (user_update.password is not None and user_update.password != "")
        )
        if should_revoke:
            await self.revoke_sessions(user_id)

        user.updated_at = utcnow()
        await self.db.commit()
        await self.db.refresh(user)
        return user
