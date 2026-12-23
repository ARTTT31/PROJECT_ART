'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { Notification } from '@/lib/notifications/store';
import { levelIcon, levelMeta, typeIcon, typeLabel } from './notificationMeta';

interface NotificationItemProps {
  notification: Notification;
  isRead: boolean;
  onDismiss: (id: string) => void;
  onMarkRead: (id: string) => void;
  onClose: () => void;
}

/** One notification row inside the bell panel. */
export default function NotificationItem({
  notification: n,
  isRead,
  onDismiss,
  onMarkRead,
  onClose,
}: NotificationItemProps) {
  const { t, tr, locale } = useI18n();
  const meta = levelMeta[n.level];
  const timeLabel = n.at.toLocaleString(locale === 'en' ? 'en-US' : 'th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div
      className={`relative flex gap-3 rounded-apple-lg border p-3.5 transition-all duration-150 ${
        meta.itemClass
      } ${isRead ? 'opacity-60' : 'ring-1 ring-[var(--hairline)]'}`}
    >
      {!isRead && (
        <span
          className="absolute right-3.5 top-3.5 h-2 w-2 rounded-full bg-[var(--accent)]"
          aria-label={tr('ยังไม่ได้อ่าน', 'Unread')}
        />
      )}

      <div
        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md ${meta.iconWrapClass}`}
      >
        {levelIcon[n.level]}
      </div>

      <div className="min-w-0 flex-1 pr-6">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)] ring-1 ring-[var(--hairline)]">
            {typeIcon[n.type]}
            <span>{tr(typeLabel[n.type].th, typeLabel[n.type].en)}</span>
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
            {tr(meta.th, meta.en)}
          </span>
        </div>

        <h4 className="text-[13px] font-bold leading-snug text-[var(--ink)]">{n.title}</h4>
        <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">{n.body}</p>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">
            {timeLabel}
            {locale === 'en' ? '' : ' น.'}
          </span>
          {n.id.startsWith('camera-share-') && (
            <Link
              href="/camera"
              onClick={() => {
                onMarkRead(n.id);
                onClose();
              }}
              className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
            >
              {t('bell.openCameras')}
            </Link>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onDismiss(n.id)}
        className="absolute right-2.5 top-8 rounded-full p-1 text-[var(--ink-tertiary)] hover:text-[var(--ink)] hover:bg-[var(--surface-chip)] transition-colors"
        aria-label={tr('ปิดการแจ้งเตือนนี้', 'Dismiss this notification')}
      >
        <X size={13} />
      </button>
    </div>
  );
}
