'use client';

import { useEffect } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Next.js route-level error boundary.
 * Catches errors that bubble up from any page and shows a full-page fallback.
 * This file must be a Client Component.
 */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const { tr } = useI18n();
  useEffect(() => {
    console.error('[RouteError]', error);
  }, [error]);

  return (
    <main
      className="flex min-h-[100dvh] items-center justify-center px-5 py-12 text-[var(--ink)]"
      style={{ background: 'var(--art-page-bg)' }}
      role="alert"
      aria-live="assertive"
    >
      <section className="w-full max-w-[420px] rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] px-7 py-9 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-apple-md bg-[var(--danger-soft)] text-[var(--danger-ink)]">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>

        <h1 className="mt-5 text-[19px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
          {tr('เกิดข้อผิดพลาด', 'Something went wrong')}
        </h1>
        <p className="mx-auto mt-1.5 max-w-[280px] text-[14px] leading-relaxed text-[var(--ink-muted)]">
          {tr('โหลดหน้านี้ไม่ได้ กรุณาลองใหม่อีกครั้ง', 'Could not load this page. Please try again.')}
        </p>

        {process.env.NODE_ENV === 'development' && (
          <pre className="mt-4 max-h-36 overflow-auto rounded-apple-md bg-[var(--surface-grouped)] p-3 text-left text-[12px] text-[var(--danger-ink)]">
            {error.message}
            {error.digest && `\nDigest: ${error.digest}`}
          </pre>
        )}

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 text-[14px] font-semibold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          >
            <RotateCcw size={16} aria-hidden="true" />
            {tr('ลองใหม่', 'Try again')}
          </button>
          <Link
            href="/dashboard"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] px-5 text-[14px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          >
            <Home size={16} aria-hidden="true" />
            {tr('กลับหน้าหลัก', 'Back to home')}
          </Link>
        </div>
      </section>
    </main>
  );
}
