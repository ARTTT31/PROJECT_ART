'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Fuel, History, RotateCcw, Share2, Trash2 } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';
import { readOilPrices, type CachedOilPrice } from '@/lib/widgetSnapshot';
import { hapticTap } from '@/utils/haptics';
import { showDeleteConfirm } from '@/utils/sweetalert';

type FuelMode = 'efficiency' | 'trip';

interface StoredFuelCalc {
  mode: FuelMode;
  amount: string;
  pricePerLiter: string;
  distance: string;
  tripDistance: string;
  efficiency: string;
}

export interface FuelHistoryEntry {
  id: string;
  mode: FuelMode;
  createdAt: string;
  amount?: number;
  pricePerLiter: number;
  distance: number;
  liters: number;
  kmPerLiter: number;
  bahtPerKm: number;
  totalCost: number;
  note?: string;
}

const DEFAULT_STATE: StoredFuelCalc = {
  mode: 'efficiency',
  amount: '',
  pricePerLiter: '',
  distance: '',
  tripDistance: '',
  efficiency: '',
};

const MAX_HISTORY = 50;

/** Parse a typed decimal amount; blank and malformed inputs become 0. */
function toNumber(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function storageKey(): string {
  return scopedStorageKey('fuel-calc-state');
}

function historyStorageKey(): string {
  return scopedStorageKey('fuel-calc-history');
}

function migratedStorageKey(): string {
  return scopedStorageKey('fuel-calc-migrated');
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

function loadHistory(): FuelHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(historyStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FuelHistoryEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as FuelHistoryEntry).id === 'string' &&
        typeof (item as FuelHistoryEntry).distance === 'number',
    );
  } catch {
    return [];
  }
}

