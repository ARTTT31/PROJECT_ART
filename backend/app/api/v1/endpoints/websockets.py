# -*- coding: utf-8 -*-
"""
WebSocket notifications + the admin broadcast endpoint.

SCALING NOTE — the connection registry is process-local.
``manager`` lives in this module's memory, so a broadcast reaches only the
clients connected to the instance that served the request. That is correct for
the current single-instance deployment; running more than one instance requires
setting ``WS_BROADCAST_REDIS_URL`` so ``app.services.ws_bus`` fans the payload
out over Redis pub/sub. ``app.main.log_shared_state_limitations()`` logs which
mode is active at startup so it cannot fail silently.
"""

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import (
    authenticate_websocket,
    get_current_admin_user,
    get_current_user,
)
from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.services.ws_bus import broadcast_bus
from app.services.ws_tickets import ws_tickets

logger = logging.getLogger(__name__)

router = APIRouter()

# RFC 6455 close codes. The frontend keys off these: 1008 means "your session is
# not valid, do not reconnect", while 1013 means "the instance is at capacity,
# back off and try again".
WS_CLOSE_UNAUTHORIZED = 1008
WS_CLOSE_CAPACITY = 1013


class ConnectionManager:
    """Tracks the WebSockets connected to *this* process (see module docstring).

    ``max_total`` and ``max_per_user`` bound how much memory a client can pin.
    The endpoint requires authentication, but every signed-in account can still
    open sockets and the frontend reconnects automatically, so without a cap a
    single account — or a client stuck in a reconnect loop — could grow this
    registry without bound.
    """

    def __init__(
        self,
        max_total: int | None = None,
        max_per_user: int | None = None,
    ) -> None:
        self.active_connections: list[WebSocket] = []
        self._owner: dict[WebSocket, int] = {}
        self._per_user: dict[int, int] = {}
        self._ws_sessions: dict[WebSocket, str] = {}
        self._user_sessions: dict[int, dict[str, int]] = {}
        self.max_total = settings.WS_MAX_CONNECTIONS if max_total is None else max_total
        self.max_per_user = (
            settings.WS_MAX_CONNECTIONS_PER_USER if max_per_user is None else max_per_user
        )

    def can_accept(self, user_id: int) -> bool:
        """Whether this user may open one more connection right now."""
        return (
            len(self.active_connections) < self.max_total
            and self._per_user.get(user_id, 0) < self.max_per_user
        )

    async def connect(
        self, websocket: WebSocket, user_id: int, session_id: str | None = None
    ) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)
        self._owner[websocket] = user_id
        self._per_user[user_id] = self._per_user.get(user_id, 0) + 1
        if session_id:
            self._ws_sessions[websocket] = session_id
            if user_id not in self._user_sessions:
                self._user_sessions[user_id] = {}
            self._user_sessions[user_id][session_id] = (
                self._user_sessions[user_id].get(session_id, 0) + 1
            )
        logger.info(
            "WebSocket connected (user=%s). Total: %d", user_id, len(self.active_connections)
        )

    def disconnect(self, websocket: WebSocket) -> None:
        """Drop a connection. Safe to call more than once for the same socket."""
        if websocket not in self._owner:
            return

        user_id = self._owner.pop(websocket)
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

        session_id = self._ws_sessions.pop(websocket, None)
        if session_id and user_id in self._user_sessions:
            current_count = self._user_sessions[user_id].get(session_id, 1) - 1
            if current_count <= 0:
                self._user_sessions[user_id].pop(session_id, None)
            else:
                self._user_sessions[user_id][session_id] = current_count
            if not self._user_sessions[user_id]:
                self._user_sessions.pop(user_id, None)

        remaining = self._per_user.get(user_id, 0) - 1
        if remaining > 0:
            self._per_user[user_id] = remaining
        else:
            self._per_user.pop(user_id, None)

        logger.info(
            "WebSocket disconnected (user=%s). Total: %d", user_id, len(self.active_connections)
        )

    def get_online_device_count(self, user_id: int) -> int:
        """Count of distinct devices (sessions) currently holding active WebSockets for this user."""
        sessions = self._user_sessions.get(user_id)
        if sessions:
            return len(sessions)
        return 1 if self._per_user.get(user_id, 0) > 0 else 0

    def get_user_session_ids(self, user_id: int) -> set[str]:
        """Set of session IDs holding live WebSockets for this user."""
        sessions = self._user_sessions.get(user_id)
        if sessions:
            return set(sessions.keys())
        return set()

    async def send_to_user(self, user_id: int, message: dict) -> None:
        """Deliver a WebSocket message only to connections owned by ``user_id``."""
        payload = json.dumps(message)
        for connection in list(self.active_connections):
            if self._owner.get(connection) != user_id:
                continue
            try:
                await connection.send_text(payload)
            except Exception as e:
                logger.error("Error sending message to client: %s", e)
                self.disconnect(connection)

    async def broadcast(self, message: dict) -> None:
        target_user_id = message.get("target_user_id")
        if isinstance(target_user_id, int) and not isinstance(target_user_id, bool):
            outbound = {k: v for k, v in message.items() if k != "target_user_id"}
            await self.send_to_user(target_user_id, outbound)
            return
        payload = json.dumps(message)
        for connection in list(self.active_connections):
            try:
                await connection.send_text(payload)
            except Exception as e:
                logger.error("Error sending message to client: %s", e)
                self.disconnect(connection)


