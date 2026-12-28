import { type FinanceEntry, todayKey, toCsv } from '@/lib/finance/summary';

export const money = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });

export const FINANCE_OFFLINE_KEY = 'profile/finance';

export interface FinanceSnapshot {
  entries: FinanceEntry[];
  budget: number | null;
}

export interface FinancePendingWrite extends FinanceSnapshot {
  /** Deletions made offline, so the reconnect merge does not resurrect them. */
  deletedIds: string[];
}

/**
 * Ids another device deleted. The API keeps them as tombstones and returns them
 * with every read; anything in this list must not survive a merge, or a browser
 * holding an old copy would write the row straight back.
 */
export function deletedIdSet(raw: unknown): Set<string> {
  return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);
}

export function newFinanceId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `f-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function exportFinanceCsv(entries: FinanceEntry[]): void {
  if (entries.length === 0) return;
  const blob = new Blob([`\uFEFF${toCsv(entries)}`], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const stamp = todayKey();
  link.download = `finance-all-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
