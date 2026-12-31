'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, Camera, Home, Search, User } from 'lucide-react';
import { openCommandPalette } from './CommandPalette';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { MessageKey } from '@/lib/i18n/messages';
import {
  getUnreadCountServerSnapshot,
  getUnreadCountSnapshot,
  subscribeUnreadCount,
} from '@/lib/notifications/store';
import { hapticTap } from '@/utils/haptics';

interface TabItem {
  href: string;
  labelKey: MessageKey;
  icon: typeof Home;
}

const TABS: readonly TabItem[] = [
  { href: '/dashboard', labelKey: 'tab.home', icon: Home },
  { href: '/camera', labelKey: 'tab.camera', icon: Camera },
  { href: '/notifications', labelKey: 'tab.alerts', icon: Bell },
  { href: '/profile', labelKey: 'tab.profile', icon: User },
];

/**
 * iOS 26 floating Liquid Glass tab bar for mobile viewports:
 * - Spring-animated sliding lens pill
 * - Drag-to-scrub lens physics across tabs with haptic ticks
 * - Smoothly minimizes on scroll down and expands on scroll up
 */
export default function MobileTabBar() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const unreadCount = useSyncExternalStore(
    subscribeUnreadCount,
    getUnreadCountSnapshot,
    getUnreadCountServerSnapshot,
  );
  const navRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const [compact, setCompact] = useState(false);
  const keyboardInset = useKeyboardInset();
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    hoverIndex: number;
    pointerId: number;
  }>({ active: false, moved: false, startX: 0, hoverIndex: -1, pointerId: -1 });
  const suppressClickRef = useRef(false);

  const activeIndex = TABS.findIndex(
    ({ href }) => pathname === href || (href !== '/dashboard' && pathname.startsWith(href)),
  );
  const displayedIndex = scrubIndex ?? activeIndex;

  const measureIndex = useCallback((index: number) => {
    if (index < 0) return null;
    const el = itemRefs.current[index];
    if (!el) return null;
    return { left: el.offsetLeft, width: el.offsetWidth };
  }, []);

  useEffect(() => {
    const updateThumb = () => {
      if (dragRef.current.moved) return;
      setThumb(measureIndex(activeIndex));
    };
    updateThumb();
    if (typeof ResizeObserver === 'undefined' || !navRef.current) return;
    const observer = new ResizeObserver(updateThumb);
    observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [activeIndex, compact, measureIndex]);

  // Minimize tab bar on scroll down, expand on scroll up (iOS 26 behavior)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      if (y < 48) {
        setCompact(false);
      } else if (delta > 10 && y > 80) {
        setCompact(true);
      } else if (delta < -8) {
        setCompact(false);
      }
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const findIndexAtX = (clientX: number) => {
    let closest = activeIndex >= 0 ? activeIndex : 0;
    let bestDist = Infinity;
    itemRefs.current.forEach((el, idx) => {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const dist = Math.abs(clientX - center);
      if (dist < bestDist) {
        bestDist = dist;
        closest = idx;
      }
    });
    return closest;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      hoverIndex: activeIndex >= 0 ? activeIndex : 0,
      pointerId: event.pointerId,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag.active || !navRef.current) return;

    if (!drag.moved && Math.abs(event.clientX - drag.startX) < 14) return;
    if (!drag.moved) {
      drag.moved = true;
      setScrubbing(true);
      navRef.current.setPointerCapture?.(event.pointerId);
    }

    const navRect = navRef.current.getBoundingClientRect();
    const fallbackWidth = Math.max(56, (navRect.width - 12) / TABS.length);
    const pillWidth = thumb?.width ?? fallbackWidth;
    const minLeft = 6;
    const maxLeft = Math.max(minLeft, navRect.width - pillWidth - 6);
    const nextLeft = Math.min(maxLeft, Math.max(minLeft, event.clientX - navRect.left - pillWidth / 2));

    setThumb({ left: nextLeft, width: pillWidth });

    const hovered = findIndexAtX(event.clientX);
    if (hovered !== drag.hoverIndex) {
      drag.hoverIndex = hovered;
      setScrubIndex(hovered);
      hapticTap();
    }
  };

  const finishScrub = (event: React.PointerEvent<HTMLElement>, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const didMove = drag.moved;
    const targetIndex = drag.hoverIndex;
    drag.active = false;
    drag.moved = false;

    if (didMove) {
      navRef.current?.releasePointerCapture?.(event.pointerId);
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
      setScrubbing(false);
      setScrubIndex(null);

      if (commit && targetIndex >= 0) {
        const target = TABS[targetIndex];
        setThumb(measureIndex(targetIndex));
        if (target && targetIndex !== activeIndex) {
          router.push(target.href);
        }
      } else {
        setThumb(measureIndex(activeIndex));
      }
    }
  };

  return (
    <div
      className="pointer-events-none fixed left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] z-30 mx-auto flex max-w-md items-center justify-center gap-2.5 transition-[bottom] duration-300 ease-[var(--ease-ios-standard)] lg:hidden"
      style={{ bottom: `calc(max(0.75rem, env(safe-area-inset-bottom)) + ${keyboardInset}px)` }}
    >
      <nav
        ref={navRef}
        aria-label={t('tab.aria')}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishScrub(event, true)}
        onPointerCancel={(event) => finishScrub(event, false)}
        className={`pointer-events-auto relative flex flex-1 touch-pan-y select-none items-center justify-around rounded-full liquid-glass-floating liquid-glass-refract transition-[max-width,padding,transform,opacity] duration-300 ease-[var(--ease-ios-standard)] ${
          compact ? 'max-w-[16rem] p-1' : 'max-w-md p-1.5'
        }`}
      >
        {thumb && thumb.width > 0 && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 rounded-full transition-[transform,width,scale,box-shadow,background-color] ${
              compact ? 'bottom-1 top-1' : 'bottom-1.5 top-1.5'
            } ${
              scrubbing
                ? 'liquid-glass-lens-active scale-[1.12] duration-75'
                : 'liquid-glass-pill scale-100 duration-300 ease-[var(--ease-ios-bounce)]'
            }`}
            style={{
              width: thumb.width,
              transform: `translateX(${thumb.left}px)`,
            }}
          />
        )}
        {TABS.map(({ href, labelKey, icon: Icon }, index) => {
          const active = index === activeIndex;
          const highlighted = index === displayedIndex;
          return (
            <Link
              key={href}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              href={href}
              draggable={false}
              aria-current={active ? 'page' : undefined}
              onPointerEnter={
                href === '/camera'
                  ? () => {
                      void import('@/components/Camera/HlsPlayer').then((m) => m.preloadHlsJs());
                    }
                  : undefined
              }
              onTouchStart={
                href === '/camera'
                  ? () => {
                      void import('@/components/Camera/HlsPlayer').then((m) => m.preloadHlsJs());
                    }
                  : undefined
              }
              onClick={(event) => {
                if (suppressClickRef.current) {
                  event.preventDefault();
                  return;
                }
                if (!active) hapticTap();
              }}
              className={`relative z-10 flex flex-1 flex-col items-center justify-center rounded-full text-[11px] font-semibold transition-[color,padding,gap,transform] duration-200 ease-[var(--ease-ios-bounce)] active:scale-[0.94] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                compact ? 'gap-0 px-2 py-2.5' : 'gap-0.5 px-3 py-2'
              } ${
                highlighted
                  ? 'text-[var(--accent-text)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon
                  size={compact ? 19 : 18}
                  aria-hidden="true"
                  className={`transition-transform duration-300 ease-[var(--ease-ios-bounce)] ${
                    highlighted ? 'scale-110' : 'scale-100'
                  }`}
                />
                {href === '/notifications' && unreadCount > 0 && (
                  <span
                    aria-label={`${unreadCount}`}
                    className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-[var(--surface)] ios-tabular"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </span>
              <span
                className={`truncate transition-[max-height,opacity,margin] duration-200 ${
                  compact ? 'max-h-0 opacity-0' : 'max-h-4 opacity-100'
                }`}
              >
                {t(labelKey)}
              </span>
            </Link>
          );
        })}
      </nav>
      {/* iOS 26 detached circular search pill */}
      <button
        type="button"
        onClick={() => {
          hapticTap();
          openCommandPalette();
        }}
        aria-label={t('nav.search.aria')}
        title={t('nav.search.label')}
        className={`pointer-events-auto flex shrink-0 items-center justify-center rounded-full liquid-glass-floating liquid-glass-refract text-[var(--ink)] transition-[width,height,transform] duration-300 ease-[var(--ease-ios-standard)] active:scale-[0.92] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          compact ? 'h-11 w-11' : 'h-[3.25rem] w-[3.25rem]'
        }`}
      >
        <Search size={compact ? 18 : 20} aria-hidden="true" />
      </button>
    </div>
  );
}
