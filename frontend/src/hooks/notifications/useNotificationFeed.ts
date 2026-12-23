'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearNotificationStore,
  dismissNotificationFromStore,
  getNotificationsSnapshot,
  pushNotifications,
  subscribeNotifications,
  type Notification,
} from '@/lib/notifications/store';
import {
  fetchWsTicket,
  isCrossOriginSocket,
  resolveNotificationsWsUrl,
} from '@/lib/notifications/ws';
import {
  appendHistory,
  fetchServerHistory,
  parseNotificationDate,
  syncHistoryToServer,
} from '@/lib/notifications/history';

const DISMISSED_STORAGE_KEY = 'artNotificationDismissedV2';

/**
 * Owns the live notification feed: store subscription, authenticated WebSocket
 * with reconnect backoff, server-history hydration/archive, and dismiss/clear.
 */
export function useNotificationFeed(
  userId: number | undefined,
  addServerReadIds: (ids: string[]) => void,
) {
  const [notifications, setNotifications] = useState<Notification[]>(() =>
    getNotificationsSnapshot(),
  );
  const serverIdsRef = useRef<Set<string>>(new Set());

  // Hydrate durable server-side notifications (camera share offers, daily/market
  // digests, etc.) so alerts generated while the tab was closed still appear on
  // the bell with their server read state.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    void (async () => {
      const items = await fetchServerHistory(30);
      if (cancelled || !items || items.length === 0) return;

      let dismissedSet = new Set<string>();
      try {
        const dismissedRaw = localStorage.getItem(DISMISSED_STORAGE_KEY);
        if (dismissedRaw) dismissedSet = new Set(JSON.parse(dismissedRaw));
      } catch {
        // Corrupt storage: hydrate everything from the server.
      }

      const serverReadIds: string[] = [];
      const hydrated: Notification[] = [];
      for (const item of items) {
        serverIdsRef.current.add(item.client_id);
        if (item.read) serverReadIds.push(item.client_id);
        if (dismissedSet.has(item.client_id)) continue;
        const parsedAt = parseNotificationDate(item.at);
        hydrated.push({
          id: item.client_id,
          type: item.type,
          level: item.level,
          title: item.title,
          body: item.body,
          at: Number.isNaN(parsedAt.getTime()) ? new Date() : parsedAt,
        });
      }

      if (serverReadIds.length > 0) {
        addServerReadIds(serverReadIds);
      }
      if (hydrated.length > 0) {
        pushNotifications(hydrated, { silent: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, addServerReadIds]);

  // Subscribe to store updates & WebSocket
  useEffect(() => {
    const fn = (items: Notification[]) => setNotifications([...items]);
    // subscribe() (not `listeners.add`) → replays the store so a bell that
    // mounts after the initial alerts were pushed is not stuck empty.
    const unsubscribe = subscribeNotifications(fn);

    // The store is module-level, so without this the next account signing in on
    // the same tab would be handed the previous session's notifications (and
    // pushNotifications' replay shows them immediately). localStorage is wiped
    // on logout; the in-memory copy has to be wiped with it.
    const handleLogout = () => {
      serverIdsRef.current.clear();
      clearNotificationStore();
    };
    window.addEventListener('auth-logout', handleLogout);

    // Setup WebSocket connection
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let stopped = false;

    // Back off progressively instead of hammering every five seconds: a backend
    // restart or a capacity rejection (1013) must not turn every open tab into a
    // reconnect storm.
    const scheduleReconnect = () => {
      if (stopped) return;
      attempts += 1;
      reconnectTimer = setTimeout(connectWs, Math.min(5000 * 2 ** (attempts - 1), 60000));
    };

    const openSocket = (url: string) => {
      try {
        ws = new WebSocket(url);
        ws.onopen = () => {
          attempts = 0;
        };
        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data && data.id && data.title && data.body) {
              // Real-time broadcast received
              pushNotifications([
                {
                  id: data.id,
                  type: data.type || 'system',
                  level: data.level || 'info',
                  title: data.title,
                  body: data.body,
                  at: new Date(),
                },
              ]);
            }
          } catch (e) {
            console.error('Invalid WebSocket message:', e);
          }
        };
        ws.onclose = (event) => {
          // 1008 is the backend's "your session is not valid" code. Retrying it
          // would loop forever against a closed door, so stop: signing in again
          // remounts this component and opens a fresh, authenticated socket.
          if (event.code === 1008) {
            stopped = true;
            return;
          }
          scheduleReconnect();
        };
      } catch (err) {
        console.error('WebSocket connection failed:', err);
        scheduleReconnect();
      }
    };

    const connectWs = () => {
      if (typeof window === 'undefined' || stopped) return;

      const wsUrl = resolveNotificationsWsUrl(window.location);

      // Same origin: the first-party session cookie rides the handshake.
      if (!isCrossOriginSocket(wsUrl, window.location)) {
        openSocket(wsUrl);
        return;
      }

      // Cross origin: the cookie is first-party to the page, not to the API,
      // so the upgrade would arrive unauthenticated. Buy a ticket first, and
      // fall back to the bare URL (which at least still works for a deployment
      // that serves the API from the same origin as the socket) if the ticket
      // endpoint is unreachable.
      void fetchWsTicket().then((ticket) => {
        if (stopped) return;
        openSocket(ticket ? `${wsUrl}?ticket=${encodeURIComponent(ticket)}` : wsUrl);
      });
    };

    connectWs();

    return () => {
      stopped = true;
      unsubscribe();
      window.removeEventListener('auth-logout', handleLogout);
      if (ws) {
        // Detach the handler first so an intentional close cannot schedule a
        // reconnect after unmount.
        ws.onclose = null;
        ws.close();
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, []);

  // Archive everything the bell shows so the history page can list it after a
  // reload; the archive is per account and capped. Skip items already fetched
  // from the server so hydrating on mount does not echo them right back.
  useEffect(() => {
    if (notifications.length === 0) return;
    appendHistory(notifications);
    const localOnly = notifications.filter((n) => !serverIdsRef.current.has(n.id));
    if (localOnly.length > 0) {
      localOnly.forEach((n) => serverIdsRef.current.add(n.id));
      void syncHistoryToServer(localOnly);
    }
  }, [notifications]);

  const clearAllNotifications = useCallback(() => {
    if (typeof window !== 'undefined') {
      try {
        const allIds = notifications.map((n) => n.id);
        localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(allIds));
      } catch {
        // Storage blocked: the store is still cleared for this visit.
      }
    }
    setNotifications([]);
    clearNotificationStore();
  }, [notifications]);

  const dismiss = useCallback((id: string) => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(DISMISSED_STORAGE_KEY);
        const parsed: string[] = saved ? JSON.parse(saved) : [];
        if (!parsed.includes(id)) {
          parsed.push(id);
          localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(parsed));
        }
      } catch {
        // Storage blocked: dismiss still applies in memory.
      }
    }
    dismissNotificationFromStore(id);
    setNotifications(getNotificationsSnapshot());
  }, []);

  return {
    notifications,
    clearAllNotifications,
    dismiss,
  };
}
