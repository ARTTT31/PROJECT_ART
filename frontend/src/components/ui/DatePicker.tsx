'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const EN_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const EN_MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const WEEKDAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const PANEL_WIDTH = 288;
const PANEL_HEIGHT = 340;

const pad = (value: number) => String(value).padStart(2, '0');

function toIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fromIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatDisplayDate(value: string, locale: 'th' | 'en'): string {
  const date = fromIso(value);
  if (!date) return '';
  if (locale === 'en') {
    return `${EN_MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }
  return `${date.getDate()} ${THAI_MONTHS_SHORT[date.getMonth()]} ${date.getFullYear() + 543}`;
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

interface Cell {
  date: Date;
  iso: string;
  inMonth: boolean;
}

function buildMonth(cursor: Date): Cell[] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = addDays(first, -first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    return { date, iso: toIso(date), inMonth: date.getMonth() === cursor.getMonth() };
  });
}

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Single-date picker matching `DateRangePicker` and `Select` (Apple HIG
 * portal popover with Thai Buddhist-era month/year labels).
 */
export default function DatePicker({
  value,
  onChange,
  ariaLabel,
  id,
  placeholder,
  disabled = false,
  allowClear = false,
  size = 'md',
  className = '',
}: DatePickerProps) {
  const { tr, locale } = useI18n();
  const resolvedPlaceholder = placeholder ?? tr('เลือกวันที่', 'Select date');
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight?: number;
  } | null>(null);

  const selectedDate = useMemo(() => fromIso(value), [value]);
  const [cursor, setCursor] = useState<Date>(
    () => selectedDate ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openPanel = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || disabled) return;

    const base = selectedDate ?? new Date();
    setCursor(new Date(base.getFullYear(), base.getMonth(), 1));

    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placeUp = spaceBelow < PANEL_HEIGHT && spaceAbove > spaceBelow;
    const available = (placeUp ? spaceAbove : spaceBelow) - 12;

    setPlacement({
      left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - PANEL_WIDTH - 8)),
      maxHeight: available < PANEL_HEIGHT ? Math.max(240, available) : undefined,
      ...(placeUp
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
    });
    setOpen(true);
  }, [disabled, selectedDate]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };
    const onScroll = (event: Event) => {
      if (panelRef.current && event.target instanceof Node && panelRef.current.contains(event.target)) {
        return;
      }
      close(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', () => close(false));
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, close]);

  const cells = useMemo(() => buildMonth(cursor), [cursor]);
  const today = useMemo(() => new Date(), []);
  const display = formatDisplayDate(value, locale);
  const monthsFull = locale === 'en' ? EN_MONTHS_FULL : THAI_MONTHS_FULL;
  const weekdays = locale === 'en' ? WEEKDAYS_EN : WEEKDAYS_TH;

  const pickDate = (iso: string) => {
    onChange(iso);
    close(true);
  };

  const sizeClass =
    size === 'sm'
      ? 'h-9 px-3 text-[12px]'
      : 'min-h-[42px] px-3.5 py-2 text-[13px]';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close(false) : openPanel())}
        className={`inline-flex items-center justify-between gap-2 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-50 ${sizeClass} ${className}`}
      >
        <span className="inline-flex min-w-0 items-center gap-2 truncate">
          <Calendar size={14} className="shrink-0 text-[var(--ink-tertiary)]" aria-hidden="true" />
          <span className={display ? 'truncate text-[var(--ink)]' : 'truncate text-[var(--ink-muted)]'}>
            {display || resolvedPlaceholder}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1">
          {allowClear && value && (
            <span
              role="button"
              tabIndex={-1}
              aria-label={tr('ล้างวันที่', 'Clear date')}
              onClick={(event) => {
                event.stopPropagation();
                onChange('');
              }}
              className="rounded-full p-0.5 text-[var(--ink-tertiary)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
            >
              <X size={12} aria-hidden="true" />
            </span>
          )}
          <ChevronDown
            size={13}
            className={`text-[var(--ink-tertiary)] transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open &&
        placement &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: placement.left,
              top: placement.top,
              bottom: placement.bottom,
              width: PANEL_WIDTH,
              maxHeight: placement.maxHeight,
              zIndex: 90,
            }}
            className="overflow-y-auto rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.16)]"
          >
            <div className="mb-2.5 flex items-center justify-between gap-1">
              <button
                type="button"
                aria-label={tr('เดือนก่อนหน้า', 'Previous month')}
                onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1))}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] active:scale-[0.95]"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <span className="text-[13px] font-bold text-[var(--ink)]">
                {monthsFull[cursor.getMonth()]}{' '}
                {locale === 'en' ? cursor.getFullYear() : cursor.getFullYear() + 543}
              </span>
              <button
                type="button"
                aria-label={tr('เดือนถัดไป', 'Next month')}
                onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1))}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] active:scale-[0.95]"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold text-[var(--ink-tertiary)]">
              {weekdays.map((day) => (
                <span key={day} className="py-1">
                  {day}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-y-0.5 text-center">
              {cells.map((cell) => {
                const isSelected = selectedDate ? sameDay(cell.date, selectedDate) : false;
                const isToday = sameDay(cell.date, today);
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    aria-label={`${cell.date.getDate()} ${monthsFull[cell.date.getMonth()]} ${locale === 'en' ? cell.date.getFullYear() : cell.date.getFullYear() + 543}`}
                    aria-pressed={isSelected}
                    onClick={() => pickDate(cell.iso)}
                    className={`relative mx-auto flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-medium tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent)] font-bold text-white'
                        : cell.inMonth
                          ? 'text-[var(--ink)] hover:bg-[var(--surface-grouped)]'
                          : 'text-[var(--ink-faint)] hover:bg-[var(--surface-grouped)]'
                    }`}
                  >
                    {cell.date.getDate()}
                    {isToday && !isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between border-t border-[var(--hairline-soft)] pt-2.5">
              <button
                type="button"
                onClick={() => pickDate(toIso(new Date()))}
                className="rounded-full bg-[var(--surface-grouped)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
              >
                {tr('วันนี้', 'Today')}
              </button>
              {allowClear && value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    close(true);
                  }}
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]"
                >
                  {tr('ล้าง', 'Clear')}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
