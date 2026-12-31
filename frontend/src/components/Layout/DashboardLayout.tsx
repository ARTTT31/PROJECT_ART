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
import { directionFrom, rememberPath, routeDepth } from '@/utils/navDirection';
import { hapticTap } from '@/utils/haptics';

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
    if (user?.role === 'admin') {
      router.prefetch('/admin');
      router.prefetch('/audit');
    }
  }, [router, user?.role]);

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

  // iOS push/pop direction comes from route depth (dashboard is the root).
  const navDirection = directionFrom(pathname);
  useEffect(() => {
    rememberPath(pathname);
  }, [pathname]);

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

  // Left-edge swipe right opens the mobile Sidebar drawer (native iOS gesture)
  useEffect(() => {
    let startX: number | null = null;
    let startY: number | null = null;

    const onTouchStart = (event: TouchEvent) => {
      if (window.innerWidth >= 1024 || sidebarOpen) return;
      const touch = event.touches[0];
      if (!touch || touch.clientX > 24) {
        startX = null;
        startY = null;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (startX === null || startY === null) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = Math.abs(touch.clientY - startY);
      startX = null;
      startY = null;
      if (dx > 60 && dy < 40) {
        if (routeDepth(pathname) > 1) {
          hapticTap();
          router.back();
        } else {
          setSidebarOpen(true);
        }
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [sidebarOpen, pathname, router]);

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
        <div className="art-app-shell relative overflow-x-clip bg-[var(--art-page-bg)] min-h-[100dvh] text-[var(--ink)]">
          {/* Mobile Sidebar Backdrop Overlay — z-[35] sits above MobileTabBar (z-30) and below Sidebar (z-40) */}
          {sidebarOpen && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={tr('ปิดเมนู', 'Close menu')}
              className="fixed inset-0 z-[35] rounded-none border-none bg-[var(--scrim)] backdrop-blur-xs transition-opacity duration-300 active:scale-100 lg:hidden"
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

          {/* Main Content wrapper. No z-index here: a stacking context would trap
              the fixed Header (z-20) and MobileTabBar (z-30) below the
              scroll-edge strips (z-15), washing out their text. */}
          <div
            className={`relative min-h-[100dvh] flex flex-col transition-[padding] duration-300 ease-out ${
              sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-[17rem]'
            }`}
          >
            {/* Header (fixed out of flow so height changes never trigger scroll bounce) */}
            <Header
              user={user}
              onMenuClick={handleMenuClick}
              sidebarOpen={sidebarOpen}
              sidebarCollapsed={sidebarCollapsed}
            />

            {/* Spacer clearing the floating Header (10px top offset + 56-57px bar). */}
            <div aria-hidden="true" className="h-[calc(4.25rem+env(safe-area-inset-top))] shrink-0 sm:h-[calc(4.5rem+env(safe-area-inset-top))]" />

            {/* Page Content */}
            {/* Page Content: wrapped in .art-shell-stage so open modals apply subtle iOS depth push-back */}
            <main className="art-shell-stage min-h-[calc(100dvh-52px)] w-full flex-1 px-4 pt-2 pb-28 sm:px-6 sm:pt-2 sm:pb-28 lg:px-8 xl:px-10 lg:pb-20">
              <div key={pathname} data-nav={navDirection} className="page-enter h-full">
                {children}
              </div>
            </main>
          </div>

          {/* Scroll-edge soft focus: content softens as it passes under the
              floating header and tab bar (iOS 26 scroll edge effect). */}
          <div
            aria-hidden="true"
            className="liquid-scroll-edge-top pointer-events-none fixed inset-x-0 top-0 z-[15] h-[calc(4.25rem+env(safe-area-inset-top))]"
          />
          <div
            aria-hidden="true"
            className="liquid-scroll-edge-bottom pointer-events-none fixed inset-x-0 bottom-0 z-[15] h-[calc(5.5rem+env(safe-area-inset-bottom))] lg:hidden"
          />

          <MobileTabBar />
          <CommandPalette />
          <PwaInstallPrompt />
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
