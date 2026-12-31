'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Banknote, Coins, Loader2, TrendingDown, TrendingUp } from 'lucide-react';
import Select from '@/components/ui/Select';
import WidgetSizeToggle from './WidgetSizeToggle';
import CandleChart, { type Candle } from './CandleChart';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { currencyName } from '@/utils/currencyNames';
import { fetchShared } from './sharedFetch';

interface CurrencyRate {
  code: string;
  name: string;
  unit: number;
  thb: number;
}

interface CurrencyBlock {
  id: string;
  source: string;
  updated_at: string | null;
  rates: CurrencyRate[];
}

interface GoldBlock {
  id: string;
  source: string;
  market?: string | null;
  updated_at: string | null;
  buy?: number | null;
  sell?: number | null;
  value?: number | null;
  change?: number | null;
  change_percent?: number | null;
  currency?: string | null;
}

interface SetBlock {
  source: string;
  updated_at: string | null;
  value: number;
  change: number;
  change_percent: number;
}

interface MarketSummary {
  currency: CurrencyBlock | null;
  currency_sources?: CurrencyBlock[];
  gold: GoldBlock | null;
  gold_sources?: GoldBlock[];
  set_index: SetBlock | null;
  fetched_at: string;
  is_stale: boolean;
}

const MARKET_URL = '/api/v1/market/summary';
const CACHE_KEY = 'artMarketCacheV2';
const CACHE_TTL_MS = 10 * 60_000;
const REFRESH_MS = 10 * 60_000;

// Module-level fallback replaced by locale-aware formatters inside MarketWidget.

// The backend serves candles only for these instruments; anything else is a
// 404 there, so the picker offers exactly the supported set.
const CHART_ASSETS: Array<[string, string, string]> = [
  ['gold', 'ทองคำ COMEX · USD/oz', 'COMEX Gold · USD/oz'],
  ['USD', 'ดอลลาร์สหรัฐ → บาท', 'US Dollar → THB'],
  ['EUR', 'ยูโร → บาท', 'Euro → THB'],
  ['GBP', 'ปอนด์อังกฤษ → บาท', 'British Pound → THB'],
  ['JPY', 'เยนญี่ปุ่น → บาท', 'Japanese Yen → THB'],
];

const CHART_INTERVALS: Array<[string, string, string]> = [
  ['15m', '15 นาที', '15 min'],
  ['60m', '1 ชั่วโมง', '1 hour'],
  ['1d', '1 วัน', '1 day'],
  ['1wk', '1 สัปดาห์', '1 week'],
];

interface CandleSeries {
  symbol: string;
  label: string;
  interval: string;
  source: string;
  updated_at: string | null;
  points: Candle[];
}

function loadCache(): { savedAt: number; data: MarketSummary } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: MarketSummary };
    if (!parsed?.savedAt || !parsed.data) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCache(data: MarketSummary) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    /* storage full or disabled — the widget still works */
  }
}

/** Show HH:mm:ss in Bangkok time for ISO timestamps; other strings pass through. */
function formatUpdated(value: string | null | undefined, locale: 'th' | 'en' = 'th'): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const intlLocale = locale === 'en' ? 'en-US' : 'th-TH';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return date.toLocaleDateString(intlLocale, { timeZone: 'UTC' });
  }
  return date.toLocaleTimeString(intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Bangkok',
  });
}