manager = ConnectionManager()


@router.post("/ticket")
async def issue_websocket_ticket(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    """Trade the first-party session cookie for a one-time socket ticket.

    A browser cannot attach headers to a WebSocket handshake, and in the
    Vercel → Render deployment ``access_token`` belongs to the frontend origin
    (it is set through the same-origin ``/api`` rewrite), so the cross-origin
    upgrade arrives unauthenticated and is closed with 1008. This route runs on
    that same-origin rewrite, where the cookie *is* sent, and answers with a
    ticket the socket presents exactly once.

    ``get_current_user`` has already validated the session, so the ticket only
    has to carry that same access token; every revocation/inactive-account rule
    is re-applied when the handshake redeems it. A POST off the CSRF exemption
    list, so the calling browser echoes ``X-CSRF-Token`` (``fetchWithAuth``).
    """
    token = (request.cookies.get("access_token") or "").removeprefix("Bearer ").strip()
    if not token:
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            token = header[len("bearer "):].strip()

    if not token:
        # A bearer-only client cannot reuse the ticket flow; it can send the
        # Authorization header on the handshake instead.
        raise HTTPException(status_code=401, detail="Could not validate credentials")

    return JSONResponse(
        {"ticket": await ws_tickets.issue_async(token), "expires_in": ws_tickets.ttl_seconds},
        headers={"Cache-Control": "no-store"},
    )


@router.websocket("/notifications")
async def websocket_notifications(
    websocket: WebSocket,
    db: AsyncSession = Depends(get_db),
):
    """Live notifications for signed-in users.

    Without the authentication check the socket was reachable by anyone who knew
    the URL — including visitors who never logged in — and every broadcast would
    be delivered to them.

    A rejected handshake is *accepted and then closed* with the RFC 6455 code.
    Closing before ``accept()`` makes the ASGI server reject the HTTP upgrade
    with ``403``, which arrives in the browser as the generic abnormal-closure
    code ``1006``: indistinguishable from a network blip, so `NotificationBell`
    would keep retrying instead of stopping on ``1008``. Nothing is read, sent or
    registered on that socket, so no broadcast can reach it.

    The credential is the ``access_token`` cookie, a ``?ticket=`` from
    ``POST /ws/ticket`` (single use, ~30s — the only way a cross-origin browser
    handshake can authenticate, see that endpoint), or a Bearer header.

    The Origin is checked first: a handshake from a foreign origin (CSWSH
    attempt) is closed with 1008 without ever authenticating. A MISSING Origin
    is allowed — browsers always send one on the upgrade request, so an absent
    Origin identifies a non-browser client (typically carrying a Bearer
    header), which cannot be a cross-site request.
    """
    # SECURITY (CSWSH): browsers always send an Origin header on the WebSocket
    # upgrade request. A handshake whose Origin is not one of our CORS origins
    # (i.e. one of our frontends) could be a malicious page opening a socket
    # through the victim's ambient cookies — reject it before authenticating,
    # using the same accept-then-close pattern as the auth rejection so client
    # reconnect logic sees the identical RFC 6455 close code.
    origin = (websocket.headers.get("origin") or "").rstrip("/")
    allowed_origins = settings.get_cors_origins()
    if origin and origin not in [o for o in allowed_origins]:
        logger.warning(
            "Rejected WebSocket handshake from foreign origin: %s", origin
        )
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_UNAUTHORIZED)
        return

    user = await authenticate_websocket(websocket, db)

    # The session is only needed for the handshake. Release it now: a socket can
    # stay open for hours, and holding a pooled connection for its whole lifetime
    # would exhaust the pool (pool_size is 5) with a handful of open dashboards.
    await db.close()

    if user is None:
        logger.info("Rejected unauthenticated WebSocket handshake")
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_UNAUTHORIZED)
        return

    if not manager.can_accept(user.id):
        logger.warning(
            "Rejecting WebSocket for user %s: capacity reached (%d total)",
            user.id,
            len(manager.active_connections),
        )
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_CAPACITY)
        return

    session_id = getattr(getattr(websocket, "state", None), "session_id", None)
    await manager.connect(websocket, user.id, session_id=session_id)
    try:
        while True:
            # wait for messages from client (e.g. ping to keep connection alive)
            data = await websocket.receive_text()
            # If client sends ping, we could reply pong, but not strictly necessary
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        logger.error("WebSocket error: %s", e)
        manager.disconnect(websocket)


class NotificationPayload(BaseModel):
    id: str
    type: str  # 'holiday' | 'weather' | 'oilprice' | 'system'
    level: str  # 'info' | 'warning' | 'danger'
    title: str
    body: str


@router.post("/broadcast")
async def broadcast_notification(
    payload: NotificationPayload,
    current_user: User = Depends(get_current_admin_user),
):
    """Broadcast a notification to all connected WebSocket clients (admin only).

    Delivery goes through the bus so the message also reaches the clients of
    every other instance when ``WS_BROADCAST_REDIS_URL`` is configured.
    """
    payload_data = payload.model_dump()
    await broadcast_bus.publish(payload_data)
    return {"message": "Broadcast sent", "payload": payload_data}
