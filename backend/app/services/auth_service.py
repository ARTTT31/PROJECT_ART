"""
Authentication Service - Business logic for authentication
"""

import json
import logging
import time
from typing import Any, Dict, Optional, Tuple, Union
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from fastapi import HTTPException, status
from datetime import datetime, timedelta, timezone
import uuid

from app.models.user import User
from app.models.session import UserSession
from app.models.trusted_device import TrustedDevice
from app.schemas.user import UserCreate, UserRegister
from app.schemas.token import Token
from app.core.security import (
    verify_password,
    get_password_hash,
    create_access_token,
    create_refresh_token,
    decode_token,
    new_refresh_jti,
    create_trusted_device_token,
    read_trusted_device_token,
    get_user_2fa_salt,
)
from app.core.config import settings
from app.core.totp import (
    load_recovery_hashes,
    match_recovery_code,
    verify as verify_totp,
)
from app.core.utils import sha256_hex, utcnow
from app.services.user_service import UserService


logger = logging.getLogger(__name__)

# How often a skip-the-code sign-in is worth its own audit row. Every sign-in
# already writes LOGIN_SUCCESS, so ``TRUSTED_DEVICE_USED`` only has to explain
# the missing code; once a day per device is enough for that.
_TRUSTED_DEVICE_AUDIT_INTERVAL = timedelta(hours=24)


# ── Refresh-token rotation (T19) ─────────────────────────────────────────
# How long the just-rotated refresh token keeps working. Two tabs of the same
# session refresh at the same moment, and the loser of that race presents the
# jti the winner just rotated away from; inside this window it is treated as a
# concurrent refresh, outside it as a replay.
REFRESH_GRACE_SECONDS = 30


# ── Login brute-force backoff (T12) ──────────────────────────────────────
# Failures are tracked per (lowercased identifier, source IP). It deliberately
# does NOT set user.is_locked: a purely per-user counter lets anyone lock any
# victim out of their account just by entering wrong passwords from another
# machine. Backoff expires on its own and is cleared by a successful check.
_BACKOFF_MAX_FAILURES = 5
_BACKOFF_SECONDS = 300.0
_BACKOFF_MAX_ENTRIES = 10_000
_login_backoff: Dict[Tuple[str, Optional[str]], Tuple[float, float]] = {}

# ── Shared (Redis) backoff backend (T20) ─────────────────────────────────
# The in-process counter above only throttles the instance that saw the
# failures, so behind a load balancer an attacker gets _BACKOFF_MAX_FAILURES
# fresh attempts per instance. When a Redis URI is configured (SLOWAPI_STORAGE_URI
# or WS_BROADCAST_REDIS_URL) the counter is kept there instead, keyed by
# IP + sha256(identifier) so the identifier is not readable in Redis. Every
# Redis failure falls OPEN (logged, throttled log rate) rather than turning a
# cache outage into a login outage.
_REDIS_BACKOFF_TTL_SECONDS = 900
# The key is unguessable-but-stable; the identifier is hashed so a Redis dump or
# a MONITOR session does not hand over the list of accounts being attacked.
_redis_client_cache: Any = None
_redis_client_url: Optional[str] = None
_redis_error_logged_at: float = 0.0
_REDIS_ERROR_LOG_INTERVAL = 60.0


def _shared_redis_url() -> str:
    """The configured Redis URI whose storage the backoff counter should share."""
    for candidate in (settings.SLOWAPI_STORAGE_URI, settings.WS_BROADCAST_REDIS_URL):
        uri = (candidate or "").strip()
        if uri.startswith(("redis://", "rediss://")):
            return uri
    return ""


def _redis_backoff_client() -> Any:
    """Lazily built async Redis client for the shared backoff, or ``None``.

    Redis is an optional dependency imported lazily, exactly like the WebSocket
    broadcast bus: without a configured URI (or without the package) callers
    get ``None`` and the in-process counter is used.
    """
    global _redis_client_cache, _redis_client_url

    url = _shared_redis_url()
    if not url:
        return None

    if _redis_client_cache is not None and url == _redis_client_url:
        return _redis_client_cache

    try:
        import redis.asyncio as redis
    except ImportError:  # pragma: no cover - redis is a pinned dependency
        logger.error(
            "A redis:// URI is configured but the `redis` package is not "
            "installed; the login backoff stays process-local."
        )
        return None

    _redis_client_cache = redis.from_url(url, decode_responses=True)
    _redis_client_url = url
    return _redis_client_cache


