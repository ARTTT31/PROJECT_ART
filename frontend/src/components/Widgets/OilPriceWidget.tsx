'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Fuel, RefreshCw, TrendingUp, TrendingDown } from 'lucide-react';
import { WidgetState } from './WidgetState';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchShared } from './sharedFetch';
import { pushNotifications, type Notification } from '@/components/Layout/NotificationBell';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { translateText } from '@/lib/i18n/translate';

// ── Types ────────────────────────────────────────────────────────────────────

interface OilPrice {
  key: string;
  name: string;
  price: number;
  unit: string;
  icon: string;
}

interface OilPriceData {
  success: boolean;
  prices?: OilPrice[];
  oil_prices?: OilPrice[];
  update_date: string;
  source: string;
  is_stale?: boolean;
  fetched_at?: string | null;
}

type OilCache = { savedAt: number; data: OilPriceData; lastUpdate: number };

// ── Cache helpers ─────────────────────────────────────────────────────────────

const OIL_CACHE_KEY = 'artOilPriceCacheV1';
const OIL_CACHE_TTL_MS = 30 * 60_000; // 30 min

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function loadOilCache(): OilCache | null {
  const cached = safeJsonParse<OilCache>(
    typeof window !== 'undefined' ? localStorage.getItem(OIL_CACHE_KEY) : null,
  );
  if (!cached?.savedAt || !cached.data) return null;
  return cached;
}

