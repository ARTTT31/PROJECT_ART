'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, BarChart3, Download, Search, Wallet } from 'lucide-react';
import Select from '@/components/ui/Select';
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
  ALL_PERIOD,
  type EntryType,
  type FinanceEntry,
  categoryTotals,
  filterByPeriod,
  filterEntries,
  groupByDay,
  monthOptions,
  monthlySeries,
  summarize,
  toCsv,
} from '@/lib/finance/summary';
import { useI18n } from '@/lib/i18n/I18nProvider';

/**
 * Summary view for the finance widget: one period at a time (a month, or every
 * entry), plus a six-month trend so a month can be read in context.
 *
 * It is a dialog rather than a page because the entries already live behind
 * `dashboard` access — a new sidebar page would need its own entry in
 * `accessible_pages` and would be invisible to every account that predates it.
 */
export default function FinanceSummaryDialog({
  open,
  onOpenChange,
  entries,
  budget = null,
  onBudgetChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: FinanceEntry[];
  budget?: number | null;
  onBudgetChange?: (value: number | null) => void;
}) {
  const { locale, tr } = useI18n();
  const money = useMemo(
    () => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', { maximumFractionDigits: 2 }),
    [locale],
  );
  const compact = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', {
        notation: 'compact',
        maximumFractionDigits: 1,
      }),
    [locale],
  );
  const options = useMemo(() => monthOptions(entries), [entries]);
  const [period, setPeriod] = useState<string>(options[0]?.key ?? ALL_PERIOD);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<EntryType | 'all'>('all');
  const [budgetDraft, setBudgetDraft] = useState('');

  // Reopening should land on the current month, not on whatever the user
  // browsed to last time.
  useEffect(() => {
    if (!open) return;
    setPeriod(monthOptions(entries)[0]?.key ?? ALL_PERIOD);
    setSearch('');
    setTypeFilter('all');
    setBudgetDraft(budget === null ? '' : String(budget));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const periodEntries = useMemo(() => filterByPeriod(entries, period), [entries, period]);
  const totals = useMemo(() => summarize(periodEntries), [periodEntries]);
  const visibleEntries = useMemo(
    () => filterEntries(periodEntries, { search, type: typeFilter }),
    [periodEntries, search, typeFilter],
  );
  const days = useMemo(() => groupByDay(visibleEntries), [visibleEntries]);
  const categories = useMemo(
    () => categoryTotals(visibleEntries, typeFilter === 'income' ? 'income' : 'expense'),
    [visibleEntries, typeFilter],
  );
  const series = useMemo(() => monthlySeries(entries, 6), [entries]);

  const peak = Math.max(1, ...series.flatMap((point) => [point.income, point.expense]));
  const categoryPeak = Math.max(1, ...categories.map((row) => row.total));
  const isMonth = period !== ALL_PERIOD;
  const monthExpense = totals.expense;
  const budgetUsed =
    budget !== null && budget > 0 ? Math.min(100, (monthExpense / budget) * 100) : 0;
  const overBudget = budget !== null && budget > 0 && monthExpense > budget;

  const exportCsv = () => {
    const blob = new Blob([`\uFEFF${toCsv(periodEntries)}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    link.href = url;
    link.download = `finance-${period === ALL_PERIOD ? 'all' : period}-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const saveBudget = () => {
    const trimmed = budgetDraft.replace(/,/g, '').trim();
    if (!trimmed) {
      onBudgetChange?.(null);
      return;
    }
    const value = Number.parseFloat(trimmed);
    if (!Number.isFinite(value) || value <= 0) return;
    onBudgetChange?.(Math.round(value * 100) / 100);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--success-soft)] text-[var(--success-ink)]">
              <BarChart3 size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[17px] text-[var(--ink)]">
                {tr('ภาพรวมรายรับ – รายจ่าย', 'Income & Expense Summary')}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[12px] text-[var(--ink-tertiary)]">
                {tr(
                  'สรุปตามเดือน หมวดหมู่ และเทียบกับ 6 เดือนล่าสุด',
                  'Monthly breakdown, categories, and 6-month trend',
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-[var(--ink-muted)]">
              {tr('ช่วงเวลา', 'Period')}
            </span>
            <Select
              id="finance-period"
              ariaLabel={tr('ช่วงเวลาของรายงาน', 'Report period')}
              value={period}
              onChange={setPeriod}
              options={[
                ...options.map((option) => ({ value: option.key, label: option.label })),
                { value: ALL_PERIOD, label: tr('ทุกเดือน (สะสม)', 'All time') },
              ]}
              size="md"
              className="min-w-0 flex-1"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-apple-widget bg-[var(--success-soft)] px-3 py-2.5">
              <span className="block text-[11px] font-semibold text-[var(--success-ink)]">
                {tr('รายรับ', 'Income')}
              </span>
              <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
                {money.format(totals.income)}
              </span>
            </div>
            <div className="rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2.5">
              <span className="block text-[11px] font-semibold text-[var(--danger-ink)]">
                {tr('รายจ่าย', 'Expense')}
              </span>
              <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
                {money.format(totals.expense)}
              </span>
            </div>
            <div className="rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2.5">
              <span className="block text-[11px] font-semibold text-[var(--ink-muted)]">
                {tr('คงเหลือ', 'Balance')}
              </span>
              <span
                className={`mt-0.5 block tabular-nums text-[15px] font-extrabold ${
                  totals.balance < 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'
                }`}
              >
                {money.format(totals.balance)}
              </span>
            </div>
            <div className="rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2.5">
              <span className="block text-[11px] font-semibold text-[var(--ink-muted)]">
                {tr('รายการ', 'Entries')}
              </span>
              <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
                {totals.count}
              </span>
            </div>
          </div>

          {isMonth && (
            <div className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--ink-muted)]">
                  {tr('งบรายจ่ายต่อเดือน', 'Monthly budget')}
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={budgetDraft}
                    onChange={(event) => setBudgetDraft(event.target.value)}
                    placeholder={tr('เช่น 15000', 'e.g. 15000')}
                    aria-label={tr('งบรายจ่ายต่อเดือน', 'Monthly budget')}
                    className="w-[104px] rounded-apple-md border border-[var(--hairline-strong)] bg-[var(--surface)] px-2 py-1 text-[12px] tabular-nums text-[var(--ink)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                  />
                  <button
                    type="button"
                    onClick={saveBudget}
                    className="rounded-full bg-[var(--accent)] px-3 py-1 text-[12px] font-bold text-white transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    {tr('บันทึกงบ', 'Save budget')}
                  </button>
                  {budget !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setBudgetDraft('');
                        onBudgetChange?.(null);
                      }}
                      className="rounded-full bg-[var(--surface-grouped)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)]"
                    >
                      {tr('ล้าง', 'Clear')}
                    </button>
                  )}
                </div>
              </div>

              {budget !== null && budget > 0 && (
                <div className="mt-2">
                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="text-[var(--ink-tertiary)]">
                      {tr(
                        `รายจ่ายในช่วงนี้ ${money.format(monthExpense)} จากงบ ${money.format(budget)}`,
                        `Spent ${money.format(monthExpense)} of ${money.format(budget)}`,
                      )}
                    </span>
                    <span
                      className={`tabular-nums font-bold ${
                        overBudget ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {Math.round(budgetUsed)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-chip)]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        overBudget
                          ? 'bg-[var(--danger)]'
                          : budgetUsed > 80
                            ? 'bg-[var(--warning)]'
                            : 'bg-[var(--success)]'
                      }`}
                      style={{ width: `${Math.max(2, budgetUsed)}%` }}
                    />
                  </div>
                  {overBudget && (
                    <p className="mt-1 text-[11px] font-semibold text-[var(--danger-ink)]">
                      {tr(
                        `เกินงบไป ${money.format(monthExpense - budget)} แล้ว`,
                        `Over budget by ${money.format(monthExpense - budget)}`,
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Trend — always the last six months, independent of the picker. */}
          <div className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr('6 เดือนล่าสุด', 'Last 6 months')}
              </span>
              <div className="flex items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--success)]" aria-hidden="true" />
                  {tr('รายรับ', 'Income')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--danger)]" aria-hidden="true" />
                  {tr('รายจ่าย', 'Expense')}
                </span>
              </div>
            </div>

            <div className="mt-3 flex items-end justify-between gap-1.5">
              {series.map((point) => (
                <div
                  key={point.key}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                  role="img"
                  aria-label={tr(
                    `${point.label} รายรับ ${money.format(point.income)} รายจ่าย ${money.format(point.expense)}`,
                    `${point.label} income ${money.format(point.income)} expense ${money.format(point.expense)}`,
                  )}
                  title={tr(
                    `${point.label}: รับ ${compact.format(point.income)} / จ่าย ${compact.format(point.expense)}`,
                    `${point.label}: +${compact.format(point.income)} / -${compact.format(point.expense)}`,
                  )}
                >
                  <div className="flex h-[64px] w-full items-end justify-center gap-1">
                    <span
                      className="w-2.5 rounded-t-[3px] bg-[var(--success)] transition-all duration-300"
                      style={{
                        height: `${Math.max(point.income > 0 ? 4 : 0, (point.income / peak) * 100)}%`,
                      }}
                    />
                    <span
                      className="w-2.5 rounded-t-[3px] bg-[var(--danger)] transition-all duration-300"
                      style={{
                        height: `${Math.max(point.expense > 0 ? 4 : 0, (point.expense / peak) * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="truncate text-[11px] text-[var(--ink-tertiary)]">{point.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Category breakdown for the period. */}
          {categories.length > 0 && (
            <div className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-3">
              <span className="text-[12px] font-semibold text-[var(--ink-muted)]">
                {tr(
                  `แยกตามหมวด (${typeFilter === 'income' ? 'รายรับ' : 'รายจ่าย'})`,
                  `By category (${typeFilter === 'income' ? 'Income' : 'Expense'})`,
                )}
              </span>
              <ul className="mt-2 space-y-2">
                {categories.map((row) => (
                  <li key={row.category}>
                    <div className="flex items-baseline justify-between gap-2 text-[12px]">
                      <span className="min-w-0 truncate text-[var(--ink)]">{row.category}</span>
                      <span className="shrink-0 tabular-nums font-semibold text-[var(--ink-muted)]">
                        {money.format(row.total)}
                        <span className="ml-1 text-[11px] text-[var(--ink-tertiary)]">({row.count})</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-chip)]">
                      <div
                        className="h-full rounded-full bg-[var(--info-ink)]"
                        style={{ width: `${Math.max(2, (row.total / categoryPeak) * 100)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Search + type filter for the day-by-day list. */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-tertiary)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={tr('ค้นหารายการหรือหมวดหมู่', 'Search title or category')}
                aria-label={tr('ค้นหารายการ', 'Search entries')}
                className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] py-1.5 pl-8 pr-3 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </div>
            <div
              className="inline-flex rounded-full bg-[var(--surface-chip)] p-0.5"
              role="group"
              aria-label={tr('กรองประเภทรายการ', 'Filter entry type')}
            >
              {(
                [
                  ['all', tr('ทั้งหมด', 'All')],
                  ['income', tr('รายรับ', 'Income')],
                  ['expense', tr('รายจ่าย', 'Expense')],
                ] as const
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTypeFilter(value)}
                  aria-pressed={typeFilter === value}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                    typeFilter === value ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>

          {/* Day-by-day list for the selected period. */}
          <div className="space-y-2">
            {days.length === 0 ? (
              <div className="flex min-h-[92px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-3 py-4 text-center text-[13px] text-[var(--ink-tertiary)]">
                <Wallet size={18} className="mb-1.5 text-[var(--ink-faint)]" aria-hidden="true" />
                {periodEntries.length === 0
                  ? tr('ยังไม่มีรายการในช่วงนี้', 'No entries in this period')
                  : tr('ไม่พบรายการที่ตรงกับเงื่อนไข', 'No matching entries')}
              </div>
            ) : (
              days.map((day) => (
                <div key={day.date} className="rounded-apple-widget bg-[var(--surface-subtle)] px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2 pb-1.5">
                    <span className="text-[12px] font-bold text-[var(--ink-muted)]">{day.label}</span>
                    <span className="tabular-nums text-[11px] font-semibold text-[var(--ink-tertiary)]">
                      {tr(
                        `รับ ${money.format(day.income)} · จ่าย ${money.format(day.expense)}`,
                        `+${money.format(day.income)} · −${money.format(day.expense)}`,
                      )}
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {day.entries.map((entry) => (
                      <li key={entry.id} className="flex items-center gap-2.5">
                        {entry.type === 'income' ? (
                          <ArrowUpCircle
                            size={15}
                            className="shrink-0 text-[var(--success-ink)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowDownCircle
                            size={15}
                            className="shrink-0 text-[var(--danger-ink)]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--ink)]">
                          {entry.label ||
                            (entry.type === 'income' ? tr('รายรับ', 'Income') : tr('รายจ่าย', 'Expense'))}
                          {entry.category && (
                            <span className="ml-1.5 rounded-full bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] ring-1 ring-[var(--hairline)]">
                              {entry.category}
                            </span>
                          )}
                        </span>
                        <span
                          className={`shrink-0 tabular-nums text-[13px] font-bold ${
                            entry.type === 'income' ? 'text-[var(--success-ink)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          {entry.type === 'income' ? '+' : '−'}
                          {money.format(entry.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </DialogBody>

        <DialogFooter className="justify-between sm:justify-between">
          <button
            type="button"
            onClick={exportCsv}
            disabled={periodEntries.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-40"
          >
            <Download size={13} aria-hidden="true" />
            {tr(`ส่งออก CSV (${periodEntries.length})`, `Export CSV (${periodEntries.length})`)}
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[var(--accent-hover)]"
          >
            {tr('เสร็จสิ้น', 'Done')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
