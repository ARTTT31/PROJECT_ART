'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Home, LogIn, SearchX, ArrowLeft } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';

export default function NotFound() {
  const { tr } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <main className="min-h-[100dvh] text-[var(--ink)]" style={{ background: 'var(--art-page-bg)' }}>
      <a href="#main-content" className="skip-link">
        {tr('ข้ามไปยังเนื้อหาหลัก', 'Skip to main content')}
      </a>

      <div id="main-content" className="flex min-h-[100dvh] items-center justify-center px-4 py-10">
        <section
          className={`liquid-glass-floating liquid-glass-refract w-full max-w-lg overflow-hidden rounded-[28px] p-7 text-center transition-all duration-300 ease-[cubic-bezier(0.32,1.18,0.48,1)] sm:p-9 ${
            mounted ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-4 scale-[0.98]'
          }`}
          role="alert"
          aria-live="polite"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <SearchX size={30} aria-hidden="true" />
          </div>

          <p
            className="mt-5 text-[clamp(3.25rem,8vw,4.5rem)] font-bold leading-none tracking-[-0.04em] text-[var(--ink)] ios-tabular"
            aria-label="404"
          >
            404
          </p>
          <h1 className="mt-3 text-apple-title2 font-semibold text-[var(--ink)]">
            {tr('ไม่พบหน้าที่คุณต้องการ', 'We could not find that page')}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-[var(--ink-muted)]">
            {tr(
              'ลิงก์นี้อาจถูกย้าย หรือลบออกแล้ว กลับไปยังแดชบอร์ดหรือเข้าสู่ระบบอีกครั้งเพื่อใช้งานต่อ',
              'This link may have moved or been deleted. Go back to your dashboard or sign in again.',
            )}
          </p>

          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              href="/dashboard"
              className="art-primary-button inline-flex items-center justify-center gap-2 text-[14px]"
            >
              <Home size={16} aria-hidden="true" />
              {tr('กลับหน้า Dashboard', 'Back to dashboard')}
            </Link>
            <Link
              href="/login"
              className="art-soft-button inline-flex items-center justify-center gap-2 text-[14px]"
            >
              <LogIn size={16} aria-hidden="true" />
              {tr('ไปหน้า Login', 'Go to login')}
            </Link>
          </div>

          <button
            type="button"
            onClick={() => typeof window !== 'undefined' && window.history.back()}
            className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {tr('กลับหน้าที่แล้ว', 'Go back')}
          </button>
        </section>
      </div>
    </main>
  );
}
