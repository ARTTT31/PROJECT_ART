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
  const userId = user?.id;
  const remoteStateLoadedRef = useRef(false);
  const lastSyncedPayloadRef = useRef<string | null>(null);
  const profileVersionRef = useRef<number | undefined>(user?.profile_version);

  useEffect(() => {
    if (typeof user?.profile_version === 'number') {
      profileVersionRef.current = user.profile_version;
    }
  }, [user?.profile_version]);

  useEffect(() => {
    const onVersion = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        profileVersionRef.current = next;
      }
    };
    window.addEventListener('workspace:profile-version', onVersion);
    return () => window.removeEventListener('workspace:profile-version', onVersion);
  }, []);

  const serializeState = useCallback((read: Iterable<string>) => {
    let dismissed: string[] = [];
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(DISMISSED_STORAGE_KEY) || '[]');
      dismissed = Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      dismissed = [];
    }
    const readList = Array.from(new Set(read)).sort().slice(-500);
    const dismissedList = Array.from(new Set(dismissed)).sort().slice(-500);
    return {
      readList,
      dismissedList,
      key: JSON.stringify({ read: readList, dismissed: dismissedList }),
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      remoteStateLoadedRef.current = false;
      lastSyncedPayloadRef.current = null;
      return;
    }
    let cancelled = false;
    remoteStateLoadedRef.current = false;

    void (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/profile/notification-state');
        if (!res.ok) return;
        const body = (await res.json()) as {
          read?: unknown;
          dismissed?: unknown;
          profile_version?: unknown;
        };
        if (cancelled) return;
        if (typeof body.profile_version === 'number') {
          profileVersionRef.current = body.profile_version;
        }
        const remote = Array.isArray(body.read)
          ? body.read.filter((id): id is string => typeof id === 'string')
          : [];
        const remoteDismissed = Array.isArray(body.dismissed)
          ? body.dismissed.filter((id): id is string => typeof id === 'string')
          : [];
        // Seed baseline with what the server actually holds so mounting the
        // bell never fires a redundant PUT that bumps profile_version.
        lastSyncedPayloadRef.current = JSON.stringify({
          read: Array.from(new Set(remote)).sort().slice(-500),
          dismissed: Array.from(new Set(remoteDismissed)).sort().slice(-500),
        });
        // Only update React state if the server contains ids we didn't have.
        if (remote.length > 0) {
          setReadIds((current) => {
            if (remote.every((id) => current.has(id))) return current;
            return new Set([...current, ...remote]);
          });
        }
      } catch {
        // Offline: the local copy already rendered.
      } finally {
        if (!cancelled) remoteStateLoadedRef.current = true;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || !remoteStateLoadedRef.current) return;
    const { readList, dismissedList, key } = serializeState(readIds);
    // Do not write back identical state — avoids bumping profile_version and
    // causing spurious 409 conflicts in widgets like QuickNotesWidget.
    if (lastSyncedPayloadRef.current === key) return;

    // Debounced: marking six items read in a row is one write, not six.
    const timer = setTimeout(() => {
      const payload: { read: string[]; dismissed: string[]; base_version?: number } = {
        read: readList,
        dismissed: dismissedList,
      };
      if (typeof profileVersionRef.current === 'number') {
        payload.base_version = profileVersionRef.current;
      }
      void fetchWithAuth('/api/v1/profile/notification-state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(async (res) => {
          if (!res.ok) return;
          lastSyncedPayloadRef.current = key;
          const verHeader = res.headers?.get?.('X-Profile-Version');
          const ver = verHeader ? Number(verHeader) : NaN;
          if (Number.isFinite(ver)) {
            profileVersionRef.current = ver;
            window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: ver }));
          }
        })
        .catch(() => {
          // Best effort: the next change pushes the merged set again.
        });
    }, 1200);

    return () => clearTimeout(timer);
  }, [readIds, userId, serializeState]);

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
