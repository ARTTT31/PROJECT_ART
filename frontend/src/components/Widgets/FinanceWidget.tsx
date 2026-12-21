'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  Download,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import FinanceSummaryDialog from './FinanceSummaryDialog';
import FinanceEntryDialog, { type FinanceEntryValues } from './FinanceEntryDialog';
import DatePicker from '@/components/ui/DatePicker';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { readUserCookie } from '@/lib/api/userCookie';
import {
  clearPending,
  isOffline,
  readCached,
  readPending,
  writeCached,
  writePending,
} from '@/lib/offline/localStore';
import { useOnlineStatus } from '@/lib/offline/useOnlineStatus';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  FINANCE_CATEGORIES,
  MAX_FINANCE_ENTRIES,
  MAX_FINANCE_LABEL,
  type EntryType,
  type FinanceEntry,
  monthKeyOf,
  parseAmountInput,
  summarize,
  todayKey,
  toCsv,
} from '@/lib/finance/summary';

const money = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });

const FINANCE_OFFLINE_KEY = 'profile/finance';

interface FinanceSnapshot {
  entries: FinanceEntry[];
  budget: number | null;
}

interface FinancePendingWrite extends FinanceSnapshot {
  /** Deletions made offline, so the reconnect merge does not resurrect them. */
  deletedIds: string[];
}

/**
 * Ids another device deleted. The API keeps them as tombstones and returns them
 * with every read; anything in this list must not survive a merge, or a browser
 * holding an old copy would write the row straight back.
 */
