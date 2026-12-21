'use client';

import { useEffect, useRef, useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Bell,
  X,
  AlertTriangle,
  Fuel,
  Info,
  CheckCheck,
  Palmtree,
  CloudRain,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';

export interface Notification {
  id: string;
  type: 'holiday' | 'weather' | 'oilprice' | 'system';
  level: 'info' | 'warning' | 'danger';
  title: string;
  body: string;
  at: Date;
}

type Listener = (notifications: Notification[]) => void;
const listeners = new Set<Listener>();
let store: Notification[] = [];

export function pushNotifications(items: Notification[], options?: { silent?: boolean }) {
  const known = new Set(store.map((n) => n.id));
  const map = new Map(store.map((n) => [n.id, n]));
  items.forEach((n) => map.set(n.id, n));
  store = Array.from(map.values())
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 30);
  // Only a genuinely new entry rings, not a re-push of the same holiday alert.
  if (!options?.silent && items.some((item) => !known.has(item.id))) playBellSound();
  listeners.forEach((fn) => fn([...store]));
}

export function clearNotificationStore() {
  store = [];
  listeners.forEach((fn) => fn([]));
}

if (typeof window !== 'undefined') {
  window.addEventListener('auth-logout', () => {
    clearNotificationStore();
  });
}

import { buildHolidayDiff, companyHolidayItems, type CompanyHolidayInput } from '@/utils/holidays';
import { readPreferences } from '@/hooks/usePreferences';
import { playBellSound } from '@/utils/sound';
import {
  appendHistory,
  fetchServerHistory,
  markAllReadOnServer,
  parseNotificationDate,
  syncHistoryToServer,
} from '@/lib/notifications/history';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { translateText } from '@/lib/i18n/translate';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { setAppBadge, clearAppBadge } from '@/utils/appBadge';
import { readWorkspaceSnapshot } from '@/lib/widgetSnapshot';

/*
 * Late-subscriber guarantee: when a second <NotificationBell/> (e.g. soft
 * navigation remount) subscribes AFTER the smart alerts and WebSocket pushes
 * were generated, the module-level store already holds those events. The mount
 * effect below re-subscribes — but only for FUTURE pushes; without the replay
 * below it would render an EMPTY list until the next unrelated push, which
 * makes the bell badge "disappear" on first app open.
 */
function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  // Replay the current store upsream so the subscriber's first render matches.
  listener([...store]);
  return () => listeners.delete(listener);
}

const levelIcon = {
  info: <Info size={14} className="text-[var(--info-ink)] shrink-0 mt-0.5" />,
  warning: <AlertTriangle size={14} className="text-[var(--warning)] shrink-0 mt-0.5" />,
  danger: <ShieldAlert size={14} className="text-[var(--danger)] shrink-0 mt-0.5" />,
};

const typeIcon = {
  holiday: <Palmtree size={13} className="text-[var(--success-ink)]" />,
  weather: <CloudRain size={13} className="text-[var(--info-ink)]" />,
  oilprice: <Fuel size={13} className="text-[var(--warning-ink)]" />,
  system: <Sparkles size={13} className="text-[var(--info-ink)]" />,
};

const levelMeta = {
  info: {
    th: 'ข้อมูล',
    en: 'Info',
    itemClass: 'bg-[var(--info-soft)] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--info-soft)] text-[var(--info-ink)]',
    iconWrapClass: 'bg-[var(--info-soft)] text-[var(--info-ink)]',
  },
  warning: {
    th: 'แจ้งเตือน',
    en: 'Warning',
    itemClass: 'bg-[var(--warning-soft)] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
    iconWrapClass: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
  },
  danger: {
    th: 'สำคัญเร่งด่วน',
    en: 'Critical',
    itemClass: 'bg-[var(--danger-soft)] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
    iconWrapClass: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
  },
};

const typeLabel: Record<Notification['type'], { th: string; en: string }> = {
  holiday: { th: 'วันหยุด', en: 'Holiday' },
  weather: { th: 'สภาพอากาศ', en: 'Weather' },
  oilprice: { th: 'ราคาน้ำมัน', en: 'Oil price' },
  system: { th: 'ระบบ', en: 'System' },
};

const READ_STORAGE_KEY = 'artNotificationReadV2';
const DISMISSED_STORAGE_KEY = 'artNotificationDismissedV2';

const WS_PATH = '/api/v1/ws/notifications';
const WS_TICKET_PATH = '/api/v1/ws/ticket';

