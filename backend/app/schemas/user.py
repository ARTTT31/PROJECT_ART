"""
User Schemas
"""

from typing import Literal, Optional
from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.brand_logo import clean_logo_value


class UserBase(BaseModel):
    """Base user schema"""

    email: EmailStr
    name: str = Field(..., min_length=1, max_length=255)


class UserRegister(UserBase):
    """Schema for SELF-registration via the unauthenticated /auth/register endpoint.

    Same fields as ``UserCreate`` but WITHOUT a role — server code always assigns
    the    "user" role, so an anonymous caller cannot create an admin.
    """

    password: str = Field(..., min_length=8, max_length=100)
    # ``turnstile_token`` is only required when Turnstile is configured for the
    # deployment. There is deliberately no terms/consent field: the deployment
    # has no /terms or /privacy page, so a checkbox would record an agreement
    # the user was never able to read.
    turnstile_token: Optional[str] = Field(None, max_length=4096)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class UserCreate(UserBase):
    """Schema for creating a new user (admin-only endpoints only).

    Do NOT use this schema for the public /auth/register route — use
    ``UserRegister`` there, so the caller cannot choose their own role.
    """

    password: str = Field(..., min_length=8, max_length=100)
    role: Literal["user", "admin"] = "user"

    @field_validator("password")
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class UserLogin(BaseModel):
    """Schema for user login"""

    email: str = Field(..., max_length=254)  # RFC max + length-bound log/audit use
    password: str = Field(..., min_length=1, max_length=100)
    session_id: Optional[str] = Field(None, max_length=64)
    user_agent: Optional[str] = Field(None, max_length=500)  # matches DB column
    device_label: Optional[str] = Field(None, max_length=255)  # matches DB column
    # Second factor. Absent on the first attempt for a 2FA account (the API
    # answers ``totp_required``), then sent together with the same credentials.
    totp_code: Optional[str] = Field(None, max_length=10)
    recovery_code: Optional[str] = Field(None, max_length=32)
    # Trust device for 30 days so subsequent logins skip 2FA on this device
    trust_device: bool = False


class TwoFactorCodeRequest(BaseModel):
    """A 6-digit code from the authenticator app."""

    code: str = Field(..., min_length=6, max_length=10)


class TwoFactorDisableRequest(BaseModel):
    """Turning 2FA off re-proves password ownership."""

    password: str = Field(..., min_length=1, max_length=100)
    code: Optional[str] = Field(None, max_length=10)


class ForgotPasswordRequest(BaseModel):
    """Ask for a reset link. The response never reveals whether the address exists."""

    email: EmailStr


class ResetPasswordRequest(BaseModel):
    """Redeem a reset link. The token is single-use and short-lived."""

    token: str = Field(..., min_length=16, max_length=128)
    password: str = Field(..., min_length=8, max_length=100)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class VerifyEmailRequest(BaseModel):
    """Redeem an email-verification link."""

    token: str = Field(..., min_length=16, max_length=128)


class ResendVerificationRequest(BaseModel):
    """Ask for a fresh verification email."""

    email: EmailStr


class SelfDeleteRequest(BaseModel):
    """Deleting your own account requires the password one more time."""

    password: str = Field(..., min_length=1, max_length=100)


class UserUpdate(BaseModel):
    """Schema for updating your OWN profile.

    Deliberately has no ``role``, ``is_active``, ``is_locked`` or
    ``accessible_pages``: those are authorization fields, and a self-service
    endpoint must not be a way to grant yourself more access. Admin changes go
    through ``UserAdminUpdate`` and the admin-only endpoints.
    """

    name: Optional[str] = Field(None, min_length=1, max_length=255)
    email: Optional[EmailStr] = None
    # This endpoint must not be a way around the dedicated endpoints' caps. The
    # avatar cap matches the 1MB upload path after base64 expansion; the three
    # JSON blobs match their dedicated schemas. Without these, a caller could
    # persist megabytes that every /profile/me response then loads.
    avatar: Optional[str] = Field(None, max_length=2_000_000)
    quick_links: Optional[str] = Field(None, max_length=100_000)
    dashboard_layout: Optional[str] = Field(None, max_length=100_000)
    camera_config: Optional[str] = Field(None, max_length=100_000)


