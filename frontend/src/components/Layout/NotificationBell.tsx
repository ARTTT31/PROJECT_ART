'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell } from 'lucide-react';

import {
  clearNotificationStore,
  publishUnreadCount,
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
  const [anchorRect, setAnchorRect] = useState<{
    top: number;
    right: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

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
    publishUnreadCount(unreadCount);
    if (unreadCount > 0) {
      void setAppBadge(unreadCount);
    } else {
      void clearAppBadge();
    }
  }, [unreadCount]);

  // Measure bell position whenever panel opens, header shrinks/grows, or window resizes/scrolls
  // so the portaled panel escapes Header's backdrop-filter and stays clamped inside the viewport.
  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = panelRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const width = Math.min(vw - margin * 2, 416);
      const rawRight = vw - rect.right;
      const maxRight = Math.max(margin, vw - width - margin);
      const right = Math.min(Math.max(margin, rawRight), maxRight);
      const top = rect.bottom + 10;
      const maxHeight = Math.max(200, vh - top - margin);
      setAnchorRect({ top, right, width, maxHeight });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, { passive: true });
    const header = panelRef.current?.closest('header');
    const observer =
      header && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePosition) : null;
    if (header && observer) observer.observe(header);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition);
      observer?.disconnect();
    };
  }, [open]);

  // Close panel on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || dropdownRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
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

      {open &&
        anchorRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: anchorRect.top,
              right: anchorRect.right,
              width: anchorRect.width,
            }}
            className="z-[70]"
          >
            <NotificationPanel
              notifications={notifications}
              readIds={readIds}
              unreadCount={unreadCount}
              maxHeight={anchorRect.maxHeight}
              onMarkAllRead={() => markAllRead(notifications)}
              onClearAll={clearAllNotifications}
              onDismiss={dismiss}
              onMarkRead={markRead}
              onClose={() => setOpen(false)}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
