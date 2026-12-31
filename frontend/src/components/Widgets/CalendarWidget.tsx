'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Calendar as CalendarIcon, Check, ChevronLeft, ChevronRight, Plus, RotateCcw } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { clearPending, isOffline, readCached, readPending, writeCached, writePending } from '@/lib/offline/localStore';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { usePreferences } from '@/hooks/usePreferences';
import { formatLongDate } from '@/utils/dateFormat';
import {
  MONTH_NAMES_EN,
  THAI_MONTH_NAMES,
  buildCalendarDays,
  formatIsoDate,
  type CalendarEvent,
} from './calendar/model';
import { CalendarGrid } from './calendar/CalendarGrid';
import { CalendarDayInspector, CalendarMonthSummary } from './calendar/CalendarDayInspector';

export type { CalendarEvent } from './calendar/model';

function createReminderId(): string {
  return `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function CalendarWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { locale, tr } = useI18n();
  const preferences = usePreferences();
  const today = useMemo(() => new Date(), []);
  const [currentYear, setCurrentYear] = useState<number>(() => today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(() => today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(() => formatIsoDate(today));

  const [companyHolidays, setCompanyHolidays] = useState<Record<string, string>>({});
  const [reminders, setReminders] = useState<CalendarEvent[]>([]);
  const [newReminderTitle, setNewReminderTitle] = useState('');
  const [newReminderKind, setNewReminderKind] = useState<'errand' | 'leave' | 'other'>('errand');
  const [isAddingReminder, setIsAddingReminder] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'saved' | 'offline' | 'error' | null>(null);
  const [undoReminder, setUndoReminder] = useState<CalendarEvent | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let isMounted = true;

    const cachedHolidays = readCached<Array<{ date: string; title: string }>>('planner/holidays');
    if (cachedHolidays?.data?.length) {
      const holidayMap: Record<string, string> = {};
      cachedHolidays.data.forEach((item) => {
        holidayMap[item.date] = item.title;
      });
      setCompanyHolidays(holidayMap);
    }

    const pendingReminders = readPending<{
      reminders: Array<{ id: string; date: string; title: string; kind?: 'errand' | 'leave' | 'other'; done?: boolean }>;
    }>('profile/reminders');
    const cachedReminders = readCached<{
      reminders: Array<{ id: string; date: string; title: string; kind?: 'errand' | 'leave' | 'other'; done?: boolean }>;
    }>('profile/reminders');
    const initialReminders = pendingReminders?.data?.reminders ?? cachedReminders?.data?.reminders;
    if (Array.isArray(initialReminders)) {
      setReminders(
        initialReminders.map((r) => ({
          id: r.id,
          date: r.date,
          title: r.title,
          type: 'reminder',
          kind: r.kind || 'errand',
          done: !!r.done,
        })),
      );
    }

    async function loadData() {
      try {
        const res = await fetchWithAuth('/api/v1/planner/holidays');
        if (res.ok) {
          const data = await res.json();
          const holidayMap: Record<string, string> = {};
          if (data.years) {
            Object.values(data.years).forEach((yearList) => {
              if (Array.isArray(yearList)) {
                yearList.forEach((item: { date: string; title: string }) => {
                  holidayMap[item.date] = item.title;
                });
              }
            });
          }
          if (isMounted) setCompanyHolidays(holidayMap);
        }
      } catch {
        // Fallback to cached holidays
      }

      try {
        const res = await fetchWithAuth('/api/v1/planner/reminders');
        if (res.ok) {
          const data = await res.json();
          if (readPending('profile/reminders')) return;
          if (Array.isArray(data.reminders) && isMounted) {
            const mapped: CalendarEvent[] = data.reminders.map(
              (r: { id: string; date: string; title: string; kind?: 'errand' | 'leave' | 'other'; done?: boolean }) => ({
                id: r.id,
                date: r.date,
                title: r.title,
                type: 'reminder',
                kind: r.kind || 'errand',
                done: !!r.done,
              }),
            );
            setReminders(mapped);
            writeCached('profile/reminders', {
              reminders: mapped.map((r) => ({
                id: r.id,
                date: r.date,
                title: r.title,
                kind: r.kind || 'errand',
                done: !!r.done,
              })),
            });
          }
        }
      } catch {
        // Optional failure
      }
    }

    loadData();
    return () => {
      isMounted = false;
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  const goToPrevMonth = useCallback(() => {
    setCurrentMonth((m) => {
      if (m === 0) {
        setCurrentYear((y) => y - 1);
        return 11;
      }
      return m - 1;
    });
  }, []);

  const goToNextMonth = useCallback(() => {
    setCurrentMonth((m) => {
      if (m === 11) {
        setCurrentYear((y) => y + 1);
        return 0;
      }
      return m + 1;
    });
  }, []);

  const goToToday = useCallback(() => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
    setSelectedDate(formatIsoDate(now));
  }, []);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    Object.entries(companyHolidays).forEach(([dateStr, title]) => {
      if (!map[dateStr]) map[dateStr] = [];
      map[dateStr].push({ id: `ch-${dateStr}`, date: dateStr, title, type: 'holiday' });
    });
    reminders.forEach((r) => {
      if (!map[r.date]) map[r.date] = [];
      map[r.date].push(r);
    });
    return map;
  }, [companyHolidays, reminders]);

  const calendarDays = useMemo(
    () => buildCalendarDays(currentYear, currentMonth, today, eventsByDate),
    [currentYear, currentMonth, today, eventsByDate],
  );

  const selectedEvents = eventsByDate[selectedDate] || [];

  const flashSyncStatus = (status: 'saved' | 'offline' | 'error') => {
    setSyncStatus(status);
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => {
      statusTimerRef.current = null;
      setSyncStatus(null);
    }, 3000);
  };

  const persistReminders = async (nextReminders: CalendarEvent[]) => {
    const serialized = nextReminders.map((r) => ({
      id: r.id,
      date: r.date,
      title: r.title,
      kind: r.kind || 'errand',
      done: !!r.done,
    }));
    writeCached('profile/reminders', { reminders: serialized });
    if (isOffline()) {
      writePending('profile/reminders', { reminders: serialized });
      flashSyncStatus('offline');
      return;
    }
    try {
      const res = await fetchWithAuth('/api/v1/planner/reminders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminders: serialized }),
      });
      if (!res.ok) {
        writePending('profile/reminders', { reminders: serialized });
        flashSyncStatus('error');
        return;
      }
      clearPending('profile/reminders');
      flashSyncStatus('saved');
    } catch {
      writePending('profile/reminders', { reminders: serialized });
      flashSyncStatus('error');
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReminderTitle.trim()) return;
    const nextReminders: CalendarEvent[] = [
      ...reminders,
      {
        id: createReminderId(),
        date: selectedDate,
        title: newReminderTitle.trim(),
        type: 'reminder',
        kind: newReminderKind,
        done: false,
      },
    ];
    setReminders(nextReminders);
    setNewReminderTitle('');
    setIsAddingReminder(false);
    await persistReminders(nextReminders);
  };

  const handleToggleDone = async (id: string) => {
    const nextReminders = reminders.map((r) => (r.id === id ? { ...r, done: !r.done } : r));
    setReminders(nextReminders);
    await persistReminders(nextReminders);
  };

  const handleDeleteReminder = async (id: string) => {
    const target = reminders.find((r) => r.id === id) ?? null;
    const nextReminders = reminders.filter((r) => r.id !== id);
    setReminders(nextReminders);
    if (target) {
      setUndoReminder(target);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => {
        undoTimerRef.current = null;
        setUndoReminder(null);
      }, 6000);
    }
    await persistReminders(nextReminders);
  };

  const handleUndoDelete = async () => {
    if (!undoReminder) return;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const nextReminders = [...reminders, undoReminder];
    setUndoReminder(null);
    setReminders(nextReminders);
    await persistReminders(nextReminders);
  };

  const formattedSelectedDate = useMemo(() => {
    const parsed = new Date(`${selectedDate}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return selectedDate;
    return formatLongDate(parsed, preferences);
  }, [selectedDate, preferences]);

  return (
    <div
      data-testid="calendar-widget"
      className="flex h-full min-h-[260px] flex-col justify-between rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5 transition-colors ios-tabular"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-apple-md bg-[var(--surface-chip)] text-[var(--accent)]">
            <CalendarIcon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              {tr('ปฏิทิน & ตารางนัดหมาย', 'Calendar & Schedule')}
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {locale === 'en' ? MONTH_NAMES_EN[currentMonth] : THAI_MONTH_NAMES[currentMonth]}{' '}
              {locale === 'en' ? currentYear : currentYear + 543}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goToToday}
            className="rounded-full bg-[var(--surface-chip)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-grouped)] transition-colors active:scale-[0.95]"
          >
            {tr('วันนี้', 'Today')}
          </button>
          <div className="flex items-center rounded-full border border-[var(--hairline)] bg-[var(--surface)] p-0.5">
            <button
              type="button"
              onClick={goToPrevMonth}
              aria-label={tr('เดือนก่อนหน้า', 'Previous month')}
              className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--ink-secondary)] hover:text-[var(--ink)] active:scale-[0.95]"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={goToNextMonth}
              aria-label={tr('เดือนถัดไป', 'Next month')}
              className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--ink-secondary)] hover:text-[var(--ink)] active:scale-[0.95]"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} />}
        </div>
      </div>

      <div className="my-auto py-2">
        {width === 1 ? (
          <div className="flex flex-col gap-2">
            <CalendarGrid
              days={calendarDays}
              selectedDate={selectedDate}
              compact
              onSelectDate={setSelectedDate}
            />

            <div className="mt-1 rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] px-2.5 py-1.5 text-xs">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-semibold text-[var(--ink-secondary)]">
                  {formattedSelectedDate}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingReminder((prev) => !prev)}
                  aria-label={tr('เพิ่มการแจ้งเตือน', 'Add reminder')}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-chip)] text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] active:scale-[0.95]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
              {isAddingReminder && (
                <form onSubmit={handleAddReminder} className="mb-1.5 flex items-center gap-1">
                  <input
                    type="text"
                    value={newReminderTitle}
                    onChange={(e) => setNewReminderTitle(e.target.value)}
                    placeholder={tr('เพิ่มนัดหมาย...', 'Add reminder...')}
                    aria-label={tr('ชือนัดหมายใหม่', 'New reminder title')}
                    className="min-w-0 flex-1 rounded-apple-md border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-[16px] sm:text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden"
                  />
                  <button
                    type="submit"
                    disabled={!newReminderTitle.trim()}
                    className="shrink-0 rounded-full bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    {tr('เพิ่ม', 'Add')}
                  </button>
                </form>
              )}
              {selectedEvents.length > 0 ? (
                <div className="space-y-0.5">
                  {selectedEvents.slice(0, 2).map((ev) => (
                    <div key={ev.id} className="flex items-center gap-1.5 truncate">
                      {ev.type === 'reminder' ? (
                        <button
                          type="button"
                          onClick={() => void handleToggleDone(ev.id)}
                          aria-pressed={Boolean(ev.done)}
                          aria-label={
                            ev.done
                              ? tr('ยกเลิกเสร็จสิ้น {title}', 'Mark {title} incomplete', { title: ev.title })
                              : tr('ทำเสร็จแล้ว {title}', 'Mark {title} complete', { title: ev.title })
                          }
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            ev.done
                              ? 'border-[var(--success)] bg-[var(--success)] text-white'
                              : 'border-[var(--hairline-strong)] bg-[var(--surface)]'
                          }`}
                        >
                          {ev.done && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                        </button>
                      ) : (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--danger)]" />
                      )}
                      <span
                        className={`truncate font-medium ${
                          ev.done ? 'text-[var(--ink-tertiary)] line-through' : 'text-[var(--ink)]'
                        }`}
                      >
                        {ev.title}
                      </span>
                    </div>
                  ))}
                  {selectedEvents.length > 2 && (
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {tr(
                        `+${selectedEvents.length - 2} รายการเพิ่มเติม`,
                        `+${selectedEvents.length - 2} more`,
                      )}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--ink-muted)] text-center">
                  {tr('ไม่มีนัดหมายในวันนี้', 'No events on this day')}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div
            className={`grid gap-4 items-start ${
              width === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-3'
            }`}
          >
            <div className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3">
              <CalendarGrid
                days={calendarDays}
                selectedDate={selectedDate}
                compact={false}
                onSelectDate={setSelectedDate}
              />
            </div>

            <CalendarDayInspector
              selectedDate={selectedDate}
              selectedEvents={selectedEvents}
              isAddingReminder={isAddingReminder}
              newReminderTitle={newReminderTitle}
              newReminderKind={newReminderKind}
              onToggleAdding={setIsAddingReminder}
              onTitleChange={setNewReminderTitle}
              onKindChange={setNewReminderKind}
              onAddReminder={handleAddReminder}
              onToggleDone={handleToggleDone}
              onDeleteReminder={handleDeleteReminder}
            />

            {width === 3 && (
              <CalendarMonthSummary
                currentMonth={currentMonth}
                calendarDays={calendarDays}
                reminders={reminders}
              />
            )}
          </div>
        )}
      </div>

      {undoReminder && (
        <div
          role="status"
          className="mb-2 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--surface-grouped)] px-3 py-1.5 text-[11px] text-[var(--ink-secondary)]"
        >
          <span className="min-w-0 truncate">
            {tr('ลบ “{title}” แล้ว', 'Deleted “{title}”', { title: undoReminder.title })}
          </span>
          <button
            type="button"
            onClick={() => void handleUndoDelete()}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-0.5 font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--surface-chip)]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            {tr('เลิกทำ', 'Undo')}
          </button>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-[var(--hairline)] pt-2 text-[11px] text-[var(--ink-muted)]">
        <span className="truncate">{formattedSelectedDate}</span>
        <span className="shrink-0">
          {syncStatus === 'saved'
            ? tr('บันทึกแล้ว', 'Saved')
            : syncStatus === 'offline'
              ? tr('บันทึกในเครื่องแล้ว', 'Saved offline')
              : syncStatus === 'error'
                ? tr('ซิงก์ไม่สำเร็จ', 'Sync failed')
                : tr(
                    `${selectedEvents.length} รายการ (${selectedEvents.filter((e) => e.type === 'holiday').length} วันหยุด / ${selectedEvents.filter((e) => e.type === 'reminder').length} เตือน)`,
                    `${selectedEvents.length} items (${selectedEvents.filter((e) => e.type === 'holiday').length} holiday / ${selectedEvents.filter((e) => e.type === 'reminder').length} reminder)`,
                  )}
        </span>
      </div>
    </div>
  );
}