class UserAdminUpdate(BaseModel):
    """Schema for admin updating user"""

    name: Optional[str] = Field(None, min_length=1, max_length=255)
    email: Optional[EmailStr] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    is_locked: Optional[bool] = None
    accessible_pages: Optional[str] = Field(None, max_length=10_000)
    password: Optional[str] = Field(None, min_length=8, max_length=100)


class UserQuickLinksUpdate(BaseModel):
    """Schema for updating user quick links"""

    quick_links: str = Field(..., min_length=0, max_length=100_000)
    # Version the client last saw; a stale one is refused with 409.
    base_version: Optional[int] = None


class UserMainMenuUpdate(BaseModel):
    """Schema for updating the sidebar menu config (JSON array as text)"""

    main_menu: str = Field(..., min_length=0, max_length=20_000)
    base_version: Optional[int] = None


class UserDashboardLayoutUpdate(BaseModel):
    """Schema for updating user dashboard layout"""

    dashboard_layout: str = Field(..., min_length=0, max_length=100_000)
    base_version: Optional[int] = None


class UserCameraConfigUpdate(BaseModel):
    """Schema for updating user camera configuration"""

    camera_config: str = Field(..., min_length=0, max_length=100_000)
    base_version: Optional[int] = None


class ExternalNotificationsUpdate(BaseModel):
    line_token: Optional[str] = Field(None, max_length=200)
    line_webhook_url: Optional[str] = Field(None, max_length=500)
    telegram_bot_token: Optional[str] = Field(None, max_length=200)
    telegram_chat_id: Optional[str] = Field(None, max_length=100)
    webhook_url: Optional[str] = Field(None, max_length=500)
    all_web_alerts: bool = True
    oil_alert: bool = True
    market_alert: bool = True
    daily_summary: bool = True
    events: Optional[dict[str, bool]] = None
    daily_summary_hour: Optional[int] = Field(None, ge=0, le=23)
    market_alert_hour: Optional[int] = Field(None, ge=0, le=23)


class ExternalNotificationTestRequest(BaseModel):
    channel: str = Field(..., pattern="^(line|telegram|webhook)$")
    line_token: Optional[str] = None
    line_webhook_url: Optional[str] = None
    telegram_bot_token: Optional[str] = None
    telegram_chat_id: Optional[str] = None
    webhook_url: Optional[str] = None


class WorkspaceBrandingUpdate(BaseModel):
    """Per-user workspace branding (name / tagline / logo).

    Omitted fields are left untouched; an empty string clears the override so
    the account falls back to the workspace-wide branding. No ``role`` or other
    authorization field: this only personalises what the sidebar shows.
    """

    workspace_name: Optional[str] = Field(None, max_length=100)
    workspace_tagline: Optional[str] = Field(None, max_length=200)
    # Same cap as the global logo: a 256px WebP data URL is tens of KB.
    workspace_logo: Optional[str] = Field(None, max_length=400_000)

    @field_validator("workspace_logo")
    @classmethod
    def validate_logo(cls, value: Optional[str]) -> Optional[str]:
        return clean_logo_value(value)


class WorkspaceBrandingResponse(BaseModel):
    """What an account personalised; empty means "use the workspace value"."""

    user_id: Optional[int] = None
    workspace_name: Optional[str] = ""
    workspace_tagline: Optional[str] = ""
    workspace_logo: Optional[str] = ""


MAX_QUICK_NOTES = 50


class QuickNote(BaseModel):
    """One item of the dashboard "โน้ตด่วน / To-do วันนี้" list.

    ``id`` is generated by the browser (it only has to be unique inside one
    account's list); ``text`` is bounded so a single note cannot grow into a
    paragraph and push the whole list past the column's practical size.
    """

    id: str = Field(..., min_length=1, max_length=64)
    text: str = Field(..., min_length=1, max_length=200)
    done: bool = False


