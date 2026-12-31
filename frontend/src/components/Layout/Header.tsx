'use client';

import { memo, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Clock, Menu, Search } from 'lucide-react';
import { AuthUser } from '@/types';
import NotificationBell from './NotificationBell';
import { openCommandPalette } from './CommandPalette';
import { PwaHeaderButton } from '@/components/PWA/PwaInstallPrompt';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { usePreferences } from '@/hooks/usePreferences';
import { formatClock } from '@/utils/dateFormat';
import {
  getPageTitleServerSnapshot,
  getPageTitleSnapshot,
  subscribePageTitle,
} from '@/lib/pageTitleStore';

interface HeaderProps {
  user?: AuthUser | null;
  onMenuClick: () => void;
  sidebarOpen?: boolean;
  sidebarCollapsed?: boolean;
}

function Header({ user, onMenuClick, sidebarOpen = false, sidebarCollapsed = false }: HeaderProps) {
  const pathname = usePathname();
  const { t, tr } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl K');
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const isSidebarExpanded = isDesktop ? !sidebarCollapsed : sidebarOpen;

  useEffect(() => {
    const isApple = /Mac|iPhone|iPad|iPod/i.test(
      `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`,
    );
    if (isApple) setShortcutLabel('⌘ K');
  }, []);

  useEffect(() => {
    // Hysteresis prevents rapid expand/collapse oscillation near the threshold.
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled((prev) => {
        if (!prev && y > 28) return true;
        if (prev && y < 8) return false;
        return prev;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const pageTitle = useSyncExternalStore(
    subscribePageTitle,
    getPageTitleSnapshot,
    getPageTitleServerSnapshot,
  );

  const headerMeta = useMemo<{ title: string; crumbs: Array<{ label: string; href?: string }> }>(() => {
    const home = { label: t('breadcrumb.home'), href: '/dashboard' };

    if (pathname.startsWith('/camera')) {
      return { title: t('page.camera'), crumbs: [home, { label: t('page.camera') }] };
    }

    if (pathname.startsWith('/admin')) {
      return { title: t('page.admin'), crumbs: [home, { label: t('page.admin') }] };
    }

    if (pathname.startsWith('/audit')) {
      return { title: t('page.audit'), crumbs: [home, { label: t('page.audit') }] };
    }

    if (pathname.startsWith('/profile')) {
      return { title: t('page.profile'), crumbs: [home, { label: t('page.profile') }] };
    }

    if (pathname.startsWith('/notifications')) {
      const label = tr('การแจ้งเตือน', 'Notifications');
      return { title: label, crumbs: [home, { label }] };
    }

    // default: dashboard
    return {
      title: t('page.dashboard.title'),
      crumbs: [{ label: t('breadcrumb.home') }, { label: t('page.dashboard.title') }],
    };
  }, [pathname, t, tr]);

  const currentTitle = headerMeta.title || pageTitle.title || 'Workspace';
  // True iOS Large Title collapse: when the current page registers its own <h1>
  // via usePageHeading/PageHeader, keep the compact bar title subtle until the
  // large title scrolls underneath the bar (or the user scrolls past top). On
  // iPad (below xl) the compact title stays hidden at the top like iOS, so the
  // large title is the only title until the page scrolls.
  const showCompactTitle = pageTitle.title === null || pageTitle.collapsed || scrolled;

  return (
    <header
      className={`fixed right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.625rem,env(safe-area-inset-top))] z-20 rounded-full liquid-glass-floating liquid-glass-refract transition-[box-shadow,background-color,left] duration-300 ease-[var(--ease-ios-standard)] lg:right-6 ${
        sidebarCollapsed ? 'lg:left-6' : 'lg:left-[calc(17rem+1.5rem)]'
      } ${scrolled ? 'header-scrolled' : ''}`}
    >
      <div
        className={`flex items-center justify-between px-4 transition-[padding] duration-200 lg:px-5 ${
          scrolled ? 'py-2' : 'py-2.5'
        }`}
      >
        {/* Left Side: Sidebar Toggle & Page Title/Breadcrumb */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <button
            onClick={onMenuClick}
            className="liquid-glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink)] transition-all duration-150 hover:text-[var(--accent-text)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label={t(isSidebarExpanded ? 'nav.menuToggle.close' : 'nav.menuToggle.open')}
            aria-pressed={isSidebarExpanded}
          >
            <Menu size={18} aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <p
              aria-hidden="true"
              className={`truncate text-[15px] sm:text-[16px] font-bold tracking-tight text-[var(--ink)] leading-tight transition-[opacity,transform,max-height] duration-200 overflow-hidden ${
                showCompactTitle
                  ? 'max-h-7 translate-y-0 opacity-100'
                  : 'max-h-0 translate-y-0.5 opacity-0 xl:max-h-7 xl:translate-y-0 xl:opacity-100'
              }`}
            >
              {currentTitle}
            </p>
            <div
              className={`hidden overflow-hidden transition-[max-height,opacity,margin] duration-200 sm:block ${
                scrolled
                  ? 'mt-0 max-h-0 opacity-0'
                  : 'mt-0.5 max-h-6 opacity-100'
              }`}
            >
              <nav
                aria-label="breadcrumb"
                className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-[12px] font-medium text-[var(--ink-tertiary)]"
              >
                {headerMeta.crumbs.map((c, idx) => {
                  const isLast = idx === headerMeta.crumbs.length - 1;
                  return (
                    <span key={`${c.label}-${idx}`} className="flex items-center gap-1.5">
                      {c.href ? (
                        <Link href={c.href} className="transition-colors hover:text-[var(--ink)]">
                          {c.label}
                        </Link>
                      ) : (
                        <span className={isLast ? 'text-[var(--ink-secondary)]' : ''}>{c.label}</span>
                      )}
                      {!isLast && (
                        <span aria-hidden="true" className="text-[var(--ink-faint)]">
                          /
                        </span>
                      )}
                    </span>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        {/* Right Side: Clock, Notification Bell & User Profile Pill */}
        <div className="flex items-center gap-2 sm:gap-3">
          <PwaHeaderButton />
          <div className="hidden min-h-[36px] items-center gap-2 rounded-full liquid-glass-pill px-3.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] md:flex">
            <ClockTime />
          </div>

          {/* The palette is keyboard-first, but a feature nobody can see is a
              feature nobody uses; this is its visible entry point. */}
          <button
            type="button"
            onClick={openCommandPalette}
            title={t('nav.search.title')}
            className="liquid-glass-pill flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[var(--ink-secondary)] transition-all hover:text-[var(--ink)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] xl:pr-2"
          >
            <Search size={16} aria-hidden="true" />
            <span className="sr-only xl:hidden">{t('nav.search.aria')}</span>
            <span className="hidden text-[12px] font-semibold xl:inline">
              {t('nav.search.label')}
            </span>
            {/* Show ⌘ K on Apple devices and Ctrl K elsewhere after hydration. */}
            <kbd
              aria-hidden="true"
              className="hidden rounded-apple-xs border border-[var(--hairline)] bg-[var(--surface)] px-1.5 py-0.5 font-sans text-[11px] font-bold text-[var(--ink-tertiary)] xl:inline"
            >
              {shortcutLabel}
            </kbd>
          </button>

          <NotificationBell />
        </div>
      </div>
    </header>
  );
}

export default memo(Header);

/** Isolated clock component – only this subtree re-renders every second */
const ClockTime = memo(function ClockTime() {
  const preferences = usePreferences();
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 1_000);
    return () => clearInterval(id);
  }, []);
  const formatted = formatClock(time, preferences);
  return (
    <>
      <Clock size={14} className="text-[var(--accent-text)]" aria-hidden="true" />
      <span suppressHydrationWarning>{formatted}</span>
    </>
  );
});
