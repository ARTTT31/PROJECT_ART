'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, CalendarPlus, Check, Palmtree, Plus, Trash2 } from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { readCached, readPending, writeCached, writePending, clearPending } from '@/lib/offline/localStore';
import { useI18n } from '@/lib/i18n/I18nProvider';
import DatePicker from '@/components/ui/DatePicker';

export type ReminderKind = 'errand' | 'leave' | 'other';

export interface PersonalReminder {
  id: string;
  date: string;
  title: string;
  kind: ReminderKind;
  note?: string;
  done: boolean;
}

const CACHE_KEY = 'profile/reminders';

const KIND_META: Record<ReminderKind, { label: string; labelEn: string; icon: typeof Briefcase }> = {
  errand: { label: 'ธุระ', labelEn: 'Errand', icon: Briefcase },
  leave: { label: 'ลาหยุด', labelEn: 'Leave', icon: Palmtree },
  other: { label: 'อื่น ๆ', labelEn: 'Other', icon: CalendarPlus },
};

function todayISO(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sortReminders(items: PersonalReminder[]): PersonalReminder[] {
  return [...items].sort((a, b) => a.date.localeCompare(b.date));
}

function daysUntil(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Personal planner entries: the errands and leave days that are not company
 * holidays. Reads the offline mirror first, keeps edits locally when the
 * connection is down, and replays them when it returns — the same contract the
 * other widgets follow.
 */
export default function PersonalReminders() {
  const { tr } = useI18n();
  const [reminders, setReminders] = useState<PersonalReminder[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [kind, setKind] = useState<ReminderKind>('errand');
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const flushing = useRef(false);

  const persist = useCallback(async (next: PersonalReminder[]) => {
    const ordered = sortReminders(next);
    setReminders(ordered);
    writeCached(CACHE_KEY, { reminders: ordered });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      writePending(CACHE_KEY, { reminders: ordered });
      setStatus(
        tr(
          'ออฟไลน์ · บันทึกในเครื่องแล้ว จะซิงก์เมื่อกลับมาออนไลน์',
          'Offline · saved locally and will sync when back online',
        ),
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetchWithAuth('/api/v1/planner/reminders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminders: ordered }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      clearPending(CACHE_KEY);
      setStatus(tr('บันทึกแล้ว', 'Saved'));
    } catch {
      writePending(CACHE_KEY, { reminders: ordered });
      setStatus(
        tr('ยังซิงก์ไม่ได้ · เก็บไว้ในเครื่องแล้ว', 'Not synced yet · kept on this device'),
      );
    } finally {
      setSaving(false);
    }
  }, [tr]);

  const load = useCallback(async () => {
    const cached = readCached<{ reminders: PersonalReminder[] }>(CACHE_KEY);
    const pending = readPending<{ reminders: PersonalReminder[] }>(CACHE_KEY);
    if (pending?.data?.reminders) {
      setReminders(sortReminders(pending.data.reminders));
      setLoading(false);
    } else if (cached?.data?.reminders) {
      setReminders(sortReminders(cached.data.reminders));
      setLoading(false);
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchWithAuth('/api/v1/planner/reminders');
      if (!res.ok) return;
      const body = (await res.json()) as { reminders?: PersonalReminder[] };
      const fromServer = Array.isArray(body.reminders) ? body.reminders : [];
      // An unsent local edit is newer than what the server still has.
      if (readPending<{ reminders: PersonalReminder[] }>(CACHE_KEY)) return;
      setReminders(sortReminders(fromServer));
      writeCached(CACHE_KEY, { reminders: fromServer });
    } catch {
      // Cached list stays on screen; nothing to report.
    } finally {
      setLoading(false);
    }
  }, []);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    const pending = readPending<{ reminders: PersonalReminder[] }>(CACHE_KEY);
    if (!pending?.data?.reminders) return;
    flushing.current = true;
    try {
      const res = await fetchWithAuth('/api/v1/planner/reminders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminders: pending.data.reminders }),
      });
      if (res.ok) {
        clearPending(CACHE_KEY);
        setStatus(tr('ซิงก์รายการที่ค้างไว้แล้ว', 'Synced pending items'));
      }
    } catch {
      // Still offline: the pending marker stays for the next attempt.
    } finally {
      flushing.current = false;
    }
  }, [tr]);

  useEffect(() => {
    void load();
    void flush();
    const onOnline = () => void flush();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [load, flush]);

  const add = async () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const entry: PersonalReminder = {
      id: newId(),
      date,
      title: trimmed,
      kind,
      done: false,
    };
    setTitle('');
    setOpen(false);
    await persist([...reminders, entry]);
  };

  const toggle = async (id: string) => {
    await persist(reminders.map((item) => (item.id === id ? { ...item, done: !item.done } : item)));
  };

  const remove = async (id: string) => {
    await persist(reminders.filter((item) => item.id !== id));
  };

  const upcoming = useMemo(
    () => reminders.filter((item) => !item.done && daysUntil(item.date) >= 0).slice(0, 6),
    [reminders],
  );

  return (
    <div className="mt-4 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-bold text-[var(--ink)]">
          {tr('เตือนของฉัน', 'My reminders')}
          <span className="ml-1.5 font-medium text-[var(--ink-tertiary)]">
            ({reminders.filter((item) => !item.done).length})
          </span>
        </p>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="small-control inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--accent-soft)]"
          aria-expanded={open}
        >
          <Plus size={12} aria-hidden="true" />
          {tr('เพิ่ม', 'Add')}
        </button>
      </div>

      {open && (
        <div className="mt-2.5 space-y-2">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void add();
            }}
            placeholder={tr('เช่น ไปธนาคาร, ลาพักร้อน', 'e.g. Bank errand, Annual leave')}
            aria-label={tr('ชื่อรายการที่ต้องเตือน', 'Reminder title')}
            className="w-full rounded-apple-md border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1.5 text-[12px] text-[var(--ink)] outline-hidden focus:border-[var(--accent)]"
          />
          <div className="flex flex-wrap items-center gap-2">
            <DatePicker
              value={date}
              onChange={setDate}
              ariaLabel={tr('วันที่', 'Date')}
              size="sm"
              className="w-[144px]"
            />
            <div className="inline-flex rounded-full bg-[var(--surface-chip)] p-0.5" role="group" aria-label={tr('ประเภท', 'Category')}>
              {(Object.keys(KIND_META) as ReminderKind[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setKind(value)}
                  aria-pressed={kind === value}
                  className={`small-control rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    kind === value
                      ? 'bg-[var(--surface)] text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tr(KIND_META[value].label, KIND_META[value].labelEn)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void add()}
              disabled={!title.trim() || saving}
              className="ml-auto inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-soft-hover)] disabled:opacity-50"
            >
              <Check size={12} aria-hidden="true" /> {tr('บันทึก', 'Save')}
            </button>
          </div>
        </div>
      )}

      {loading && upcoming.length === 0 ? (
        <p className="mt-2 text-[12px] text-[var(--ink-tertiary)]">{tr('กำลังโหลดรายการ...', 'Loading reminders...')}</p>
      ) : upcoming.length === 0 ? (
        <p className="mt-2 text-[12px] text-[var(--ink-tertiary)]">
          {tr(
            'ยังไม่มีรายการที่ต้องเตือน — เพิ่มธุระหรือวันลาของคุณเองได้',
            'No reminders yet — add personal errands or leave days',
          )}
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {upcoming.map((item) => {
            const Icon = KIND_META[item.kind].icon;
            const left = daysUntil(item.date);
            return (
              <li key={item.id} className="flex items-center gap-2 rounded-apple-md px-1.5 py-1">
                <Icon size={12} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--ink)]">
                  {item.title}
                  <span className="ml-1.5 text-[11px] text-[var(--ink-tertiary)]">
                    {tr(KIND_META[item.kind].label, KIND_META[item.kind].labelEn)}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] font-semibold text-[var(--ink-muted)]">
                  {left === 0
                    ? tr('วันนี้', 'Today')
                    : left === 1
                      ? tr('พรุ่งนี้', 'Tomorrow')
                      : tr(`อีก ${left} วัน`, `In ${left}d`)}
                </span>
                <button
                  type="button"
                  onClick={() => void toggle(item.id)}
                  aria-label={tr(`ทำเครื่องหมาย ${item.title} ว่าเสร็จแล้ว`, `Mark ${item.title} complete`)}
                  className="small-control shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] hover:text-[var(--success-ink)]"
                >
                  <Check size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void remove(item.id)}
                  aria-label={tr(`ลบ ${item.title}`, `Delete ${item.title}`)}
                  className="small-control shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] hover:text-[var(--danger-ink)]"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {status && (
        <p role="status" className="mt-1.5 text-[11px] text-[var(--ink-tertiary)]">
          {status}
        </p>
      )}
    </div>
  );
}
