'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { useBranding } from '@/context/BrandingContext';
import { brandingVersion } from '@/lib/branding/serverBranding';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/Dialog';

/**
 * The iOS guide is shown from the floating banner and from the header button.
 * Both used to carry their own copy of this dialog; one component keeps the
 * copy in a single place.
 */
function IosInstallGuide({
  open,
  onOpenChange,
  isIPad = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isIPad?: boolean;
}) {
  const { tr } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Smartphone size={24} aria-hidden="true" />
          </div>
          <DialogTitle className="text-center text-[16px] font-bold text-[var(--ink)]">
            {tr('วิธีติดตั้งบน iPhone / iPad', 'Install on iPhone / iPad')}
          </DialogTitle>
          <DialogDescription className="text-center text-[12px] text-[var(--ink-muted)]">
            {tr('ติดตั้งแอปลงบนหน้าจอโฮมของคุณใน 3 ขั้นตอนง่าย ๆ', 'Add the app to your Home Screen in 3 simple steps')}
          </DialogDescription>
        </DialogHeader>

        <div className="my-2 space-y-3 rounded-apple-widget bg-[var(--surface-subtle)] p-3.5 border border-[var(--hairline)]">
          {/* Step 1 */}
          <div className="flex items-start gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-text)]">
              1
            </span>
            <p className="text-[12px] text-[var(--ink-secondary)] leading-relaxed">
              {tr('แตะปุ่มแชร์', 'Tap the Share button')}{' '}
              <span className="inline-flex items-center gap-1 rounded-apple-sm bg-[var(--surface)] px-1.5 py-0.5 font-semibold text-[var(--ink)] ring-1 ring-[var(--hairline)]">
                <Share size={12} className="text-[var(--info-ink)]" aria-hidden="true" />{' '}
                {tr('แชร์ (Share)', 'Share')}
              </span>{' '}
              {isIPad
                ? tr('ที่แถบด้านบนขวาของ Safari', 'in Safari’s top-right toolbar')
                : tr('ที่แถบเมนูด้านล่างของ Safari', 'in Safari’s bottom toolbar')}
            </p>
          </div>

          {/* Step 2 */}
          <div className="flex items-start gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-text)]">
              2
            </span>
            <p className="text-[12px] text-[var(--ink-secondary)] leading-relaxed">
              {tr('เลื่อนลงมาแล้วเลือก', 'Scroll down and choose')}{' '}
              <span className="inline-flex items-center gap-1 rounded-apple-sm bg-[var(--surface)] px-1.5 py-0.5 font-semibold text-[var(--ink)] ring-1 ring-[var(--hairline)]">
                <PlusSquare size={12} className="text-[var(--info-ink)]" aria-hidden="true" />{' '}
                {tr('เพิ่มไปยังหน้าจอโฮม', 'Add to Home Screen')}
              </span>
            </p>
          </div>

          {/* Step 3 */}
          <div className="flex items-start gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-text)]">
              3
            </span>
            <p className="text-[12px] text-[var(--ink-secondary)] leading-relaxed">
              {tr('แตะคำว่า', 'Tap')}{' '}
              <span className="font-bold text-[var(--ink)]">
                &ldquo;{tr('เพิ่ม', 'Add')}&rdquo;
              </span>{' '}
              {tr('ที่มุมขวาบนของหน้าจอ', 'in the top-right corner')}
            </p>
          </div>
        </div>

        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-full rounded-full bg-[var(--accent-soft)] py-2.5 text-[13px] font-bold text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-[0.98]"
          >
            {tr('เข้าใจแล้ว', 'Got it')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PwaInstallPrompt() {
  const { tr } = useI18n();
  const { isInstallable, isIPad, promptInstall, dismiss } = usePwaInstall();
  const { brandLogoUrl } = useBranding();
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [offlineBannerActive, setOfflineBannerActive] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setOfflineBannerActive(document.documentElement.dataset.offlineBanner === 'true');
    const onOfflineBanner = (event: Event) => {
      setOfflineBannerActive(Boolean((event as CustomEvent<boolean>).detail));
    };
    window.addEventListener('workspace:offline-banner', onOfflineBanner);
    return () => window.removeEventListener('workspace:offline-banner', onOfflineBanner);
  }, []);

  if (!isInstallable || offlineBannerActive) return null;

  // The banner is the first logo a phone shows, and the old URL had no version
  // tag, so it kept the logo from before the upload until the cache expired.
  // Ask for the largest icon the route serves; the box scales it down.
  const logoSrc = brandLogoUrl
    ? brandLogoUrl.startsWith('data:')
      ? brandLogoUrl
      : `/branding-icon?size=512&v=${brandingVersion(brandLogoUrl)}`
    : '/workspace-mark.svg';

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'manual_ios') {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      {/* ── Mobile-only Floating Install Banner (desktop already has PwaHeaderButton) ── */}
      <aside
        aria-label={tr('แนะนำการติดตั้งแอป', 'Install app suggestion')}
        // Hide on lg+ where Header already shows the Install button so desktop
        // cards are never covered. On mobile/tablet portrait, sit with clear
        // breathing room above MobileTabBar.
        className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-20 mx-auto max-w-md transform transition-all duration-300 animate-in fade-in slide-in-from-bottom-5 lg:hidden"
      >
        <div className="flex items-center justify-between gap-3 rounded-[22px] liquid-glass-floating p-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-apple-md bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline)]">
              <Image
                src={logoSrc}
                alt=""
                width={512}
                height={512}
                className="h-full w-full object-cover"
                unoptimized
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-[var(--ink)] leading-tight">
                {tr('ติดตั้งแอปนี้', 'Install this app')}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                {tr('เพิ่มลงหน้าจอหลักเพื่อเปิดใช้งานแบบเต็มจอ', 'Add to your Home Screen for full-screen access')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Tinted rather than solid: the banner floats over the dashboard,
                and a solid accent button there competed with the page. */}
            <button
              type="button"
              onClick={handleInstallClick}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--accent-text)] transition-all duration-150 hover:bg-[var(--accent-soft-hover)] active:scale-[0.95]"
            >
              <Download size={14} aria-hidden="true" />
              <span>{tr('ติดตั้ง', 'Install')}</span>
            </button>
            <button
              type="button"
              onClick={dismiss}
              aria-label={tr('ปิดคำแนะนำการติดตั้ง', 'Dismiss install suggestion')}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] active:scale-[0.95]"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      </aside>

      <IosInstallGuide open={showIosGuide} onOpenChange={setShowIosGuide} isIPad={isIPad} />
    </>
  );
}

/**
 * Compact pill button for the Top Header bar (Header.tsx)
 */
export function PwaHeaderButton() {
  const { tr } = useI18n();
  const { isInstallable, isIPad, promptInstall } = usePwaInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (!isInstallable) return null;

  const handleClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'manual_ios') {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={tr('ติดตั้งแอปลงในเครื่อง', 'Install app to this device')}
        aria-label={tr('ติดตั้งแอป', 'Install app')}
        className="liquid-glass-pill hidden min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--ink)] transition-all duration-150 hover:text-[var(--accent-text)] active:scale-[0.95] lg:inline-flex"
      >
        <Download size={14} className="text-[var(--accent-text)]" aria-hidden="true" />
        <span className="hidden xs:inline">{tr('ติดตั้งแอป', 'Install app')}</span>
      </button>

      <IosInstallGuide open={showIosGuide} onOpenChange={setShowIosGuide} isIPad={isIPad} />
    </>
  );
}

export default PwaInstallPrompt;
