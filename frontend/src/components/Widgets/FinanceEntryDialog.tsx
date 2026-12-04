'use client';

import { useEffect, useState } from 'react';
import DatePicker from '@/components/ui/DatePicker';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import {
  FINANCE_CATEGORIES,
  type EntryType,
  type FinanceEntry,
  MAX_FINANCE_LABEL,
  parseAmountInput,
} from '@/lib/finance/summary';
import { useI18n } from '@/lib/i18n/I18nProvider';

export interface FinanceEntryValues {
  type: EntryType;
  label: string;
  amount: number;
  date: string;
  category: string;
}

/**
 * Edit dialog for one finance entry.
 *
 * The inline add form can only ever create "today" rows, so this is also how a
 * forgotten expense gets its real date: the date field is editable here and
 * nowhere else.
 */
export default function FinanceEntryDialog({
  open,
  onOpenChange,
  entry,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: FinanceEntry | null;
  onSubmit: (values: FinanceEntryValues) => void;
}) {
  const { tr } = useI18n();
  const [type, setType] = useState<EntryType>('expense');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Load the entry being edited each time the dialog opens, so a cancelled edit
  // never leaks into the next one.
  useEffect(() => {
    if (!open) return;
    setType(entry?.type ?? 'expense');
    setLabel(entry?.label ?? '');
    setAmount(entry ? String(entry.amount) : '');
    setDate(entry?.date ?? '');
    setCategory(entry?.category ?? '');
    setError(null);
  }, [open, entry]);

  const submit = () => {
    const value = parseAmountInput(amount);
    if (value === null) {
      setError(
        tr(
          'กรอกจำนวนเงินให้ถูกต้อง (มากกว่า 0 และไม่เกิน 1,000,000,000)',
          'Enter a valid amount (between 0 and 1,000,000,000)',
        ),
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError(tr('เลือกวันที่ให้ถูกต้อง', 'Please select a valid date'));
      return;
    }
    onSubmit({
      type,
      label: label.trim().slice(0, MAX_FINANCE_LABEL),
      amount: value,
      date,
      category: category.trim().slice(0, 40),
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[17px] text-[var(--ink)]">
            {tr('แก้ไขรายการ', 'Edit entry')}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-[var(--ink-tertiary)]">
            {tr(
              'แก้ชื่อ จำนวนเงิน หมวด หรือเลื่อนวันที่ของรายการนี้',
              'Update the title, amount, category, or date for this entry',
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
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
                  type === option ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {option === 'expense' ? tr('รายจ่าย', 'Expense') : tr('รายรับ', 'Income')}
              </button>
            ))}
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('รายการ', 'Title')}
            </span>
            <input
              type="text"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={tr('เช่น ค่ากาแฟ', 'e.g. Coffee')}
              maxLength={MAX_FINANCE_LABEL}
              className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('จำนวนเงิน', 'Amount')}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] tabular-nums text-[var(--ink)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>
            <div>
              <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('วันที่', 'Date')}
              </span>
              <DatePicker
                value={date}
                onChange={setDate}
                ariaLabel={tr('วันที่', 'Date')}
                className="w-full"
              />
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('หมวดหมู่', 'Category')}
            </span>
            <input
              type="text"
              list="finance-categories-edit"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder={tr('เช่น อาหาร', 'e.g. Food')}
              maxLength={40}
              className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
            />
            <datalist id="finance-categories-edit">
              {FINANCE_CATEGORIES.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-apple-md bg-[var(--danger-soft)] px-3 py-1.5 text-[12px] text-[var(--danger-ink)]"
            >
              {error}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full bg-[var(--surface-grouped)] px-5 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)]"
          >
            {tr('ยกเลิก', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={submit}
            className="rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[var(--accent-hover)] active:scale-[0.97]"
          >
            {tr('บันทึกการแก้ไข', 'Save changes')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