def _redis_failure(key: Tuple[str, Optional[str]]) -> str:
    """Redis key for one (identifier, IP) bucket. The identifier is hashed."""
    identifier, ip = key
    digest = sha256_hex(identifier or "")
    return f"login_fail:{ip or 'unknown'}:{digest}"


def _log_redis_backoff_error(exc: Exception) -> None:
    """Log a Redis backoff failure at most once a minute (brute force is loud)."""
    global _redis_error_logged_at
    now = time.time()
    if now - _redis_error_logged_at >= _REDIS_ERROR_LOG_INTERVAL:
        _redis_error_logged_at = now
        logger.warning(
            "Login backoff Redis unavailable (%s); falling back to the "
            "in-process counter (fail-open).",
            exc,
        )


def _memory_backoff_failures(key: Tuple[str, Optional[str]]) -> float:
    entry = _login_backoff.get(key)
    if entry is None:
        return 0
    count, until = entry
    # ``until`` is only set once the threshold is reached; 0.0 means "below it",
    # NOT "expired". Treating it as a deadline dropped the entry on the next
    # check, so the counter could never climb past one failure and the 5-attempt
    # backoff never actually fired (fixed in T20).
    if until and time.time() >= until:
        _login_backoff.pop(key, None)
        return 0
    return count


def _memory_backoff_record_failure(key: Tuple[str, Optional[str]]) -> None:
    now = time.time()
    if key not in _login_backoff and len(_login_backoff) >= _BACKOFF_MAX_ENTRIES:
        expired = [k for k, (_c, until) in _login_backoff.items() if until and now >= until]
        for k in expired:
            _login_backoff.pop(k, None)
        while len(_login_backoff) >= _BACKOFF_MAX_ENTRIES:
            _login_backoff.pop(next(iter(_login_backoff)), None)
    count, _until = _login_backoff.get(key, (0, 0.0))
    count = min(count + 1, _BACKOFF_MAX_FAILURES)
    if count >= _BACKOFF_MAX_FAILURES:
        until = now + _BACKOFF_SECONDS
    else:
        until = 0.0
    _login_backoff[key] = (count, until)


# Verified once instead of a account lookup when the user does not exist so
# the "unknown user" path costs the same Argon2 work as the real one and the
# response times cannot be used to enumerate accounts.
_DUMMY_PASSWORD_HASH = get_password_hash("!n0-such-user-dummy-hash-" + uuid.uuid4().hex)


async def _backoff_failures(key: Tuple[str, Optional[str]]) -> float:
    """Failures recorded for this (identifier, IP) bucket, shared if configured."""
    client = _redis_backoff_client()
    if client is not None:
        try:
            raw = await client.get(_redis_failure(key))
            if raw is None:
                return 0
            return float(raw)
        except Exception as exc:
            _log_redis_backoff_error(exc)
    return _memory_backoff_failures(key)


async def _backoff_record_failure(key: Tuple[str, Optional[str]]) -> None:
    """Record one failed verification for this (identifier, IP) bucket."""
    client = _redis_backoff_client()
    if client is not None:
        try:
            redis_key = _redis_failure(key)
            count = await client.incr(redis_key)
            if count == 1:
                # Expire only on creation: re-setting the TTL on every failure
                # would let an attacker keep a bucket alive indefinitely.
                await client.expire(redis_key, _REDIS_BACKOFF_TTL_SECONDS)
            return
        except Exception as exc:
            _log_redis_backoff_error(exc)
    _memory_backoff_record_failure(key)


async def _backoff_clear(key: Tuple[str, Optional[str]]) -> None:
    """Forget the failures of a bucket after a successful verification."""
    client = _redis_backoff_client()
    if client is not None:
        try:
            await client.delete(_redis_failure(key))
        except Exception as exc:
            _log_redis_backoff_error(exc)
    _login_backoff.pop(key, None)


