'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { usePreferences } from '@/hooks/usePreferences';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showDeleteConfirm } from '@/utils/sweetalert';
import DatePicker from '@/components/ui/DatePicker';

interface HolidayRow {
  date: string;
  title: string;
}

const CURRENT_YEAR = new Date().getFullYear();
const ACCEPTED = '.pdf,.jpg,.jpeg,.png,.webp';

/** Thai users read the year as พ.ศ., the API stores ค.ศ. */
const thaiYear = (ce: number) => ce + 543;

function formatHolidayDate(value: string, locale: 'th' | 'en'): string {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return value;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'th-TH', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(year, month - 1, day));
}

/**
 * The workspace holiday calendar: one list every member can import and edit.
 *
 * A PDF is read from its text layer; a photo or screenshot has none, so the
 * backend hands it to the account's vision model. Either way the dates arrive as
 * a draft — nothing is saved until the preview is confirmed, because extraction
 * is best-effort and a bad parse must never replace a calendar already in use.
 */
export default function CompanyHolidayCard({ canEdit = true }: { canEdit?: boolean }) {
  const { locale, t, tr } = useI18n();
  const { era } = usePreferences();
  const displayYear = (ce: number) => (locale === 'en' || era === 'intl' ? ce : thaiYear(ce));
  const [year, setYear] = useState(CURRENT_YEAR);
  const [rows, setRows] = useState<HolidayRow[]>([]);
  const [savedYears, setSavedYears] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadCalendar = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/v1/planner/holidays');
      if (!res.ok) return;
      const body = (await res.json()) as {
        years?: Record<string, { date: string; title: string }[]>;
      };
      const counts: Record<number, number> = {};
      Object.entries(body.years ?? {}).forEach(([key, items]) => {
        counts[Number(key)] = items.length;
      });
      setSavedYears(counts);
      const current = body.years?.[String(year)] ?? [];
      setRows(current.map((item) => ({ date: item.date, title: item.title })));
    } catch {
      // The card still works for a fresh import.
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const importFile = async (file: File) => {
    setImporting(true);
    setMessage(null);
    setWarnings([]);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetchWithAuth('/api/v1/planner/holidays/import', {
        method: 'POST',
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as {
        year?: number | null;
        items?: HolidayRow[];
        warnings?: string[];
        detail?: string;
      };
      if (!res.ok) {
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      const imported = Array.isArray(body.items) ? body.items : [];
      setRows(imported);
      if (typeof body.year === 'number') setYear(body.year);
      setWarnings(Array.isArray(body.warnings) ? body.warnings : []);
      setMessage({
        tone: imported.length > 0 ? 'ok' : 'error',
        text:
          imported.length > 0
            ? tr(
                `อ่านได้ ${imported.length} วัน — ตรวจรายการแล้วกดบันทึก`,
                `Read ${imported.length} days — check the list, then save`,
              )
            : tr(
                'ยังอ่านวันที่จากไฟล์นี้ไม่ได้ เพิ่มวันเองในตารางได้เลย',
                'No dates could be read from this file; add them by hand below',
              ),
      });
    } catch (error) {
      setMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : tr('นำเข้าไฟล์ไม่สำเร็จ', 'Failed to import file'),
      });
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    const cleaned = rows.filter((row) => row.date && row.title.trim());
    const wrongYear = cleaned.find((row) => !row.date.startsWith(`${year}-`));
    if (wrongYear) {
      setMessage({
        tone: 'error',
        text: tr(
          `วันที่ ${wrongYear.date} ไม่ได้อยู่ในปี ${displayYear(year)}`,
          `Date ${wrongYear.date} is outside year ${year}`,
        ),
      });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetchWithAuth('/api/v1/planner/holidays', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year,
          items: cleaned.map((row) => ({ date: row.date, title: row.title.trim() })),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      setMessage({
        tone: 'ok',
        text: tr(
          `บันทึกวันหยุดปี ${displayYear(year)} จำนวน ${cleaned.length} วันแล้ว`,
          `Saved ${cleaned.length} holidays for ${year}`,
        ),
      });
      await loadCalendar();
    } catch (error) {
      setMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : tr('บันทึกปฏิทินไม่สำเร็จ', 'Failed to save calendar'),
      });
    } finally {
      setSaving(false);
    }
  };

  const removeYear = async () => {
    const confirmed = await showDeleteConfirm(
      tr(`ลบปฏิทินวันหยุดปี ${displayYear(year)}?`, `Delete ${year} holiday calendar?`),
      tr(
        'รายการวันหยุดทั้งหมดของปีนี้จะถูกลบออกจากบัญชีของคุณ',
        'All saved holidays for this year will be deleted from your account.',
      ),
    );
    if (!confirmed.isConfirmed) return;

    setSaving(true);
    setMessage(null);
    try {
      const res = await fetchWithAuth(`/api/v1/planner/holidays/${year}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRows([]);
      setMessage({
        tone: 'ok',
        text: tr(`ลบปฏิทินปี ${displayYear(year)} แล้ว`, `Deleted ${year} holiday calendar`),
      });
      await loadCalendar();
    } catch {
      setMessage({ tone: 'error', text: tr('ลบปฏิทินไม่สำเร็จ', 'Failed to delete calendar') });
    } finally {
      setSaving(false);
    }
  };

  const filled = rows.filter((row) => row.date && row.title.trim()).length;
  const savedYearsList = Object.entries(savedYears)
    .map(([key, count]) => ({ year: Number(key), count }))
    .sort((a, b) => a.year - b.year);

  return (
    <section className="ios-grouped-list">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline-soft)] px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <CalendarDays size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              {t('card.companyHolidays.title')}
            </h2>
            <p className="mt-0.5 text-[12px] leading-snug text-[var(--ink-muted)]">
              {tr(
                'ปฏิทินนี้ใช้กับวิดเจ็ตวันหยุด การนับถอยหลัง และสรุปประจำวันของบัญชีนี้',
                'This calendar drives the holiday widget, its countdown and the daily digest for this account',
              )}
            </p>
          </div>
        </div>

        <div className="liquid-glass-well flex items-center gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => setYear((value) => value - 1)}
            disabled={!canEdit || year <= 2000}
            aria-label={tr('ปีก่อนหน้า', 'Previous year')}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] disabled:opacity-40 active:scale-[0.95]"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span className="min-w-16 text-center text-[13px] font-bold tabular-nums text-[var(--ink)]">
            {displayYear(year)}
          </span>
          <button
            type="button"
            onClick={() => setYear((value) => value + 1)}
            disabled={!canEdit || year >= 2200}
            aria-label={tr('ปีถัดไป', 'Next year')}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] disabled:opacity-40 active:scale-[0.95]"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="space-y-4 p-5 sm:p-6">
        {canEdit && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED}
              className="sr-only"
              id="holiday-import"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
              }}
            />
            <label
              htmlFor="holiday-import"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files?.[0];
                if (file && !importing) void importFile(file);
              }}
              className={[
                'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-apple-widget border border-dashed px-5 py-6 text-center transition-colors',
                importing ? 'pointer-events-none opacity-70' : '',
                dragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--hairline)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]',
              ].join(' ')}
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--accent-text)]">
                {importing ? (
                  <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={18} aria-hidden="true" />
                )}
              </span>
              <span className="text-[13px] font-semibold text-[var(--ink)]">
                {importing
                  ? tr('กำลังอ่านประกาศ…', 'Reading the announcement…')
                  : tr('อัปโหลดประกาศวันหยุด', 'Upload the holiday announcement')}
              </span>
              <span className="max-w-md text-[12px] leading-relaxed text-[var(--ink-muted)]">
                {tr(
                  'ลากไฟล์มาวาง หรือคลิกเพื่อเลือก — PDF ที่มีข้อความ รูปถ่าย หรือสแกน (JPG, PNG, WebP) ระบบอ่านวันที่ให้ตรวจก่อนบันทึกทุกครั้ง',
                  'Drop a file here or click to choose — text PDFs, photos or scans (JPG, PNG, WebP). Dates are always a draft you review first.',
                )}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setRows((current) => [...current, { date: `${year}-01-01`, title: '' }])
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)] active:scale-[0.95]"
              >
                <CalendarPlus size={14} aria-hidden="true" />
                {tr('เพิ่มวันเอง', 'Add a day')}
              </button>

              {rows.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 py-2 text-[12px] font-semibold text-[var(--ink-muted)]">
                  <Sparkles size={14} aria-hidden="true" />
                  {tr(`${filled} วันในฉบับร่าง`, `${filled} days in the draft`)}
                </span>
              )}

              {savedYears[year] ? (
                <button
                  type="button"
                  onClick={() => void removeYear()}
                  disabled={saving}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-[var(--danger-ink)] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-50 active:scale-[0.95]"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  {tr('ลบปฏิทินปีนี้', 'Delete this year')}
                </button>
              ) : null}
            </div>
          </>
        )}

        {message && (
          <div
            role="status"
            className={[
              'flex items-start gap-2 rounded-apple-widget border p-3 text-[13px] leading-relaxed',
              message.tone === 'ok'
                ? 'border-[var(--success-soft)] bg-[var(--success-soft)] text-[var(--success-ink)]'
                : 'border-[var(--danger-soft)] bg-[var(--danger-soft)] text-[var(--danger-ink)]',
            ].join(' ')}
          >
            {message.tone === 'ok' ? (
              <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        {warnings.length > 0 && (
          <ul className="space-y-1.5 rounded-apple-widget bg-[var(--surface-subtle)] p-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
            {warnings.map((warning, index) => (
              <li key={`${warning}-${index}`} className="flex gap-1.5">
                <Info size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {loading && rows.length === 0 ? (
          <div
            role="status"
            className="flex min-h-[120px] items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)]"
          >
            <Loader2 size={18} className="animate-spin text-[var(--ink-tertiary)]" aria-hidden="true" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-5 py-8 text-center">
            <p className="text-[13px] font-semibold text-[var(--ink)]">
              {tr(
                `ยังไม่มีวันหยุดของปี ${displayYear(year)}`,
                `No holidays saved for ${year}`,
              )}
            </p>
            <p className="max-w-sm text-[12px] leading-relaxed text-[var(--ink-muted)]">
              {canEdit
                ? tr(
                    'อัปโหลดประกาศจากฝ่ายบุคคล หรือเพิ่มวันเอง แล้วกดบันทึกไว้ใช้งานในบัญชีนี้',
                    'Upload the HR announcement or add the days yourself, then save to use them in this account.',
                  )
                : tr(
                    'ยังไม่มีข้อมูลปีนี้สำหรับบัญชีนี้',
                    'No holidays saved for this year yet.',
                  )}
            </p>
          </div>
        ) : canEdit ? (
          <ul className="overflow-hidden rounded-apple-widget border border-[var(--hairline)]">
            {rows.map((row, index) => (
              <li
                key={`${row.date}-${index}`}
                className={[
                  'grid grid-cols-[auto_1fr_auto] items-center gap-2 px-2.5 py-2',
                  index > 0 ? 'border-t border-[var(--hairline-soft)]' : '',
                  'transition-colors focus-within:bg-[var(--surface-subtle)] hover:bg-[var(--surface-subtle)]',
                ].join(' ')}
              >
                <DatePicker
                  value={row.date}
                  onChange={(nextDate) =>
                    setRows((current) =>
                      current.map((item, position) =>
                        position === index ? { ...item, date: nextDate } : item,
                      ),
                    )
                  }
                  ariaLabel={tr(`วันที่รายการที่ ${index + 1}`, `Date of row ${index + 1}`)}
                  size="sm"
                  className="w-[152px]"
                />
                <input
                  value={row.title}
                  placeholder={tr('ชื่อวันหยุด', 'Holiday name')}
                  onChange={(event) =>
                    setRows((current) =>
                      current.map((item, position) =>
                        position === index ? { ...item, title: event.target.value } : item,
                      ),
                    )
                  }
                  aria-label={tr(
                    `ชื่อวันหยุดรายการที่ ${index + 1}`,
                    `Holiday name of row ${index + 1}`,
                  )}
                  className="liquid-glass-well w-full rounded-apple-md px-2.5 py-1.5 text-[16px] sm:text-[13px] text-[var(--ink)] outline-hidden placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setRows((current) => current.filter((_, position) => position !== index))
                  }
                  aria-label={tr(`ลบรายการที่ ${index + 1}`, `Remove row ${index + 1}`)}
                  className="rounded-full p-1.5 text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-ink)] active:scale-[0.95]"
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="max-h-72 divide-y divide-[var(--hairline-soft)] overflow-y-auto rounded-apple-widget border border-[var(--hairline)]">
            {rows.map((row, index) => (
              <div
                key={`${row.date}-${index}`}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--ink)]">
                  {row.title}
                </span>
                <span className="shrink-0 text-[12px] text-[var(--ink-muted)]">
                  {formatHolidayDate(row.date, locale)}
                </span>
              </div>
            ))}
          </div>
        )}

        {canEdit && rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-apple-widget bg-[var(--surface-subtle)] px-3 py-2.5">
            <p className="text-[12px] text-[var(--ink-muted)]">
              {tr(
                `ตรวจวันที่ให้ครบ ${filled} วัน แล้วกดบันทึก — ยังไม่บันทึกจนกว่าจะกดปุ่ม`,
                `Check all ${filled} days, then save — nothing is stored until you press the button`,
              )}
            </p>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || filled === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] disabled:opacity-40 active:scale-[0.95]"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={14} aria-hidden="true" />
              )}
              {tr('บันทึกปฏิทิน', 'Save calendar')}
            </button>
          </div>
        )}

        {savedYearsList.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--hairline-soft)] pt-3">
            <span className="text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('ปีที่บันทึกไว้', 'Saved years')}
            </span>
            {savedYearsList.map((entry) => (
              <button
                key={entry.year}
                type="button"
                onClick={() => setYear(entry.year)}
                aria-pressed={entry.year === year}
                className={[
                  'rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors active:scale-[0.95]',
                  entry.year === year
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-ring)]'
                    : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                ].join(' ')}
              >
                {tr(
                  `${displayYear(entry.year)} · ${entry.count} วัน`,
                  `${entry.year} · ${entry.count} days`,
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
