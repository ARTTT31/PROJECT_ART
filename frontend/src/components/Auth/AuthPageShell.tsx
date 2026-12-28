'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Clock } from 'lucide-react';
import { useBranding } from '@/context/BrandingContext';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useGlassSpotlight } from '@/hooks/useGlassSpotlight';
import AuthThemeToggle from '@/components/Auth/AuthThemeToggle';
import { brandingVersion } from '@/lib/branding/serverBranding';

const DATE_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
};

const TIME_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
};

const dateFormatters = {
  th: new Intl.DateTimeFormat('th-TH', DATE_FORMAT_OPTIONS),
  en: new Intl.DateTimeFormat('en-GB', DATE_FORMAT_OPTIONS),
} as const;
const timeFormatters = {
  th: new Intl.DateTimeFormat('th-TH', TIME_FORMAT_OPTIONS),
  en: new Intl.DateTimeFormat('en-GB', TIME_FORMAT_OPTIONS),
} as const;

/**
 * Shared chrome for the account-email screens (forgot / reset / verify).
 *
 * Mirrors the login page's brand block inside the same `login-*` styles, so the
 * four pages look like one flow. The CSS is imported by each page (global CSS
 * is only imported from `app/`).
 */
export default function AuthPageShell({
  tagline,
  children,
}: {
  tagline: string;
  children: React.ReactNode;
}) {
  // These screens show the workspace's own name *and* logo. The logo used to be
  // the bundled mark, so renaming changed the title while the picture stayed the
  // old one — most visible on a phone, where the sign-in block is the first
  // screen. A data URL (this account's logo) is used as stored; the workspace
  // logo is requested at the largest icon size so the 72px mark stays sharp on
  // a high-density screen.
  const { companyName, brandLogoUrl } = useBranding();
  const { locale, tr } = useI18n();
  const { onPointerMove } = useGlassSpotlight<HTMLElement>();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const logoSrc = brandLogoUrl
    ? brandLogoUrl.startsWith('data:')
      ? brandLogoUrl
      : `/branding-icon?size=512&v=${brandingVersion(brandLogoUrl)}`
    : '/workspace-mark.svg';

  return (
    <main className="login-page">
      <AuthThemeToggle />
      <section aria-label={tagline} onPointerMove={onPointerMove} className="login-shell">
        <div className="login-panel">
          <header className="login-brand">
            <Image
              src={logoSrc}
              alt=""
              width={512}
              height={512}
              priority
              unoptimized
              draggable={false}
              className="login-mark"
            />
            <h1 className="login-title">{companyName}</h1>
            <p className="login-tagline">{tagline}</p>
            <p className="login-clock">
              <Clock size={15} aria-hidden="true" className="login-clock-icon" />
              <time
                suppressHydrationWarning
                className="login-clock-time"
                dateTime={now.toISOString()}
              >
                {tr('{time} น.', '{time}', { time: timeFormatters[locale].format(now) })}
              </time>
              <span aria-hidden="true" className="login-clock-sep">
                •
              </span>
              <span className="login-clock-date">{dateFormatters[locale].format(now)}</span>
            </p>
          </header>
          {children}
        </div>
      </section>
    </main>
  );
}
