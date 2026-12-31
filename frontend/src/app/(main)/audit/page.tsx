'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  FilterX,
  Info,
  Monitor,
  MonitorSmartphone,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { usePageHeading } from '@/components/ui/PageHeader';
import { SearchField } from '@/components/ui/SearchField';
import Select from '@/components/ui/Select';
import DateRangePicker from '@/components/ui/DateRangePicker';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { ACTION_LABELS } from '@/lib/audit/actionLabels';
import { auditExportFilename } from '@/lib/audit/exportFilename';
import { downloadCsv, toCsv } from '@/lib/csv';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { getActiveLocale, translateText } from '@/lib/i18n/translate';
import { parseUserAgent } from '@/utils/userAgent';
import { showConfirm, showToast } from '@/utils/sweetalert';
import PullToRefresh from '@/components/Layout/PullToRefresh';

interface AuditLogEntry {
  id: number;
  user_id: number | null;
  action: string;
  details: string | null;
  user_agent: string | null;
  created_at: string;
  user: { id: number; name: string; email: string } | null;
  /** Who the action was performed on, when it differs from `user`. */
  target_user: { id: number; name: string; email: string } | null;
}

interface PaginatedResponse {
  items: AuditLogEntry[];
  page: number;
  size: number;
  total: number;
  hasNext: boolean;
  hasPrev: boolean;
  /** Only sent when the request named an anchor: the page that row is on. */
  anchorPage?: number | null;
}

/** Every row matching the filters, not just the page the table is showing. */
interface AuditLogExportResponse {
  items: AuditLogEntry[];
  total: number;
  exported: number;
  truncated: boolean;
}

const PAGE_SIZE = 20;

const ACTION_OPTIONS = Object.keys(ACTION_LABELS);

function actionTone(action: string) {
  if (action.includes('FAIL') || action.includes('BLOCK') || action.includes('DELETE')) {
    return 'bg-[var(--danger-soft)] text-[var(--danger-ink)]';
  }
  if (action.includes('ADMIN') || action.includes('BRANDING') || action.startsWith('AUDIT_LOG')) {
    return 'bg-[var(--info-soft)] text-[var(--info-ink)]';
  }
  if (action.startsWith('LOGIN') || action === 'LOGOUT') {
    return 'bg-[var(--accent-soft)] text-[var(--accent-text)]';
  }
  return 'bg-[var(--success-soft)] text-[var(--success-ink)]';
}

/**
 * Parse an audit timestamp as the UTC instant it is.
 *
 * `audit_logs.created_at` is a naive `DateTime` filled from `utcnow()`, so the
 * API sends `2026-11-16T08:37:03` with no offset. `new Date()` reads that as
 * local time, which made every row display the UTC clock — seven hours behind
 * the Thai time in the header. Anything without an explicit offset is UTC.
 */
function asInstant(value: string): Date {
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  return new Date(hasOffset ? value : `${value}Z`);
}