function deletedIdSet(raw: unknown): Set<string> {
  return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `f-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Income / expense tracker for today, stored per account on the server.
 *
 * Writes are whole-list PUTs, so a save first reads the server copy and merges
 * in entries added by another tab or device instead of silently dropping them.
 * Deletions made here are remembered (``deletedRef``) so that merge does not
 * resurrect them.
 */
export default function FinanceWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  // Paint the last known list before the network answers — and when it cannot:
  // the server copy is one source, the offline mirror in localStorage the other.
  const [initial] = useState(() => ({
    cached: readCached<FinanceSnapshot>(FINANCE_OFFLINE_KEY),
    pending: readPending<FinancePendingWrite>(FINANCE_OFFLINE_KEY),
  }));
  const [entries, setEntries] = useState<FinanceEntry[]>(initial.cached?.data.entries ?? []);
  const [budget, setBudget] = useState<number | null>(initial.cached?.data.budget ?? null);
  const [loading, setLoading] = useState(initial.cached === null);
  const [saving, setSaving] = useState(false);
  const [pendingSync, setPendingSync] = useState(initial.pending !== null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnlineStatus();
  const [type, setType] = useState<EntryType>('expense');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayKey);
  const [category, setCategory] = useState('');
  const [today, setToday] = useState(todayKey);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [undo, setUndo] = useState<FinanceEntry | null>(null);

  const pendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef<FinanceEntry[]>(initial.cached?.data.entries ?? []);
  const latestBudgetRef = useRef<number | null>(initial.cached?.data.budget ?? null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveSequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const deletedRef = useRef<Set<string>>(new Set(initial.pending?.data.deletedIds ?? []));
  const retryPendingRef = useRef(false);
  const profileVersionRef = useRef<number | undefined>(
    (readUserCookie() as { profile_version?: number } | null)?.profile_version,
  );

  const load = useCallback(async () => {
    setError(null);
    // Offline: the cached list already painted, and fetching would only add
    // failed requests to the console.
    if (isOffline()) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchWithAuth('/api/v1/profile/finance');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ver = res.headers?.get?.('X-Profile-Version');
      if (ver) {
        const parsedVer = Number(ver);
        if (Number.isFinite(parsedVer)) profileVersionRef.current = parsedVer;
      }
      const data = (await res.json()) as {
        entries?: FinanceEntry[];
        budget?: number | null;
        deleted_ids?: unknown;
      };
      const deleted = deletedIdSet(data.deleted_ids);
      const loaded = (Array.isArray(data.entries) ? data.entries : []).filter(
        (entry) => !deleted.has(entry.id),
      );
      const loadedBudget = typeof data.budget === 'number' ? data.budget : null;
      // An edit made offline has not reached the server yet. Replacing the list
      // with the older server copy would silently drop it before the flush.
      if (readPending(FINANCE_OFFLINE_KEY)) {
        // The unsent local list wins, except for rows another device deleted
        // while this one was away: the tombstones are newer than the edit.
        const local = latestRef.current.filter((entry) => !deleted.has(entry.id));
        if (local.length !== latestRef.current.length) {
          latestRef.current = local;
          setEntries(local);
        }
        setPendingSync(true);
        return;
      }
      latestRef.current = loaded;
      latestBudgetRef.current = loadedBudget;
      setEntries(loaded);
      setBudget(loadedBudget);
      writeCached(FINANCE_OFFLINE_KEY, { entries: loaded, budget: loadedBudget });
    } catch {
      // A cached list stays on screen; only a first load with nothing stored is
      // worth the error banner.
      if (!readCached<FinanceSnapshot>(FINANCE_OFFLINE_KEY)) {
        setError(tr('โหลดรายการไม่สำเร็จ', 'Could not load entries'));
      }
    } finally {
      setLoading(false);
    }
  }, [tr]);

  /**
   * Add entries another tab/device saved since this one loaded.
   *
   * The endpoint replaces the whole list, so without this a save from here
   * would erase whatever the other client added in the meantime.
   */
  const mergeWithServer = useCallback(async (local: FinanceEntry[]): Promise<FinanceEntry[]> => {
    try {
      const res = await fetchWithAuth('/api/v1/profile/finance');
      if (!res.ok) return local;
      const ver = res.headers?.get?.('X-Profile-Version');
      if (ver && Number.isFinite(Number(ver))) {
        profileVersionRef.current = Number(ver);
      }
      const data = (await res.json()) as { entries?: FinanceEntry[]; deleted_ids?: unknown };
      const serverEntries = Array.isArray(data.entries) ? data.entries : [];
      const serverDeleted = deletedIdSet(data.deleted_ids);
      // A row another device deleted must disappear here too, not come back
      // with this save simply because it is still in this browser's list.
      const keptLocal = local.filter((entry) => !serverDeleted.has(entry.id));
      const localIds = new Set(keptLocal.map((entry) => entry.id));
      const remoteOnly = serverEntries.filter(
        (entry) =>
          !localIds.has(entry.id) &&
          !serverDeleted.has(entry.id) &&
          !deletedRef.current.has(entry.id),
      );

      const merged = [...keptLocal, ...remoteOnly].slice(0, MAX_FINANCE_ENTRIES);
      const changed =
        merged.length !== local.length ||
        merged.some((entry, index) => entry.id !== local[index]?.id);
      if (!changed) return merged;

      latestRef.current = merged;
      if (mountedRef.current) setEntries(merged);
      return merged;
    } catch {
      return local;
    }
  }, []);

  const persist = useCallback(
    (next: FinanceEntry[], nextBudget: number | null) => {
      const sequence = ++saveSequenceRef.current;
      // Mirror the edit before touching the network: if the request cannot go
      // out, this snapshot is what the next connection replays.
      writeCached(FINANCE_OFFLINE_KEY, { entries: next, budget: nextBudget });
      writePending(FINANCE_OFFLINE_KEY, {
        entries: next,
        budget: nextBudget,
        deletedIds: Array.from(deletedRef.current),
      } satisfies FinancePendingWrite);
      if (mountedRef.current) {
        setSaving(true);
        setPendingSync(true);
      }

      // Queue writes so a slower earlier request cannot overwrite a newer list,
      // and so the payload order matches the order the user made the edits.
      const save = async () => {
        try {
          if (isOffline()) {
            // Keep the snapshot pending; the `online` event or the retry timer
            // below flushes it once the connection is back.
            retryPendingRef.current = true;
            if (sequence === saveSequenceRef.current && mountedRef.current) setSaving(false);
            return;
          }
          const merged = await mergeWithServer(next);
          const payload: {
            entries: FinanceEntry[];
            budget: number | null;
            deleted_ids: string[];
            base_version?: number;
          } = {
            entries: merged,
            budget: nextBudget,
            deleted_ids: Array.from(deletedRef.current),
          };
          if (typeof profileVersionRef.current === 'number') {
            payload.base_version = profileVersionRef.current;
          }
          const res = await fetchWithAuth('/api/v1/profile/finance', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (res.status === 409) {
            // Do NOT advance profileVersionRef here — doing so would make the
            // next retry silently overwrite the other device's newer changes.
            retryPendingRef.current = false;
            if (sequence === saveSequenceRef.current && mountedRef.current) {
              setError(
                tr(
                  'มีข้อมูลใหม่จากอุปกรณ์อื่น กรุณาโหลดหน้าใหม่ก่อนบันทึก',
                  'Updated from another device. Please reload before saving.',
                ),
              );
              setSaving(false);
            }
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const savedVer = res.headers?.get?.('X-Profile-Version');
          if (savedVer && Number.isFinite(Number(savedVer))) {
            profileVersionRef.current = Number(savedVer);
            window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: Number(savedVer) }));
          } else if (typeof profileVersionRef.current === 'number') {
            profileVersionRef.current += 1;
            window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: profileVersionRef.current }));
          }
          retryPendingRef.current = false;
          // A newer edit may already be queued; it owns the pending snapshot, so
          // only the last save reconciles the mirror and tombstones.
          if (sequence === saveSequenceRef.current) {
            // Everything local (including this session's deletions) is now the
            // server copy, so tombstones are no longer needed.
            deletedRef.current.clear();
            clearPending(FINANCE_OFFLINE_KEY);
            writeCached(FINANCE_OFFLINE_KEY, { entries: merged, budget: nextBudget });
            if (mountedRef.current) {
              setError(null);
              setPendingSync(false);
              setSaving(false);
            }
          }
        } catch {
          retryPendingRef.current = true;
          if (sequence === saveSequenceRef.current && mountedRef.current) {
            setError(
              tr(
                'บันทึกในเครื่องแล้ว ระบบจะซิงก์ให้เมื่อกลับมาออนไลน์',
                'Saved on this device · it will sync when you are back online',
              ),
            );
            setSaving(false);
          }
        }
      };

      const queued = saveQueueRef.current.then(save, save);
      saveQueueRef.current = queued.then(
        () => undefined,
        () => undefined,
      );
      return queued;
    },
    [mergeWithServer, tr],
  );

  useEffect(() => {
    mountedRef.current = true;
    void load();
    const onVersion = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        profileVersionRef.current = next;
      }
    };
    window.addEventListener('workspace:profile-version', onVersion);
    return () => {
      window.removeEventListener('workspace:profile-version', onVersion);
      mountedRef.current = false;
      // Leaving the dashboard must not drop an edit made inside the debounce
      // window. Flush only when a save is still pending; a fired timer is
      // cleared when it runs, so this cannot double-save.
      if (pendingRef.current) {
        clearTimeout(pendingRef.current);
        pendingRef.current = null;
        void persist(latestRef.current, latestBudgetRef.current);
      }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, [load, persist]);

  // An edit queued in an earlier session (tab closed while offline) is replayed
  // as soon as this widget is back on screen with a connection.
  useEffect(() => {
    if (!readPending(FINANCE_OFFLINE_KEY)) return;
    retryPendingRef.current = true;
    if (!isOffline()) void persist(latestRef.current, latestBudgetRef.current);
  }, [persist]);

  // A failed save keeps a retry pending instead of losing the edit: retry when
  // the connection comes back, and on a slow interval as a fallback.
  useEffect(() => {
    const retry = () => {
      if (!retryPendingRef.current) return;
      retryPendingRef.current = false;
      void persist(latestRef.current, latestBudgetRef.current);
    };
    const interval = setInterval(retry, 15_000);
    window.addEventListener('online', retry);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', retry);
    };
  }, [persist]);

  // "Today" has to move on its own: an always-on dashboard used to keep showing
  // yesterday's rows under the "วันนี้" heading until the next edit.
  useEffect(() => {
    const tick = () => setToday(todayKey());
    const interval = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const scheduleSave = useCallback(() => {
    if (pendingRef.current) clearTimeout(pendingRef.current);
    pendingRef.current = setTimeout(() => {
      pendingRef.current = null;
      void persist(latestRef.current, latestBudgetRef.current);
    }, 400);
  }, [persist]);

  const update = (next: FinanceEntry[]) => {
    latestRef.current = next;
    setEntries(next);
    scheduleSave();
  };

  const saveBudget = (value: number | null) => {
    latestBudgetRef.current = value;
    setBudget(value);
    scheduleSave();
  };

  const addEntry = () => {
    const value = parseAmountInput(amount);
    if (value === null) {
      setError(tr('กรอกจำนวนเงินให้ถูกต้อง', 'Enter a valid amount'));
      return;
    }
    if (latestRef.current.length >= MAX_FINANCE_ENTRIES) {
      setError(
        tr('เก็บได้สูงสุด {count} รายการ', 'You can keep up to {count} entries', {
          count: money.format(MAX_FINANCE_ENTRIES),
        }),
      );
      return;
    }
    setError(null);
    setAmount('');
    setLabel('');
    setCategory('');
    setDate(todayKey());
    update([
      {
        id: newId(),
        type,
        label: label.trim().slice(0, MAX_FINANCE_LABEL),
        amount: value,
        date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayKey(),
        ...(category.trim() ? { category: category.trim().slice(0, 40) } : {}),
      },
      ...latestRef.current,
    ]);
  };

  const applyEdit = (values: FinanceEntryValues) => {
    if (!editing) return;
    update(
      latestRef.current.map((entry) =>
        entry.id === editing.id
          ? {
              ...entry,
              type: values.type,
              label: values.label,
              amount: values.amount,
              date: values.date,
              ...(values.category ? { category: values.category } : { category: undefined }),
            }
          : entry,
      ),
    );
    setEditing(null);
  };

  const removeEntry = (entry: FinanceEntry) => {
    deletedRef.current.add(entry.id);
    update(latestRef.current.filter((item) => item.id !== entry.id));
    setUndo(entry);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      undoTimerRef.current = null;
      setUndo(null);
    }, 8000);
  };

  const undoDelete = () => {
    if (!undo) return;
    deletedRef.current.delete(undo.id);
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    update([undo, ...latestRef.current]);
    setUndo(null);
  };

  const todayEntries = useMemo(
    () => entries.filter((entry) => entry.date === today),
    [entries, today],
  );
  const income = todayEntries
    .filter((entry) => entry.type === 'income')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const expense = todayEntries
    .filter((entry) => entry.type === 'expense')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const balance = income - expense;

  const monthExpense = useMemo(() => {
    const month = monthKeyOf(today);
    return summarize(
      entries.filter((entry) => entry.type === 'expense' && monthKeyOf(entry.date) === month),
    ).expense;
  }, [entries, today]);
  const budgetUsed = budget && budget > 0 ? Math.min(100, (monthExpense / budget) * 100) : 0;
  const overBudget = budget !== null && monthExpense > budget;

  const handleExportCsv = () => {
    if (entries.length === 0) return;
    const blob = new Blob([`\uFEFF${toCsv(entries)}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    link.download = `finance-all-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div
        className="flex h-full min-h-[300px] items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
        role="status"
        aria-live="polite"
        aria-label={tr('กำลังโหลดรายรับรายจ่าย', 'Loading income and expenses')}
      >
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
      </div>
    );
  }

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="finance-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--success-soft)] text-[var(--success-ink)]">
            <Wallet size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="finance-title"
              className="truncate text-[16px] font-bold tracking-tight text-[var(--ink)]"
            >
              {tr('รายรับ – รายจ่ายวันนี้', 'Income and expenses today')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {todayEntries.length > 0
                ? tr('{count} รายการวันนี้', 'Entries today: {count}', {
                    count: todayEntries.length,
                  })
                : tr('บันทึกรายการแรกของวัน', 'Add your first entry of the day')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={entries.length === 0}
            aria-label={tr('ส่งออกข้อมูล CSV', 'Export CSV data')}
            title={tr('ดาวน์โหลดไฟล์ CSV', 'Download CSV file')}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Download size={13} aria-hidden="true" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setSummaryOpen(true)}
            aria-label={tr('ดูภาพรวมรายรับรายจ่าย', 'View income and expense summary')}
            title={tr('ดูภาพรวมทุกเดือน', 'View the all-month summary')}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <BarChart3 size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{tr('ภาพรวม', 'Summary')}</span>
          </button>
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="rounded-apple-widget bg-[var(--success-soft)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--success-ink)]">
            {tr('รายรับ', 'Income')}
          </span>
          <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
            {money.format(income)}
          </span>
        </div>
        <div className="rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--danger-ink)]">
            {tr('รายจ่าย', 'Expenses')}
          </span>
          <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
            {money.format(expense)}
          </span>
        </div>
        <div className="rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--ink-muted)]">
            {tr('คงเหลือ', 'Balance')}
          </span>
          <span
            className={`mt-0.5 block tabular-nums text-[15px] font-extrabold ${
              balance < 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'
            }`}
          >
            {money.format(balance)}
          </span>
        </div>
      </div>

      {budget !== null && (
        <div className="mt-2.5 rounded-apple-widget bg-[var(--surface-subtle)] px-3 py-2">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[var(--ink-muted)]">
              {tr('งบเดือนนี้', 'Monthly budget')}
            </span>
            <span
              className={`tabular-nums font-bold ${overBudget ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'}`}
            >
              {money.format(monthExpense)} / {money.format(budget)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-chip)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overBudget ? 'bg-[var(--danger)]' : budgetUsed > 80 ? 'bg-[var(--warning)]' : 'bg-[var(--success)]'
              }`}
              style={{ width: `${Math.max(2, budgetUsed)}%` }}
            />
          </div>
          {overBudget && (
            <p className="mt-1 text-[11px] font-semibold text-[var(--danger-ink)]">
              {tr('เกินงบไป {amount} แล้ว', 'Over budget by {amount}', {
                amount: money.format(monthExpense - budget),
              })}
            </p>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-2.5 rounded-apple-md bg-[var(--danger-soft)] px-3 py-1.5 text-[12px] text-[var(--danger-ink)]"
        >
          {error}
        </p>
      )}

      {undo && (
        <div
          role="status"
          className="mt-2.5 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--surface-inverse)] px-3 py-1.5 text-[12px] text-[var(--ink-inverse)]"
        >
          <span className="min-w-0 truncate">
            {tr('ลบ “{label}” แล้ว', 'Deleted “{label}”', {
              label:
                undo.label ||
                tr(
                  undo.type === 'income' ? 'รายรับ' : 'รายจ่าย',
                  undo.type === 'income' ? 'Income' : 'Expense',
                ),
            })}
          </span>
          <button
            type="button"
            onClick={undoDelete}
            className="shrink-0 rounded-full bg-[var(--glass-20)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink-inverse)] transition-colors hover:bg-[var(--glass-40)]"
          >
            {tr('เลิกทำ', 'Undo')}
          </button>
        </div>
      )}

      <form
        className="mt-3 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          addEntry();
        }}
      >
        <div className="flex gap-2">
          <div
            className="inline-flex rounded-full bg-[var(--surface-chip)] p-0.5"
            role="group"
            aria-label={tr('ประเภทรายการ', 'Entry type')}
          >
            {(['expense', 'income'] as EntryType[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setType(option)}
                aria-pressed={type === option}
                className={`rounded-full px-3 py-1 text-[12px] font-bold transition-colors ${
                  type === option ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-muted)]'
                }`}
              >
                {option === 'expense' ? tr('รายจ่าย', 'Expense') : tr('รายรับ', 'Income')}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={tr('รายการ เช่น ค่ากาแฟ', 'Entry, e.g. coffee')}
            aria-label={tr('ชื่อรายการ', 'Entry name')}
            maxLength={MAX_FINANCE_LABEL}
            className="min-w-0 flex-1 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-1.5 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder={tr('จำนวนเงิน', 'Amount')}
            aria-label={tr('จำนวนเงิน', 'Amount')}
            className="min-w-0 flex-1 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
          <DatePicker
            value={date}
            onChange={setDate}
            ariaLabel={tr('วันที่', 'Date')}
            size="sm"
            className="w-[144px] shrink-0"
          />
          <button
            type="submit"
            aria-label={tr('เพิ่มรายการ', 'Add entry')}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-95 disabled:opacity-40"
            disabled={!amount.trim()}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>

        <input
          type="text"
          list="finance-categories"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          placeholder={tr('หมวดหมู่ (ไม่บังคับ)', 'Category (optional)')}
          aria-label={tr('หมวดหมู่', 'Category')}
          maxLength={40}
          className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-1.5 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <datalist id="finance-categories">
          {FINANCE_CATEGORIES.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      </form>

      <ul
        className="mt-3 max-h-[248px] min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5"
        aria-label={tr('รายการวันนี้', "Today's entries")}
      >
        {todayEntries.length === 0 ? (
          <li className="flex min-h-[92px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-3 py-4 text-center text-[13px] text-[var(--ink-tertiary)]">
            <Wallet size={18} className="mb-1.5 text-[var(--ink-faint)]" aria-hidden="true" />
            {tr('ยังไม่มีรายการวันนี้', 'No entries today yet')}
          </li>
        ) : (
          todayEntries.map((entry) => (
            <li
              key={entry.id}
              className="group flex items-center gap-2.5 rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2"
            >
              {entry.type === 'income' ? (
                <ArrowUpCircle size={16} className="shrink-0 text-[var(--success-ink)]" aria-hidden="true" />
              ) : (
                <ArrowDownCircle size={16} className="shrink-0 text-[var(--danger-ink)]" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-[var(--ink)]">
                  {entry.label ||
                    (entry.type === 'income' ? tr('รายรับ', 'Income') : tr('รายจ่าย', 'Expense'))}
                </span>
                {entry.category && (
                  <span className="block truncate text-[11px] text-[var(--ink-tertiary)]">
                    {entry.category}
                  </span>
                )}
              </span>
              <span
                className={`shrink-0 tabular-nums text-[13px] font-bold ${
                  entry.type === 'income' ? 'text-[var(--success-ink)]' : 'text-[var(--ink)]'
                }`}
              >
                {entry.type === 'income' ? '+' : '−'}
                {money.format(entry.amount)}
              </span>
              <button
                type="button"
                onClick={() => setEditing(entry)}
                aria-label={tr(
                  `แก้ไข ${entry.label || 'รายการ'}`,
                  `Edit ${entry.label || 'entry'}`,
                )}
                className="shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent-text)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <Pencil size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => removeEntry(entry)}
                aria-label={tr(
                  `ลบ ${entry.label || 'รายการ'}`,
                  `Delete ${entry.label || 'entry'}`,
                )}
                className="shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] opacity-100 transition-colors hover:bg-[var(--surface)] hover:text-[var(--danger-ink)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </li>
          ))
        )}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-[var(--hairline-soft)] pt-2 text-[11px] text-[var(--ink-secondary)]">
        <span>{tr('บันทึกอัตโนมัติ', 'Auto-saved')}</span>
        <span className="inline-flex items-center gap-1">
          {saving && <Loader2 size={10} className="animate-spin" aria-hidden="true" />}
          {!online
            ? tr('ออฟไลน์ · บันทึกในเครื่องแล้ว', 'Offline · Saved locally')
            : saving
              ? tr('กำลังบันทึก...', 'Saving...')
              : pendingSync
                ? tr('รอเชื่อมต่อเพื่อซิงก์', 'Pending sync')
                : `${money.format(entries.length)}/${money.format(MAX_FINANCE_ENTRIES)}`}
        </span>
      </div>

      <FinanceSummaryDialog
        open={summaryOpen}
        onOpenChange={setSummaryOpen}
        entries={entries}
        budget={budget}
        onBudgetChange={saveBudget}
      />
      <FinanceEntryDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        entry={editing}
        onSubmit={applyEdit}
      />
    </section>
  );
}
