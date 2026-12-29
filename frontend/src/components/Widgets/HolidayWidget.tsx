'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  Palmtree,
  Sparkles,
  CheckCircle2,
  CalendarHeart,
  Building2,
  FileUp,
  ArrowUpRight,
} from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import PersonalReminders from './PersonalReminders';
import {
  buildHolidayDiff,
  companyHolidayItems,
  holidayTitle,
  publicHolidayItems,
} from '@/utils/holidays';
import type { CompanyHolidayInput } from '@/utils/holidays';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { readCached, writeCached } from '@/lib/offline/localStore';
import { usePreferences } from '@/hooks/usePreferences';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { formatLongDate, formatMonthShort, formatWeekday, formatYear } from '@/utils/dateFormat';

export type { HolidayItem } from '@/utils/holidays';

export default function HolidayWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const preferences = usePreferences();
  const [filterMode, setFilterMode] = useState<'upcoming' | 'all'>('upcoming');
  const [companyHolidays, setCompanyHolidays] = useState<CompanyHolidayInput[]>([]);

  // The company calendar is workspace data, so it lives on the server; the last
  // copy stays in the offline mirror so the widget still knows the days HR
  // published when there is no connection.
  useEffect(() => {
    const cached = readCached<CompanyHolidayInput[]>('planner/holidays');
    if (cached?.data) setCompanyHolidays(cached.data);

    let cancelled = false;
    (async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const res = await fetchWithAuth('/api/v1/planner/holidays');
        if (!res.ok) return;
        const body = (await res.json()) as { years?: Record<string, CompanyHolidayInput[]> };
        const years = Object.keys(body.years ?? {}).map(Number).filter(Number.isFinite);
        const flat = years.flatMap((year) => body.years?.[String(year)] ?? []);
        if (cancelled) return;
        setCompanyHolidays(flat);
        writeCached('planner/holidays', flat);
      } catch {
        // The bundled public calendar still renders.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const [today, setToday] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  useEffect(() => {
    const checkDay = () => {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      setToday((prev) => (prev.getTime() !== now.getTime() ? now : prev));
    };
    const interval = setInterval(checkDay, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkDay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const calendarYear = today.getFullYear();

  // HR's calendar wins for the years it covers; otherwise the bundled public
  // calendar (which carries the confirmed 2570 announcement) is shown. The
  // window spans this year and the next so the tile never goes blank on 1 Jan.
  const calendar = useMemo(() => {
    const usingCompany = companyHolidayItems(calendarYear, companyHolidays).length > 0;
    const itemsFor = (year: number) =>
      usingCompany ? companyHolidayItems(year, companyHolidays) : publicHolidayItems(year);
    return { usingCompany, items: [...itemsFor(calendarYear), ...itemsFor(calendarYear + 1)] };
  }, [calendarYear, companyHolidays]);

  const holidaysWithDiff = useMemo(
    () => buildHolidayDiff(calendar.items, today),
    [calendar, today],
  );
  const hasCalendar = holidaysWithDiff.length > 0;

  const nextHoliday = useMemo(
    () => holidaysWithDiff.find((h) => h.daysLeft >= 0) ?? holidaysWithDiff[0],
    [holidaysWithDiff],
  );

  const upcomingCount = useMemo(
    () => holidaysWithDiff.filter((h) => h.daysLeft >= 0).length,
    [holidaysWithDiff],
  );

  const displayedHolidays = useMemo(() => {
    let result = holidaysWithDiff;
    if (filterMode === 'upcoming') {
      const upcomingList = holidaysWithDiff.filter((h) => h.daysLeft >= 0);
      result = upcomingList.length > 0 ? upcomingList : holidaysWithDiff;
    }

    // A one-column tile only has room for the next few dates; the "ทั้งหมด"
    // tab still reaches the rest and the list scrolls.
    if (width === 1) return result.slice(0, filterMode === 'upcoming' ? 3 : 6);

    return result;
  }, [filterMode, holidaysWithDiff, width]);

  const displayYear = nextHoliday?.year ?? calendarYear;
  const displayYearCount = calendar.items.filter((item) => item.year === displayYear).length;

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 transition-all duration-200"
      aria-labelledby="holiday-widget-title"
    >
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Palmtree size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2
                id="holiday-widget-title"
                className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
              >
                {tr('วันหยุดนักขัตฤกษ์', 'Public holidays')}
              </h2>
              <span className="shrink-0 rounded-full bg-[var(--surface-grouped-2)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--ink-muted)]">
                {hasCalendar ? formatYear(displayYear, preferences) : tr('ยังไม่พร้อม', 'Not ready')}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[var(--ink-tertiary)]">
              {calendar.usingCompany ? (
                <>
                  <Building2 size={10} aria-hidden="true" />
                  <span className="truncate">
                    {tr('ปฏิทินบริษัท · {count} วัน', 'Company calendar · {count} days', {
                      count: displayYearCount,
                    })}
                  </span>
                </>
              ) : hasCalendar ? (
                <>
                  <Sparkles size={10} aria-hidden="true" />
                  <span className="truncate">
                    {tr(
                      'วันหยุดตามประเพณี · {count} วัน',
                      'Traditional holidays · {count} days',
                      { count: displayYearCount },
                    )}
                  </span>
                </>
              ) : (
                tr('ยังไม่มีปฏิทินบริษัท', 'No company calendar')
              )}
            </p>
          </div>
        </div>

        {onResize && (
          <div className="shrink-0">
            <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />
          </div>
        )}
      </div>

      {!hasCalendar && (
        <div className="mt-3 rounded-apple-widget border border-dashed border-[var(--accent-border)] bg-[var(--accent-soft-weak)] p-3 text-center">
          <CalendarHeart className="mx-auto text-[var(--accent-text)]" size={20} aria-hidden="true" />
          <p className="mt-1.5 text-[13px] font-bold text-[var(--ink)]">
            {tr(
              'ยังไม่มีปฏิทินวันหยุดปี {year}',
              'No holiday calendar for {year}',
              { year: formatYear(calendarYear, preferences) },
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-tertiary)]">
            {tr(
              'นำเข้าไฟล์ PDF ประกาศวันหยุด แล้ววันหยุดจะแสดงที่นี่',
              'Import a holiday notice PDF and your holidays will appear here',
            )}
          </p>
          <Link
            href="/profile?tab=workspace#settings-holidays"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[12px] font-bold text-white transition-colors hover:bg-[var(--accent-hover)] active:scale-[0.96]"
          >
            <FileUp size={12} aria-hidden="true" />
            {tr('นำเข้าไฟล์ PDF', 'Import PDF file')}
          </Link>
        </div>
      )}

      {/* ── Next holiday ────────────────────────────────────────────── */}
      {nextHoliday && (
        <div className="mt-3 rounded-apple-widget border border-[var(--accent-border)] bg-[var(--accent-soft-weak)] p-3">
          <div className="flex items-center gap-3">
            {/* The date block used to be a solid accent square, which repeated a
                full block of colour for every holiday in the list. */}
            <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-apple-md bg-[var(--surface)] leading-none text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]">
              <span className="text-[11px] font-semibold uppercase tracking-wide">
                {formatMonthShort(nextHoliday.dateObj, preferences)}
              </span>
              <span className="mt-1 text-[17px] font-bold tabular-nums">{nextHoliday.day}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                {tr('วันหยุดถัดไป', 'Next holiday')}
              </p>
              <p className="truncate text-[14px] font-extrabold text-[var(--ink)]">
                {holidayTitle(nextHoliday)}
              </p>
              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[var(--ink-muted)]">
                <CalendarDays size={10} aria-hidden="true" />
                <span className="truncate">{formatLongDate(nextHoliday.dateObj, preferences)}</span>
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                nextHoliday.isToday
                  ? 'bg-[var(--success)] text-[var(--ink-inverse)]'
                  : 'bg-[var(--surface)] text-[var(--accent-text)] ring-1 ring-[var(--hairline)]'
              }`}
            >
              {nextHoliday.isToday ? (
                <span className="inline-flex items-center gap-1">
                  <Sparkles size={11} aria-hidden="true" /> {tr('วันนี้', 'Today')}
                </span>
              ) : (
                tr('อีก {days} วัน', 'In {days}d', { days: nextHoliday.daysLeft })
              )}
            </span>
          </div>
        </div>
      )}

      {/* ── Filters ─────────────────────────────────────────────────── */}
      <div
        className={`mt-3 w-fit items-center gap-0.5 rounded-full bg-[var(--surface-grouped)] p-0.5 ${
          hasCalendar ? 'flex' : 'hidden'
        }`}
        role="group"
        aria-label={tr('ตัวกรองรายการวันหยุด', 'Holiday list filter')}
      >
        {(
          [
            ['upcoming', 'ถัดไป', 'Upcoming'],
            ['all', 'ทั้งหมด', 'All'],
          ] as const
        ).map(([mode, label, labelEn]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setFilterMode(mode)}
            aria-pressed={filterMode === mode}
            className={`small-control rounded-full px-2.5 py-1 text-[11px] font-bold transition-all duration-150 active:scale-[0.96] ${
              filterMode === mode
                ? 'bg-[var(--surface)] text-[var(--ink)]'
                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink)]'
            }`}
          >
            {tr(label, labelEn)}
            <span className="ml-1 tabular-nums opacity-60">
              {mode === 'upcoming' ? upcomingCount : holidaysWithDiff.length}
            </span>
          </button>
        ))}
      </div>

      {/* ── List ────────────────────────────────────────────────────── */}
      <div
        className={`mt-2 overflow-y-auto pr-0.5 ${hasCalendar ? '' : 'hidden'} ${
          width >= 3
            ? 'grid max-h-56 grid-cols-1 gap-1 md:grid-cols-2'
            : width >= 2
              ? 'flex max-h-52 flex-col gap-1'
              : 'flex max-h-44 flex-col gap-1'
        }`}
        role="list"
        aria-label={tr('รายการวันหยุด', 'Holiday list')}
      >
        {displayedHolidays.map((item) => {
          const isNext = item.id === nextHoliday?.id;
          return (
            <div
              key={item.id}
              role="listitem"
              className={`flex items-center justify-between gap-2 rounded-apple-md px-2 py-1.5 transition-colors ${
                isNext
                  ? 'bg-[var(--accent-soft)]'
                  : item.isPast
                    ? 'opacity-55 hover:bg-[var(--surface-grouped)]'
                    : 'hover:bg-[var(--surface-grouped)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className={`flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-apple-md leading-none ${
                    isNext
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--surface-grouped-2)] text-[var(--ink)]'
                  }`}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                    {formatMonthShort(item.dateObj, preferences)}
                  </span>
                  <span className="mt-0.5 text-[13px] font-bold tabular-nums">{item.day}</span>
                </div>
                <div className="min-w-0">
                  <p
                    className={`truncate text-[13px] font-semibold ${
                      isNext ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {holidayTitle(item)}
                  </p>
                  <p className="truncate text-[11px] text-[var(--ink-tertiary)]">
                    {formatWeekday(item.dateObj, preferences)}
                    {item.year !== calendarYear && ` · ${formatYear(item.year, preferences)}`}
                  </p>
                </div>
              </div>

              <span className="shrink-0">
                {item.isPast ? (
                  <CheckCircle2
                    size={14}
                    className="text-[var(--ink-tertiary)]"
                    aria-label={tr('ผ่านแล้ว', 'Past')}
                  />
                ) : item.isToday ? (
                  <span className="rounded-full bg-[var(--success-soft)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--success-ink)]">
                    {tr('วันนี้', 'Today')}
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold tabular-nums text-[var(--ink-muted)]">
                    {tr('อีก {days} วัน', 'In {days}d', { days: item.daysLeft })}
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {hasCalendar && (
        <Link
          href="/profile?tab=workspace#settings-holidays"
          className="mt-2 inline-flex items-center gap-1 self-start text-[11px] font-semibold text-[var(--ink-tertiary)] transition-colors hover:text-[var(--accent-text)]"
        >
          {tr('ดูปฏิทินทั้งหมด', 'View full calendar')}
          <ArrowUpRight size={11} aria-hidden="true" />
        </Link>
      )}

      {preferences.personalReminderAlerts && (
        <div className="mt-auto pt-3">
          <PersonalReminders />
        </div>
      )}
    </section>
  );
}
