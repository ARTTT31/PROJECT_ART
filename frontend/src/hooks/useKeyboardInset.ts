'use client';

import { useEffect, useState } from 'react';

/**
 * Tracks the software keyboard overlap via `visualViewport` and keeps
 * `--keyboard-inset` synced on `document.documentElement` so both CSS-driven
 * bottom sheets and JS-positioned bars (MobileTabBar) share one listener.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const sync = () => {
      const next = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      setInset(next);
      document.documentElement.style.setProperty('--keyboard-inset', `${next}px`);
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
    };
  }, []);

  return inset;
}

export default useKeyboardInset;
