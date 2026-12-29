'use client';

import { useEffect, useMemo, useState } from 'react';
import { Fuel, RotateCcw } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { offlineScope } from '@/lib/offline/localStore';

type FuelMode = 'efficiency' | 'trip';

interface StoredFuelCalc {
  mode: FuelMode;
  amount: string;
  pricePerLiter: string;
  distance: string;
  tripDistance: string;
  efficiency: string;
}

const DEFAULT_STATE: StoredFuelCalc = {
  mode: 'efficiency',
  amount: '',
  pricePerLiter: '',
  distance: '',
  tripDistance: '',
  efficiency: '',
};

const num2 = new Intl.NumberFormat('th-TH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const num1 = new Intl.NumberFormat('th-TH', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Parse a typed decimal amount; blank and malformed inputs become 0. */
function toNumber(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function storageKey(): string {
  return `artFuelCalcV1:${offlineScope()}`;
}

function loadInitial(): StoredFuelCalc {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(storageKey());
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<StoredFuelCalc>;
    return {
      mode: parsed.mode === 'trip' ? 'trip' : 'efficiency',
      amount: typeof parsed.amount === 'string' ? parsed.amount : '',
      pricePerLiter: typeof parsed.pricePerLiter === 'string' ? parsed.pricePerLiter : '',
      distance: typeof parsed.distance === 'string' ? parsed.distance : '',
      tripDistance: typeof parsed.tripDistance === 'string' ? parsed.tripDistance : '',
      efficiency: typeof parsed.efficiency === 'string' ? parsed.efficiency : '',
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export default function FuelCalcWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const [state, setState] = useState<StoredFuelCalc>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setState(loadInitial());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey(), JSON.stringify(state));
    } catch {
      // Private mode: keep in memory only.
    }
  }, [state, hydrated]);

  const updateField = <K extends keyof StoredFuelCalc>(key: K, value: StoredFuelCalc[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const efficiencyResult = useMemo(() => {
    const amountVal = toNumber(state.amount);
    const priceVal = toNumber(state.pricePerLiter);
    const distVal = toNumber(state.distance);

    const liters = amountVal > 0 && priceVal > 0 ? amountVal / priceVal : 0;
    const kmPerLiter = liters > 0 && distVal > 0 ? distVal / liters : 0;
    const bahtPerKm = amountVal > 0 && distVal > 0 ? amountVal / distVal : 0;
    const lPer100Km = kmPerLiter > 0 ? 100 / kmPerLiter : 0;

    return {
      liters,
      kmPerLiter,
      bahtPerKm,
      lPer100Km,
      hasCore: amountVal > 0 && distVal > 0,
      hasLiters: liters > 0,
    };
  }, [state.amount, state.pricePerLiter, state.distance]);

  const tripResult = useMemo(() => {
    const distVal = toNumber(state.tripDistance);
    const effVal = toNumber(state.efficiency);
    const priceVal = toNumber(state.pricePerLiter);

    const litersNeeded = distVal > 0 && effVal > 0 ? distVal / effVal : 0;
    const totalCost = litersNeeded > 0 && priceVal > 0 ? litersNeeded * priceVal : 0;
    const bahtPerKm = totalCost > 0 && distVal > 0 ? totalCost / distVal : 0;

    return {
      litersNeeded,
      totalCost,
      bahtPerKm,
      hasResult: totalCost > 0,
    };
  }, [state.tripDistance, state.efficiency, state.pricePerLiter]);

  const rating = useMemo(() => {
    const kml = efficiencyResult.kmPerLiter;
    if (kml <= 0) return null;
    if (kml >= 16) {
      return {
        label: tr('ประหยัดมาก', 'Very efficient'),
        className: 'bg-[var(--success-soft)] text-[var(--success-ink)]',
      };
    }
    if (kml >= 11) {
      return {
        label: tr('ปานกลาง', 'Moderate'),
        className: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
      };
    }
    return {
      label: tr('ค่อนข้างกิน', 'High consumption'),
      className: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
    };
  }, [efficiencyResult.kmPerLiter, tr]);

  const hasAnyInput =
    state.mode === 'efficiency'
      ? Boolean(state.amount || state.pricePerLiter || state.distance)
      : Boolean(state.tripDistance || state.efficiency || state.pricePerLiter);

  const resetCurrent = () => {
    setState((prev) =>
      prev.mode === 'efficiency'
        ? { ...prev, amount: '', distance: '' }
        : { ...prev, tripDistance: '' },
    );
  };

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="fuel-calc-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--warning-soft)] text-[var(--warning-ink)]">
            <Fuel size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="fuel-calc-title"
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('คำนวณค่าน้ำมัน', 'Fuel Calculator')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {tr('อัตราสิ้นเปลือง กม./ลิตร และบาท/กม.', 'km/L efficiency & trip cost')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasAnyInput && (
            <button
              type="button"
              onClick={resetCurrent}
              aria-label={tr('ล้างค่าคำนวณ', 'Clear fuel inputs')}
              title={tr('ล้างค่า', 'Clear')}
              className="small-control flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-grouped)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95]"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      <div className="mt-3.5">
        <SegmentedControl
          label={tr('โหมดคำนวณน้ำมัน', 'Fuel calculation mode')}
          value={state.mode}
          onChange={(mode) => updateField('mode', mode)}
          fullWidth
          options={[
            { value: 'efficiency', label: tr('อัตราสิ้นเปลือง', 'Efficiency') },
            { value: 'trip', label: tr('ค่าเดินทาง', 'Trip cost') },
          ]}
        />
      </div>

      {state.mode === 'efficiency' ? (
        <>
          <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('เติมไป (บาท)', 'Paid (THB)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('เติมไป (บาท)', 'Paid (THB)')}
                value={state.amount}
                onChange={(e) => updateField('amount', e.target.value)}
                placeholder="1000"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('ราคาน้ำมัน (บาท/ลิตร)', 'Price (THB/L)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('ราคาน้ำมัน (บาท/ลิตร)', 'Price (THB/L)')}
                value={state.pricePerLiter}
                onChange={(e) => updateField('pricePerLiter', e.target.value)}
                placeholder="35.50"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('ระยะทาง (กม.)', 'Distance (km)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('ระยะทาง (กม.)', 'Distance (km)')}
                value={state.distance}
                onChange={(e) => updateField('distance', e.target.value)}
                placeholder="400"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>
          </div>

          <div className="mt-4 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">
                  {tr('อัตราสิ้นเปลือง', 'Fuel efficiency')}
                </p>
                <p className="mt-0.5 text-[24px] font-bold leading-none tabular-nums text-[var(--ink)]">
                  {efficiencyResult.kmPerLiter > 0
                    ? `${num2.format(efficiencyResult.kmPerLiter)}`
                    : '—'}
                  <span className="ml-1 text-[13px] font-semibold text-[var(--ink-muted)]">
                    {tr('กม./ลิตร', 'km/L')}
                  </span>
                </p>
              </div>
              {rating && (
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${rating.className}`}
                >
                  {rating.label}
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--hairline)] pt-2.5 text-left">
              <div>
                <p className="text-[11px] text-[var(--ink-tertiary)]">
                  {tr('ตก กม. ละ', 'Cost / km')}
                </p>
                <p className="text-[13px] font-bold tabular-nums text-[var(--accent-text)]">
                  {efficiencyResult.hasCore
                    ? `${num2.format(efficiencyResult.bahtPerKm)} ฿`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--ink-tertiary)]">
                  {tr('เติมได้', 'Volume')}
                </p>
                <p className="text-[13px] font-bold tabular-nums text-[var(--ink)]">
                  {efficiencyResult.hasLiters
                    ? `${num2.format(efficiencyResult.liters)} L`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--ink-tertiary)]">L/100 km</p>
                <p className="text-[13px] font-bold tabular-nums text-[var(--ink)]">
                  {efficiencyResult.lPer100Km > 0
                    ? num1.format(efficiencyResult.lPer100Km)
                    : '—'}
                </p>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('ระยะทางที่จะวิ่ง (กม.)', 'Trip distance (km)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('ระยะทางที่จะวิ่ง (กม.)', 'Trip distance (km)')}
                value={state.tripDistance}
                onChange={(e) => updateField('tripDistance', e.target.value)}
                placeholder="250"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('รถกินน้ำมัน (กม./ลิตร)', 'Efficiency (km/L)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('รถกินน้ำมัน (กม./ลิตร)', 'Efficiency (km/L)')}
                value={state.efficiency}
                onChange={(e) => updateField('efficiency', e.target.value)}
                placeholder="14.5"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('ราคาน้ำมัน (บาท/ลิตร)', 'Price (THB/L)')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={tr('ราคาน้ำมัน (บาท/ลิตร)', 'Price (THB/L)')}
                value={state.pricePerLiter}
                onChange={(e) => updateField('pricePerLiter', e.target.value)}
                placeholder="35.50"
                className="liquid-glass-well w-full rounded-apple-widget px-3 py-2 text-[16px] sm:text-[14px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>
          </div>

          <div className="mt-4 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3.5">
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">
              {tr('ประมาณการค่าน้ำมันทริปนี้', 'Estimated trip fuel cost')}
            </p>
            <p className="mt-0.5 text-[24px] font-bold leading-none tabular-nums text-[var(--ink)]">
              {tripResult.hasResult ? num2.format(tripResult.totalCost) : '—'}
              <span className="ml-1 text-[13px] font-semibold text-[var(--ink-muted)]">
                {tr('บาท', 'THB')}
              </span>
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--hairline)] pt-2.5 text-left">
              <div>
                <p className="text-[11px] text-[var(--ink-tertiary)]">
                  {tr('ต้องใช้ประมาณ', 'Estimated fuel')}
                </p>
                <p className="text-[13px] font-bold tabular-nums text-[var(--ink)]">
                  {tripResult.litersNeeded > 0
                    ? `${num2.format(tripResult.litersNeeded)} L`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--ink-tertiary)]">
                  {tr('ตก กม. ละ', 'Cost / km')}
                </p>
                <p className="text-[13px] font-bold tabular-nums text-[var(--accent-text)]">
                  {tripResult.hasResult ? `${num2.format(tripResult.bahtPerKm)} ฿` : '—'}
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