class QuickNotesUpdate(BaseModel):
    """Replace the whole list — the widget always saves its current state."""

    notes: list[QuickNote] = Field(default_factory=list, max_length=MAX_QUICK_NOTES)
    base_version: Optional[int] = None


class QuickNotesResponse(BaseModel):
    """The account's notes; an account that never used the widget gets []"""

    notes: list[QuickNote] = Field(default_factory=list)


class FinanceEntry(BaseModel):
    """One income/expense row of the dashboard finance widget."""

    id: str = Field(..., min_length=1, max_length=64)
    type: Literal["income", "expense"]
    label: str = Field("", max_length=60)
    amount: float = Field(..., gt=0, le=1_000_000_000, allow_inf_nan=False)
    # Local calendar day (YYYY-MM-DD); the widget groups by day, not by instant.
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    # Free-text spending category ("อาหาร", "เดินทาง", ...). Optional: rows
    # saved before categories existed simply have no value.
    category: Optional[str] = Field(None, max_length=40)

    @field_validator("date")
    @classmethod
    def validate_calendar_date(cls, value: str) -> str:
        """Reject well-shaped but impossible days (2026-02-31) at the edge.

        The JSON reader also validates stored rows, but a bad request should
        return 422 instead of being silently dropped from the saved list.
        """
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("date must be a real calendar day") from exc
        return value


class FinanceUpdate(BaseModel):
    """Replace the whole entry list — the widget saves its current state."""

    entries: list[FinanceEntry] = Field(default_factory=list, max_length=2000)
    # Monthly spending budget; omitted/null leaves the stored value untouched
    # only when the client never sends the field — the widget always sends it so
    # clearing the input clears the budget.
    budget: Optional[float] = Field(None, ge=0, le=1_000_000_000, allow_inf_nan=False)
    # Rows this client just deleted. Recorded as tombstones so another device
    # holding an older copy cannot write them back with its next full-list save.
    deleted_ids: list[str] = Field(default_factory=list, max_length=2000)
    base_version: Optional[int] = None


class FinanceResponse(BaseModel):
    entries: list[FinanceEntry] = Field(default_factory=list)
    budget: Optional[float] = None
    # Deletions recorded for this account (newest first), omitted when empty so
    # the payload of an untouched account stays byte-identical.
    deleted_ids: Optional[list[str]] = None


class WatchlistItem(BaseModel):
    """A symbol followed by the watchlist widget (e.g. PTT.BK, BTC-USD)."""

    # Same character set the serializer accepts; a malformed symbol is a 422
    # instead of silently disappearing from the saved list.
    symbol: str = Field(..., min_length=1, max_length=24, pattern=r"^[A-Za-z0-9.^=\-]+$")
    label: Optional[str] = Field(None, max_length=40)

    @field_validator("symbol", mode="before")
    @classmethod
    def normalise_symbol(cls, value: object) -> object:
        """Trim and upper-case before the character-set check runs."""
        return value.strip().upper() if isinstance(value, str) else value


class WatchlistUpdate(BaseModel):
    symbols: list[WatchlistItem] = Field(default_factory=list, max_length=30)
    base_version: Optional[int] = None


class WatchlistResponse(BaseModel):
    symbols: list[WatchlistItem] = Field(default_factory=list)


class UserPasswordChange(BaseModel):
    """Schema for changing password"""

    old_password: str
    new_password: str = Field(..., min_length=8, max_length=100)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v):
        if len(v) < 8:
            raise ValueError("New password must be at least 8 characters")
        return v