/** Full date and time in Bangkok time, e.g. "16 พ.ย. 2569 15:37:03". */
function formatDateTime(value: string) {
  const date = asInstant(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(getActiveLocale() === 'en' ? 'en-US' : 'th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/** "Opera 140 · Windows 10/11" from the stored user agent, or a labelled fallback. */
function deviceLabel(userAgent: string | null) {
  if (!userAgent) return translateText('ไม่ระบุอุปกรณ์', 'Unknown device');
  const { browser, os } = parseUserAgent(userAgent);
  // A client that sends no recognisable token (curl, a health check) gets one
  // label instead of "ไม่ระบุ · ไม่ระบุ".
  const parts = [browser, os].filter((part) => part && part !== 'ไม่ระบุ' && part !== 'Unknown');
  return parts.length > 0 ? parts.join(' · ') : translateText('ไม่ระบุอุปกรณ์', 'Unknown device');
}

export default function AuditPage() {
  const { user, status } = useAuth();
  const { t, tr } = useI18n();
  const headingRef = usePageHeading(tr('บันทึกกิจกรรม', 'Activity log'));
  const router = useRouter();
  const isClient = status !== 'loading';

  const actionLabel = (action: string) => {
    const pair = ACTION_LABELS[action];
    return pair ? tr(pair.th, pair.en) : action;
  };

  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [urlRestored, setUrlRestored] = useState(false);
  // A row anchor (`#entry-42`) is part of the address an admin shares: it is
  // what points at the one entry being discussed, so the filter sync below
  // carries it along instead of rewriting the URL without it.
  const [hash, setHash] = useState('');
  // The backend's answer about the anchored row under the active filters:
  // `{ page }` (page is null when those filters exclude the row), or null when
  // the response carried no answer at all — an older server that does not know
  // `anchor`. "Excluded by these filters" and "this server cannot say" must not
  // read the same: one is the admin's filters, the other is a stale build.
  const [anchorAnswer, setAnchorAnswer] = useState<{ page: number | null } | null>(null);
  const anchorPage = anchorAnswer ? anchorAnswer.page : null;

  const anchorId = useMemo(() => {
    const match = /^#entry-(\d+)$/.exec(hash);
    return match ? Number(match[1]) : null;
  }, [hash]);

  // The page is admin-only; a regular account that types the URL is sent back.
  useEffect(() => {
    if (isClient && user && user.role !== 'admin') router.replace('/dashboard');
  }, [isClient, user, router]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Filters and page live in the URL: the view can be shared, survives a
  // reload, and comes back intact after the /admin detour. Read once on mount,
  // before the first fetch, so no unfiltered request goes out.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextAction = params.get('action') ?? '';
    const nextQuery = params.get('q') ?? '';
    const nextFrom = params.get('dateFrom') ?? '';
    const nextTo = params.get('dateTo') ?? '';
    const nextPage = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

    if (nextAction) setAction(nextAction);
    if (nextQuery) {
      setSearch(nextQuery);
      setDebouncedSearch(nextQuery);
    }
    if (nextFrom) setDateFrom(nextFrom);
    if (nextTo) setDateTo(nextTo);
    if (nextPage > 1) setPage(nextPage);
    setHash(window.location.hash);
    setUrlRestored(true);
  }, []);

  // The anchor can also be set after mount — a link inside the page, the
  // address bar, or the browser's back/forward. Without this the next filter
  // change would rebuild the URL from the mount-time value and drop it.
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Keep the address bar in step. Only after the mount read, or it would wipe
  // the incoming query before it is applied.
  useEffect(() => {
    if (!urlRestored) return;
    const params = new URLSearchParams();
    if (action) params.set('action', action);
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    if (page > 1) params.set('page', String(page));
    const query = params.toString();
    const target = `${query ? `/audit?${query}` : '/audit'}${hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    // Already the same address: replacing would only add a history entry the
    // admin has to press back through.
    if (target === current) return;
    router.replace(target, { scroll: false });
  }, [urlRestored, action, debouncedSearch, dateFrom, dateTo, page, hash, router]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) });
      if (action) params.set('action', action);
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      // Ask where the linked row is: the row may be on a page this request is
      // not fetching, and the answer is what lets the page follow it.
      if (anchorId !== null) params.set('anchor', String(anchorId));

      const res = await fetchWithAuth(`/api/v1/audit/paginated?${params.toString()}`);
      if (!res.ok) {
        throw new Error(
          res.status === 403
            ? tr('บัญชีนี้ไม่มีสิทธิ์ดูบันทึกกิจกรรม', 'This account cannot view the activity log')
            : `HTTP ${res.status}`,
        );
      }
      const data = (await res.json()) as PaginatedResponse;
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotal(data.total ?? 0);
      setHasNext(Boolean(data.hasNext));
      setHasPrev(Boolean(data.hasPrev));
      setAnchorAnswer(data.anchorPage === undefined ? null : { page: data.anchorPage });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : tr('โหลดบันทึกกิจกรรมไม่สำเร็จ', 'Could not load the activity log'),
      );
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [page, action, debouncedSearch, dateFrom, dateTo, anchorId, tr]);

  const needsTwoFactor = isClient && user?.role === 'admin' && user?.two_factor_enabled === false;

  useEffect(() => {
    if (!urlRestored || !isClient || user?.role !== 'admin' || needsTwoFactor) return;
    void load();
  }, [urlRestored, isClient, user?.role, needsTwoFactor, load]);

  // Bring a linked row into view. On arrival the anchor is already in the URL
  // but the rows are still being fetched, so scrolling on mount would find
  // nothing; this waits for the list, then scrolls once per anchor so later
  // refetches do not yank the page away from wherever the admin is reading.
  //
  // A row that is already fully on screen is left where it is: the first entry
  // of the page is visible on arrival, and centring it would scroll the filters
  // the admin needs next off the top of the page.
  // A row link can name an entry that is not on this page. Follow it once per
  // answer instead of leaving the admin staring at page 1: the backend already
  // said which page holds the row.
  const jumpedFor = useRef<string | null>(null);
  useEffect(() => {
    if (loading || anchorId === null) return;
    if (anchorPage === null || anchorPage === page) return;
    const key = `${hash}|${anchorPage}`;
    if (jumpedFor.current === key) return;
    jumpedFor.current = key;
    setPage(anchorPage);
  }, [loading, anchorId, anchorPage, page, hash]);

  const clearFilters = useCallback(() => {
    setSearch('');
    setAction('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }, []);

  // Say what happened when the link needed following, or when the row is not
  // in the filtered results at all — silence is what made this a dead end.
  const anchorNotice = useMemo(() => {
    if (anchorId === null || loading) return null;
    if (anchorAnswer === null) {
      return {
        text: tr(
          'เซิร์ฟเวอร์นี้ไม่รายงานตำแหน่งของแถว — อาจเป็นเวอร์ชันเก่าที่ไม่รองรับลิงก์ระดับแถว',
          'This server did not report where the row is — it may be an older build without row links',
        ),
        offerClear: false,
      };
    }
    if (anchorAnswer.page === null) {
      return {
        text: tr(
          'ไม่พบแถว #{id} ในผลลัพธ์ตามตัวกรองนี้',
          'Row #{id} is not in the results of these filters',
          { id: anchorId },
        ),
        offerClear: true,
      };
    }
    if (anchorAnswer.page !== page || anchorAnswer.page === 1) return null;
    return {
      text: tr('แถว #{id} อยู่หน้า {page} — พาไปหน้านั้นแล้ว', 'Row #{id} is on page {page} — opened it', {
        id: anchorId,
        page: anchorAnswer.page,
      }),
      offerClear: false,
    };
  }, [anchorId, anchorAnswer, loading, page, tr]);

  const anchoredOnce = useRef<string | null>(null);
  useEffect(() => {
    if (!urlRestored || loading) return;
    if (!/^#entry-\d+$/.test(hash)) return;
    if (anchoredOnce.current === hash) return;
    const row = document.getElementById(hash.slice(1));
    if (!row) return;
    anchoredOnce.current = hash;
    const rect = row.getBoundingClientRect();
    const alreadyVisible = rect.top >= 0 && rect.bottom <= window.innerHeight;
    if (!alreadyVisible) row.scrollIntoView({ block: 'start' });
  }, [urlRestored, loading, hash, items]);

  const rangeLabel = useMemo(() => {
    if (total === 0) return tr('ไม่มีรายการ', 'No items');
    const start = (page - 1) * PAGE_SIZE + 1;
    const end = start + items.length - 1;
    return tr('แสดง {start}–{end} จาก {total} รายการ', 'Showing {start}–{end} of {total}', {
      start,
      end,
      total,
    });
  }, [page, items.length, total, tr]);

  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (needsTwoFactor) {
    return (
      <div className="space-y-4">
        <section
          role="alert"
          className="flex items-start gap-3 rounded-apple-lg border border-[var(--hairline)] bg-[var(--warning-soft)] px-5 py-4"
        >
          <ShieldAlert
            size={18}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[var(--warning-ink)]"
          />
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-[var(--ink)]">
              {t('audit.2fa.title')}
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
              {t('audit.2fa.body')}
            </p>
            <Link
              href="/profile?tab=security"
              className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] hover:underline active:scale-[0.98]"
            >
              {t('audit.2fa.cta')}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <PullToRefresh onRefresh={load}>
    <div className="space-y-5">
      <section className="liquid-glass-surface rounded-[22px] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <FileText size={20} aria-hidden="true" />
            </div>
            <div>
              <h1
                ref={headingRef}
                className="text-apple-title2 font-semibold tracking-tight text-[var(--ink)] sm:text-apple-title1"
              >
                {tr('บันทึกกิจกรรม', 'Activity log')}
              </h1>
              <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
                {tr(
                  'ประวัติการเข้าสู่ระบบ การแก้ไขข้อมูล และการจัดการบัญชี — เห็นเฉพาะผู้ดูแลระบบ',
                  'Sign-ins, data changes and account management — visible to admins only',
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={async () => {
                // The file leaves the app with account identifiers in it, so
                // the download waits for an explicit confirmation. It covers
                // every row matching the filters: the visible 20 are a page,
                // and a file that silently stops there is not evidence.
                const confirmed = await showConfirm(
                  tr('ยืนยันการส่งออกไฟล์ CSV?', 'Export this CSV file?'),
                  tr(
                    'ไฟล์จะมีทุกรายการที่ตรงกับตัวกรอง ({count} รายการ) พร้อมชื่อผู้ใช้ อุปกรณ์ และรายละเอียด เฉพาะผู้ดูแลระบบควรเปิดดู',
                    'The file will contain every item matching the filters ({count}), including names, devices and details.',
                    { count: total },
                  ),
                );
                if (!confirmed.isConfirmed) return;

                setExporting(true);
                try {
                  const params = new URLSearchParams();
                  if (action) params.set('action', action);
                  if (debouncedSearch) params.set('q', debouncedSearch);
                  if (dateFrom) params.set('dateFrom', dateFrom);
                  if (dateTo) params.set('dateTo', dateTo);

                  const res = await fetchWithAuth(`/api/v1/audit/export?${params.toString()}`);
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  const data = (await res.json()) as AuditLogExportResponse;

                  const rows = data.items.map((entry) => [
                    entry.id,
                    formatDateTime(entry.created_at),
                    actionLabel(entry.action),
                    entry.user?.name ?? entry.user?.email ?? tr('ระบบ', 'System'),
                    entry.user?.email ?? '',
                    entry.target_user?.name ?? entry.target_user?.email ?? '',
                    deviceLabel(entry.user_agent),
                    entry.details ?? '',
                  ]);
                  downloadCsv(
                    auditExportFilename(dateFrom, dateTo),
                    toCsv(
                      [
                        'ID',
                        tr('วันเวลา (ไทย)', 'Date and time (Asia/Bangkok)'),
                        tr('กิจกรรม', 'Activity'),
                        tr('ผู้ใช้', 'User'),
                        tr('อีเมล', 'Email'),
                        tr('เป้าหมาย', 'Target'),
                        tr('อุปกรณ์', 'Device'),
                        tr('รายละเอียด', 'Details'),
                      ],
                      rows,
                    ),
                  );
                  // Say what the file actually holds: a server-side ceiling must
                  // not make a partial export look like the whole history.
                  showToast(
                    data.truncated
                      ? tr(
                          'ส่งออก {exported} จาก {total} รายการ (ถึงเพดานการส่งออก)',
                          'Exported {exported} of {total} items (export limit reached)',
                          { exported: data.exported, total: data.total },
                        )
                      : tr(
                          'ส่งออก {exported} จาก {total} รายการ',
                          'Exported {exported} of {total} items',
                          { exported: data.exported, total: data.total },
                        ),
                    data.truncated ? 'warning' : 'success',
                  );
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : tr('ส่งออกไม่สำเร็จ', 'Export failed'),
                    'error',
                  );
                } finally {
                  setExporting(false);
                }
              }}
              disabled={items.length === 0 || exporting}
              className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-all hover:text-[var(--accent-text)] active:scale-[0.95] disabled:opacity-40"
              title={tr('ส่งออกทุกรายการที่ตรงกับตัวกรอง', 'Export every item matching the filters')}
            >
              <Download size={14} aria-hidden="true" /> {tr('ส่งออก CSV', 'Export CSV')}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="liquid-glass-pill inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-all hover:text-[var(--accent-text)] active:scale-[0.95]"
            >
              <RotateCw size={14} aria-hidden="true" /> {tr('รีเฟรช', 'Refresh')}
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 sm:hidden">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="liquid-glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold text-[var(--ink)] active:scale-[0.95]"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{tr('ตัวกรอง', 'Filters')}</span>
            {(search || action || dateFrom || dateTo) && (
              <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-bold text-white">
                {[search, action, dateFrom || dateTo].filter(Boolean).length}
              </span>
            )}
          </button>
          {(search || action || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-3 text-[12px] font-semibold text-[var(--ink-secondary)] active:scale-[0.95]"
            >
              <FilterX size={13} aria-hidden="true" />
              <span>{t('common.clear')}</span>
            </button>
          )}
        </div>

        <div
          className={`${
            filtersOpen ? 'mt-3 flex' : 'hidden'
          } flex-col gap-2.5 sm:mt-5 sm:flex sm:flex-row sm:items-center`}
        >
          <SearchField
            value={search}
            onChange={(next) => {
              setSearch(next);
              // A new term starts a new result set, never page 4 of it.
              setPage(1);
            }}
            placeholder={tr('ค้นหารายละเอียด ชื่อ หรืออีเมล', 'Search details, name or email')}
            ariaLabel={tr('ค้นหาบันทึกกิจกรรม', 'Search the activity log')}
            className="flex-1"
          />
          <Select
            value={action}
            onChange={(value) => {
              setAction(value);
              setPage(1);
            }}
            ariaLabel={tr('กรองตามประเภทกิจกรรม', 'Filter by activity type')}
            size="md"
            pill
            options={[
              { value: '', label: tr('ทุกประเภทกิจกรรม', 'All activity types') },
              ...ACTION_OPTIONS.map((key) => ({
                value: key,
                label: tr(ACTION_LABELS[key].th, ACTION_LABELS[key].en),
              })),
            ]}
            className="h-[42px] w-full sm:w-56"
          />

          <DateRangePicker
            from={dateFrom}
            to={dateTo}
            onChange={(range) => {
              setDateFrom(range.from);
              setDateTo(range.to);
              setPage(1);
            }}
            ariaLabel={tr('กรองตามช่วงวันที่', 'Filter by date range')}
            className="w-full sm:w-64"
          />

          {(search || action || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setAction('');
                setDateFrom('');
                setDateTo('');
                setPage(1);
              }}
              aria-label={t('common.clearFilters')}
              className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3.5 text-[13px] font-semibold text-[var(--ink-secondary)] transition-all hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95]"
            >
              <FilterX size={14} aria-hidden="true" />
              <span>{t('common.clear')}</span>
            </button>
          )}
        </div>
      </section>

      <section className="ios-grouped-list p-4 sm:p-5">
        {anchorNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 flex items-start gap-2 rounded-apple-widget bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[13px] text-[var(--ink-muted)]"
          >
            <Info size={16} className="mt-0.5 shrink-0 text-[var(--ink-tertiary)]" aria-hidden="true" />
            <span>{anchorNotice.text}</span>
            {anchorNotice.offerClear && (
              // The filters are why the row is hidden, so the fix belongs here
              // instead of sending the admin back to the filter controls.
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--hairline)] transition-all hover:bg-[var(--accent-soft)] active:scale-[0.95]"
              >
                <FilterX size={12} aria-hidden="true" /> {tr('ล้างตัวกรอง', 'Clear filters')}
              </button>
            )}
          </div>
        )}
        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[240px] items-center justify-center"
          >
            <div className="w-full space-y-2.5 animate-pulse py-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="flex flex-col gap-2 rounded-apple-widget bg-[var(--surface-subtle)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="h-5 w-20 rounded-full bg-[var(--surface-chip)]" />
                      <div className="h-4 w-28 rounded-apple-md bg-[var(--surface-chip)]" />
                    </div>
                    <div className="h-3.5 w-56 rounded-apple-md bg-[var(--surface-chip)]" />
                  </div>
                  <div className="h-4 w-24 rounded-apple-md bg-[var(--surface-chip)]" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-apple-widget border border-[var(--danger-soft)] bg-[var(--danger-soft)] p-4 text-[13px] text-[var(--danger-ink)]"
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-4 text-center text-[13px] text-[var(--ink-tertiary)]">
            <FileText size={22} className="mb-2 text-[var(--ink-faint)]" aria-hidden="true" />
            <span>{tr('ไม่พบบันทึกกิจกรรมที่ตรงกับเงื่อนไข', 'No activity logs match these filters')}</span>
            {(search || action || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--hairline)] hover:bg-[var(--accent)]/10 transition-colors active:scale-[0.95]"
              >
                {tr('ล้างตัวกรองทั้งหมด', 'Clear all filters')}
              </button>
            )}
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((entry) => (
              <li
                key={entry.id}
                id={`entry-${entry.id}`}
                className="scroll-mt-4 rounded-apple-widget bg-[var(--surface-subtle)] p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${actionTone(entry.action)}`}
                    >
                      {actionLabel(entry.action)}
                    </span>
                    <span className="text-[12px] font-semibold text-[var(--ink)]">
                      {entry.user?.name || entry.user?.email || tr('ระบบ', 'System')}
                    </span>
                    {entry.user?.email && entry.user.email !== entry.user.name && (
                      <span className="truncate text-[12px] text-[var(--ink-tertiary)]">
                        {entry.user.email}
                      </span>
                    )}
                    {entry.target_user && (
                      <span className="rounded-full bg-[var(--surface-chip)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                        {tr('เป้าหมาย', 'Target')}:{' '}
                        {entry.target_user.name || entry.target_user.email}
                      </span>
                    )}
                    {/* Seen something worth acting on? The admin console's
                        device card takes the account through `?sessions=…`, so
                        this needs no copy/paste and no second search. */}
                    {entry.user && (
                      <Link
                        href={`/admin?sessions=${encodeURIComponent(entry.user.email)}`}
                        aria-label={tr(
                          'ดูอุปกรณ์ที่เข้าสู่ระบบของ {name} ในหน้าจัดการระบบ',
                          'View signed-in devices for {name} in the admin console',
                          { name: entry.user.name || entry.user.email },
                        )}
                        title={tr(
                          'เปิดหน้าจัดการระบบ กรองเฉพาะบัญชีนี้',
                          'Open the admin console filtered to this account',
                        )}
                        className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--hairline)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft)] active:scale-[0.95]"
                      >
                        <MonitorSmartphone size={12} aria-hidden="true" />
                        {tr('จัดการอุปกรณ์', 'Manage devices')}
                      </Link>
                    )}
                  </div>
                  {entry.details && (
                    <p className="mt-1 break-words text-[13px] leading-relaxed text-[var(--ink-muted)]">
                      {entry.details}
                    </p>
                  )}
                  {/* Time, device and address are part of the record itself, so
                      they are shown on the page instead of only in the export. */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--ink-tertiary)]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock size={12} aria-hidden="true" /> {formatDateTime(entry.created_at)}
                    </span>
                    <span
                      className="inline-flex items-center gap-1"
                      title={entry.user_agent ?? undefined}
                    >
                      <Monitor size={12} aria-hidden="true" /> {deviceLabel(entry.user_agent)}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3 text-[12px] text-[var(--ink-muted)]">
          <span>{rangeLabel}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={!hasPrev || loading}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-3.5 py-2 font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-40"
            >
              <ChevronLeft size={14} aria-hidden="true" /> {tr('ก่อนหน้า', 'Previous')}
            </button>
            <span className="tabular-nums">
              {tr('หน้า {page}/{lastPage}', 'Page {page}/{lastPage}', { page, lastPage })}
            </span>
            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
              disabled={!hasNext || loading}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-3.5 py-2 font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-40"
            >
              {tr('ถัดไป', 'Next')} <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
    </PullToRefresh>
  );
}
