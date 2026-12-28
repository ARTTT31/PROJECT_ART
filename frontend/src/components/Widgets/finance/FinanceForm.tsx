'use client';

import { Plus } from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { FINANCE_CATEGORIES, MAX_FINANCE_LABEL, type EntryType } from '@/lib/finance/summary';

export function FinanceForm({
  type,
  label,
  amount,
  date,
  category,
  onTypeChange,
  onLabelChange,
  onAmountChange,
  onDateChange,
  onCategoryChange,
  onSubmit,
}: {
  type: EntryType;
  label: string;
  amount: string;
  date: string;
  category: string;
  onTypeChange: (next: EntryType) => void;
  onLabelChange: (next: string) => void;
  onAmountChange: (next: string) => void;
  onDateChange: (next: string) => void;
  onCategoryChange: (next: string) => void;
  onSubmit: () => void;
}) {
  const { tr } = useI18n();

  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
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
              onClick={() => onTypeChange(option)}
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
          onChange={(event) => onLabelChange(event.target.value)}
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
          onChange={(event) => onAmountChange(event.target.value)}
          placeholder={tr('จำนวนเงิน', 'Amount')}
          aria-label={tr('จำนวนเงิน', 'Amount')}
          className="min-w-0 flex-1 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <DatePicker
          value={date}
          onChange={onDateChange}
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
        onChange={(event) => onCategoryChange(event.target.value)}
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
  );
}