class UserAdminCreate(BaseModel):
    """Schema for admin creating a new user"""

    username: str = Field(..., min_length=3, max_length=255)
    display_name: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=8, max_length=100)
    # Required: an account without an address cannot receive a password reset
    # or a verification link, and every screen that prints the user's e-mail
    # shows a gap. Signing in by username is still allowed — that is a login
    # convenience, not a reason to store a row nobody can reach.
    email: EmailStr
    role: Optional[str] = "user"
    # Same JSON-as-text shape the admin edit form uses, so the new account can
    # be set up with its page access in one step (NULL means "all pages").
    accessible_pages: Optional[str] = Field(None, max_length=100_000)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class UserResponse(BaseModel):
    """Schema for user response"""

    id: int
    email: Optional[str] = None
    username: Optional[str] = None
    display_name: Optional[str] = None
    name: str
    role: str
    avatar: Optional[str] = None
    quick_links: Optional[str] = None
    dashboard_layout: Optional[str] = None
    camera_config: Optional[str] = None
    accessible_pages: Optional[str] = None
    # Channel tokens / push keys are deliberately absent: this schema is also
    # returned for every account by the admin list, and those values are
    # per-user secrets. The owning account reads them from
    # /profile/external-notifications and /profile/web-push instead.
    # Sign-up lifecycle: None (normal account), "pending", "rejected".
    status: Optional[str] = None
    # Address confirmation; None only for accounts that never confirmed.
    email_verified_at: Optional[datetime] = None
    is_active: bool
    # Read from the model's `two_factor_enabled` property, so the admin console
    # can offer a reset only for accounts that actually use a second factor.
    two_factor_enabled: bool = False
    # Bumped by every whole-document profile write; clients echo it as
    # `base_version` so a stale save is refused instead of overwriting.
    profile_version: int = 0
    last_login: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    # Set while the account sits in the trash (see the admin restore endpoint).
    deleted_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AdminUserResponse(UserResponse):
    """A user row in the admin table, plus how many devices are signed in.

    ``active_sessions`` is counted per request/page (the admin list is small),
    so the panel can show an online dot without a second round trip.
    """

    active_sessions: int = 0
    last_activity: Optional[datetime] = None


class UserTrashResponse(UserResponse):
    """A soft-deleted account, with how long it can still be restored."""

    days_remaining: int
    purge_at: datetime


class ActiveSessionResponse(BaseModel):
    """One signed-in device, joined to the account that owns it (admin view)."""

    id: int
    session_id: str
    user_id: int
    email: Optional[str] = None
    username: Optional[str] = None
    name: Optional[str] = None
    role: str
    device_label: Optional[str] = None
    user_agent: Optional[str] = None
    ip_address: Optional[str] = None
    is_active: bool
    is_online: bool = False
    last_activity: Optional[datetime] = None
    created_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None


class ExternalNotificationDispatchRequest(BaseModel):
    event_type: str = Field(..., pattern="^(oil_alert|market_alert|daily_summary)$")
    message: str = Field(..., min_length=1, max_length=2000)


class WebPushSubscriptionRequest(BaseModel):
    endpoint: str = Field(..., max_length=1500)
    keys: dict[str, str] = Field(default_factory=dict)


MAX_FUEL_HISTORY = 50


class FuelHistoryEntry(BaseModel):
    """One saved refuel or trip calculation from FuelCalcWidget."""

    id: str = Field(..., min_length=1, max_length=64)
    mode: Literal["efficiency", "trip"]
    createdAt: str = Field(..., min_length=1, max_length=64)
    amount: Optional[float] = Field(None, ge=0, le=1_000_000_000, allow_inf_nan=False)
    pricePerLiter: float = Field(..., ge=0, le=10_000, allow_inf_nan=False)
    distance: float = Field(..., ge=0, le=1_000_000, allow_inf_nan=False)
    liters: float = Field(..., ge=0, le=100_000, allow_inf_nan=False)
    kmPerLiter: float = Field(..., ge=0, le=10_000, allow_inf_nan=False)
    bahtPerKm: float = Field(..., ge=0, le=100_000, allow_inf_nan=False)
    totalCost: float = Field(..., ge=0, le=1_000_000_000, allow_inf_nan=False)
    note: Optional[str] = Field(None, max_length=60)


class FuelHistoryUpdate(BaseModel):
    """Replace the account's saved fuel history list."""

    entries: list[FuelHistoryEntry] = Field(
        default_factory=list, max_length=MAX_FUEL_HISTORY
    )
    base_version: Optional[int] = None


class FuelHistoryResponse(BaseModel):
    """The account's saved fuel history list."""

    entries: list[FuelHistoryEntry] = Field(default_factory=list)
