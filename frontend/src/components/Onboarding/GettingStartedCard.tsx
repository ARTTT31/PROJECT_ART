'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, Lightbulb, Search, Sparkles, X } from 'lucide-react';
import type { AuthUser } from '@/types';
import { openCommandPalette, PALETTE_OPENED_EVENT } from '@/components/Layout/CommandPalette';
import { useI18n } from '@/lib/i18n/I18nProvider';

const DISMISS_KEY = 'art_onboarding_dismissed';
const PALETTE_KEY = 'art_onboarding_palette';

function quickLinkCount(raw: string | null | undefined): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/**
 * A short first-run checklist for an account that has not set anything up yet.
 *
 * Steps are derived from real state (quick links, notification permission,
 * whether the palette was opened), not made-up checkboxes, so finishing a step
 * in the app ticks it here. Dismissal is per browser and reversible only by
 * clearing site data — the card never nags a returning user.
 */
export default function GettingStartedCard({
  user,
  profileLoaded = true,
}: {
  user: AuthUser | null;
  profileLoaded?: boolean;
}) {
  const { tr } = useI18n();
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [paletteTried, setPaletteTried] = useState(false);
  const [notificationsGranted, setNotificationsGranted] = useState(false);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);

  useEffect(() => {
    setDismissed(localStorage.getItem(DISMISS_KEY) === '1');
    setPaletteTried(localStorage.getItem(PALETTE_KEY) === '1');
    setNotificationsGranted(
      typeof Notification !== 'undefined' && Notification.permission === 'granted',
    );
    setIsCoarsePointer(
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
    );
    setReady(true);

    const onPaletteOpened = () => {
      try {
        localStorage.setItem(PALETTE_KEY, '1');
      } catch {
        // Ignore storage errors in private mode.
      }
      setPaletteTried(true);
    };
    window.addEventListener(PALETTE_OPENED_EVENT, onPaletteOpened);
    return () => window.removeEventListener(PALETTE_OPENED_EVENT, onPaletteOpened);
  }, []);

  if (!ready || dismissed || !profileLoaded) return null;

  const linksDone = user ? quickLinkCount(user.quick_links) > 0 : false;
  const steps = [
    {
      id: 'links',
      done: linksDone,
      icon: <Sparkles size={16} aria-hidden="true" />,
      title: tr('เพิ่มทางลัดที่ใช้บ่อย', 'Add frequent quick links'),
      description: tr('เว็บที่คุณเปิดทุกวันจะอยู่บนแถบด้านข้าง', 'Your daily sites appear right on the sidebar'),
      action: (
        <Link
          href="/profile"
          className="text-[12px] font-bold text-[var(--accent-text)] hover:underline"
        >
          {tr('ไปที่โปรไฟล์', 'Go to profile')}
        </Link>
      ),
    },
    {
      id: 'notifications',
      done: notificationsGranted,
      icon: <Bell size={16} aria-hidden="true" />,
      title: tr('เปิดการแจ้งเตือน', 'Enable notifications'),
      description: tr('รับแจ้งเตือนวันหยุด ราคาน้ำมัน และอากาศ', 'Get holiday, oil price, and weather alerts'),
      action: (
        <Link
          href="/notifications"
          className="text-[12px] font-bold text-[var(--accent-text)] hover:underline"
        >
          {tr('ตั้งค่า', 'Settings')}
        </Link>
      ),
    },
    {
      id: 'palette',
      done: paletteTried,
      icon: <Search size={16} aria-hidden="true" />,
      title: isCoarsePointer
        ? tr('ลองใช้ค้นหาด่วน', 'Try quick search')
        : tr('ลองใช้ค้นหาด่วน (⌘K / Ctrl K)', 'Try quick search (⌘K / Ctrl K)'),
      description: tr('กระโดดไปหน้า โน้ต หรือรายการติดตามได้ทันที', 'Jump to any page, note, or watchlist item'),
      action: (
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(PALETTE_KEY, '1');
            setPaletteTried(true);
            openCommandPalette();
          }}
          className="text-[12px] font-bold text-[var(--accent-text)] hover:underline"
        >
          {tr('เปิดค้นหา', 'Open search')}
        </button>
      ),
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;

  if (doneCount === steps.length) return null;

  return (
    <section
      aria-labelledby="getting-started-heading"
      className="mb-6 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-ring)]">
            <Lightbulb size={18} aria-hidden="true" />
          </div>
          <div>
            <h2
              id="getting-started-heading"
              className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('เริ่มต้นใช้งานใน 3 ขั้น', 'Get started in 3 steps')}
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
              {tr('ทำเสร็จแล้ว {done}/{total} ขั้น', 'Completed {done}/{total} steps', { done: doneCount, total: steps.length })}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, '1');
            setDismissed(true);
          }}
          aria-label={tr('ไม่ต้องแสดงคำแนะนำการเริ่มต้นอีก', 'Dismiss getting started guide')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-all hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] active:scale-[0.95]"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <ul className="mt-4 grid gap-2 md:grid-cols-3">
        {steps.map((step) => (
          <li
            key={step.id}
            className={`flex items-start gap-2.5 rounded-apple-widget border p-3 ${
              step.done
                ? 'border-[var(--hairline-soft)] bg-[var(--surface-subtle)]'
                : 'border-[var(--hairline)] bg-[var(--surface)]'
            }`}
          >
            <span
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                step.done
                  ? 'bg-[var(--success-soft)] text-[var(--success-ink)]'
                  : 'bg-[var(--surface-grouped)] text-[var(--ink-secondary)]'
              }`}
            >
              {step.done ? <Check size={14} aria-hidden="true" /> : step.icon}
            </span>
            <div className="min-w-0">
              <p
                className={`text-[13px] font-semibold ${
                  step.done ? 'text-[var(--ink-secondary)] line-through' : 'text-[var(--ink)]'
                }`}
              >
                {step.title}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                {step.description}
              </p>
              {!step.done && <div className="mt-1.5">{step.action}</div>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
