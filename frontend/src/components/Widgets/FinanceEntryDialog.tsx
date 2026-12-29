'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/Button';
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
import SegmentedControl from '@/components/ui/SegmentedControl';
import {
  FINANCE_CATEGORIES,
  type EntryType,
  type FinanceEntry,
  MAX_FINANCE_LABEL,
  parseAmountInput,
} from '@/lib/finance/summary';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';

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
  const { t, tr } = useI18n();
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

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogBody className="space-y-3.5">
            <SegmentedControl
              label={tr('ประเภทรายการ', 'Entry type')}
              fullWidth
              value={type}
              onChange={setType}
              options={[
                { value: 'expense', label: tr('รายจ่าย', 'Expense') },
                { value: 'income', label: tr('รายรับ', 'Income') },
              ]}
            />

            <label className="block">
              <span className="mb-1 ml-1 block text-[12px] font-semibold text-[var(--ink-secondary)]">
                {tr('รายการ', 'Title')}
              </span>
              <input
                type="text"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={tr('เช่น ค่ากาแฟ', 'e.g. Coffee')}
                maxLength={MAX_FINANCE_LABEL}
                className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 ml-1 block text-[12px] font-semibold text-[var(--ink-secondary)]">
                  {tr('จำนวนเงิน', 'Amount')}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[13px] tabular-nums text-[var(--ink)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
              </label>
              <div>
                <span className="mb-1 ml-1 block text-[12px] font-semibold text-[var(--ink-secondary)]">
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

            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 ml-1 block text-[12px] font-semibold text-[var(--ink-secondary)]">
                  {tr('หมวดหมู่', 'Category')}
                </span>
                <input
                  type="text"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  placeholder={tr('เช่น อาหาร', 'e.g. Food')}
                  maxLength={40}
                  className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
              </label>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('finance.quickCategories')}>
                {FINANCE_CATEGORIES.map((option) => {
                  const selected = category.trim() === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        hapticTap();
                        setCategory(selected ? '' : option);
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-all active:scale-[0.94] ${
                        selected
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]'
                          : 'bg-[var(--surface-grouped)] text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {selected && <Check size={11} aria-hidden="true" />}
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>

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
            <Button
              variant="ghost"
              size="sm"
              pill
              onClick={() => onOpenChange(false)}
              className="px-5 py-2 font-semibold text-[var(--ink-secondary)]"
            >
              {tr('ยกเลิก', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              pill
              className="px-5 py-2 font-bold"
            >
              <Check size={14} aria-hidden="true" />
              {tr('บันทึกการแก้ไข', 'Save changes')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
