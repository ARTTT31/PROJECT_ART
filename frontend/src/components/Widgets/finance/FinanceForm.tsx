'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { FINANCE_CATEGORIES, MAX_FINANCE_LABEL, type EntryType } from '@/lib/finance/summary';
import { hapticTap } from '@/utils/haptics';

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
  const { t, tr } = useI18n();
  const [catFocused, setCatFocused] = useState(false);

  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        setCatFocused(false);
        onSubmit();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <SegmentedControl
          label={tr('ประเภทรายการ', 'Entry type')}
          value={type}
          onChange={onTypeChange}
          options={[
            { value: 'expense', label: tr('รายจ่าย', 'Expense') },
            { value: 'income', label: tr('รายรับ', 'Income') },
          ]}
        />
        <input
          type="text"
          value={label}
          onChange={(event) => onLabelChange(event.target.value)}
          placeholder={tr('รายการ เช่น ค่ากาแฟ', 'Entry, e.g. coffee')}
          aria-label={tr('ชื่อรายการ', 'Entry name')}
          maxLength={MAX_FINANCE_LABEL}
          className="liquid-glass-well min-w-[140px] flex-1 rounded-apple-widget px-3 py-1.5 text-[16px] sm:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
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
          className="liquid-glass-well min-w-0 flex-1 rounded-apple-widget px-3 py-2 text-[16px] sm:text-[13px] tabular-nums text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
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
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95 disabled:opacity-40"
          disabled={!amount.trim()}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="relative">
        <input
          type="text"
          value={category}
          onFocus={() => setCatFocused(true)}
          onBlur={() => setCatFocused(false)}
          onChange={(event) => onCategoryChange(event.target.value)}
          placeholder={tr('หมวดหมู่ (ไม่บังคับ)', 'Category (optional)')}
          aria-label={tr('หมวดหมู่', 'Category')}
          maxLength={40}
          className="liquid-glass-well w-full rounded-apple-widget px-3 py-1.5 text-[16px] sm:text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        {catFocused && (
          <div
            role="group"
            aria-label={t('finance.quickCategories')}
            className="liquid-glass-popover absolute inset-x-0 top-full z-20 mt-1.5 flex flex-wrap gap-1.5 rounded-apple-lg p-2 animate-in fade-in zoom-in-95 duration-150"
          >
            {FINANCE_CATEGORIES.map((option) => {
              const selected = category.trim() === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  // Prevent input blur before click registers.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    hapticTap();
                    onCategoryChange(selected ? '' : option);
                    setCatFocused(false);
                  }}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-all active:scale-[0.94] ${
                    selected
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]'
                      : 'bg-[var(--surface-grouped)] text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]'
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </form>
  );
}
