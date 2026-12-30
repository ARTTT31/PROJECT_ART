'use client';

import Link from 'next/link';
import { ArrowLeft, Home, LogIn, SearchX } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';

export default function NotFound() {
  const { tr } = useI18n();

  return (
    <main
      className="flex min-h-[100dvh] items-center justify-center px-5 py-12 text-[var(--ink)]"
      style={{ background: 'var(--art-page-bg)' }}
    >
      <a href="#main-content" className="skip-link">
        {tr('ข้ามไปยังเนื้อหาหลัก', 'Skip to main content')}
      </a>

      <section
        id="main-content"
        className="w-full max-w-[420px] rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] px-7 py-9 text-center"
        role="alert"
        aria-live="polite"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent)]">
          <SearchX size={24} aria-hidden="true" />
        </div>

        <p
          className="ios-tabular mt-5 text-[clamp(3.25rem,8vw,4.25rem)] font-bold leading-none tracking-[-0.04em] text-[var(--ink)]"
          aria-label="404"
        >
          404
        </p>

        <h1 className="mt-3 text-[19px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
          {tr('ไม่พบหน้านี้', 'Page not found')}
        </h1>
        <p className="mx-auto mt-1.5 max-w-[280px] text-[14px] leading-relaxed text-[var(--ink-muted)]">
          {tr('ลิงก์นี้อาจถูกย้ายหรือไม่มีอยู่แล้ว', 'This link may have moved or no longer exists.')}
        </p>

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href="/dashboard"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 text-[14px] font-semibold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          >
            <Home size={16} aria-hidden="true" />
            {tr('กลับหน้าหลัก', 'Back to home')}
          </Link>
          <button
            type="button"
            onClick={() => typeof window !== 'undefined' && window.history.back()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] px-5 text-[14px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {tr('ย้อนกลับ', 'Go back')}
          </button>
        </div>

        <Link
          href="/login"
          className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
        >
          <LogIn size={14} aria-hidden="true" />
          {tr('เข้าสู่ระบบ', 'Sign in')}
        </Link>
      </section>
    </main>
  );
}
