# -*- coding: utf-8 -*-
"""Single-use tickets for the notification WebSocket handshake.

The session cookie belongs to the origin that *set* it. In the Vercel → Render
deployment every browser call goes through the same-origin ``/api`` rewrite, so
``access_token`` is stored for the frontend origin and is never attached to the
``wss://<api-host>`` upgrade: the backend accepts the socket and closes it with
1008, which the browser reports as "WebSocket connection failed".

The browser therefore trades that cookie for a ticket over same-origin HTTP
(where the cookie is first-party) and presents the ticket exactly once on the
upgrade request. A ticket is a random 256-bit value that resolves to the
caller's access token, so every account/session rule (revoked session, inactive
account) still applies, and it is single-use and short-lived so a proxy log
holding the upgrade URL cannot be replayed later.

When ``WS_BROADCAST_REDIS_URL`` is configured, tickets are stored in Redis with
``SET ... EX`` and consumed atomically with ``GETDEL`` so multi-instance
deployments share the same ticket space; otherwise storage stays process-local.
"""

import logging
import secrets
import threading
import time
from typing import Any, Optional

from app.core.config import settings

logger = logging.getLogger(__name__)

DEFAULT_TTL_SECONDS = 30
MAX_TICKETS = 1024
REDIS_KEY_PREFIX = "art:ws:ticket:"


class WsTicketStore:
    """Single-use ticket table backed by Redis when configured, else memory."""

    def __init__(
        self,
        ttl_seconds: int = DEFAULT_TTL_SECONDS,
        max_tickets: int = MAX_TICKETS,
        url: Optional[str] = None,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_tickets = max_tickets
        raw_url = settings.WS_BROADCAST_REDIS_URL if url is None else url
        self._url = (raw_url or "").strip()
        self._client: Any = None
        self._tickets: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    @property
    def shared(self) -> bool:
        """Whether tickets are stored in a shared Redis backend."""
        return bool(self._url)

    async def start(self) -> None:
        """Connect to Redis when configured; gracefully stay local on failure."""
        if not self.shared:
            return
        try:
            import redis.asyncio as redis  # imported lazily: optional dependency
        except ImportError:
            logger.error(
                "WS_BROADCAST_REDIS_URL is set but the `redis` package is not "
                "installed; WebSocket tickets stay process-local."
            )
            return
        try:
            client = redis.from_url(self._url, decode_responses=True)
            await client.ping()
            self._client = client
        except Exception as exc:
            logger.error(
                "Could not start Redis WebSocket ticket store (%s); tickets "
                "stay process-local.",
                exc,
            )
            self._client = None

    async def stop(self) -> None:
        """Close the Redis client if active."""
        if self._client is not None:
            try:
                await self._client.aclose()
            except Exception as exc:  # pragma: no cover - shutdown best effort
                logger.debug("Closing the WebSocket ticket Redis client failed: %s", exc)
            self._client = None

    def issue(self, access_token: str) -> str:
        """Mint a ticket in process-local memory for an already-validated token."""
        ticket = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self._lock:
            self._purge(now)
            if len(self._tickets) >= self.max_tickets:
                # Dicts keep insertion order and a ticket is only useful for a
                # few seconds, so the oldest entry is the least useful one.
                self._tickets.pop(next(iter(self._tickets)), None)
            self._tickets[ticket] = (access_token, now + self.ttl_seconds)
        return ticket

    def redeem(self, ticket: str) -> str | None:
        """Consume a process-local ticket, returning its access token."""
        if not ticket:
            return None

        with self._lock:
            entry = self._tickets.pop(ticket, None)

        if entry is None:
            return None

        access_token, expires_at = entry
        if expires_at <= time.monotonic():
            return None

        return access_token

    async def issue_async(self, access_token: str) -> str:
        """Mint a ticket using Redis when active, falling back to local memory."""
        if self._client is not None:
            ticket = secrets.token_urlsafe(32)
            try:
                await self._client.set(
                    f"{REDIS_KEY_PREFIX}{ticket}",
                    access_token,
                    ex=max(1, self.ttl_seconds),
                )
                return ticket
            except Exception as exc:
                logger.error(
                    "Redis ticket issue failed (%s); falling back to process-local", exc
                )
        return self.issue(access_token)

    async def redeem_async(self, ticket: str) -> str | None:
        """Consume a ticket atomically from Redis when active, else local memory."""
        if not ticket:
            return None
        if self._client is not None:
            try:
                token = await self._client.getdel(f"{REDIS_KEY_PREFIX}{ticket}")
                if token is not None:
                    return str(token)
            except Exception as exc:
                logger.error(
                    "Redis ticket redeem failed (%s); checking process-local store", exc
                )
        return self.redeem(ticket)

    def _purge(self, now: float) -> None:
        expired = [key for key, (_, expires_at) in self._tickets.items() if expires_at <= now]
        for key in expired:
            self._tickets.pop(key, None)


ws_tickets = WsTicketStore()