export default function MarketWidget({
  width = 2,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { locale, tr } = useI18n();
  const money = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale],
  );
  const plain = useMemo(
    () => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', { maximumFractionDigits: 2 }),
    [locale],
  );
  const [data, setData] = useState<MarketSummary | null>(null);
  const [currencySourceId, setCurrencySourceId] = useState('frankfurter');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [goldSourceId, setGoldSourceId] = useState('thai_gold');
  const [chartAsset, setChartAsset] = useState('gold');
  const [chartInterval, setChartInterval] = useState('1d');
  const [candles, setCandles] = useState<Candle[]>([]);
  // The API answers with a Thai label; the picker below already owns both
  // languages, so the caption follows the selection instead.
  const chartAssetEntry = CHART_ASSETS.find(([value]) => value === chartAsset);
  const chartLabel = chartAssetEntry ? tr(chartAssetEntry[1], chartAssetEntry[2]) : '';
  const [candlesLoading, setCandlesLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (opts?: { refresh?: boolean }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    opts?.refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      // Shared with the daily digest: one backend call per TTL window for the
      // whole dashboard instead of one per widget.
      const { data: payload } = await fetchShared<MarketSummary>(MARKET_URL, CACHE_TTL_MS);
      if (controller.signal.aborted) return;
      if (!payload) throw new Error('market summary unavailable');
      setData(payload);
      saveCache(payload);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(tr('โหลดข้อมูลตลาดไม่สำเร็จ', 'Failed to load market data'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tr]);

  useEffect(() => {
    const cached = loadCache();
    if (cached && Date.now() - cached.savedAt <= CACHE_TTL_MS) {
      setData(cached.data);
      setLoading(false);
    }
    void load();
    const interval = setInterval(() => void load({ refresh: true }), REFRESH_MS);
    return () => {
      clearInterval(interval);
      abortRef.current?.abort();
    };
  }, [load]);

  const currencySources = data?.currency_sources?.length
    ? data.currency_sources
    : data?.currency
      ? [data.currency]
      : [];
  const goldSources = data?.gold_sources?.length
    ? data.gold_sources
    : data?.gold
      ? [data.gold]
      : [];
  const currency =
    currencySources.find((source) => source.id === currencySourceId) ?? currencySources[0];
  const gold = goldSources.find((source) => source.id === goldSourceId) ?? goldSources[0];
  const rates = currency?.rates ?? [];
  const selectedRate = rates.find((rate) => rate.code === currencyCode) ?? rates[0];
  const selectedCurrencyCode = selectedRate?.code ?? currencyCode;
  // Chart data is fetched separately from the snapshot: changing the interval
  // should only reload the bars, not the rate cards.
  useEffect(() => {
    const controller = new AbortController();
    setCandlesLoading(true);

    (async () => {
      try {
        const res = await fetchWithAuth(
          `/api/v1/market/candles?symbol=${encodeURIComponent(chartAsset)}&interval=${encodeURIComponent(chartInterval)}`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as CandleSeries;
        setCandles(Array.isArray(payload.points) ? payload.points : []);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setCandles([]);
      } finally {
        if (!controller.signal.aborted) setCandlesLoading(false);
      }
    })();

    return () => controller.abort();
  }, [chartAsset, chartInterval]);

  if (loading && !data) {
    return (
      <div
        className="flex h-full min-h-[300px] items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
        role="status"
        aria-live="polite"
        aria-label={tr('กำลังโหลดข้อมูลตลาด', 'Loading market data')}
      >
        <div className="grid w-full animate-pulse grid-cols-1 gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-apple-lg bg-[var(--surface-grouped)]" />
          ))}
        </div>
      </div>
    );
  }

  const setIndex = data?.set_index ?? null;
  const setUp = (setIndex?.change ?? 0) >= 0;


  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="market-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--warning-soft)] text-[var(--warning-ink)]">
            <Coins size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="market-title"
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('ค่าเงิน · ทอง · SET', 'FX · Gold · SET')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {refreshing
                ? tr('กำลังอัปเดต...', 'Updating...')
                : data?.is_stale
                  ? tr('ข้อมูลบางส่วนอาจไม่เป็นปัจจุบัน', 'Some data may be outdated')
                  : currency?.updated_at
                    ? tr('ข้อมูลอ้างอิง {time}', 'Updated {time}', {
                        time: formatUpdated(currency.updated_at, locale),
                      })
                    : tr('อัตราแลกเปลี่ยน ราคาทอง และดัชนีตลาด', 'Exchange rates, gold prices, and market index')}
            </p>
          </div>
        </div>

        {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[2, 3]} />}
      </div>

      {error && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2 text-[12px] font-medium text-[var(--danger-ink)]">
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void load({ refresh: true })}
            className="shrink-0 font-bold underline"
          >
            {tr('ลองใหม่', 'Retry')}
          </button>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {/* ── Gold ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col justify-between rounded-apple-lg border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-apple-md bg-[var(--warning-soft)] text-[var(--warning-ink)]">
              <Coins size={12} aria-hidden="true" />
            </span>
            <label
              htmlFor="market-gold-source"
              className="text-[11px] font-semibold tracking-wide text-[var(--ink-muted)]"
            >
              {tr('ทองคำ', 'Gold')}
            </label>
          </div>
          <Select
            id="market-gold-source"
            ariaLabel={tr('เลือกแหล่งราคาทอง', 'Select gold price source')}
            value={gold?.id ?? goldSourceId}
            onChange={setGoldSourceId}
            options={goldSources.map((source) => ({
              value: source.id,
              label:
                source.id === 'comex_gold'
                  ? 'COMEX Gold Futures (USD/oz)'
                  : tr('ทองคำแท่งไทย 96.5%', 'Thai Gold Bar 96.5%'),
            }))}
            className="mt-2.5 w-full"
          />
          {gold ? (
            <>
              {gold.buy != null && gold.sell != null ? (
                <div className="mt-2 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {tr('รับซื้อ / บาททองคำ', 'Buy / Baht-gold')}
                    </span>
                    <span className="tabular-nums text-[16px] font-extrabold leading-none text-[var(--ink)]">
                      {money.format(gold.buy)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {tr('ขายออก', 'Sell')}
                    </span>
                    <span className="tabular-nums text-[16px] font-extrabold leading-none text-[var(--warning-ink)]">
                      {money.format(gold.sell)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-2">
                  <div className="tabular-nums text-[20px] font-extrabold leading-none text-[var(--ink)]">
                    {gold.value != null ? money.format(gold.value) : '—'}
                    <span className="ml-1 text-[11px] font-medium">
                      {gold.currency ?? 'USD'}/oz
                    </span>
                  </div>
                  {gold.change != null && (
                    <div
                      className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                        gold.change >= 0
                          ? 'bg-[var(--success-soft)] text-[var(--success-ink)]'
                          : 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
                      }`}
                    >
                      {gold.change >= 0 ? '+' : ''}
                      {gold.change.toFixed(2)} ({gold.change_percent?.toFixed(2)}%)
                    </div>
                  )}
                </div>
              )}
              <p className="mt-2 truncate text-[11px] text-[var(--ink-tertiary)]" title={gold.updated_at ?? ''}>
                {gold.id === 'comex_gold'
                  ? tr(
                      'COMEX Gold Futures · USD/oz · อาจมีความล่าช้า',
                      'COMEX Gold Futures · USD/oz · may be delayed',
                    )
                  : tr('ทองคำแท่งไทย 96.5% · บาททองคำ', 'Thai gold bar 96.5% · baht per gold weight')}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[12px] text-[var(--ink-tertiary)]">
              {tr('ยังไม่มีข้อมูลราคาทอง', 'No gold data yet')}
            </p>
          )}
        </div>

        {/* ── SET index ────────────────────────────────────────────────── */}
        <div className="flex flex-col justify-between rounded-apple-lg border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <TrendingUp size={12} aria-hidden="true" />
            </span>
            <span className="text-[11px] font-semibold tracking-wide text-[var(--ink-muted)]">
              {tr('ดัชนี SET', 'SET Index')}
            </span>
          </div>
          {setIndex ? (
            <>
              <div className="mt-2">
                <div className="tabular-nums text-[20px] font-extrabold leading-none text-[var(--ink)]">
                  {plain.format(setIndex.value)}
                </div>
                <div
                  className={`mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                    setUp ? 'bg-[var(--success-soft)] text-[var(--success-ink)]' : 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
                  }`}
                >
                  {setUp ? (
                    <TrendingUp size={11} aria-hidden="true" />
                  ) : (
                    <TrendingDown size={11} aria-hidden="true" />
                  )}
                  {setUp ? '+' : ''}
                  {setIndex.change.toFixed(2)} ({setUp ? '+' : ''}
                  {setIndex.change_percent.toFixed(2)}%)
                </div>
              </div>
              <p className="mt-2 truncate text-[11px] text-[var(--ink-tertiary)]">
                {formatUpdated(setIndex.updated_at, locale) || tr('ปิดตลาด', 'Market closed')}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[12px] text-[var(--ink-tertiary)]">
              {tr('ยังไม่มีข้อมูลดัชนี', 'No index data yet')}
            </p>
          )}
        </div>

        {/* ── Currency ─────────────────────────────────────────────────── */}
        <div className="flex flex-col rounded-apple-lg border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-apple-md bg-[var(--success-soft)] text-[var(--success-ink)]">
              <Banknote size={12} aria-hidden="true" />
            </span>
            <label
              htmlFor="market-currency"
              className="text-[11px] font-semibold tracking-wide text-[var(--ink-muted)]"
            >
              {tr('ค่าเงิน', 'Currency')}
            </label>
          </div>
          <Select
            id="market-currency"
            ariaLabel={tr('เลือกสกุลเงิน', 'Select currency')}
            value={selectedCurrencyCode}
            onChange={setCurrencyCode}
            options={rates.map((rate) => ({
              value: rate.code,
              label: `${rate.code} · ${currencyName(rate.code, rate.name, locale)}${rate.unit > 1 ? tr(' (ต่อ {unit})', ' (per {unit})', { unit: rate.unit }) : ''}`,
            }))}
            className="mt-2.5 w-full"
          />
          {selectedRate ? (
            <div className="mt-2.5">
              <div className="flex items-baseline gap-1">
                <span className="tabular-nums text-[22px] font-extrabold leading-none tracking-tight text-[var(--ink)]">
                  {money.format(selectedRate.thb)}
                </span>
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {tr('บาท', 'THB')}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--ink-tertiary)]">
                {tr('ต่อ {unit} {code} · {name}', 'Per {unit} {code} · {name}', {
                  unit: selectedRate.unit,
                  code: selectedRate.code,
                  name: currencyName(selectedRate.code, selectedRate.name, locale),
                })}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-[12px] text-[var(--ink-tertiary)]">
              {tr('ยังไม่มีข้อมูลอัตราแลกเปลี่ยน', 'No exchange rate data')}
            </p>
          )}
          <label
            htmlFor="market-currency-source"
            className="mt-auto pt-3 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--ink-tertiary)]"
          >
            {tr('แหล่งข้อมูล', 'Data source')}
          </label>
          <Select
            id="market-currency-source"
            ariaLabel={tr('เลือกแหล่งข้อมูลค่าเงิน', 'Select currency source')}
            value={currency?.id ?? ''}
            onChange={setCurrencySourceId}
            options={currencySources.map((source) => ({
              value: source.id,
              label: source.source,
            }))}
            className="mt-1 w-full"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2.5 ring-1 ring-[var(--hairline)]">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="market-chart-asset"
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)]"
          >
            <TrendingUp size={12} aria-hidden="true" />
            {tr('กราฟแท่งเทียน', 'Candlestick')}
          </label>
          <Select
            id="market-chart-asset"
            ariaLabel={tr('เลือกสินทรัพย์ในกราฟ', 'Select chart asset')}
            value={chartAsset}
            onChange={setChartAsset}
            options={CHART_ASSETS.map(([value, name, nameEn]) => ({ value, label: tr(name, nameEn) }))}
          />
          <Select
            ariaLabel={tr('เลือกช่วงเวลาแท่งเทียน', 'Select candlestick interval')}
            value={chartInterval}
            onChange={setChartInterval}
            options={CHART_INTERVALS.map(([value, name, nameEn]) => ({ value, label: tr(name, nameEn) }))}
          />
        </div>
        <span className="text-[11px] text-[var(--ink-tertiary)]">
          {chartLabel ? `${chartLabel} · ` : ''}
          {tr('กราฟจาก Yahoo Finance', 'Chart by Yahoo Finance')}
        </span>
      </div>
      <div className="mt-2 h-[280px] w-full overflow-hidden rounded-apple-widget bg-[var(--surface)] ring-1 ring-[var(--hairline)] sm:h-[320px]">
        {candlesLoading && candles.length === 0 ? (
          <div className="flex h-full animate-pulse flex-col justify-end gap-1 px-3 pb-6">
            {[38, 62, 45, 78, 52, 70, 40, 58].map((height, index) => (
              <div
                key={index}
                className="w-full rounded-full bg-[var(--surface-grouped-2)]"
                style={{ height: `${height}%` }}
              />
            ))}
          </div>
        ) : (
          <CandleChart points={candles} interval={chartInterval} label={chartLabel} />
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-secondary)]">
        <span>
          {tr('อัตราค่าเงิน:', 'FX rates:')}{' '}
          <a href="https://frankfurter.dev/" target="_blank" rel="noreferrer" className="underline">
            Frankfurter
          </a>
          {tr(
            ' · กราฟจาก Yahoo Finance · ทองแท่งไทยจากสมาคมค้าทองคำ',
            ' · Charts via Yahoo Finance · Thai Gold Traders Assoc.',
          )}
        </span>
        {refreshing && <Loader2 size={10} className="animate-spin" aria-hidden="true" />}
      </div>
    </section>
  );
}
