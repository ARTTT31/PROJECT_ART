'use client';

import { useI18n } from '@/lib/i18n/I18nProvider';
import { money } from './storage';

export function FinanceSummaryStrip({
  income,
  expense,
  balance,
  budget,
  monthExpense,
  budgetUsed,
  overBudget,
}: {
  income: number;
  expense: number;
  balance: number;
  budget: number | null;
  monthExpense: number;
  budgetUsed: number;
  overBudget: boolean;
}) {
  const { tr } = useI18n();

  return (
    <>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="rounded-apple-widget bg-[var(--success-soft)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--success-ink)]">
            {tr('รายรับ', 'Income')}
          </span>
          <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
            {money.format(income)}
          </span>
        </div>
        <div className="rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--danger-ink)]">
            {tr('รายจ่าย', 'Expenses')}
          </span>
          <span className="mt-0.5 block tabular-nums text-[15px] font-extrabold text-[var(--ink)]">
            {money.format(expense)}
          </span>
        </div>
        <div className="rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2.5">
          <span className="block text-[11px] font-semibold text-[var(--ink-muted)]">
            {tr('คงเหลือ', 'Balance')}
          </span>
          <span
            className={`mt-0.5 block tabular-nums text-[15px] font-extrabold ${
              balance < 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'
            }`}
          >
            {money.format(balance)}
          </span>
        </div>
      </div>

      {budget !== null && (
        <div className="mt-2.5 rounded-apple-widget bg-[var(--surface-subtle)] px-3 py-2">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[var(--ink-muted)]">
              {tr('งบเดือนนี้', 'Monthly budget')}
            </span>
            <span
              className={`tabular-nums font-bold ${overBudget ? 'text-[var(--danger-ink)]' : 'text-[var(--ink)]'}`}
            >
              {money.format(monthExpense)} / {money.format(budget)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-chip)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overBudget ? 'bg-[var(--danger)]' : budgetUsed > 80 ? 'bg-[var(--warning)]' : 'bg-[var(--success)]'
              }`}
              style={{ width: `${Math.max(2, budgetUsed)}%` }}
            />
          </div>
          {overBudget && (
            <p className="mt-1 text-[11px] font-semibold text-[var(--danger-ink)]">
              {tr('เกินงบไป {amount} แล้ว', 'Over budget by {amount}', {
                amount: money.format(monthExpense - budget),
              })}
            </p>
          )}
        </div>
      )}
    </>
  );
}