/**
 * WebSocket endpoint for the notification feed.
 *
 * Priority: an explicit `NEXT_PUBLIC_WS_URL`, then the API origin derived from
 * `NEXT_PUBLIC_API_URL`, then this origin (the Next.js `/api` rewrite forwards
 * the upgrade). The socket authenticates during the handshake, so it has to be
 * an origin that sends the session cookie — guessing `hostname:8080` (the old
 * behaviour) or the query string cannot work.
 *
 * `NEXT_PUBLIC_API_URL` is the documented escape hatch when the Vercel rewrite
 * does not forward WebSocket upgrades; `NEXT_PUBLIC_WS_URL` exists for the case
 * where the socket lives somewhere the HTTP API does not.
 */
export function resolveNotificationsWsUrl(location: { protocol: string; host: string }) {
  const explicit = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (explicit) return `${explicit.replace(/\/+$/, '')}${WS_PATH}`;

  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (apiUrl) return `${apiUrl.replace(/\/+$/, '').replace(/^http/, 'ws')}${WS_PATH}`;

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${WS_PATH}`;
}

/**
 * Whether the socket would leave this origin.
 *
 * The page and the API are different sites in the Vercel → Render deployment;
 * a same-site socket (localhost:3000 → localhost:8080) is fine either way, so
 * only a real origin change has to pay for a ticket.
 */
export function isCrossOriginSocket(url: string, location: { host: string }) {
  try {
    return new URL(url).host !== location.host;
  } catch {
    return true;
  }
}

/**
 * Trade the session cookie for a one-time handshake ticket.
 *
 * The HttpOnly `access_token` cookie belongs to the origin that *set* it — the
 * frontend, because every browser call goes through the same-origin `/api`
 * rewrite. A socket opened against the API origin therefore arrives without a
 * cookie and the backend closes it with 1008 ("WebSocket connection failed").
 * The ticket is issued over the same-origin rewrite, where the cookie is
 * sent, and is single-use, so a logged upgrade URL cannot be replayed.
 */
async function fetchWsTicket(): Promise<string | null> {
  try {
    const res = await fetchWithAuth(WS_TICKET_PATH, { method: 'POST' });
    if (!res.ok) return null;
    const body = (await res.json()) as { ticket?: unknown };
    return typeof body.ticket === 'string' && body.ticket ? body.ticket : null;
  } catch {
    return null;
  }
}

export default function NotificationBell() {
  const { user } = useAuth();
  const { t, tr, locale } = useI18n();
  const [notifications, setNotifications] = useState<Notification[]>([...store]);
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const saved = localStorage.getItem(READ_STORAGE_KEY);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const panelRef = useRef<HTMLDivElement>(null);
  const serverIdsRef = useRef<Set<string>>(new Set());

  // Personal holiday calendar imported by this account.
  // The bundled public list is not used here either, so the bell never warns
  // about a day this account did not save.
  const [companyHolidays, setCompanyHolidays] = useState<CompanyHolidayInput[]>([]);
  useEffect(() => {
    if (!user?.id) {
      setCompanyHolidays([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/planner/holidays');
        if (!res.ok) return;
        const body = await res.json();
        const years = (body?.years ?? {}) as Record<string, CompanyHolidayInput[]>;
        const flat = Object.values(years).flatMap((items) =>
          Array.isArray(items) ? items : [],
        );
        if (!cancelled) setCompanyHolidays(flat);
      } catch {
        // Offline: the bell simply has no holiday alerts this session.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // ── Smart Notifications Generator ──────────────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const smartAlerts: Notification[] = [];
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    let dismissedSet = new Set<string>();
    try {
      const dismissedRaw = localStorage.getItem(DISMISSED_STORAGE_KEY);
      if (dismissedRaw) dismissedSet = new Set(JSON.parse(dismissedRaw));
    } catch {}

    // 1. Workspace holiday alert — skipped when the account muted holidays in
    // the notification settings card.
    const holidaysWithDiff = readPreferences().holidayAlerts
      ? buildHolidayDiff(companyHolidayItems(today.getFullYear(), companyHolidays), today)
      : [];

    const nextHoliday = holidaysWithDiff.find((h) => h.daysLeft >= 0);
    if (nextHoliday) {
      if (nextHoliday.daysLeft === 0) {
        const id = `holiday-today-${nextHoliday.id}`;
        if (!dismissedSet.has(id)) {
          smartAlerts.push({
            id,
            type: 'holiday',
            level: 'info',
            title: translateText(
              'วันนี้เป็นวันหยุดนักขัตฤกษ์: {title} 🎉',
              'Public holiday today: {title} 🎉',
              { title: nextHoliday.title },
            ),
            body: translateText(
              'สุขสันต์วันหยุด ขอให้พักผ่อนอย่างมีความสุขครับ',
              'Happy holiday! Enjoy your day off.',
            ),
            at: now,
          });
        }
      } else if (nextHoliday.daysLeft <= 7) {
        const id = `holiday-upcoming-${nextHoliday.id}-${nextHoliday.daysLeft}`;
        if (!dismissedSet.has(id)) {
          smartAlerts.push({
            id,
            type: 'holiday',
            level: 'info',
            title: translateText(
              'ใกล้ถึงวันหยุด: {title} 🏖️',
              'Upcoming holiday: {title} 🏖️',
              { title: nextHoliday.title },
            ),
            body: translateText(
              'อีก {days} วัน จะถึงวันหยุด ({dayOfWeek} {day} {month})',
              'In {days} days ({dayOfWeek} {day} {month})',
              {
                days: nextHoliday.daysLeft,
                dayOfWeek: nextHoliday.dayOfWeek,
                day: nextHoliday.day,
                month: nextHoliday.monthName,
              },
            ),
            at: now,
          });
        }
      }
    }

    // 2. Check Weather & Air Quality Alert. Both halves come from the same
    // snapshot resolver the widgets write to, so the cache keys and their
    // parsing live in one place (finding U14).
    try {
      const weatherSnapshot = readWorkspaceSnapshot().weather;
      if (weatherSnapshot) {
        const pm25 = weatherSnapshot.pm25;
        const rainProb = weatherSnapshot.rainProb;
        const cityName = weatherSnapshot.cityName;

        if (typeof pm25 === 'number') {
          if (pm25 >= 75) {
            const id = 'weather-pm25-critical';
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'danger',
                title: translateText(
                  'วิกฤตฝุ่น PM 2.5 ใน{city} ระดับสีแดง 🔴',
                  'Critical PM2.5 in {city} 🔴',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 พุ่งสูงถึง {pm25} µg/m³ ส่งผลกระทบต่อสุขภาพอย่างยิ่ง ควรสวมหน้ากาก N95 และหลีกเลี่ยงกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³ (unhealthy). Wear an N95 mask and avoid outdoor activity.',
                  { pm25 },
                ),
                at: now,
              });
            }
          } else if (pm25 >= 37.6) {
            const id = 'weather-pm25-high';
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'warning',
                title: translateText(
                  'แจ้งเตือนฝุ่น PM 2.5 ใน{city} ระดับสีส้ม 🟠',
                  'High PM2.5 alert in {city} 🟠',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 อยู่ที่ {pm25} µg/m³ เริ่มมีผลกระทบต่อสุขภาพ กลุ่มเสี่ยงควรลดระยะเวลาทำกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³. Sensitive groups should limit outdoor activity.',
                  { pm25 },
                ),
                at: now,
              });
            }
          } else if (pm25 <= 15) {
            const id = 'weather-pm25-good';
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'info',
                title: translateText(
                  'คุณภาพอากาศใน{city}อยู่ในเกณฑ์ดีมาก 🌿',
                  'Great air quality in {city} 🌿',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 อยู่ที่ {pm25} µg/m³ อากาศบริสุทธิ์ เหมาะกับการทำกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³ — clean air, great for outdoor activities.',
                  { pm25 },
                ),
                at: now,
              });
            }
          }
        }

        if (typeof rainProb === 'number' && rainProb >= 60) {
          const id = 'weather-rain-high';
          if (!dismissedSet.has(id)) {
            smartAlerts.push({
              id,
              type: 'weather',
              level: 'warning',
              title: translateText(
                'โอกาสเกิดฝนตกสูง {prob}% 🌧️',
                'High rain chance ({prob}%) 🌧️',
                { prob: rainProb },
              ),
              body: translateText(
                'พยากรณ์อากาศระบุว่ามีโอกาสเกิดฝนตกสูง อย่าลืมพกร่มก่อนออกจากอาคาร',
                'Forecast shows high rain probability — remember an umbrella.',
              ),
              at: now,
            });
          }
        }
      }
    } catch {}

    // 3. Check Oil Price Adjustments Alert — same snapshot resolver as above.
    try {
      const oilSnapshot = readWorkspaceSnapshot().oil;
      if (oilSnapshot) {
        const changed = oilSnapshot.changes;

        if (changed.length > 0) {
          const id = `oil-change-${oilSnapshot.updateDate || now.toISOString().slice(0, 10)}`;
            if (!dismissedSet.has(id)) {
              const hasUp = changed.some((c) => c.diff > 0);
              const unit = translateText('บาท', 'THB');
              const summary = changed
                .slice(0, 3)
                .map((c) => `${c.name} ${c.diff > 0 ? '+' : ''}${c.diff} ${unit}`)
                .join(', ');

              smartAlerts.push({
                id,
                type: 'oilprice',
                level: hasUp ? 'warning' : 'info',
                title: `${translateText('แจ้งเตือนการปรับราคาน้ำมัน', 'Fuel price update')} ${hasUp ? '📈' : '📉'}`,
                body: translateText(
                  'ราคาน้ำมันมีการเปลี่ยนแปลง: {summary}',
                  'Fuel prices updated: {summary}',
                  {
                    summary: `${summary}${changed.length > 3 ? translateText(' และอื่นๆ', ' and more') : ''}`,
                  },
                ),
                at: now,
              });
            }
          }
        }
    } catch {}

    // 4. System Welcome Notification — show only once (respect dismissed)
    const sysId = 'system-workspace-ready';
    if (!dismissedSet.has(sysId)) {
      // Also check if already shown this session via sessionStorage to avoid re-showing on soft navigations
      const shownThisSession =
        typeof sessionStorage !== 'undefined' && sessionStorage.getItem(sysId);
      if (!shownThisSession) {
        smartAlerts.push({
          id: sysId,
          type: 'system',
          level: 'info',
          title: translateText('ระบบพร้อมใช้งาน ✨', 'Workspace ready ✨'),
          body: translateText(
            'คุณสามารถปรับแต่ง จัดเรียงวิดเจ็ต และตั้งค่าลิงก์ด่วนได้ตามต้องการ',
            'Customize your widgets and quick links anytime.',
          ),
          at: now,
        });
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(sysId, '1');
        }
      }
    }

    if (smartAlerts.length > 0) {
      pushNotifications(smartAlerts);
    }
  }, [companyHolidays]);

  // Server-side events: an admin opening the app should see sign-up requests
  // waiting for a decision, even before the next WebSocket broadcast.
  useEffect(() => {
    // Admin endpoints require 2FA; asking before it is enabled would only
    // produce a 403 in the console.
    if (user?.role !== 'admin' || user?.two_factor_enabled !== true) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/users/pending?skip=0&limit=100');
        if (!res.ok) return;
        const total = Number.parseInt(res.headers.get('X-Total-Count') ?? '', 10);
        const body = (await res.json()) as unknown;
        const count = Number.isFinite(total)
          ? total
          : Array.isArray(body)
            ? body.length
            : 0;
        if (cancelled || count <= 0) return;

        pushNotifications([
          {
            id: `admin-pending-${count}`,
            type: 'system',
            level: 'warning',
            title: translateText(
              'มีคำขอสมัครใหม่รออนุมัติ {count} รายการ',
              '{count} pending sign-up requests',
              { count },
            ),
            body: translateText(
              'เปิดหน้าจัดการผู้ใช้เพื่อตรวจสอบและอนุมัติสมาชิกใหม่',
              'Open Admin to review and approve new members',
            ),
            at: new Date(),
          },
        ]);
      } catch {
        // An offline bell is not worth surfacing as an error.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.role, user?.two_factor_enabled]);

  // Hydrate durable server-side notifications (camera share offers, daily/market
  // digests, etc.) so alerts generated while the tab was closed still appear on
  // the bell with their server read state.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    void (async () => {
      const items = await fetchServerHistory(30);
      if (cancelled || !items || items.length === 0) return;

      let dismissedSet = new Set<string>();
      try {
        const dismissedRaw = localStorage.getItem(DISMISSED_STORAGE_KEY);
        if (dismissedRaw) dismissedSet = new Set(JSON.parse(dismissedRaw));
      } catch {}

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
        setReadIds((current) => new Set([...current, ...serverReadIds]));
      }
      if (hydrated.length > 0) {
        pushNotifications(hydrated, { silent: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Subscribe to store updates & WebSocket
  useEffect(() => {
    const fn: Listener = (items) => setNotifications([...items]);
    // subscribe() (not `listeners.add`) → replays the store so a bell that
    // mounts after the initial alerts were pushed is not stuck empty.
    const unsubscribe = subscribe(fn);

    // The store is module-level, so without this the next account signing in on
    // the same tab would be handed the previous session's notifications (and
    // pushNotifications' replay shows them immediately). localStorage is wiped
    // on logout; the in-memory copy has to be wiped with it.
    const handleLogout = () => {
      store = [];
      serverIdsRef.current.clear();
      listeners.forEach((listener) => listener([]));
    };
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
    window.addEventListener('auth-logout', handleLogout);
    window.addEventListener('art-notification-read', handleNotificationRead);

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
      window.removeEventListener('art-notification-read', handleNotificationRead);
      if (ws) {
        // Detach the handler first so an intentional close cannot schedule a
        // reconnect after unmount.
        ws.onclose = null;
        ws.close();
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, []);

  // Save readIds to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(readIds)));
    } catch {}
  }, [readIds]);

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

  // Archive everything the bell shows so the history page can list it after a
  // reload; the archive is per account and capped. Skip items already fetched
  // from the server so hydrating on mount does not echo them right back.
  useEffect(() => {
    if (notifications.length === 0) return;
    appendHistory(notifications);
    const localOnly = notifications.filter((n) => !serverIdsRef.current.has(n.id));
    if (localOnly.length > 0) {
      void syncHistoryToServer(localOnly);
    }
  }, [notifications]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !readIds.has(n.id)).length;
  }, [notifications, readIds]);

  useEffect(() => {
    if (unreadCount > 0) {
      void setAppBadge(unreadCount);
    } else {
      void clearAppBadge();
    }
  }, [unreadCount]);

  const markRead = (id: string) => {
    setReadIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });
  };

  const markAllRead = () => {
    const allIds = new Set(notifications.map((n) => n.id));
    setReadIds(allIds);
    void markAllReadOnServer();
  };

  const clearAllNotifications = () => {
    if (typeof window !== 'undefined') {
      try {
        const allIds = notifications.map((n) => n.id);
        localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(allIds));
      } catch {}
    }
    store = [];
    setNotifications([]);
    listeners.forEach((fn) => fn([]));
  };

  const dismiss = (id: string) => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(DISMISSED_STORAGE_KEY);
        const parsed: string[] = saved ? JSON.parse(saved) : [];
        if (!parsed.includes(id)) {
          parsed.push(id);
          localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(parsed));
        }
      } catch {}
    }
    store = store.filter((n) => n.id !== id);
    setNotifications([...store]);
    listeners.forEach((fn) => fn([...store]));
  };

  const formatTime = (date: Date) =>
    date.toLocaleString(locale === 'en' ? 'en-US' : 'th-TH', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] transition-all duration-150 hover:bg-[var(--surface-chip)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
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
        <div className="absolute right-0 z-50 mt-2.5 w-[min(calc(100vw-2rem),26rem)] overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-[var(--glass-95)] backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.14)] animate-in fade-in zoom-in-95 duration-150">
          {/* Panel Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[var(--hairline)] px-5 py-4 bg-[var(--glass-40)]">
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
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]"
              >
                {tr('ประวัติ', 'History')}
              </Link>
              {notifications.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
                    title={tr('ทำเครื่องหมายว่าอ่านแล้วทั้งหมด', 'Mark all as read')}
                  >
                    <CheckCheck size={14} />
                    <span>{tr('อ่านแล้ว', 'Mark read')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearAllNotifications}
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
          <div className="max-h-[26rem] overflow-y-auto p-3 space-y-2.5">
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
              notifications.map((n) => {
                const isRead = readIds.has(n.id);
                const meta = levelMeta[n.level];
                return (
                  <div
                    key={n.id}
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
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                        >
                          {tr(meta.th, meta.en)}
                        </span>
                      </div>

                      <h4 className="text-[13px] font-bold leading-snug text-[var(--ink)]">
                        {n.title}
                      </h4>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">{n.body}</p>

                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                          {formatTime(n.at)}
                          {locale === 'en' ? '' : ' น.'}
                        </span>
                        {n.id.startsWith('camera-share-') && (
                          <Link
                            href="/camera"
                            onClick={() => {
                              markRead(n.id);
                              setOpen(false);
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
                      onClick={() => dismiss(n.id)}
                      className="absolute right-2.5 top-8 rounded-full p-1 text-[var(--ink-tertiary)] hover:text-[var(--ink)] hover:bg-[var(--surface-chip)] transition-colors"
                      aria-label={tr('ปิดการแจ้งเตือนนี้', 'Dismiss this notification')}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
