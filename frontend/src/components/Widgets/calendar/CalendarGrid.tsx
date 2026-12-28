'use client';

import { useI18n } from '@/lib/i18n/I18nProvider';
import { WEEKDAY_NAMES, WEEKDAY_NAMES_EN, type CalendarDayCell } from './model';

export function CalendarGrid({
  days,
  selectedDate,
  compact,
  onSelectDate,
}: {
  days: CalendarDayCell[];
  selectedDate: string;
  compact: boolean;
  onSelectDate: (dateStr: string) => void;
}) {
  const { locale } = useI18n();
  const weekdays = locale === 'en' ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES;

  return (
    <>
      <div
        className={`grid grid-cols-7 text-center font-semibold text-[var(--ink-muted)] ${
          compact ? 'text-[11px]' : 'text-xs mb-2'
        }`}
      >
        {weekdays.map((w, idx) => (
          <div key={w} className={idx === 0 || idx === 6 ? 'text-[var(--danger-ink)]' : ''}>
            {w}
          </div>
        ))}
      </div>

      <div className={`grid grid-cols-7 text-center text-xs ${compact ? 'gap-y-1' : 'gap-1'}`}>
        {days.map((d) => {
          const isSelected = d.dateStr === selectedDate;
          const hasHoliday = d.events.some((e) => e.type === 'holiday');
          const hasReminder = d.events.some((e) => e.type === 'reminder');

          const activeClass = isSelected
            ? compact
              ? 'bg-[var(--ink)] text-[var(--ink-inverse)] font-bold'
              : 'bg-[var(--ink)] text-[var(--ink-inverse)] font-bold ring-2 ring-[var(--accent)]'
            : d.isToday
              ? 'bg-[var(--accent)] text-white font-bold'
              : d.isCurrentMonth
                ? 'text-[var(--ink)] hover:bg-[var(--surface-chip)]'
                : 'text-[var(--ink-muted)] opacity-40';

          return (
            <button
              key={d.dateStr}
              type="button"
              onClick={() => onSelectDate(d.dateStr)}
              className={`relative mx-auto flex items-center justify-center rounded-full font-medium tabular-nums transition-all active:scale-[0.92] ${
                compact
                  ? 'h-7 w-7 text-[11px] after:absolute after:-inset-1'
                  : 'h-8 w-8 text-xs after:absolute after:-inset-0.5'
              } ${activeClass}`}
            >
              <span>{d.dayNumber}</span>
              {(hasHoliday || hasReminder) && !isSelected && !d.isToday && (
                <span className="absolute bottom-0.5 flex gap-0.5">
                  {hasHoliday && <span className="h-1 w-1 rounded-full bg-[var(--danger)]" />}
                  {hasReminder && <span className="h-1 w-1 rounded-full bg-[var(--accent)]" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
