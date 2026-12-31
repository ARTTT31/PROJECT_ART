'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Loader2, RefreshCw, Wallet } from 'lucide-react';
import Select from '@/components/ui/Select';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { currencyName } from '@/utils/currencyNames';
import { readCached, writeCached } from '@/lib/offline/localStore';

interface CurrencyRate {
  code: string;
  name: string;
  unit: number;
  thb: number;
}

interface MarketSummary {
  currency: { rates: CurrencyRate[] } | null;
}

// Shared across mounts: the daily reference rates change at most once a day,
// so reopening the dashboard should not hit the API again.
let ratesCache: CurrencyRate[] | null = null;

// The module copy dies with the page, so the last snapshot is also kept in
// storage: opening the dashboard paints it instead of an empty spinner while
// a cold backend wakes up.
const RATES_CACHE_KEY = 'dashboard/currency-rates';

function readRatesCache(): CurrencyRate[] | null {
  const cached = readCached<CurrencyRate[]>(RATES_CACHE_KEY);
  return cached && Array.isArray(cached.data) && cached.data.length > 0 ? cached.data : null;
}

const THB_CODE = 'THB';

export default function CurrencyConverterWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { locale, tr } = useI18n();
  const numberFormat = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale],
  );
  const [rates, setRates] = useState<CurrencyRate[]>(() => ratesCache ?? readRatesCache() ?? []);
  const [loading, setLoading] = useState(() => ratesCache === null && readRatesCache() === null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('100');
  const [from, setFrom] = useState('THB');
  const [to, setTo] = useState('USD');
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (forceRefresh = false) => {
    // A saved snapshot is already on screen, so the refresh happens silently.
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(!ratesCache && !readRatesCache());
    }
    setError(null);
    try {
      const res = await fetchWithAuth('/api/v1/market/summary');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as MarketSummary;
      const loaded = Array.isArray(data.currency?.rates) ? data.currency!.rates : [];
      // An empty 200 (upstream returned nothing) must not wipe the rates the
      // card is already showing.
      if (loaded.length > 0) {
        ratesCache = loaded;
        writeCached(RATES_CACHE_KEY, loaded);
        setRates(loaded);
      }
    } catch {
      // With a saved snapshot the conversion stays usable; only a card with no
      // rates at all needs the retry action.
      if (!ratesCache && !readRatesCache()) {
        setError(tr('โหลดอัตราแลกเปลี่ยนไม่สำเร็จ', 'Failed to load exchange rates'));
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tr]);

  useEffect(() => {
    if (ratesCache === null) void load();
  }, [load]);

  /** Baht per one unit of `code` (THB itself is 1). */
  const bahtPerUnit = useMemo(() => {
    const map = new Map<string, number>([[THB_CODE, 1]]);
    rates.forEach((rate) => map.set(rate.code, rate.thb / (rate.unit || 1)));
    return map;
  }, [rates]);

  const options = useMemo(
    () => [
      { code: THB_CODE, name: tr('บาทไทย', 'Thai Baht') },
      ...rates.map((rate) => ({
        code: rate.code,
        name: currencyName(rate.code, rate.name, locale),
      })),
    ],
    [rates, tr, locale],
  );

  const numericAmount = Number.parseFloat(amount.replace(/,/g, '')) || 0;
  const fromRate = bahtPerUnit.get(from) ?? 1;
  const toRate = bahtPerUnit.get(to) ?? 1;
  const converted = toRate > 0 ? (numericAmount * fromRate) / toRate : 0;

  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(`${numberFormat.format(converted)} ${to}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="currency-converter-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--info-soft)] text-[var(--info-ink)]">
            <Wallet size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="currency-converter-title"
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('แปลงสกุลเงิน', 'Currency converter')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {tr('อัตราอ้างอิงรายวันจาก Frankfurter', 'Daily reference rates from Frankfurter')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            aria-label={tr('รีเฟรชอัตราแลกเปลี่ยน', 'Refresh exchange rates')}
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

      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
            {tr('จำนวน', 'Amount')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-label={tr('จำนวนเงินที่ต้องการแปลง', 'Amount to convert')}
            className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>

        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div className="block">
            <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('จาก', 'From')}
            </span>
            <Select
              value={from}
              onChange={setFrom}
              ariaLabel={tr('สกุลเงินต้นทาง', 'Source currency')}
              size="md"
              options={options.map((option) => ({
                value: option.code,
                label: `${option.code} · ${option.name}`,
              }))}
              className="w-full"
            />
          </div>

          <button
            type="button"
            onClick={swap}
            aria-label={tr('สลับสกุลเงิน', 'Swap currencies')}
            className="mb-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-grouped-2)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
          >
            <ArrowLeftRight size={16} aria-hidden="true" />
          </button>

          <div className="block">
            <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('เป็น', 'To')}
            </span>
            <Select
              value={to}
              onChange={setTo}
              ariaLabel={tr('สกุลเงินปลายทาง', 'Target currency')}
              size="md"
              options={options.map((option) => ({
                value: option.code,
                label: `${option.code} · ${option.name}`,
              }))}
              className="w-full"
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-1 flex-col justify-center rounded-apple-lg bg-[var(--surface-grouped)] px-4 py-3.5">
        {loading ? (
          <div role="status" className="flex items-center justify-center py-2">
            <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" aria-hidden="true" />
          </div>
        ) : error ? (
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[var(--danger-ink)]"
          >
            <RefreshCw size={14} aria-hidden="true" /> {error} — {tr('ลองใหม่', 'Retry')}
          </button>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[var(--ink-muted)]">
                  {numberFormat.format(numericAmount)} {from} =
                </span>
                <span className="mt-0.5 block tabular-nums text-[22px] font-extrabold leading-tight text-[var(--ink)]">
                  {numberFormat.format(converted)}{' '}
                  <span className="text-[13px] font-semibold text-[var(--ink-muted)]">{to}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void copyResult()}
                aria-label={tr('คัดลอกผลลัพธ์', 'Copy converted amount')}
                title={tr('คัดลอกผลลัพธ์', 'Copy result')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95]"
              >
                {copied ? (
                  <Check size={14} className="text-[var(--success)]" aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
              </button>
            </div>
            <span className="mt-1 text-[11px] text-[var(--ink-tertiary)]">
              1 {to} ≈ {numberFormat.format(toRate / (fromRate || 1))} {from}
            </span>
          </>
        )}
      </div>

      <p className="mt-3 border-t border-[var(--hairline-soft)] pt-2 text-[11px] text-[var(--ink-secondary)]">
        {tr(
          'อัตราอ้างอิงจาก Frankfurter · ข้อมูลรายวัน ไม่ใช่ราคาซื้อขายจริงของธนาคาร',
          'Reference rates from Frankfurter · Daily mid-market, not bank counter rates',
        )}
      </p>
    </section>
  );
}
