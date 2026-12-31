'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCheck,
  CloudRain,
  Fuel,
  Info,
  Loader2,
  Palmtree,
  RotateCcw,
  Smartphone,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { showDeleteConfirm } from '@/utils/sweetalert';
import { useWebPush } from '@/hooks/useWebPush';
import { PageHeader } from '@/components/ui/PageHeader';
import { useIosContextMenu, type IosContextMenuItem } from '@/components/ui/IosContextMenu';
import SegmentedControl from '@/components/ui/SegmentedControl';
import Switch from '@/components/ui/Switch';
import PullToRefresh from '@/components/Layout/PullToRefresh';
import { hapticTap } from '@/utils/haptics';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { translateText } from '@/lib/i18n/translate';
import {
  clearHistory,
  clearHistoryOnServer,
  fetchServerHistory,
  markAllReadOnServer,
  markReadOnServer,
  parseNotificationDate,
  readHistory,
  syncHistoryToServer,
  type ServerNotification,
  type StoredNotification,
} from '@/lib/notifications/history';
import { scopedStorageKey } from '@/lib/offline/localStore';

const READ_STORAGE_KEY = 'artNotificationReadV2';
const DISMISSED_STORAGE_KEY = 'artNotificationDismissedV2';

const LEVEL_META = {
  info: {
    th: 'ข้อมูล',
    en: 'Info',
    className: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
    icon: Info,
  },
  warning: {
    th: 'แจ้งเตือน',
    en: 'Warning',
    className: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
    icon: AlertTriangle,
  },
  danger: {
    th: 'สำคัญ',
    en: 'Critical',
    className: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
    icon: ShieldAlert,
  },
} as const;

const TYPE_META = {
  holiday: { th: 'วันหยุด', en: 'Holiday', icon: Palmtree },
  weather: { th: 'สภาพอากาศ', en: 'Weather', icon: CloudRain },
  oilprice: { th: 'ราคาน้ำมัน', en: 'Oil price', icon: Fuel },
  system: { th: 'ระบบ', en: 'System', icon: Sparkles },
} as const;

const FALLBACK_TYPE = { th: 'ทั่วไป', en: 'General', icon: Bell };

function levelOf(level: string) {
  return LEVEL_META[level as keyof typeof LEVEL_META] ?? LEVEL_META.info;
}

function typeOf(type: string) {
  return TYPE_META[type as keyof typeof TYPE_META] ?? FALLBACK_TYPE;
}