class AuthService:
    """Service for authentication operations"""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.user_service = UserService(db)

    async def login(
        self,
        email: str,
        password: str,
        session_id: Optional[str] = None,
        user_agent: Optional[str] = None,
        device_label: Optional[str] = None,
        ip_address: Optional[str] = None,
        totp_code: Optional[str] = None,
        recovery_code: Optional[str] = None,
        trust_device: bool = False,
        trusted_device_token: Optional[str] = None,
    ) -> Dict:
        """
        Authenticate user and create session

        Args:
            email: User email or username
            password: User password
            session_id: Optional session ID from client
            user_agent: User agent string
            device_label: Device label
            ip_address: Client IP address

        Returns:
            Dict with tokens and user info

        Raises:
            HTTPException: If authentication fails
        """
        # Brute-force backoff is checked FIRST and keyed per (identifier, IP)
        _T12_generic_failure = "ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง"
        backoff_key = ((email or "").lower(), ip_address)
        if await _backoff_failures(backoff_key) >= _BACKOFF_MAX_FAILURES:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="พยายามเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณาลองใหม่ภายหลัง",
            )

        # Get user (by email or username)
        user = await self.user_service.get_user_by_email_or_username(email)

        if not user:
            # Same Argon2 work as a real verification: response time cannot be
            # used to distinguish unknown users from bad passwords. Record the
            # failure too so 429 vs 401 cannot reveal whether an account exists.
            verify_password(password, _DUMMY_PASSWORD_HASH)
            await _backoff_record_failure(backoff_key)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=_T12_generic_failure,
            )

        # 🔒 Check the password BEFORE revealing any account state: with a
        # wrong password the answer is always the same generic 401 (an
        # attacker must not learn is_locked / is_active from messages).
        if not verify_password(password, user.hashed_password):
            await _backoff_record_failure(backoff_key)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=_T12_generic_failure,
            )

        # Credential holder reached — NOW act on / reveal the account state.
        # A lock with NO expiry is a manual ADMIN lock: it only clears when an
        # admin unlocks it — it must not be silently lifted by the next login.
        if user.is_locked:
            if user.locked_until is None or user.locked_until > datetime.now(
                timezone.utc
            ).replace(tzinfo=None):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="บัญชีถูกล็อก กรุณาลองใหม่ภายหลัง",
                )
            else:
                # Legacy automatic lock whose expiry has passed: unlock it now
                user.is_locked = False
                user.locked_until = None
                user.failed_login_attempts = 0

        # Check if account is active
        if not user.is_active:
            # A sign-up request waiting for an admin, or one that was refused,
            # gets its own explanation instead of the generic "disabled account":
            # the caller just proved they own the password, so this reveals
            # nothing to anyone else.
            if user.status == "pending":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="บัญชีของคุณอยู่ระหว่างรอผู้ดูแลระบบอนุมัติ",
                )
            if user.status == "rejected":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="คำขอสมัครบัญชีนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลระบบ",
                )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="บัญชีถูกปิดการใช้งาน",
            )

        # Email verification gate (opt-in). Enforced only when the deployment
        # has switched it on: a missing mail backend must never lock everyone
        # out. Password ownership was proven above, so the caller may be told.
        if settings.REQUIRE_EMAIL_VERIFICATION and user.email_verified_at is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "กรุณายืนยันอีเมลของคุณก่อนเข้าสู่ระบบ — "
                    "ขออีเมลยืนยันใหม่ได้ที่หน้าล็อกอิน"
                ),
            )

        # ── Second factor ─────────────────────────────────────────────────
        # Checked after every account-state gate and before any token exists, so
        # a password-only attempt on a 2FA account never mints a session.
        issue_trusted_device_token: Optional[str] = None
        trusted_device_used = False
        trusted_device_audit_due = False
        if user.totp_enabled:
            salt = get_user_2fa_salt(user.hashed_password, user.totp_secret)
            is_trusted = False
            if trusted_device_token:
                payload = read_trusted_device_token(
                    trusted_device_token, user.id, salt
                )
                token_id = payload.get("jti") if payload else None
                # A signed cookie is not enough on its own: the row is the
                # revocation list, so a device removed from Profile → Security
                # (or signed out) stops skipping the code immediately.
                if isinstance(token_id, str) and token_id:
                    device = (
                        await self.db.execute(
                            select(TrustedDevice).where(
                                TrustedDevice.token_id == token_id,
                                TrustedDevice.user_id == user.id,
                                TrustedDevice.revoked_at.is_(None),
                                TrustedDevice.expires_at > utcnow(),
                            )
                        )
                    ).scalar_one_or_none()
                    if device is not None:
                        is_trusted = True
                        trusted_device_used = True
                        # A browser that signs in twice a day used to write 60
                        # identical audit rows a month. LOGIN_SUCCESS already
                        # records every sign-in, so this row is only due once a
                        # day per device — a new IP or a shared machine still
                        # leaves a trace.
                        now = utcnow()
                        previous_used = device.last_used_at
                        trusted_device_audit_due = (
                            previous_used is None
                            or now - previous_used >= _TRUSTED_DEVICE_AUDIT_INTERVAL
                        )
                        device.last_used_at = now
                        if ip_address:
                            device.ip_address = ip_address

            if not is_trusted:
                if not totp_code and not recovery_code:
                    # Password proven: this is a prompt, not a failure, so it must
                    # not be counted against the brute-force backoff.
                    return {"totp_required": True}
                if not await self._verify_second_factor(user, totp_code, recovery_code):
                    await _backoff_record_failure(backoff_key)
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="รหัสยืนยันสองขั้นตอนไม่ถูกต้อง",
                    )
                # Successful 2FA verification: issue token if trust requested
                if trust_device:
                    token_id = uuid.uuid4().hex
                    issue_trusted_device_token = create_trusted_device_token(
                        user.id, salt, token_id
                    )
                    self.db.add(
                        TrustedDevice(
                            user_id=user.id,
                            token_id=token_id,
                            salt_version=salt,
                            device_label=device_label,
                            user_agent=user_agent,
                            ip_address=ip_address,
                            # Left empty on purpose: this sign-in typed a code, so
                            # the browser has not skipped one yet. The first skip
                            # is therefore the first `last_used_at`, which is what
                            # the daily audit row counts from.
                            expires_at=utcnow()
                            + timedelta(days=settings.TRUSTED_DEVICE_EXPIRE_DAYS),
                        )
                    )

        # Reset failure bookkeeping on a successful verification
        await _backoff_clear(backoff_key)
        user.failed_login_attempts = 0

        # Update last login
        await self.user_service.update_last_login(
            user.id, ip_address=ip_address, device=device_label
        )

        # Create or update session
        if not session_id:
            session_id = str(uuid.uuid4())

        # The jti of the refresh token about to be issued is recorded on the
        # session: refresh only accepts the current one (plus the previous one
        # for a few seconds), so a rotated-away token is a detectable replay.
        refresh_jti = new_refresh_jti()

        existing_session = (
            await self.db.execute(
                select(UserSession).where(UserSession.session_id == session_id)
            )
        ).scalar_one_or_none()

        # "New device" means this account has never signed in with this exact
        # user agent before. It drives the security notice email; without a
        # user agent (API clients) the notice would say nothing useful.
        new_device = False
        if user_agent and existing_session is None:
            prior_device = (
                await self.db.execute(
                    select(UserSession.id)
                    .where(
                        UserSession.user_id == user.id,
                        UserSession.user_agent == user_agent,
                    )
                    .limit(1)
                )
            ).first()
            new_device = prior_device is None

        if existing_session:
            # A client may send a session id (two tabs sharing one login). It
            # must never be another account's id: reusing that row would rewrite
            # the victim's refresh-token generation and let the caller drive
            # their session into a replay/revocation state.
            if existing_session.user_id != user.id:
                logger.warning(
                    "Login refused: session %s belongs to another account",
                    session_id,
                )
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid session",
                )
            existing_session.is_active = True
            existing_session.last_activity = datetime.now(timezone.utc).replace(
                tzinfo=None
            )
            existing_session.user_agent = user_agent
            existing_session.device_label = device_label
            existing_session.ip_address = ip_address
            # Re-login on the same session_id (two tabs sharing the stored id):
            # the new token takes over and the one in use until now stays valid
            # for the grace window instead of looking like a replay.
            existing_session.prev_refresh_jti = existing_session.refresh_jti
            existing_session.refresh_jti = refresh_jti
            existing_session.rotated_at = utcnow()
        else:
            new_session = UserSession(
                session_id=session_id,
                user_id=user.id,
                user_agent=user_agent,
                device_label=device_label,
                ip_address=ip_address,
                refresh_jti=refresh_jti,
                # Same lifetime as the refresh token it hands out: a fixed 7
                # days let a longer REFRESH_TOKEN_EXPIRE_DAYS outlive the row.
                expires_at=datetime.now(timezone.utc).replace(tzinfo=None)
                + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            )
            self.db.add(new_session)

        await self.db.commit()

        # Create tokens (fallback to username if email is null).
        # session_id is embedded in the refresh token so that refresh can verify
        # the session is still active in the DB (supports real revocation on logout).
        access_token = create_access_token(
            data={
                "sub": user.email or user.username,
                "user_id": user.id,
                "sid": session_id,
            }
        )
        refresh_token = create_refresh_token(
            data={
                "sub": user.email or user.username,
                "user_id": user.id,
                "sid": session_id,
            },
            jti=refresh_jti,
        )

        return {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": "bearer",
            "session_id": session_id,
            "new_device": new_device,
            "device_label": device_label,
            "ip_address": ip_address,
            "issue_trusted_device_token": issue_trusted_device_token,
            "trusted_device_used": trusted_device_used,
            "trusted_device_audit_due": trusted_device_audit_due,
            "user": {
                "id": user.id,
                "email": user.email,
                "username": user.username,
                "display_name": user.display_name,
                "name": user.name,
                "role": user.role,
                # The admin console gates its API calls on this flag, so a fresh
                # login must carry it before /profile/me hydrates the session.
                "two_factor_enabled": user.two_factor_enabled,
                "avatar": user.avatar,
                "quick_links": user.quick_links,
                # The page grant travels with the session, not only with
                # /profile/me: the sidebar gates its menu and quick links on it,
                # and a fresh login used to render the "never configured"
                # default until the next reload.
                "main_menu": getattr(user, "main_menu", None),
                "accessible_pages": getattr(user, "accessible_pages", None),
            },
        }

    async def _verify_second_factor(
        self,
        user: User,
        totp_code: Optional[str],
        recovery_code: Optional[str],
    ) -> bool:
        """Accept an authenticator code or burn a one-time recovery code.

        A recovery code is removed from the stored list as soon as it matches:
        the caller's later commit persists that, so the same code cannot be
        replayed even if this login fails afterwards.
        """
        if totp_code and user.totp_secret and verify_totp(user.totp_secret, totp_code):
            return True

        if not recovery_code:
            return False

        # Lock and re-read the row so two concurrent logins cannot redeem the
        # same single-use recovery code twice.
        locked_user = (
            await self.db.execute(
                select(User)
                .where(User.id == user.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        ).scalar_one_or_none()
        target_user = locked_user or user
        stored = load_recovery_hashes(target_user.totp_recovery_codes)
        index = match_recovery_code(recovery_code, stored)
        if index is None:
            return False

        stored.pop(index)
        target_user.totp_recovery_codes = json.dumps(stored)
        user.totp_recovery_codes = target_user.totp_recovery_codes
        logger.warning(
            "Recovery code used for account %s (%d left)", user.id, len(stored)
        )
        return True

    async def register(
        self,
        user_create: Union[UserCreate, UserRegister],
        *,
        role: str = "user",
        is_active: bool = True,
        status: Optional[str] = None,
    ) -> User:
        """
        Register new user

        The role is a server-side argument — request payloads cannot choose it
        (self-registration always ends up with role="user"). ``is_active`` and
        ``status`` are the caller's policy decision: in ``approval`` mode the
        account is created inactive and pending instead of usable.

        Args:
            user_create: User creation data
            role: Role assigned by the server (caller cannot choose it)
            is_active: Whether the account may sign in right away
            status: Registration status ('pending', 'rejected' or None)

        Returns:
            Created user
        """
        return await self.user_service.create_user(
            user_create, role=role, is_active=is_active, status=status
        )

    async def refresh_access_token(
        self, refresh_token: str, client_ip: Optional[str] = None
    ) -> Token:
        """
        Create new access token from refresh token, rotating the refresh token.

        Validates that the refresh token's session is still active in the DB, so
        logging out (which sets ``is_active=False``) truly revokes the token, and
        that the token's ``jti`` is the one the session currently accepts.

        A refresh token that was already rotated away is treated as a replay:
        the session is revoked and the caller gets 401. The one exception is the
        just-rotated token inside ``REFRESH_GRACE_SECONDS`` — two tabs refreshing
        at the same moment would otherwise log the user out — where the caller
        simply receives a token carrying the session's current jti.

        Args:
            refresh_token: Refresh token
            client_ip: Address this refresh arrived from. A device that moved
                from Wi-Fi to mobile data keeps refreshing with the same session,
                so the row follows the network instead of naming the address it
                signed in from days ago.

        Returns:
            New token pair

        Raises:
            HTTPException: If refresh token is invalid, its session is revoked,
                or a rotated-away (reused) token is presented
        """
        payload = decode_token(refresh_token)

        if not payload or payload.get("type") != "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        sub = payload.get("sub")
        user_id = payload.get("user_id")
        session_id = payload.get("sid")
        token_jti = payload.get("jti")

        if not sub or not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        # 🔒 Every refresh token must name the session it belongs to. Tokens
        # issued before "sid" was embedded have no session to check or revoke,
        # so accepting them would be a standing bypass of logout.
        if not session_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        # Row lock: two concurrent refreshes on the same session must not both
        # read the old jti and both rotate (which would look like two replays).
        session = (
            await self.db.execute(
                select(UserSession)
                .where(UserSession.session_id == session_id)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if not session or not session.is_active or session.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session revoked หรือออกจากระบบแล้ว กรุณาเข้าสู่ระบบใหม่",
            )

        user = await self.user_service.get_user_for_auth(user_id)
        if not user or not user.is_active or user.is_locked or user.deleted_at is not None:
            session.is_active = False
            await self.db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="บัญชีผู้ใช้ถูกระงับหรือถูกลบ กรุณาติดต่อผู้ดูแลระบบ",
            )

        now = utcnow()
        # ``None`` means "rotate below"; a value means "keep this jti".
        new_jti: Optional[str] = None

        if session.refresh_jti is not None:
            if token_jti == session.refresh_jti:
                pass  # the live token — rotate normally
            elif (
                token_jti
                and token_jti == session.prev_refresh_jti
                and session.rotated_at is not None
                and (now - session.rotated_at).total_seconds() <= REFRESH_GRACE_SECONDS
            ):
                # Concurrent refresh from a second tab: do not rotate again, do
                # not revoke — hand back the jti the session currently accepts
                # so both tabs converge on one live token.
                new_jti = session.refresh_jti
            else:
                # A refresh token that was already rotated away. Either a stolen
                # cookie is being replayed or a client kept an old copy; the
                # session is killed rather than handing out another pair.
                # The token itself is never logged.
                session.is_active = False
                await self.db.commit()
                logger.warning(
                    "Refresh token reuse detected; revoking session %s (user_id=%s)",
                    session_id,
                    session.user_id,
                )
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session revoked หรือออกจากระบบแล้ว กรุณาเข้าสู่ระบบใหม่",
                )
        # else: the session predates refresh-token rotation (no recorded jti),
        # so this token is accepted once and the session is upgraded below.

        if new_jti is None:
            new_jti = new_refresh_jti()
            session.prev_refresh_jti = session.refresh_jti
            session.refresh_jti = new_jti
            session.rotated_at = now

        session.last_activity = now
        if client_ip:
            session.ip_address = client_ip
        await self.db.commit()

        # Preserve session_id across refreshes so revocation keeps working.
        access_token = create_access_token(
            data={"sub": sub, "user_id": user_id, "sid": session_id}
        )
        new_refresh_token = create_refresh_token(
            data={"sub": sub, "user_id": user_id, "sid": session_id},
            jti=new_jti,
        )

        return Token(
            access_token=access_token,
            refresh_token=new_refresh_token,
            token_type="bearer",
        )

    async def logout(self, session_id: str) -> None:
        """
        Logout user and invalidate session

        Args:
            session_id: Session ID to invalidate
        """
        session = (
            await self.db.execute(
                select(UserSession).where(UserSession.session_id == session_id)
            )
        ).scalar_one_or_none()

        if session:
            session.is_active = False
            await self.db.commit()
