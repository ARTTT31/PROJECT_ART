'use client';

import Image from 'next/image';
import { useBranding } from '@/context/BrandingContext';
import { brandingVersion } from '@/lib/branding/serverBranding';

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
  const logoSrc = brandLogoUrl
    ? brandLogoUrl.startsWith('data:')
      ? brandLogoUrl
      : `/branding-icon?size=512&v=${brandingVersion(brandLogoUrl)}`
    : '/workspace-mark.svg';

  return (
    <main className="login-page">
      <section aria-label={tagline} className="login-shell">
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
          </header>
          {children}
        </div>
      </section>
    </main>
  );
}