function saveOilCache(cache: OilCache) {
  try {
    localStorage.setItem(OIL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}

// ── Price change detection ────────────────────────────────────────────────────

const OIL_PREV_KEY = 'artOilPricePrevV1';

interface PriceChange {
  key: string;
  name: string;
  oldPrice: number;
  newPrice: number;
  diff: number;
  direction: 'up' | 'down';
}

function loadPrevPrices(): Record<string, number> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OIL_PREV_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function savePrevPrices(prices: OilPrice[]) {
  try {
    const map: Record<string, number> = {};
    prices.forEach((p) => {
      map[p.key] = p.price;
    });
    localStorage.setItem(OIL_PREV_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function detectPriceChanges(oldMap: Record<string, number>, newPrices: OilPrice[]): PriceChange[] {
  const changes: PriceChange[] = [];
  for (const item of newPrices) {
    const oldPrice = oldMap[item.key];
    if (oldPrice == null) continue;
    const diff = +(item.price - oldPrice).toFixed(2);
    if (diff !== 0) {
      changes.push({
        key: item.key,
        name: shortName[item.key] ?? item.name,
        oldPrice,
        newPrice: item.price,
        diff,
        direction: diff > 0 ? 'up' : 'down',
      });
    }
  }
  return changes;
}

function bangkokDayStamp(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function buildOilPriceNotification(changes: PriceChange[]): Notification | null {
  if (changes.length === 0) return null;
  const today = bangkokDayStamp();

  const ups = changes.filter((c) => c.direction === 'up');
  const downs = changes.filter((c) => c.direction === 'down');

  const lines: string[] = [];
  if (ups.length > 0) {
    lines.push(
      translateText('📈 ปรับขึ้น: ', '📈 Up: ') +
        ups.map((c) => `${c.name} +${c.diff.toFixed(2)}`).join(', '),
    );
  }
  if (downs.length > 0) {
    lines.push(
      translateText('📉 ปรับลง: ', '📉 Down: ') +
        downs.map((c) => `${c.name} ${c.diff.toFixed(2)}`).join(', '),
    );
  }

  const hasUp = ups.length > 0;
  const hasDown = downs.length > 0;

  return {
    id: `oilprice-change-${today}`,
    type: 'oilprice',
    level: hasUp && !hasDown ? 'warning' : 'info',
    title:
      hasUp && hasDown
        ? translateText('ราคาน้ำมันปรับตัว ⛽', 'Fuel price update ⛽')
        : hasUp
          ? translateText('ราคาน้ำมันปรับขึ้น ⬆️', 'Fuel prices increased ⬆️')
          : translateText('ราคาน้ำมันปรับลง ⬇️', 'Fuel prices decreased ⬇️'),
    body: lines.join(' | '),
    at: new Date(),
  };
}

// ── Fuel display maps ─────────────────────────────────────────────────────────

/** Tailwind dot color per fuel type */
// Dot colours follow the Apple HIG semantic tints (MASTER.md): green #34c759,
// red #ff3b30, orange #ff9500, and the indigo info tint for diesel. These are
// data colours, so diesel must not borrow --accent: that token means "this is
// the action or the selected thing" everywhere else in the app.
const fuelDotColor: Record<string, string> = {
  benzene_95: 'bg-[var(--danger)]',
  gasohol_95: 'bg-[var(--warning)]',
  gasohol_91: 'bg-[var(--warning)]',
  gasohol_e20: 'bg-[var(--success)]',
  gasohol_e85: 'bg-[var(--success)]',
  diesel: 'bg-[var(--info-ink)]',
};
const defaultDotColor = 'bg-[var(--ink-faint)]';

const shortName: Record<string, string> = {
  benzene_95: 'เบนซิน',
  gasohol_95: 'แก๊ส 95',
  gasohol_91: 'แก๊ส 91',
  gasohol_e20: 'E20',
  gasohol_e85: 'E85',
  diesel: 'ดีเซล',
};

const shortNameEn: Record<string, string> = {
  benzene_95: 'Benzene 95',
  gasohol_95: 'Gasohol 95',
  gasohol_91: 'Gasohol 91',
  gasohol_e20: 'E20',
  gasohol_e85: 'E85',
  diesel: 'Diesel',
};

const PRICE_ORDER = [
  'benzene_95',
  'gasohol_95',
  'gasohol_91',
  'gasohol_e20',
  'gasohol_e85',
  'diesel',
];

// ── Component ─────────────────────────────────────────────────────────────────

export default function OilPriceWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { locale, tr } = useI18n();
  const [data, setData] = useState<OilPriceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());
  const [cacheNote, setCacheNote] = useState<string | null>(null);
  const [priceChanges, setPriceChanges] = useState<Record<string, PriceChange>>({});
  const abortRef = useRef<AbortController | null>(null);

  const fetchPrices = async (opts?: { refresh?: boolean }) => {
    const isRefresh = Boolean(opts?.refresh);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);

    try {
      // Canonical path (the router also answers `/oil-prices/oil-prices`, which
      // is what kept this card from sharing a cache entry with the digest) and
      // the shared cache, so both oil cards cost one upstream call per TTL.
      const { ok, status, data: result } = await fetchShared<OilPriceData>(
        '/api/v1/oil-prices',
        OIL_CACHE_TTL_MS,
      );
      if (controller.signal.aborted) return;

      if (!ok || !result) {
        let userMessage = tr('ไม่สามารถโหลดข้อมูลราคาน้ำมันได้', 'Could not load fuel prices');
        if (status === 502 || status === 504) {
          userMessage = tr(
            'เชื่อมต่อแหล่งข้อมูลน้ำมันไม่สำเร็จ — กำลังแสดงข้อมูลสำรอง',
            'Fuel price source unreachable — showing fallback data',
          );
          console.warn('🌐 Oil price source connection error: HTTP', status);
        } else if (status === 503) {
          userMessage = tr(
            'บริการราคาน้ำมันไม่พร้อมใช้งานชั่วคราว',
            'Fuel price service temporarily unavailable',
          );
          console.error('⚠️ Oil price service unavailable: HTTP', status);
        } else {
          console.error('❌ Oil price API error: HTTP', status);
        }
        throw new Error(`HTTP ${status}`, { cause: userMessage });
      }

      if (result.success && (result.prices || result.oil_prices)) {
        const newPrices: OilPrice[] = result.prices || result.oil_prices || [];
        setData(result);
        setCacheNote(null);
        saveOilCache({ savedAt: Date.now(), data: result, lastUpdate: Date.now() });

        // ── Price change detection & notification ──
        const prevMap = loadPrevPrices();
        if (prevMap) {
          const changes = detectPriceChanges(prevMap, newPrices);
          if (changes.length > 0) {
            const changeMap: Record<string, PriceChange> = {};
            changes.forEach((c) => {
              changeMap[c.key] = c;
            });
            setPriceChanges(changeMap);
            const notif = buildOilPriceNotification(changes);
            if (notif) pushNotifications([notif]);
          }
        }
        savePrevPrices(newPrices);
      } else {
        setError(tr('ไม่สามารถดึงข้อมูลราคาน้ำมันได้', 'Could not load fuel prices'));
      }
      setLastUpdate(new Date());
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (err?.message === 'Request timeout') {
        // Built-in 45s fetch cap (Render cold start tolerance). Expected in a
        // free-tier deployment when the upstream oil-price provider is slow;
        // the widget shows its error banner with a retry, and the 5-minute
        // interval retries anyway. Warn, not error — this is not a logic fault.
        console.warn('⏱️ Oil price request timed out (backend/upstream slow):', err);
      } else {
        console.error('❌ Oil price fetch error:', err);
      }
      setError(err?.cause || tr('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์', 'Could not reach the server'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // The mount effect fetches once and then every five minutes; a ref keeps that
  // schedule stable while still calling the newest closure (which reads `tr`).
  const fetchPricesRef = useRef(fetchPrices);
  useEffect(() => {
    fetchPricesRef.current = fetchPrices;
  });

  useEffect(() => {
    const cached = loadOilCache();
    if (cached && Date.now() - cached.savedAt <= OIL_CACHE_TTL_MS) {
      setData(cached.data);
      setLastUpdate(new Date(cached.lastUpdate || cached.savedAt));
      setCacheNote(translateText('แสดงข้อมูลจากแคช', 'Showing cached data'));
      setLoading(false);
    }
    fetchPricesRef.current();
    const interval = setInterval(() => fetchPricesRef.current({ refresh: true }), 300_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  // ── Loading skeleton ────────────────────────────────────────────────────────

  if (loading && !data) {
    return (
      <div
        className="flex h-full min-h-[300px] items-center justify-center rounded-apple-lg bg-[var(--surface)] p-5 ring-1 ring-[var(--hairline)]"
        role="status"
        aria-live="polite"
        aria-label={tr('กำลังโหลดราคาน้ำมัน', 'Loading fuel prices')}
      >
        <div className="grid w-full animate-pulse grid-cols-2 gap-3 sm:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="flex flex-col items-center gap-2 rounded-apple-lg bg-[var(--surface-grouped)] p-4">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-[var(--surface-chip-2)]" />
                <div className="h-3.5 w-14 rounded-full bg-[var(--surface-chip-2)]" />
              </div>
              <div className="h-7 w-16 rounded-apple-md bg-[var(--surface-chip-2)]" />
              <div className="h-2.5 w-12 rounded-full bg-[var(--surface-chip)]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ── Main render ─────────────────────────────────────────────────────────────

  const prices = [...(data?.oil_prices ?? data?.prices ?? [])].sort(
    (a, b) => PRICE_ORDER.indexOf(a.key) - PRICE_ORDER.indexOf(b.key),
  );

  return (
    <section
      className="flex h-full flex-col justify-between rounded-apple-lg bg-[var(--surface)] p-5 border border-[var(--hairline)] transition-all duration-200"
      aria-labelledby="oil-price-title"
    >
      <div className="flex flex-1 flex-col gap-4">
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--warning-soft)] text-[var(--warning-ink)]">
              <Fuel size={20} aria-hidden="true" />
            </div>

            <div className="min-w-0">
              <h3
                id="oil-price-title"
                className="text-[16px] font-semibold tracking-tight text-[var(--ink)] truncate"
              >
                {tr('ราคาน้ำมัน', 'Fuel prices')}
              </h3>

              {/* Meta line */}
              <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)] truncate">
                {loading || refreshing
                  ? tr('กำลังอัปเดต...', 'Updating...')
                  : cacheNote
                    ? cacheNote
                    : data
                      ? tr('อัปเดต {date}', 'Updated {date}', {
                          date:
                            data.update_date ||
                            lastUpdate.toLocaleTimeString(locale === 'en' ? 'en-US' : 'th-TH', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            }),
                        })
                      : ''}
              </p>

              {/* Stale warning */}
              {data?.is_stale && (
                <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-[var(--warning-ink)]">
                  <AlertCircle size={10} aria-hidden="true" />
                  {tr('ข้อมูลอาจไม่เป็นปัจจุบัน', 'Data may be outdated')}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => fetchPrices({ refresh: true })}
              disabled={refreshing}
              aria-label={tr('รีเฟรชราคาน้ำมัน', 'Refresh fuel prices')}
              title={tr('รีเฟรชข้อมูล', 'Refresh data')}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition-all hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] disabled:opacity-50"
            >
              <RefreshCw
                size={15}
                className={refreshing ? 'animate-spin text-[var(--accent-text)]' : ''}
                aria-hidden="true"
              />
            </button>
            {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
          </div>
        </div>

        {/* ── Error banner (only when showing cached prices) ───────────── */}
        {error && prices.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-apple-widget bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--danger-ink)]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchPrices({ refresh: true })}
              className="shrink-0 font-bold underline hover:text-[var(--danger-ink)]"
            >
              {tr('ลองใหม่', 'Retry')}
            </button>
          </div>
        )}

        {/* ── Price cards ───────────────────────────────────────────────── */}
        {prices.length > 0 ? (
          <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
            {prices.map((item, idx) => {
              const change = priceChanges[item.key];
              const displayName =
                (locale === 'en' ? shortNameEn[item.key] : shortName[item.key]) ?? item.name;
              return (
                <div
                  key={item.key || idx}
                  className="flex cursor-default flex-col items-center justify-center gap-1.5 rounded-apple-lg bg-[var(--surface-grouped)] px-3 py-3.5 transition-colors duration-150 hover:bg-[var(--surface)] hover:ring-1 hover:ring-[var(--hairline)]"
                >
                  {/* Dot + name */}
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${fuelDotColor[item.key] ?? defaultDotColor}`}
                      aria-hidden="true"
                    />
                    <span className="text-center text-xs font-bold leading-tight text-[var(--ink)] sm:text-sm">
                      {displayName}
                    </span>
                  </div>

                  {/* Price */}
                  <span className="tabular-nums text-xl font-extrabold leading-none tracking-tight text-[var(--ink)] sm:text-2xl lg:text-3xl">
                    {item.price.toFixed(2)}
                  </span>

                  {/* Unit + optional trend indicator */}
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                      {item.unit === 'บาท/ลิตร' ? tr('บาท/ลิตร', 'THB/L') : item.unit}
                    </span>
                    {change && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                          change.direction === 'up'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
                            : 'bg-[var(--success-soft)] text-[var(--success-ink)]'
                        }`}
                        title={tr(
                          'เดิม {old} → {next}',
                          'Was {old} → {next}',
                          { old: change.oldPrice.toFixed(2), next: change.newPrice.toFixed(2) },
                        )}
                      >
                        {change.direction === 'up' ? (
                          <TrendingUp size={10} aria-hidden="true" />
                        ) : (
                          <TrendingDown size={10} aria-hidden="true" />
                        )}
                        {change.direction === 'up' ? '+' : ''}
                        {change.diff.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : error ? (
          <WidgetState
            kind="error"
            title={tr('ไม่สามารถโหลดข้อมูลราคาน้ำมันได้', 'Could not load fuel prices')}
            description={error}
            onRetry={() => fetchPrices({ refresh: true })}
          />
        ) : (
          <WidgetState
            kind="empty"
            title={tr('ไม่มีข้อมูลราคาน้ำมัน', 'No fuel price data')}
            description={tr('ไม่พบรายการราคาน้ำมันจากผู้ให้บริการในขณะนี้', 'No fuel prices available from the provider right now')}
          />
        )}

        {/* ── Footer ────────────────────────────────────────────────────── */}
        <div className="border-t border-[var(--hairline-soft)] pt-2">
          <span className="text-[11px] text-[var(--ink-secondary)]">
            {tr('แหล่งข้อมูล: Bangchak', 'Source: Bangchak')}
          </span>
        </div>
      </div>
    </section>
  );
}
