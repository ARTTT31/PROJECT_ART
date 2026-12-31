'use client';

import Link from 'next/link';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showDeleteConfirm } from '@/utils/sweetalert';
import type { Notification } from '@/lib/notifications/store';
import NotificationItem from './NotificationItem';

interface NotificationPanelProps {
  notifications: Notification[];
  readIds: Set<string>;
  unreadCount: number;
  maxHeight?: number;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onDismiss: (id: string) => void;
  onMarkRead: (id: string) => void;
  onClose: () => void;
}

/** Dropdown panel of the bell: header actions and the notification list. */
export default function NotificationPanel({
  notifications,
  readIds,
  unreadCount,
  maxHeight,
  onMarkAllRead,
  onClearAll,
  onDismiss,
  onMarkRead,
  onClose,
}: NotificationPanelProps) {
  const { tr } = useI18n();

  return (
    <div
      style={maxHeight ? { maxHeight } : undefined}
      className="flex w-full flex-col overflow-hidden rounded-[24px] liquid-glass-popover liquid-glass-refract animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Panel Header */}
      <div className="flex items-start justify-between gap-4 border-b border-[var(--hairline)] px-5 py-4 bg-transparent">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[16px] font-bold text-[var(--ink)]">
              {tr('การแจ้งเตือน', 'Notifications')}
            </span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--danger-ink)]">
                {unreadCount} {tr('ใหม่', 'new')}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)]">
            {notifications.length > 0
              ? tr('ทั้งหมด {count} รายการ', '{count} items total', {
                  count: notifications.length,
                })
              : tr('ไม่มีการแจ้งเตือนในขณะนี้', 'No notifications right now')}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            href="/notifications"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]"
          >
            {tr('ประวัติ', 'History')}
          </Link>
          {notifications.length > 0 && (
            <>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
                title={tr('ทำเครื่องหมายว่าอ่านแล้วทั้งหมด', 'Mark all as read')}
              >
                <CheckCheck size={14} />
                <span>{tr('อ่านทั้งหมด', 'Mark all read')}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const confirmed = await showDeleteConfirm(
                    tr('ล้างการแจ้งเตือนทั้งหมด?', 'Clear all notifications?'),
                    tr(
                      'รายการแจ้งเตือนที่แสดงอยู่จะถูกล้างทั้งหมด',
                      'All currently visible notifications will be cleared.',
                    ),
                  );
                  if (!confirmed.isConfirmed) return;
                  onClearAll();
                }}
                className="relative inline-flex items-center justify-center rounded-full h-8 w-8 text-[var(--ink-tertiary)] hover:text-[var(--danger-ink)] hover:bg-[var(--danger-soft)] transition-colors after:absolute after:-inset-1"
                title={tr('ล้างการแจ้งเตือนทั้งหมด', 'Clear all notifications')}
                aria-label={tr('ล้างทั้งหมด', 'Clear all')}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Notification List */}
      <div className="min-h-0 flex-1 max-h-[26rem] overflow-y-auto p-3 space-y-2.5">
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-apple-lg border border-dashed border-[var(--hairline)] bg-[var(--surface-grouped)] px-6 py-10 text-center text-[var(--ink-tertiary)]">
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-tertiary)] ring-1 ring-[var(--hairline)]">
              <Bell size={20} />
            </div>
            <span className="text-[13px] font-bold text-[var(--ink)]">
              {tr('ไม่มีการแจ้งเตือนใหม่', 'No new notifications')}
            </span>
            <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)]">
              {tr(
                'ระบบจะแจ้งเตือนอัตโนมัติเมื่อใกล้ถึงวันหยุด มีข้อมูลสภาพอากาศสำคัญ หรือราคาน้ำมันเปลี่ยนแปลง',
                'Alerts appear automatically for upcoming holidays, weather advisories, and fuel price changes.',
              )}
            </p>
          </div>
        ) : (
          notifications.map((n) => (
            <NotificationItem
              key={n.id}
              notification={n}
              isRead={readIds.has(n.id)}
              onDismiss={onDismiss}
              onMarkRead={onMarkRead}
              onClose={onClose}
            />
          ))
        )}
      </div>
    </div>
  );
}
