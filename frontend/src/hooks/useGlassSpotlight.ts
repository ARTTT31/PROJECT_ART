'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * Tracks the pointer inside a Liquid Glass surface and updates `--glass-mx` /
 * `--glass-my` once per animation frame so the specular spotlight follows the cursor.
 */
export function useGlassSpotlight<T extends HTMLElement = HTMLElement>() {
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const onPointerMove = useCallback((event: React.PointerEvent<T>) => {
    if (event.pointerType === 'touch') return;
    const target = event.currentTarget;
    const { clientX, clientY } = event;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--glass-mx', `${clientX - rect.left}px`);
      target.style.setProperty('--glass-my', `${clientY - rect.top}px`);
    });
  }, []);

  return { onPointerMove };
}
