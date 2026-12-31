'use client';

import { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Copy, RotateCcw } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';

const PRICE_CALC_STORAGE_KEY = 'artPriceCalcV1';

/** Parse a typed amount; blank and malformed input both mean "not filled in". */
function toNumber(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export default function PriceCalcWidget({
  width = 1,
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
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [discount, setDiscount] = useState('');
  const [includeVat, setIncludeVat] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(scopedStorageKey(PRICE_CALC_STORAGE_KEY));
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        cost?: string;
        price?: string;
        discount?: string;
        includeVat?: boolean;
      };
      if (typeof saved.cost === 'string') setCost(saved.cost);
      if (typeof saved.price === 'string') setPrice(saved.price);
      if (typeof saved.discount === 'string') setDiscount(saved.discount);
      if (typeof saved.includeVat === 'boolean') setIncludeVat(saved.includeVat);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        scopedStorageKey(PRICE_CALC_STORAGE_KEY),
        JSON.stringify({ cost, price, discount, includeVat }),
      );
    } catch {
      // ignore storage errors
    }
  }, [cost, price, discount, includeVat]);

  const result = useMemo(() => {
    const costValue = toNumber(cost);
    const priceValue = toNumber(price);
    // A discount outside 0–100 makes no sense; clamp instead of showing a
    // negative selling price.
    const discountValue = Math.min(100, Math.max(0, toNumber(discount)));

    const discounted = priceValue * (1 - discountValue / 100);
    const net = includeVat ? discounted * 1.07 : discounted;
    const profit = net - costValue;
    const margin = net > 0 ? (profit / net) * 100 : 0;
    const hasInput = costValue > 0 || priceValue > 0;

    return { net, profit, margin, hasInput, costValue, priceValue };
  }, [cost, price, discount, includeVat]);

  const handleReset = () => {
    setCost('');
    setPrice('');
    setDiscount('');
    setIncludeVat(false);
  };

  const handleCopy = async () => {
    if (!result.hasInput) return;
    const text = tr(
      `ราคาสุทธิ ${money.format(result.net)} บาท · กำไร ${money.format(result.profit)} บาท (${result.margin.toFixed(1)}%)`,
      `Net ${money.format(result.net)} THB · Profit ${money.format(result.profit)} THB (${result.margin.toFixed(1)}%)`,
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const profitPositive = result.profit >= 0;

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="price-calc-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--info-soft)] text-[var(--info-ink)]">
            <Calculator size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="price-calc-title"
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('คิดราคา / กำไร', 'Price & Profit Calculator')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {tr('ราคาหลังหักส่วนลดและกำไรต่อชิ้น', 'Discounted price and unit profit')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {result.hasInput && (
            <>
              <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={tr('คัดลอกผลลัพธ์', 'Copy result')}
                title={tr('คัดลอกผลลัพธ์', 'Copy result')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] active:scale-[0.95]"
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={tr('ล้างค่า', 'Clear')}
                title={tr('ล้างค่า', 'Clear')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] active:scale-[0.95]"
              >
                <RotateCcw size={14} aria-hidden="true" />
              </button>
            </>
          )}
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
            {tr('ต้นทุน (บาท)', 'Cost (THB)')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={tr('ต้นทุน (บาท)', 'Cost (THB)')}
            value={cost}
            onChange={(event) => setCost(event.target.value)}
            placeholder="0.00"
            className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
            {tr('ราคาตั้งขาย', 'Selling Price')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={tr('ราคาตั้งขาย', 'Selling Price')}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="0.00"
            className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
            {tr('ส่วนลด (%)', 'Discount (%)')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={tr('ส่วนลด (%)', 'Discount (%)')}
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            placeholder="0"
            className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIncludeVat((v) => !v)}
          aria-pressed={includeVat}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors active:scale-[0.95] ${
            includeVat
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          {includeVat ? tr('รวม VAT 7% แล้ว', 'VAT 7% included') : tr('+ รวม VAT 7%', '+ Add VAT 7%')}
        </button>
      </div>

      <div className="mt-3 grid flex-1 grid-cols-3 gap-2.5">
        <div className="flex flex-col items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] px-2 py-3 text-center">
          <span className="text-[11px] font-medium text-[var(--ink-muted)]">
            {tr('ราคาหลังหักส่วนลด', 'Net Price')}
          </span>
          <span className="mt-1 tabular-nums text-[17px] font-extrabold leading-none text-[var(--ink)]">
            {money.format(result.net)}
          </span>
          <span className="mt-1 text-[11px] text-[var(--ink-tertiary)]">{tr('บาท', 'THB')}</span>
        </div>

        <div className="flex flex-col items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] px-2 py-3 text-center">
          <span className="text-[11px] font-medium text-[var(--ink-muted)]">
            {tr('กำไรต่อชิ้น', 'Profit / Unit')}
          </span>
          <span
            className={`mt-1 tabular-nums text-[17px] font-extrabold leading-none ${
              result.hasInput
                ? profitPositive
                  ? 'text-[var(--success-ink)]'
                  : 'text-[var(--danger)]'
                : 'text-[var(--ink-tertiary)]'
            }`}
          >
            {money.format(result.profit)}
          </span>
          <span className="mt-1 text-[11px] text-[var(--ink-tertiary)]">{tr('บาท', 'THB')}</span>
        </div>

        <div className="flex flex-col items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] px-2 py-3 text-center">
          <span className="text-[11px] font-medium text-[var(--ink-muted)]">
            {tr('กำไร (%)', 'Margin (%)')}
          </span>
          <span
            className={`mt-1 tabular-nums text-[17px] font-extrabold leading-none ${
              result.hasInput
                ? profitPositive
                  ? 'text-[var(--success-ink)]'
                  : 'text-[var(--danger)]'
                : 'text-[var(--ink-tertiary)]'
            }`}
          >
            {result.hasInput ? `${result.margin.toFixed(1)}%` : '—'}
          </span>
          <span className="mt-1 text-[11px] text-[var(--ink-tertiary)]">
            {tr('คิดจากราคาขาย', 'From net price')}
          </span>
        </div>
      </div>

      <div className="mt-3 border-t border-[var(--hairline-soft)] pt-2 text-[11px] text-[var(--ink-secondary)]">
        {result.hasInput
          ? tr(
              `ต้นทุน ${money.format(result.costValue)} · ราคาตั้ง ${money.format(result.priceValue)} บาท`,
              `Cost ${money.format(result.costValue)} · List Price ${money.format(result.priceValue)} THB`,
            )
          : tr('กรอกตัวเลขเพื่อเริ่มคำนวณ', 'Enter amounts to calculate')}
      </div>
    </section>
  );
}