function formatDateHeading(date: Date, locale: 'th' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function timeOnly(value: string, locale: 'th' | 'en'): string {
  const date = parseNotificationDate(value);
  if (Number.isNaN(date.getTime())) return value;
  const formatted = date.toLocaleTimeString(locale === 'en' ? 'en-US' : 'th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return locale === 'en' ? formatted : `${formatted} น.`;
}

function fullTime(value: string, locale: 'th' | 'en'): string {
  const date = parseNotificationDate(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${formatDateHeading(date, locale)} · ${timeOnly(value, locale)}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Day bucket for an entry: "วันนี้" / "เมื่อวาน" / a full date.
 *
 * A flat list of everything ever received is unreadable on a phone; grouping by
 * day and putting the newest group first is what makes "what happened while I was
 * away" answerable at a glance.
 */
function dayGroupOf(value: string, todayStart: number, locale: 'th' | 'en'): { key: string; label: string } {
  const date = parseNotificationDate(value);
  if (Number.isNaN(date.getTime())) {
    return { key: 'unknown', label: translateText('ไม่ทราบวันที่', 'Unknown date') };
  }

  const start = startOfDay(date);
  if (start === todayStart) return { key: 'today', label: translateText('วันนี้', 'Today') };
  if (start === todayStart - 86_400_000) {
    return { key: 'yesterday', label: translateText('เมื่อวาน', 'Yesterday') };
  }
  return { key: `d-${start}`, label: formatDateHeading(date, locale) };
}

function fromServer(items: ServerNotification[]): {
  entries: StoredNotification[];
  readIds: Set<string>;
} {
  return {
    entries: items.map((item) => ({
      id: item.client_id,
      type: item.type,
      level: item.level,
      title: item.title,
      body: item.body,
      at: item.at,
    })),
    readIds: new Set(items.filter((item) => item.read).map((item) => item.client_id)),
  };
}

/**
 * Notification archive.
 *
 * The backend copy is authoritative when it answers; the per-account local
 * archive is both the offline fallback and what gets pushed up on first load,
 * so an alert that arrived yesterday survives a reload or a new device.
 */
export default function NotificationsPage() {
  const { t, tr, locale } = useI18n();
  const [undoDismissedId, setUndoDismissedId] = useState<string | null>(null);
  const [entries, setEntries] = useState<StoredNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [source, setSource] = useState<'local' | 'server'>('local');
  const [loading, setLoading] = useState(true);
  const push = useWebPush();

  const persistRead = useCallback((next: Set<string>) => {
    setReadIds(next);
    try {
      window.localStorage.setItem(
        scopedStorageKey(READ_STORAGE_KEY),
        JSON.stringify(Array.from(next)),
      );
    } catch {
      // Private mode: the badge just stays for this session.
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    const local = readHistory();
    await syncHistoryToServer(local);
    const server = await fetchServerHistory();
    if (server === null) return;
    const mapped = fromServer(server);
    setEntries(mapped.entries);
    setSource('server');
    setReadIds((current) => new Set([...current, ...mapped.readIds]));
  }, []);

  useEffect(() => {
    let cancelled = false;

    const local = readHistory();
    setEntries(local);
    if (local.length > 0) setLoading(false);
    try {
      const raw = window.localStorage.getItem(scopedStorageKey(READ_STORAGE_KEY));
      if (raw) setReadIds(new Set(JSON.parse(raw) as string[]));
    } catch {
      setReadIds(new Set());
    }
    try {
      const rawDismissed = window.localStorage.getItem(scopedStorageKey(DISMISSED_STORAGE_KEY));
      if (rawDismissed) setDismissedIds(new Set(JSON.parse(rawDismissed) as string[]));
    } catch {
      setDismissedIds(new Set());
    }

    (async () => {
      try {
        // Push what this device has, then read the merged archive back.
        await syncHistoryToServer(local);
        const server = await fetchServerHistory();
        if (cancelled || server === null) return;
        const mapped = fromServer(server);
        setEntries(mapped.entries);
        setSource('server');
        // Keep a read mark made offline on this device.
        setReadIds((current) => new Set([...current, ...mapped.readIds]));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const activeEntries = useMemo(
    () => entries.filter((entry) => !dismissedIds.has(entry.id)),
    [entries, dismissedIds],
  );
  const unread = activeEntries.filter((entry) => !readIds.has(entry.id)).length;

  const visible = useMemo(() => {
    const filtered =
      filter === 'unread' ? activeEntries.filter((entry) => !readIds.has(entry.id)) : activeEntries;
    // Newest first, always: the archive arrives in server order, and the local
    // copy can be appended in any order across sessions.
    return [...filtered].sort(
      (a, b) => parseNotificationDate(b.at).getTime() - parseNotificationDate(a.at).getTime(),
    );
  }, [activeEntries, filter, readIds]);

  const groups = useMemo(() => {
    const todayStart = startOfDay(new Date());
    const buckets: { key: string; label: string; items: StoredNotification[] }[] = [];
    for (const entry of visible) {
      const group = dayGroupOf(entry.at, todayStart, locale);
      const last = buckets[buckets.length - 1];
      if (last && last.key === group.key) {
        last.items.push(entry);
      } else {
        buckets.push({ ...group, items: [entry] });
      }
    }
    return buckets;
  }, [visible, locale]);

  const dismissEntry = useCallback((id: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        window.localStorage.setItem(
          scopedStorageKey(DISMISSED_STORAGE_KEY),
          JSON.stringify(Array.from(next)),
        );
      } catch {
        // Private mode: hide for this session only.
      }
      return next;
    });
    setUndoDismissedId(id);
  }, []);

  const undoDismiss = useCallback(() => {
    if (!undoDismissedId) return;
    const id = undoDismissedId;
    setUndoDismissedId(null);
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      try {
        window.localStorage.setItem(
          scopedStorageKey(DISMISSED_STORAGE_KEY),
          JSON.stringify(Array.from(next)),
        );
      } catch {
        // Private mode
      }
      return next;
    });
  }, [undoDismissedId]);

  useEffect(() => {
    if (!undoDismissedId) return;
    const timer = setTimeout(() => setUndoDismissedId(null), 8000);
    return () => clearTimeout(timer);
  }, [undoDismissedId]);

  const markRead = (id: string) => {
    if (readIds.has(id)) return;
    const next = new Set(readIds);
    next.add(id);
    persistRead(next);
    void markReadOnServer(id);
  };

  return (
    <PullToRefresh onRefresh={refreshNotifications}>
    <div className="space-y-5">
      <PageHeader
        icon={<Bell size={20} aria-hidden="true" />}
        title={tr('ประวัติการแจ้งเตือน', 'Notification history')}
        subtitle={
          <>
            {activeEntries.length} {tr('รายการ', activeEntries.length === 1 ? 'item' : 'items')}
            {unread > 0
              ? ` · ${tr('ยังไม่อ่าน', 'Unread')} ${unread}`
              : ` · ${tr('อ่านครบแล้ว', 'All read')}`}{' '}
            ·{' '}
            {source === 'server'
              ? tr('ซิงก์กับบัญชีแล้ว', 'Synced with your account')
              : tr('เก็บไว้ในเครื่องนี้', 'Saved on this device')}
          </>
        }
        actions={
          <>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors duration-150 hover:bg-[var(--surface-chip)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95]"
            >
              <ArrowLeft size={14} aria-hidden="true" /> {tr('กลับแดชบอร์ด', 'Back to dashboard')}
            </Link>
            <button
              type="button"
              onClick={() => {
                const next = new Set(entries.map((entry) => entry.id));
                persistRead(next);
                void markAllReadOnServer();
              }}
              disabled={unread === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent)] hover:text-[var(--surface)] disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95]"
            >
              <CheckCheck size={14} aria-hidden="true" /> {tr('อ่านทั้งหมด', 'Mark all read')}
            </button>
            <button
              type="button"
              onClick={async () => {
                // Clearing also deletes the server-side archive, so there is
                // nothing left to undo: ask first.
                const result = await showDeleteConfirm(
                  tr('ล้างประวัติการแจ้งเตือนทั้งหมด?', 'Clear all notification history?'),
                  tr(
                    'ประวัติจะถูกลบทั้งในเครื่องนี้และบนบัญชีของคุณ และกู้คืนไม่ได้',
                    'History will be removed on this device and your account and cannot be undone',
                  ),
                );
                if (!result.isConfirmed) return;
                clearHistory();
                void clearHistoryOnServer();
                setEntries([]);
                setReadIds(new Set());
              }}
              disabled={activeEntries.length === 0}
              aria-label={tr('ล้างประวัติการแจ้งเตือน', 'Clear notification history')}
              title={tr('ล้างประวัติการแจ้งเตือน', 'Clear notification history')}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-[var(--danger-ink)] transition-colors duration-150 hover:bg-[var(--danger-soft)] disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)] focus-visible:ring-offset-2 active:scale-[0.95]"
            >
              <Trash2 size={14} aria-hidden="true" /> {tr('ล้างประวัติ', 'Clear history')}
            </button>
          </>
        }
      >
        <SegmentedControl
          label={tr('ตัวกรองประวัติ', 'History filter')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `${tr('ทั้งหมด', 'All')} (${activeEntries.length})` },
            { value: 'unread', label: `${tr('ยังไม่อ่าน', 'Unread')} (${unread})` },
          ]}
        />
      </PageHeader>

      {undoDismissedId && (
        <div
          role="status"
          className="ios-grouped-list flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] text-[var(--ink-secondary)]"
        >
          <span>{tr('ซ่อนรายการแจ้งเตือนแล้ว', 'Notification dismissed')}</span>
          <button
            type="button"
            onClick={undoDismiss}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)] hover:text-white active:scale-[0.95]"
          >
            <RotateCcw size={12} aria-hidden="true" />
            {tr('เลิกทำ', 'Undo')}
          </button>
        </div>
      )}

      {/* The scheduled events (oil price, market, daily digest) reach the phone
          through Web Push, but nothing in the app created a subscription after
          the old notification cards were removed — so the switch lives here,
          next to the archive it feeds. */}
      {push.isSupported && (
        <section
          aria-label={tr('การแจ้งเตือนบนอุปกรณ์นี้', 'Notifications on this device')}
          className="ios-grouped-list flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="ios-squircle-icon bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Smartphone size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[var(--ink)]">
                {tr('แจ้งเตือนบนอุปกรณ์นี้', 'Notifications on this device')}
              </p>
              <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {push.isSubscribed
                  ? tr(
                      'เปิดอยู่ — ราคาน้ำมัน ตลาด และสรุปประจำวันจะส่งเข้าเครื่องนี้',
                      'On — oil price, market, and daily summary alerts are sent here',
                    )
                  : push.permission === 'denied'
                    ? tr(
                        'เบราว์เซอร์บล็อกไว้ — เปิดการแจ้งเตือนของเว็บนี้ในการตั้งค่า',
                        'Blocked by browser — allow notifications for this site in settings',
                      )
                    : tr(
                        'ปิดอยู่ — กดเปิดเพื่อรับแจ้งเตือนแม้ไม่ได้เปิดแอป',
                        'Off — turn on to receive alerts even when the app is closed',
                      )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            {push.isSubscribed && (
              <button
                type="button"
                onClick={() => void push.sendTestNotification()}
                disabled={push.isTesting}
                className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] transition-all hover:text-[var(--accent-text)] active:scale-[0.96] disabled:opacity-50"
              >
                {push.isTesting ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Bell size={12} aria-hidden="true" />
                )}
                {tr('ทดสอบ', 'Test')}
              </button>
            )}
            <Switch
              checked={push.isSubscribed}
              disabled={push.isLoading || push.permission === 'denied'}
              onChange={() => void (push.isSubscribed ? push.unsubscribe() : push.subscribe())}
              label={t('notifications.device.aria')}
            />
          </div>
        </section>
      )}

      {loading && entries.length === 0 ? (
        <div
          className="ios-grouped-list flex min-h-[220px] items-center justify-center border-dashed"
          role="status"
        >
          <Loader2 size={22} className="animate-spin text-[var(--ink-tertiary)]" aria-hidden="true" />
        </div>
      ) : visible.length === 0 ? (
        <div className="ios-grouped-list flex min-h-[220px] flex-col items-center justify-center gap-2 border-dashed px-6 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-grouped)] text-[var(--ink-faint)]">
            <Bell size={20} aria-hidden="true" />
          </span>
          <p className="text-[13px] font-semibold text-[var(--ink-secondary)]">
            {activeEntries.length === 0
              ? tr('ยังไม่มีการแจ้งเตือน', 'No notifications yet')
              : tr('ไม่มีการแจ้งเตือนที่ยังไม่อ่าน', 'No unread notifications')}
          </p>
          <p className="max-w-[42ch] text-[12px] leading-relaxed text-[var(--ink-tertiary)]">
            {activeEntries.length === 0
              ? tr(
                  'ระบบจะเก็บการแจ้งเตือนใหม่ไว้ที่นี่ พร้อมซิงก์กับบัญชีของคุณ',
                  'New alerts are stored here and synced with your account',
                )
              : tr(
                  'เปลี่ยนตัวกรองเป็น “ทั้งหมด” เพื่อดูรายการที่อ่านแล้ว',
                  'Switch the filter to “All” to see read items',
                )}
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.key} aria-label={group.label} className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h2 className="text-[13px] font-bold tracking-tight text-[var(--ink-secondary)]">
                {group.label}
              </h2>
              <span className="tabular-nums text-[11px] font-semibold text-[var(--ink-tertiary)]">
                {group.items.length}{' '}
                {tr('รายการ', group.items.length === 1 ? 'item' : 'items')}
              </span>
            </div>

            {/* Inset grouped list: rows share one surface and one hairline
                divider, matching iOS Settings & Notification Center. */}
            <ul className="ios-grouped-list divide-y divide-[var(--hairline)]">
              {group.items.map((entry) => {
                const level = levelOf(entry.level);
                const type = typeOf(entry.type);
                const LevelIcon = level.icon;
                const TypeIcon = type.icon;
                const isUnread = !readIds.has(entry.id);
                const isToday = group.key === 'today';
                const menuItems: IosContextMenuItem[] = [
                  ...(isUnread
                    ? [
                        {
                          key: 'read',
                          label: t('menu.markRead'),
                          icon: CheckCheck,
                          onSelect: () => markRead(entry.id),
                        },
                      ]
                    : []),
                  {
                    key: 'dismiss',
                    label: t('menu.dismiss'),
                    icon: Trash2,
                    onSelect: () => dismissEntry(entry.id),
                    destructive: true,
                  },
                ];

                return (
                  <SwipeableNotificationRow
                    key={entry.id}
                    isUnread={isUnread}
                    onMarkRead={() => markRead(entry.id)}
                    onDismiss={() => dismissEntry(entry.id)}
                    menuItems={menuItems}
                    menuLabel={t('menu.context.aria')}
                  >
                    <button
                      type="button"
                      onClick={() => markRead(entry.id)}
                      className={`relative z-10 flex w-full items-start gap-3 rounded-none px-4 py-3.5 text-left transition-colors duration-150 hover:bg-[var(--surface-subtle)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
                        isUnread ? 'bg-[color-mix(in_srgb,var(--accent)_6%,var(--surface))]' : 'bg-[var(--surface)]'
                      }`}
                    >
                      {isUnread && <span className="sr-only">{tr('ยังไม่ได้อ่าน', 'Unread')}</span>}
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-md ${level.className}`}
                      >
                        <LevelIcon size={16} aria-hidden="true" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span
                            className={`min-w-0 flex-1 text-[13.5px] leading-snug ${
                              isUnread
                                ? 'font-bold text-[var(--ink)]'
                                : 'font-semibold text-[var(--ink-secondary)]'
                            }`}
                          >
                            {entry.title}
                          </span>
                          <span className="shrink-0 tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                            {isToday ? timeOnly(entry.at, locale) : fullTime(entry.at, locale)}
                          </span>
                        </span>

                        <span className="mt-0.5 line-clamp-2 block text-[12px] leading-relaxed text-[var(--ink-muted)]">
                          {entry.body}
                        </span>

                        <span className="mt-1.5 flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${level.className}`}
                          >
                            <LevelIcon size={10} aria-hidden="true" />
                            {tr(level.th, level.en)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-tertiary)]">
                            <TypeIcon size={11} aria-hidden="true" />
                            {tr(type.th, type.en)}
                          </span>
                          {entry.id.startsWith('camera-share-') && (
                            <Link
                              href="/camera"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRead(entry.id);
                              }}
                              className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--surface)]"
                            >
                              {tr('เปิดหน้ากล้อง', 'Open cameras')}
                            </Link>
                          )}
                        </span>
                      </span>

                      <span
                        aria-hidden="true"
                        className={`mt-2 h-2 w-2 shrink-0 rounded-full ${
                          isUnread ? 'bg-[var(--accent)]' : 'bg-transparent'
                        }`}
                      />
                    </button>
                  </SwipeableNotificationRow>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
    </PullToRefresh>
  );
}

