'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';

/** Shape of `GET /api/v1/system/bandwidth` (admin only). */
export interface BandwidthUsage {
  configured: boolean;
  provider: string;
  used_gb: number;
  limit_gb: number;
  remaining_gb: number;
  percent: number;
  period_start: string | null;
  updated_at: string | null;
  error: string | null;
}

// A provider is a label, not a behaviour: anything the backend learns to read
// shows up here unchanged.
const PROVIDER_LABELS: Record<string, string> = { render: 'Render', vercel: 'Vercel' };

function formatGb(value: number): string {
  if (value >= 1024) return `${(value / 1024).toFixed(2)} TB`;
  return `${value.toFixed(value < 10 ? 2 : 1)} GB`;
}

/**
 * Outbound bandwidth of the host that serves the camera streams.
 *
 * Admin-only and optional: the component fetches nothing it cannot show, and
 * renders nothing at all when the workspace has no provider configured (or the
 * account is not allowed to read the figure). That keeps a self-hosted or
 * other-provider workspace free of a card that would always read zero.
 */
export default function BandwidthCard() {
  const { tr, locale } = useI18n();
  const [usage, setUsage] = useState<BandwidthUsage | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/v1/system/bandwidth');
      if (!res.ok) {
        setUsage(null);
        return;
      }
      const body = await res.json().catch(() => null);
      setUsage((body?.data as BandwidthUsage) ?? null);
    } catch {
      setUsage(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!usage?.configured || isLoading) return null;

  const percent = Math.min(Math.max(usage.percent || 0, 0), 100);
  const tone =
    percent >= 95 ? 'var(--danger)' : percent >= 80 ? 'var(--warning)' : 'var(--accent)';
  const provider = PROVIDER_LABELS[usage.provider] || usage.provider;
  const since = usage.period_start
    ? new Date(usage.period_start).toLocaleDateString(locale === 'th' ? 'th-TH' : 'en-GB', {
        day: 'numeric',
        month: 'short',
      })
    : '';

  return (
    <section
      aria-label={tr('การใช้แบนด์วิดท์', 'Bandwidth usage')}
      className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3.5 sm:px-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2.5 text-[15px] sm:text-[16px] font-semibold tracking-tight text-[var(--ink)]">
          <span className="flex h-7 w-7 items-center justify-center rounded-apple-md bg-[var(--surface-grouped)] text-[var(--ink-secondary)]">
            <Gauge size={16} aria-hidden="true" />
          </span>
          {tr('แบนด์วิดท์ผู้ให้บริการ', 'Provider bandwidth')}
          {provider && (
            <span className="rounded-full bg-[var(--surface-grouped)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
              {provider}
            </span>
          )}
        </h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading}
          aria-label={tr('รีเฟรชตัวเลขการใช้แบนด์วิดท์', 'Refresh the bandwidth figure')}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50"
        >
          <RefreshCw size={12} aria-hidden="true" />
          {tr('รีเฟรช', 'Refresh')}
        </button>
      </div>

      {usage.error ? (
        <p role="alert" className="mt-2 text-[12px] leading-relaxed text-[var(--danger-ink)]">
          {usage.error}
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
            <p className="text-[12px] text-[var(--ink-muted)]">
              {tr('ใช้ไป', 'Used')}
              <span className="ml-1.5 text-[17px] font-bold tabular-nums text-[var(--ink)]">
                {formatGb(usage.used_gb)}
              </span>
            </p>
            <p className="text-[12px] text-[var(--ink-muted)]">
              {tr('จากโควตา', 'of the included')}
              <span className="ml-1.5 text-[13px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                {formatGb(usage.limit_gb)}
              </span>
            </p>
            <p className="text-[12px] text-[var(--ink-muted)]">
              {tr('เหลือ', 'Left')}
              <span
                className="ml-1.5 text-[17px] font-bold tabular-nums"
                style={{ color: tone }}
              >
                {formatGb(usage.remaining_gb)}
              </span>
            </p>
          </div>

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
            aria-label={tr('ใช้แบนด์วิดท์ไป {percent}% ของโควตาเดือนนี้', '{percent}% of this month’s bandwidth used', {
              percent: Math.round(percent),
            })}
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-grouped)]"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${percent}%`, backgroundColor: tone }}
            />
          </div>

          <p className="mt-2 text-[12px] leading-relaxed text-[var(--ink-tertiary)]">
            {tr(
              'ทราฟฟิกขาออกจากเซิร์ฟเวอร์ตั้งแต่ {date} · นับรวมทุกกล้องที่ดูอยู่ ไม่ใช่รายบุคคล',
              'Outbound traffic since {date} · shared by every camera being watched, not per person',
              { date: since },
            )}
          </p>
        </>
      )}
    </section>
  );
}