function formatEntryDate(iso: string, locale: 'th' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export default function FuelCalcWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr, locale } = useI18n();
  const intlLocale = locale === 'en' ? 'en-US' : 'th-TH';
  const num2 = useMemo(
    () =>
      new Intl.NumberFormat(intlLocale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [intlLocale],
  );
  const num1 = useMemo(
    () =>
      new Intl.NumberFormat(intlLocale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [intlLocale],
  );
  const [state, setState] = useState<StoredFuelCalc>(DEFAULT_STATE);
  const [history, setHistory] = useState<FuelHistoryEntry[]>([]);
  const [oilOptions, setOilOptions] = useState<CachedOilPrice[]>([]);
  const [sharedFeedback, setSharedFeedback] = useState(false);
  const [note, setNote] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const profileVersionRef = useRef<number | undefined>(undefined);
  const mutatedRef = useRef(false);

  useEffect(() => {
    const onVersion = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        profileVersionRef.current = next;
      }
    };
    window.addEventListener('workspace:profile-version', onVersion);
    return () => window.removeEventListener('workspace:profile-version', onVersion);
  }, []);

  const syncHistoryToServer = useCallback(
    async (nextEntries: FuelHistoryEntry[], retried = false) => {
      try {
        const post = () => {
          const body: { entries: FuelHistoryEntry[]; base_version?: number } = {
            entries: nextEntries,
          };
          if (typeof profileVersionRef.current === 'number') {
            body.base_version = profileVersionRef.current;
          }
          return fetchWithAuth('/api/v1/profile/fuel-history', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
        };
        let res = await post();
        if (res.status === 409 && !retried) {
          const fresh = await fetchWithAuth('/api/v1/profile/fuel-history');
          const freshVer = fresh.headers?.get?.('X-Profile-Version');
          if (freshVer && Number.isFinite(Number(freshVer))) {
            profileVersionRef.current = Number(freshVer);
          }
          // Retry once with the fresh version instead of calling the callback
          // recursively (the react-hooks rule rejects a self reference here).
          res = await post();
        }
        if (!res.ok) return;
        try {
          window.localStorage.setItem(migratedStorageKey(), '1');
        } catch {
          // Private mode
        }
        const savedVer = res.headers?.get?.('X-Profile-Version');
        if (savedVer && Number.isFinite(Number(savedVer))) {
          const nextVersion = Number(savedVer);
          profileVersionRef.current = nextVersion;
          window.dispatchEvent(
            new CustomEvent('workspace:profile-version', { detail: nextVersion }),
          );
        }
      } catch {
        // Offline: keep in localStorage; next online save/sync catches up.
      }
    },
    [],
  );

  useEffect(() => {
    setState(loadInitial());
    const local = loadHistory();
    setHistory(local);
    setOilOptions(readOilPrices());
    setHydrated(true);

    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/profile/fuel-history');
        if (!res.ok || cancelled) return;
        const ver = res.headers?.get?.('X-Profile-Version');
        if (ver && Number.isFinite(Number(ver))) {
          profileVersionRef.current = Number(ver);
        }
        const data = (await res.json()) as { entries?: unknown };
        if (!Array.isArray(data?.entries) || cancelled || mutatedRef.current) return;
        const serverEntries = data.entries as FuelHistoryEntry[];
        let alreadyMigrated = false;
        try {
          alreadyMigrated = window.localStorage.getItem(migratedStorageKey()) === '1';
        } catch {
          alreadyMigrated = false;
        }
        if (serverEntries.length > 0) {
          setHistory(serverEntries);
          try {
            window.localStorage.setItem(migratedStorageKey(), '1');
          } catch {
            // Private mode
          }
        } else if (alreadyMigrated) {
          // Server was explicitly cleared on another device.
          setHistory([]);
        } else if (local.length > 0) {
          void syncHistoryToServer(local);
        }
      } catch {
        // Offline or unauthenticated in isolated test environments.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [syncHistoryToServer]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey(), JSON.stringify(state));
    } catch {
      // Private mode: keep in memory only.
    }
  }, [state, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(historyStorageKey(), JSON.stringify(history));
    } catch {
      // Private mode: keep in memory only.
    }
  }, [history, hydrated]);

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
      amountVal,
      priceVal,
      distVal,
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
      distVal,
      effVal,
      priceVal,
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

  const historyStats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const effEntries = history.filter((item) => item.mode === 'efficiency' && item.kmPerLiter > 0);
    const avgKmL =
      effEntries.length > 0
        ? effEntries.reduce((sum, item) => sum + item.kmPerLiter, 0) / effEntries.length
        : 0;

    const monthEff = history.filter((item) => {
      if (item.mode !== 'efficiency') return false;
      const d = new Date(item.createdAt);
      return (
        !Number.isNaN(d.getTime()) &&
        d.getMonth() === currentMonth &&
        d.getFullYear() === currentYear
      );
    });
    const monthSpent = monthEff.reduce((sum, item) => sum + item.totalCost, 0);
    const monthDistance = monthEff.reduce((sum, item) => sum + item.distance, 0);

    return {
      count: history.length,
      avgKmL,
      monthCount: monthEff.length,
      monthSpent,
      monthDistance,
    };
  }, [history]);

  const canSave =
    state.mode === 'efficiency' ? efficiencyResult.hasCore : tripResult.hasResult;

  const hasAnyInput =
    state.mode === 'efficiency'
      ? Boolean(state.amount || state.pricePerLiter || state.distance || note)
      : Boolean(state.tripDistance || state.efficiency || state.pricePerLiter || note);

  const resetCurrent = () => {
    setNote('');
    setState((prev) =>
      prev.mode === 'efficiency'
        ? { ...prev, amount: '', distance: '' }
        : { ...prev, tripDistance: '' },
    );
  };

  const handleSaveEntry = () => {
    if (!canSave) return;
    hapticTap();
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `fuel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const trimmedNote = note.trim().slice(0, 60);

    const entry: FuelHistoryEntry =
      state.mode === 'efficiency'
        ? {
            id,
            mode: 'efficiency',
            createdAt: new Date().toISOString(),
            amount: efficiencyResult.amountVal,
            pricePerLiter: efficiencyResult.priceVal,
            distance: efficiencyResult.distVal,
            liters: efficiencyResult.liters,
            kmPerLiter: efficiencyResult.kmPerLiter,
            bahtPerKm: efficiencyResult.bahtPerKm,
            totalCost: efficiencyResult.amountVal,
            note: trimmedNote || undefined,
          }
        : {
            id,
            mode: 'trip',
            createdAt: new Date().toISOString(),
            pricePerLiter: tripResult.priceVal,
            distance: tripResult.distVal,
            liters: tripResult.litersNeeded,
            kmPerLiter: tripResult.effVal,
            bahtPerKm: tripResult.bahtPerKm,
            totalCost: tripResult.totalCost,
            note: trimmedNote || undefined,
          };

    mutatedRef.current = true;
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, MAX_HISTORY);
      void syncHistoryToServer(next);
      return next;
    });
    setNote('');
  };

  const handleDeleteEntry = (id: string) => {
    hapticTap();
    mutatedRef.current = true;
    setHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      void syncHistoryToServer(next);
      return next;
    });
  };

  const handleClearHistory = async () => {
    const confirm = await showDeleteConfirm(
      tr('ล้างประวัติค่าน้ำมันทั้งหมด?', 'Clear all fuel history?'),
      tr(
        'รายการที่บันทึกไว้ทั้งหมด ({count} รายการ) จะถูกลบออกจากทุกอุปกรณ์',
        'All {count} saved entries will be removed from every device',
        { count: history.length },
      ),
    );
    if (!confirm.isConfirmed) return;
    hapticTap();
    mutatedRef.current = true;
    setHistory([]);
    void syncHistoryToServer([]);
  };

  const handleShare = async () => {
    if (!canSave) return;
    hapticTap();
    const text =
      state.mode === 'efficiency'
        ? tr(
            `สรุปค่าน้ำมัน: เติม ${num2.format(efficiencyResult.amountVal)} ฿ · ${num1.format(efficiencyResult.distVal)} กม. · ${num2.format(efficiencyResult.bahtPerKm)} ฿/กม.${efficiencyResult.kmPerLiter > 0 ? ` · ${num2.format(efficiencyResult.kmPerLiter)} กม./ลิตร` : ''}`,
            `Fuel summary: ${num2.format(efficiencyResult.amountVal)} THB · ${num1.format(efficiencyResult.distVal)} km · ${num2.format(efficiencyResult.bahtPerKm)} THB/km${efficiencyResult.kmPerLiter > 0 ? ` · ${num2.format(efficiencyResult.kmPerLiter)} km/L` : ''}`,
          )
        : tr(
            `ประมาณการค่าน้ำมันทริป: ${num1.format(tripResult.distVal)} กม. · ${num2.format(tripResult.totalCost)} ฿ (${num2.format(tripResult.litersNeeded)} L · ${num2.format(tripResult.bahtPerKm)} ฿/กม.)`,
            `Trip fuel estimate: ${num1.format(tripResult.distVal)} km · ${num2.format(tripResult.totalCost)} THB (${num2.format(tripResult.litersNeeded)} L · ${num2.format(tripResult.bahtPerKm)} THB/km)`,
          );

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: tr('สรุปค่าน้ำมัน', 'Fuel summary'), text });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setSharedFeedback(true);
        window.setTimeout(() => setSharedFeedback(false), 1800);
      }
    } catch {
      // User cancelled share sheet.
    }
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

      {/* Quick fuel price chips from OilPriceWidget cache */}
      {oilOptions.length > 0 && (
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {oilOptions.map((oil) => (
            <button
              key={oil.key}
              type="button"
              onClick={() => {
                hapticTap();
                updateField('pricePerLiter', oil.price.toFixed(2));
              }}
              className="small-control shrink-0 rounded-full bg-[var(--surface-grouped)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] active:scale-[0.95]"
            >
              {oil.name} · {oil.price.toFixed(2)}
            </button>
          ))}
        </div>
      )}

      {/* Save & share row */}
      <div className="mt-3 flex items-center gap-2">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSave) {
              e.preventDefault();
              handleSaveEntry();
            }
          }}
          placeholder={tr('โน้ตสั้นๆ เช่น ปตท. รังสิต', 'Optional note, e.g. PTT Rangsit')}
          aria-label={tr('โน้ตบันทึกน้ำมัน', 'Fuel record note')}
          maxLength={60}
          className="liquid-glass-well min-h-[38px] flex-1 rounded-full px-3.5 py-1.5 text-[16px] sm:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <button
          type="button"
          onClick={() => void handleShare()}
          disabled={!canSave}
          aria-label={tr('แชร์สรุปค่าน้ำมัน', 'Share fuel summary')}
          title={tr('แชร์ / คัดลอกสรุป', 'Share / copy summary')}
          className="small-control inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-grouped)] text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)] transition-all hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {sharedFeedback ? (
            <Check size={15} className="text-[var(--success)]" aria-hidden="true" />
          ) : (
            <Share2 size={15} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={handleSaveEntry}
          disabled={!canSave}
          className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-semibold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <BookmarkPlus size={14} aria-hidden="true" />
          <span>{tr('บันทึก', 'Save')}</span>
        </button>
      </div>

      {/* Saved history */}
      {history.length > 0 && (
        <div className="mt-4 border-t border-[var(--hairline)] pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
              <History size={13} aria-hidden="true" />
              <span>{tr('ประวัติที่บันทึก', 'Saved log')}</span>
              <span className="rounded-full bg-[var(--surface-chip)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--ink-muted)]">
                {historyStats.count}
              </span>
              {historyStats.avgKmL > 0 && (
                <span className="truncate text-[11px] font-medium text-[var(--ink-tertiary)] tabular-nums">
                  · {tr('เฉลี่ย', 'avg')} {num2.format(historyStats.avgKmL)}{' '}
                  {tr('กม./ล.', 'km/L')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleClearHistory}
              className="small-control shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold text-[var(--danger-ink)] transition-colors hover:bg-[var(--danger-soft)]"
            >
              {tr('ล้างทั้งหมด', 'Clear all')}
            </button>
          </div>

          {historyStats.monthCount > 0 && (
            <div className="mb-2 grid grid-cols-2 gap-2 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-[11px]">
              <div>
                <p className="text-[var(--ink-tertiary)]">{tr('เดือนนี้เติมรวม', 'Spent this month')}</p>
                <p className="font-bold tabular-nums text-[var(--ink)]">
                  {num2.format(historyStats.monthSpent)} ฿
                </p>
              </div>
              <div>
                <p className="text-[var(--ink-tertiary)]">{tr('ระยะทางเดือนนี้', 'Distance this month')}</p>
                <p className="font-bold tabular-nums text-[var(--ink)]">
                  {num1.format(historyStats.monthDistance)} {tr('กม.', 'km')}
                </p>
              </div>
            </div>
          )}

          <ul className="max-h-52 divide-y divide-[var(--hairline)] overflow-y-auto rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)]">
            {history.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                        entry.mode === 'efficiency'
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)]'
                          : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      }`}
                    >
                      {entry.mode === 'efficiency'
                        ? tr('เติม', 'Fill')
                        : tr('ทริป', 'Trip')}
                    </span>
                    <span className="text-[12px] font-semibold tabular-nums text-[var(--ink)]">
                      {num2.format(entry.totalCost)} ฿ · {num1.format(entry.distance)}{' '}
                      {tr('กม.', 'km')}
                    </span>
                    {entry.note && (
                      <span className="truncate text-[11px] text-[var(--ink-muted)]">
                        — {entry.note}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                    {entry.kmPerLiter > 0
                      ? `${num2.format(entry.kmPerLiter)} ${tr('กม./ล.', 'km/L')} · `
                      : ''}
                    {num2.format(entry.bahtPerKm)} ฿/{tr('กม.', 'km')}
                    {entry.createdAt ? ` · ${formatEntryDate(entry.createdAt, locale)}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteEntry(entry.id)}
                  aria-label={tr('ลบรายการนี้', 'Delete this entry')}
                  className="small-control flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-ink)] active:scale-[0.95]"
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