/**
 * iOS-style swipe gestures:
 * - Swipe right on unread rows to mark as read
 * - Swipe left on any row to dismiss/hide it
 */
function SwipeableNotificationRow({
  isUnread,
  onMarkRead,
  onDismiss,
  children,
  menuItems,
  menuLabel,
}: {
  isUnread: boolean;
  onMarkRead: () => void;
  onDismiss: () => void;
  children: React.ReactNode;
  menuItems: IosContextMenuItem[];
  menuLabel: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const contextMenu = useIosContextMenu({ items: menuItems, ariaLabel: menuLabel });
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const offsetRef = useRef(0);
  const crossedRef = useRef<'read' | 'dismiss' | null>(null);
  const revealSideRef = useRef<'left' | 'right' | null>(null);
  const [revealSide, setRevealSide] = useState<'left' | 'right' | null>(null);

  const updateRevealSide = (nextSide: 'left' | 'right' | null) => {
    if (revealSideRef.current === nextSide) return;
    revealSideRef.current = nextSide;
    setRevealSide(nextSide);
  };

  const resetSwipe = () => {
    if (rowRef.current) {
      rowRef.current.style.transition = 'transform 200ms cubic-bezier(0.34, 1.4, 0.64, 1)';
      rowRef.current.style.transform = '';
    }
    startXRef.current = null;
    startYRef.current = null;
    offsetRef.current = 0;
    crossedRef.current = null;
    updateRevealSide(null);
  };

  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    startXRef.current = event.touches[0]?.clientX ?? null;
    startYRef.current = event.touches[0]?.clientY ?? null;
    offsetRef.current = 0;
    crossedRef.current = null;
  };

  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null || !rowRef.current) {
      return;
    }
    const dx = (event.touches[0]?.clientX ?? 0) - startXRef.current;
    const dy = Math.abs((event.touches[0]?.clientY ?? 0) - startYRef.current);
    if (dy > 20 && Math.abs(offsetRef.current) < 10) return;
    const minX = -84;
    const maxX = isUnread ? 84 : 0;
    const next = Math.min(maxX, Math.max(minX, dx));
    offsetRef.current = next;
    updateRevealSide(next > 4 ? 'left' : next < -4 ? 'right' : null);
    rowRef.current.style.transition = 'none';
    rowRef.current.style.transform = `translateX(${next}px)`;
    if (next >= 60 && crossedRef.current !== 'read') {
      crossedRef.current = 'read';
      hapticTap();
    } else if (next <= -60 && crossedRef.current !== 'dismiss') {
      crossedRef.current = 'dismiss';
      hapticTap();
    } else if (next > -60 && next < 60 && crossedRef.current !== null) {
      crossedRef.current = null;
    }
  };

  const onTouchEnd = () => {
    if (!rowRef.current) return;
    const action = offsetRef.current >= 60 ? 'read' : offsetRef.current <= -60 ? 'dismiss' : null;
    resetSwipe();
    if (action === 'read' && isUnread) onMarkRead();
    if (action === 'dismiss') onDismiss();
  };

  return (
    <li
      className={`relative overflow-hidden ${
        revealSide === 'right'
          ? 'bg-[var(--danger)]'
          : isUnread
            ? 'bg-[var(--accent)]'
            : 'bg-[var(--surface)]'
      }`}
    >
      {isUnread && revealSide === 'left' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 flex w-20 items-center justify-center text-white"
        >
          <CheckCheck size={18} />
        </div>
      )}
      {revealSide === 'right' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 flex w-20 items-center justify-center text-white"
        >
          <Trash2 size={18} />
        </div>
      )}
      <div
        ref={rowRef}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={resetSwipe}
        {...contextMenu.triggerProps}
        className="relative"
      >
        {children}
      </div>
      {contextMenu.menu}
    </li>
  );
}
