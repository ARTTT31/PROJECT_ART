'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell } from 'lucide-react';

import {
  clearNotificationStore,
  pushNotifications,
  type Notification,
} from '@/lib/notifications/store';
import { isCrossOriginSocket, resolveNotificationsWsUrl } from '@/lib/notifications/ws';

export {
  clearNotificationStore,
  isCrossOriginSocket,
  pushNotifications,
  resolveNotificationsWsUrl,
  type Notification,
};

import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { clearAppBadge, setAppBadge } from '@/utils/appBadge';
import { useSmartAlerts } from '@/hooks/notifications/useSmartAlerts';
import { useNotificationReadState } from '@/hooks/notifications/useNotificationReadState';
import { useNotificationFeed } from '@/hooks/notifications/useNotificationFeed';
import NotificationPanel from './notifications/NotificationPanel';

export default function NotificationBell() {
  const { user } = useAuth();
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const { readIds, markRead, markAllRead, addServerReadIds } = useNotificationReadState();
  const { notifications, clearAllNotifications, dismiss } = useNotificationFeed(
    user?.id,
    addServerReadIds,
  );
  useSmartAlerts({
    userId: user?.id,
    role: user?.role,
    twoFactorEnabled: user?.two_factor_enabled,
  });

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds],
  );

  useEffect(() => {
    if (unreadCount > 0) {
      void setAppBadge(unreadCount);
    } else {
      void clearAppBadge();
    }
  }, [unreadCount]);

  // Close panel on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="liquid-glass-pill relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] transition-all duration-150 hover:text-[var(--accent-text)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        aria-label={`${tr('การแจ้งเตือน', 'Notifications')}${
          unreadCount > 0 ? ` (${unreadCount} ${tr('รายการใหม่', 'new')})` : ''
        }`}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Bell size={19} aria-hidden="true" />
      </button>
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[11px] font-bold text-white ring-2 ring-[var(--surface)]"
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}

      {open && (
        <NotificationPanel
          notifications={notifications}
          readIds={readIds}
          unreadCount={unreadCount}
          onMarkAllRead={() => markAllRead(notifications)}
          onClearAll={clearAllNotifications}
          onDismiss={dismiss}
          onMarkRead={markRead}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
