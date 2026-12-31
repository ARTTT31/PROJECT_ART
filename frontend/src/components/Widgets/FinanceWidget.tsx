'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Download, Loader2, Wallet } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import FinanceSummaryDialog from './FinanceSummaryDialog';
import FinanceEntryDialog, { type FinanceEntryValues } from './FinanceEntryDialog';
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
  MAX_FINANCE_ENTRIES,
  MAX_FINANCE_LABEL,
  type EntryType,
  type FinanceEntry,
  monthKeyOf,
  parseAmountInput,
  summarize,
  todayKey,
} from '@/lib/finance/summary';
import {
  FINANCE_OFFLINE_KEY,
  deletedIdSet,
  exportFinanceCsv,
  money,
  newFinanceId,
  type FinancePendingWrite,
  type FinanceSnapshot,
} from './finance/storage';
import { FinanceSummaryStrip } from './finance/FinanceSummaryStrip';
import { FinanceForm } from './finance/FinanceForm';
import { FinanceEntryList } from './finance/FinanceEntryList';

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
  const [backdateNotice, setBackdateNotice] = useState<string | null>(null);

  const pendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
      if (readPending(FINANCE_OFFLINE_KEY)) {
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
      if (!readCached<FinanceSnapshot>(FINANCE_OFFLINE_KEY)) {
        setError(tr('โหลดรายการไม่สำเร็จ', 'Could not load entries'));
      }
    } finally {
      setLoading(false);
    }
  }, [tr]);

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

      const save = async () => {
        try {
          if (isOffline()) {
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
          if (sequence === saveSequenceRef.current) {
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
      if (pendingRef.current) {
        clearTimeout(pendingRef.current);
        pendingRef.current = null;
        void persist(latestRef.current, latestBudgetRef.current);
      }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (backdateTimerRef.current) clearTimeout(backdateTimerRef.current);
    };
  }, [load, persist]);

  useEffect(() => {
    if (!readPending(FINANCE_OFFLINE_KEY)) return;
    retryPendingRef.current = true;
    if (!isOffline()) void persist(latestRef.current, latestBudgetRef.current);
  }, [persist]);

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
    const currentToday = todayKey();
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : currentToday;
    setError(null);
    setAmount('');
    setLabel('');
    setCategory('');
    setDate(currentToday);
    update([
      {
        id: newFinanceId(),
        type,
        label: label.trim().slice(0, MAX_FINANCE_LABEL),
        amount: value,
        date: entryDate,
        ...(category.trim() ? { category: category.trim().slice(0, 40) } : {}),
      },
      ...latestRef.current,
    ]);
    if (entryDate !== currentToday) {
      setBackdateNotice(entryDate);
      if (backdateTimerRef.current) clearTimeout(backdateTimerRef.current);
      backdateTimerRef.current = setTimeout(() => {
        backdateTimerRef.current = null;
        setBackdateNotice(null);
      }, 8000);
    }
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
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 ios-tabular"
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
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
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
            onClick={() => exportFinanceCsv(entries)}
            disabled={entries.length === 0}
            aria-label={tr('ส่งออกข้อมูล CSV', 'Export CSV data')}
            title={tr('ดาวน์โหลดไฟล์ CSV', 'Download CSV file')}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Download size={14} aria-hidden="true" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setSummaryOpen(true)}
            aria-label={tr('ดูภาพรวมรายรับรายจ่าย', 'View income and expense summary')}
            title={tr('ดูภาพรวมทุกเดือน', 'View the all-month summary')}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <BarChart3 size={14} aria-hidden="true" />
            <span className="hidden sm:inline">{tr('ภาพรวม', 'Summary')}</span>
          </button>
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      <FinanceSummaryStrip
        income={income}
        expense={expense}
        balance={balance}
        budget={budget}
        monthExpense={monthExpense}
        budgetUsed={budgetUsed}
        overBudget={overBudget}
      />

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

      {backdateNotice && (
        <div
          role="status"
          className="mt-2.5 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--info-soft)] px-3 py-1.5 text-[12px] text-[var(--info-ink)]"
        >
          <span className="min-w-0 truncate">
            {tr('บันทึกไปยังวันที่ {date} แล้ว', 'Saved to {date}', { date: backdateNotice })}
          </span>
          <button
            type="button"
            onClick={() => {
              setBackdateNotice(null);
              setSummaryOpen(true);
            }}
            className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--surface-chip)]"
          >
            {tr('เปิดภาพรวม', 'Open summary')}
          </button>
        </div>
      )}

      <FinanceForm
        type={type}
        label={label}
        amount={amount}
        date={date}
        category={category}
        onTypeChange={setType}
        onLabelChange={setLabel}
        onAmountChange={setAmount}
        onDateChange={setDate}
        onCategoryChange={setCategory}
        onSubmit={addEntry}
      />

      <FinanceEntryList entries={todayEntries} onEdit={setEditing} onRemove={removeEntry} />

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
