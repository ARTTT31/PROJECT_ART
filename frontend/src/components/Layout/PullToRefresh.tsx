'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, Check, Loader2 } from 'lucide-react';
import { hapticTap, hapticSuccess } from '@/utils/haptics';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface PullToRefreshProps {
  onRefresh?: () => Promise<void> | void;
  children: React.ReactNode;
}

const PULL_THRESHOLD = 60;
const MAX_PULL = 80;
/** Height the indicator occupies once it is fully revealed. */
const INDICATOR_HEIGHT = 36;
/** How long "อัปเดตแล้ว" stays up after a refresh finishes. */
const DONE_HOLD_MS = 900;

/**
 * Pull-to-refresh for the dashboard.
 *
 * The indicator is part of the layout, not a fixed overlay: growing its row is
 * what pushes the page down while pulling. The previous `position: fixed`
 * pill sat on top of the greeting card (a floating circle over the hero), so
 * it both hid content and looked detached from the gesture. Growing the row
 * also means the indicator can never cover a control the user is aiming at.
 */
/**
 * Ignore pull-to-refresh gestures starting inside dialogs, popovers, or any
 * inner scrollable element that is not at its top.
 */
function shouldIgnoreTouch(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="dialog"], [data-radix-popper-content-wrapper]')) return true;
  let node: Element | null = target;
  while (node && node !== document.documentElement && node !== document.body) {
    if (node.scrollTop > 0) return true;
    node = node.parentElement;
  }
  return false;
}

export function PullToRefresh({ onRefresh, children }: PullToRefreshProps) {
  const { tr } = useI18n();
  const [pullY, setPullY] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [didRefresh, setDidRefresh] = useState(false);

  const startYRef = useRef<number | null>(null);
  const pullYRef = useRef(0);
  const isRefreshingRef = useRef(false);
  const hasTriggeredHapticRef = useRef(false);

  useEffect(() => {
    isRefreshingRef.current = isRefreshing;
  }, [isRefreshing]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleTouchStart = (e: TouchEvent) => {
      // Only allow pull-down when scrolled to the very top and outside modals/scrollable ancestors
      if (window.scrollY <= 0 && !isRefreshingRef.current && !shouldIgnoreTouch(e.target)) {
        startYRef.current = e.touches[0].clientY;
        hasTriggeredHapticRef.current = false;
      } else {
        startYRef.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || isRefreshingRef.current) return;
      if (shouldIgnoreTouch(e.target)) {
        startYRef.current = null;
        pullYRef.current = 0;
        hasTriggeredHapticRef.current = false;
        setPullY(0);
        return;
      }

      const currentY = e.touches[0].clientY;
      const diff = currentY - startYRef.current;

      if (diff > 0 && window.scrollY <= 0) {
        // Logarithmic resistance curve for Apple-like rubber-banding
        const distance = Math.min(MAX_PULL, Math.pow(diff, 0.82));
        pullYRef.current = distance;
        setPullY(distance);

        if (distance >= PULL_THRESHOLD && !hasTriggeredHapticRef.current) {
          hasTriggeredHapticRef.current = true;
          hapticTap();
        } else if (distance < PULL_THRESHOLD && hasTriggeredHapticRef.current) {
          hasTriggeredHapticRef.current = false;
        }
      } else {
        pullYRef.current = 0;
        setPullY(0);
      }
    };

    const handleTouchEnd = async () => {
      if (startYRef.current === null || isRefreshingRef.current) return;

      const shouldRefresh = pullYRef.current >= PULL_THRESHOLD;
      startYRef.current = null;
      pullYRef.current = 0;

      if (shouldRefresh) {
        setIsRefreshing(true);
        setPullY(PULL_THRESHOLD * 0.8);
        hapticSuccess();

        try {
          if (onRefresh) {
            await onRefresh();
          } else {
            // Default: dispatch global workspace refresh event or reload
            window.dispatchEvent(new CustomEvent('workspace:refresh'));
            await new Promise((resolve) => setTimeout(resolve, 800));
            window.location.reload();
          }
          setDidRefresh(true);
          window.setTimeout(() => setDidRefresh(false), DONE_HOLD_MS);
        } catch {
          // A failed refresh is reported by the page itself; the gesture just ends.
        } finally {
          setIsRefreshing(false);
          setPullY(0);
        }
      } else {
        setPullY(0);
      }
    };

    const handleTouchCancel = () => {
      if (isRefreshingRef.current) return;
      startYRef.current = null;
      pullYRef.current = 0;
      hasTriggeredHapticRef.current = false;
      setPullY(0);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchCancel);
    };
    // `pullY` is deliberately absent: rebinding the listeners on every pixel of
    // movement dropped touch events and made the gesture stutter. Refs carry
    // the live values instead.
  }, [onRefresh]);

  const armed = pullY >= PULL_THRESHOLD;
  const reveal = isRefreshing || didRefresh
    ? INDICATOR_HEIGHT
    : Math.min(INDICATOR_HEIGHT, pullY * 0.62);
  const progress = Math.min(1, pullY / PULL_THRESHOLD);
  const showIndicator = reveal > 0;

  return (
    <div className="relative w-full">
      {/* Reserved row: eats slightly into <main>'s top padding so the pill sits
          dead-center between the floating header and the first card. */}
      <div
        className={`overflow-hidden transition-[height,margin] duration-200 ease-out ${
          showIndicator ? '-mt-2 mb-2 sm:-mt-3 sm:mb-2' : 'm-0'
        }`}
        style={{ height: reveal }}
        aria-hidden={!showIndicator}
      >
        {showIndicator && (
          <div
            data-testid="pull-to-refresh-indicator"
            aria-live="polite"
            className="flex h-full items-center justify-center"
          >
            <div className="liquid-glass-pill flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold leading-tight text-[var(--ink-secondary)]">
              <span className="relative flex h-4 w-4 items-center justify-center">
                {didRefresh ? (
                  <Check size={13} className="text-[var(--success)]" aria-hidden="true" />
                ) : isRefreshing ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-[var(--accent)]"
                    aria-hidden="true"
                  />
                ) : (
                  <>
                    <svg viewBox="0 0 16 16" className="h-4 w-4 -rotate-90" aria-hidden="true">
                      <circle
                        cx="8"
                        cy="8"
                        r="6.5"
                        fill="none"
                        stroke="var(--hairline-strong)"
                        strokeWidth="1.75"
                      />
                      <circle
                        cx="8"
                        cy="8"
                        r="6.5"
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeDasharray={`${progress * 40.84} 40.84`}
                      />
                    </svg>
                    <ArrowDown
                      size={9}
                      aria-hidden="true"
                      className={`absolute text-[var(--accent)] transition-transform duration-200 ${
                        armed ? 'rotate-180' : ''
                      }`}
                    />
                  </>
                )}
              </span>
              <span>
                {didRefresh
                  ? tr('อัปเดตแล้ว', 'Updated')
                  : isRefreshing
                    ? tr('กำลังอัปเดต…', 'Updating…')
                    : armed
                      ? tr('ปล่อยเพื่อรีเฟรช', 'Release to refresh')
                      : tr('ดึงลงเพื่อรีเฟรช', 'Pull down to refresh')}
              </span>
            </div>
          </div>
        )}
      </div>

      {children}
    </div>
  );
}

export default PullToRefresh;
