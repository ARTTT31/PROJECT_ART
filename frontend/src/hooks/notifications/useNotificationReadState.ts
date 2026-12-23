'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { markAllReadOnServer } from '@/lib/notifications/history';
import type { Notification } from '@/lib/notifications/store';

const READ_STORAGE_KEY = 'artNotificationReadV2';
const DISMISSED_STORAGE_KEY = 'artNotificationDismissedV2';

/**
 * Owns the read state: local storage fallback, the account copy on the server,
 * and the `art-notification-read` cross-component event.
 */
export function useNotificationReadState() {
  const { user } = useAuth();
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const saved = localStorage.getItem(READ_STORAGE_KEY);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Save readIds to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(readIds)));
    } catch {
      // Storage blocked: read state stays in memory for this visit.
    }
  }, [readIds]);

  // Other components (e.g. accepting a camera share) can mark one id read.
  useEffect(() => {
    const handleNotificationRead = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      setReadIds((current) => {
        if (current.has(id)) return current;
        const next = new Set(current);
        next.add(id);
        return next;
      });
    };
    window.addEventListener('art-notification-read', handleNotificationRead);
    return () => window.removeEventListener('art-notification-read', handleNotificationRead);
  }, []);

  // ── Read state shared with the account ────────────────────────────────────
  // localStorage alone meant clearing the badge on the phone left the desktop
  // lit. The account copy is then the source of truth; the browser copy stays as
  // the offline fallback.
  const remoteStateLoadedRef = useRef(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/profile/notification-state');
        if (!res.ok) return;
        const body = (await res.json()) as { read?: unknown; dismissed?: unknown };
        if (cancelled || !Array.isArray(body.read)) return;
        // Union, not replace: a mark made offline on this device is kept.
        const remote = body.read.filter((id): id is string => typeof id === 'string');
        setReadIds((current) => new Set([...current, ...remote]));
      } catch {
        // Offline: the local copy already rendered.
      } finally {
        if (!cancelled) remoteStateLoadedRef.current = true;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !remoteStateLoadedRef.current) return;

    // Debounced: marking six items read in a row is one write, not six.
    const timer = setTimeout(() => {
      let dismissed: string[] = [];
      try {
        dismissed = JSON.parse(localStorage.getItem(DISMISSED_STORAGE_KEY) || '[]');
      } catch {
        dismissed = [];
      }
      void fetchWithAuth('/api/v1/profile/notification-state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          read: Array.from(readIds).slice(-500),
          dismissed: Array.from(new Set(dismissed)).slice(-500),
        }),
      }).catch(() => {
        // Best effort: the next change pushes the merged set again.
      });
    }, 1200);

    return () => clearTimeout(timer);
  }, [readIds, user]);

  const markRead = useCallback((id: string) => {
    setReadIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });
  }, []);

  /** Mark every item in the list read, locally and on the account. */
  const markAllRead = useCallback((notifications: Notification[]) => {
    setReadIds(new Set(notifications.map((n) => n.id)));
    void markAllReadOnServer();
  }, []);

  /** Merge server read ids once the history feed has been hydrated. */
  const addServerReadIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setReadIds((current) => new Set([...current, ...ids]));
  }, []);

  return {
    readIds,
    markRead,
    markAllRead,
    addServerReadIds,
  };
}
