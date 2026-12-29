'use client';

import { Briefcase, Check, Palmtree, Plus, Star, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { usePreferences } from '@/hooks/usePreferences';
import { formatLongDate } from '@/utils/dateFormat';
import {
  MONTH_NAMES_EN,
  THAI_MONTH_NAMES,
  type CalendarDayCell,
  type CalendarEvent,
} from './model';

export function CalendarDayInspector({
  selectedDate,
  selectedEvents,
  isAddingReminder,
  newReminderTitle,
  newReminderKind,
  onToggleAdding,
  onTitleChange,
  onKindChange,
  onAddReminder,
  onToggleDone,
  onDeleteReminder,
}: {
  selectedDate: string;
  selectedEvents: CalendarEvent[];
  isAddingReminder: boolean;
  newReminderTitle: string;
  newReminderKind: 'errand' | 'leave' | 'other';
  onToggleAdding: (open: boolean) => void;
  onTitleChange: (next: string) => void;
  onKindChange: (next: 'errand' | 'leave' | 'other') => void;
  onAddReminder: (e: React.FormEvent) => void;
  onToggleDone: (id: string) => void;
  onDeleteReminder: (id: string) => void;
}) {
  const { tr } = useI18n();
  const preferences = usePreferences();
  const parsedDate = (() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(selectedDate);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  })();
  const displayDate = parsedDate ? formatLongDate(parsedDate, preferences) : selectedDate;

  return (
    <div className="flex flex-col gap-2 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-2">
        <span className="truncate text-xs font-semibold text-[var(--ink)]">
          {tr(`รายการวันที่ ${displayDate}`, `Events on ${displayDate}`)}
        </span>
        <button
          type="button"
          onClick={() => onToggleAdding(!isAddingReminder)}
          className="flex items-center gap-1 rounded-full bg-[var(--surface-chip)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface)] transition-all active:scale-[0.95]"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          <span>{tr('เพิ่มเตือน', 'Add')}</span>
        </button>
      </div>

      {isAddingReminder && (
        <form
          onSubmit={onAddReminder}
          className="flex flex-col gap-2 rounded-apple-md bg-[var(--surface)] p-2.5 border border-[var(--hairline)]"
        >
          <input
            type="text"
            value={newReminderTitle}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={tr('พิมพ์ชื่อธุระหรือนัดหมาย...', 'Enter reminder title...')}
            className="w-full rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] px-2.5 py-1 text-xs text-[var(--ink)] focus:outline-hidden focus:ring-1 focus:ring-[var(--accent)]"
            autoFocus
          />
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              {(['errand', 'leave', 'other'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onKindChange(k)}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition-all ${
                    newReminderKind === k
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--surface-chip)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {k === 'errand'
                    ? tr('ธุระ', 'Errand')
                    : k === 'leave'
                      ? tr('ลาหยุด', 'Leave')
                      : tr('อื่น ๆ', 'Other')}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleAdding(false)}
                className="rounded-full px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {tr('ยกเลิก', 'Cancel')}
              </button>
              <button
                type="submit"
                className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-semibold text-white"
              >
                {tr('บันทึก', 'Save')}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="max-h-[160px] overflow-y-auto space-y-1.5 pr-1">
        {selectedEvents.length > 0 ? (
          selectedEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex items-center justify-between rounded-apple-md border border-[var(--hairline)] bg-[var(--surface)] p-2 text-xs"
            >
              <div className="flex items-center gap-2 truncate">
                {ev.type === 'holiday' ? (
                  <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger-ink)]">
                    <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onToggleDone(ev.id)}
                    aria-label={ev.title}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      ev.done
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'border-[var(--hairline)] text-transparent hover:border-[var(--accent)]'
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                <span
                  className={`truncate font-medium ${
                    ev.done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {ev.title}
                </span>
              </div>

              {ev.type === 'reminder' && (
                <button
                  type="button"
                  onClick={() => onDeleteReminder(ev.id)}
                  aria-label={tr('ลบเตือน', 'Delete reminder')}
                  className="text-[var(--ink-muted)] hover:text-[var(--danger-ink)] transition-colors ml-2"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="text-center py-4 text-xs text-[var(--ink-muted)]">
            {tr('ไม่มีรายการในวันที่เลือก', 'No events for this date')}
          </p>
        )}
      </div>
    </div>
  );
}

export function CalendarMonthSummary({
  currentMonth,
  calendarDays,
  reminders,
}: {
  currentMonth: number;
  calendarDays: CalendarDayCell[];
  reminders: CalendarEvent[];
}) {
  const { locale, tr } = useI18n();
  const holidayCount = calendarDays.filter(
    (d) => d.isCurrentMonth && d.events.some((e) => e.type === 'holiday'),
  ).length;
  const errandCount = reminders.filter((r) => r.kind === 'errand' && !r.done).length;
  const leaveCount = reminders.filter((r) => r.kind === 'leave').length;

  return (
    <div className="flex flex-col gap-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3.5">
      <span className="text-xs font-semibold text-[var(--ink)]">
        {locale === 'en'
          ? `${MONTH_NAMES_EN[currentMonth]} Summary`
          : `สรุปวันสำคัญเดือน${THAI_MONTH_NAMES[currentMonth]}`}
      </span>
      <div className="space-y-2 text-xs">
        <div className="flex items-center justify-between rounded-apple-md bg-[var(--surface)] p-2.5">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-[var(--danger-ink)]" aria-hidden="true" />
            <span className="text-[var(--ink-secondary)]">
              {tr('วันหยุดในเดือนนี้', 'Holidays this month')}
            </span>
          </div>
          <span className="font-semibold text-[var(--ink)]">
            {tr(`${holidayCount} วัน`, `${holidayCount} days`)}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-apple-md bg-[var(--surface)] p-2.5">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-[var(--ink-secondary)]">{tr('นัดหมาย / ธุระ', 'Errands / Tasks')}</span>
          </div>
          <span className="font-semibold text-[var(--ink)]">
            {tr(`${errandCount} รายการ`, `${errandCount} items`)}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-apple-md bg-[var(--surface)] p-2.5">
          <div className="flex items-center gap-2">
            <Palmtree className="h-4 w-4 text-[var(--success-ink)]" aria-hidden="true" />
            <span className="text-[var(--ink-secondary)]">{tr('วันลาพักผ่อน', 'Leave days')}</span>
          </div>
          <span className="font-semibold text-[var(--ink)]">
            {tr(`${leaveCount} วัน`, `${leaveCount} days`)}
          </span>
        </div>
      </div>
    </div>
  );
}
