'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Header from './Header';
import Sidebar from './Sidebar';
import CommandPalette from './CommandPalette';
import MobileTabBar from './MobileTabBar';
import { PwaInstallPrompt } from '@/components/PWA/PwaInstallPrompt';
import { showConfirm } from '@/utils/sweetalert';
import AuthGuard from '@/components/Auth/AuthGuard';
import AuthTransitionOverlay from '@/components/Auth/AuthTransitionOverlay';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

/** Display preference, not workspace data — same idea as the theme card. */
const SIDEBAR_COLLAPSED_KEY = 'art_sidebar_collapsed';

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const { tr } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const { user, logout } = useAuth();

  useEffect(() => {
    router.prefetch('/dashboard');
    router.prefetch('/camera');
    router.prefetch('/notifications');
    router.prefetch('/profile');
  }, [router]);

  // The collapsed rail is a display preference like the theme, so it survives
  // a reload. Read after mount to keep the server and client markup identical.
  useEffect(() => {
    if (window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1') setSidebarCollapsed(true);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Private mode: the choice just does not persist.
      }
      return next;
    });
  }, []);

  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);

  const handleMenuClick = useCallback(() => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      toggleSidebarCollapsed();
      return;
    }
    setSidebarOpen((open) => !open);
  }, [toggleSidebarCollapsed]);

  // The mobile drawer is a modal surface: Escape must close it, background
  // scrolling is locked on mobile, and focus starts inside the drawer.
  useEffect(() => {
    if (!sidebarOpen) return;
    const originalOverflow = document.body.style.overflow;
    if (window.innerWidth < 1024) {
      document.body.style.overflow = 'hidden';
    }
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('#app-sidebar nav a, #app-sidebar nav button')
        ?.focus();
    }, 60);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [sidebarOpen]);

  // Close mobile drawer when navigating or when resized to desktop
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setSidebarOpen((open) => (open ? false : open));
      }
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleLogout = async () => {
    const result = await showConfirm(
      tr('ต้องการออกจากระบบหรือไม่?', 'Sign out?'),
      tr('กดยืนยันเพื่อออกจากระบบ', 'Confirm to sign out of this session'),
      { danger: true },
    );
    if (!result.isConfirmed) return;

    // Hold the overlay on screen for a beat before the session is cleared, so
    // signing out reads as a deliberate transition rather than a jump cut.
    setIsLoggingOut(true);
    await new Promise((resolve) => window.setTimeout(resolve, 420));
    await logout();
    router.replace('/login');
  };

  return (
    <>
      <AuthGuard>
        <div className="art-app-shell relative overflow-x-hidden bg-[var(--surface-grouped)] min-h-[100dvh] text-[var(--ink)]">
          {/* Mobile Sidebar Backdrop Overlay — sits at z-30 to blur background behind the z-40 drawer */}
          {sidebarOpen && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={tr('ปิดเมนู', 'Close menu')}
              className="fixed inset-0 z-30 rounded-none border-none bg-[var(--scrim)] backdrop-blur-xs transition-opacity duration-300 active:scale-100 lg:hidden"
              style={{ borderRadius: 0 }}
              onClick={() => setSidebarOpen(false)}
            />
          )}

          {/* Sidebar Drawer — sits at fixed z-40 so it stays above the z-30 backdrop */}
          <Sidebar
            isOpen={sidebarOpen}
            isCollapsed={sidebarCollapsed}
            onClose={handleCloseSidebar}
            user={user}
            onLogout={handleLogout}
          />

          {/* Main Content wrapper */}
          <div
            className={`relative z-10 min-h-[100dvh] flex flex-col transition-[padding] duration-300 ease-out ${
              sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-[17rem]'
            }`}
          >
            {/* Progressive scroll-edge fades behind floating Header and MobileTabBar */}
            <div
              aria-hidden="true"
              className="liquid-scroll-edge-top pointer-events-none fixed inset-x-0 top-0 z-10 h-14 lg:h-16"
            />
            <div
              aria-hidden="true"
              className="liquid-scroll-edge-bottom pointer-events-none fixed inset-x-0 bottom-0 z-20 h-20 lg:hidden"
            />

            {/* Header */}
            <Header
              user={user}
              onMenuClick={handleMenuClick}
              sidebarCollapsed={sidebarCollapsed}
            />

            {/* Page Content */}
            {/* Page Content: Fluid responsive width that adapts cleanly across mobile, laptop, and desktop monitors */}
            <main className="min-h-[calc(100dvh-52px)] w-full flex-1 p-4 pb-28 sm:p-6 sm:pb-28 lg:px-8 xl:px-10 lg:pb-20">
              <div key={pathname} className="page-enter h-full">
                {children}
              </div>
            </main>
          </div>

          <MobileTabBar />
          <CommandPalette />
          <PwaInstallPrompt />

          {/* Shared hidden SVG refraction filter for Chromium Liquid Glass */}
          <svg
            width="0"
            height="0"
            className="pointer-events-none fixed opacity-0"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <filter id="liquid-glass-refract" x="-10%" y="-10%" width="120%" height="120%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.012 0.012"
                  numOctaves="2"
                  seed="7"
                  result="noise"
                />
                <feGaussianBlur in="noise" stdDeviation="1.5" result="softNoise" />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="softNoise"
                  scale="6"
                  xChannelSelector="R"
                  yChannelSelector="G"
                />
              </filter>
            </defs>
          </svg>
        </div>
      </AuthGuard>

      {/* Kept outside AuthGuard so it stays visible while the session clear
          unmounts the dashboard. */}
      {isLoggingOut && (
        <AuthTransitionOverlay
          title={tr('กำลังออกจากระบบ…', 'Signing out…')}
          subtitle={tr('แล้วพบกันใหม่เร็ว ๆ นี้', 'See you again soon')}
        />
      )}
    </>
  );
}
