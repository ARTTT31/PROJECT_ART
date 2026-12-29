'use client';

import { ArrowDownCircle, ArrowUpCircle, Pencil, Trash2, Wallet } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { FinanceEntry } from '@/lib/finance/summary';
import { money } from './storage';

export function FinanceEntryList({
  entries,
  onEdit,
  onRemove,
}: {
  entries: FinanceEntry[];
  onEdit: (entry: FinanceEntry) => void;
  onRemove: (entry: FinanceEntry) => void;
}) {
  const { tr } = useI18n();

  return (
    <ul
      className="mt-3 max-h-[248px] min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5"
      aria-label={tr('รายการวันนี้', "Today's entries")}
    >
      {entries.length === 0 ? (
        <li className="flex min-h-[92px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-3 py-4 text-center text-[13px] text-[var(--ink-tertiary)]">
          <Wallet size={18} className="mb-1.5 text-[var(--ink-faint)]" aria-hidden="true" />
          {tr('ยังไม่มีรายการวันนี้', 'No entries today yet')}
        </li>
      ) : (
        entries.map((entry) => (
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
              onClick={() => onEdit(entry)}
              aria-label={tr(`แก้ไข ${entry.label || 'รายการ'}`, `Edit ${entry.label || 'entry'}`)}
              className="shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent-text)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
            >
              <Pencil size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onRemove(entry)}
              aria-label={tr(`ลบ ${entry.label || 'รายการ'}`, `Delete ${entry.label || 'entry'}`)}
              className="shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] opacity-100 transition-colors hover:bg-[var(--surface)] hover:text-[var(--danger-ink)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </li>
        ))
      )}
    </ul>
  );
}
