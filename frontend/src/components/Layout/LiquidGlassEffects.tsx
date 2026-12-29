'use client';

import { useEffect, useState } from 'react';

/**
 * Generates an edge-only convex lens displacement map (neutral center,
 * outward normal ramp along the perimeter) so Chromium's SVG backdrop-filter
 * bends content along the glass bezel instead of rippling the center.
 */
function buildConvexRimMap(size = 128, rimRatio = 0.2): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const image = ctx.createImageData(size, size);
    const data = image.data;
    const rimPx = Math.max(1, size * rimRatio);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dxLeft = x / rimPx;
        const dxRight = (size - 1 - x) / rimPx;
        const dyTop = y / rimPx;
        const dyBottom = (size - 1 - y) / rimPx;

        // Smoothstep ramp strictly inside the outer bezel band; 0 inside center.
        let nx = 0;
        if (dxLeft < 1) {
          const t = 1 - dxLeft;
          nx = -t * t * (3 - 2 * t);
        } else if (dxRight < 1) {
          const t = 1 - dxRight;
          nx = t * t * (3 - 2 * t);
        }

        let ny = 0;
        if (dyTop < 1) {
          const t = 1 - dyTop;
          ny = -t * t * (3 - 2 * t);
        } else if (dyBottom < 1) {
          const t = 1 - dyBottom;
          ny = t * t * (3 - 2 * t);
        }

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(128 + nx * 127);
        data[idx + 1] = Math.round(128 + ny * 127);
        data[idx + 2] = 128;
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

const SHEEN_SELECTOR = '.liquid-glass-floating, .liquid-glass-surface, .liquid-glass-popover, .login-shell';

/**
 * Chromium is the only engine that renders an SVG filter reference inside
 * `backdrop-filter`. WebKit and Gecko parse the value (so `CSS.supports`
 * reports true) but drop the filter when painting, so those engines are
 * excluded explicitly and the static bezel in globals.css is used instead.
 */
function supportsSvgBackdropFilter(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof CSS === 'undefined' ||
    typeof CSS.supports !== 'function'
  ) {
    return false;
  }
  const ua = navigator.userAgent;
  const isWebKit = /AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(ua);
  const isFirefox = /Firefox\//.test(ua);
  if (isWebKit || isFirefox) return false;
  return (
    CSS.supports('backdrop-filter', 'url(#liquid-glass-refract)') ||
    CSS.supports('-webkit-backdrop-filter', 'url(#liquid-glass-refract)')
  );
}

/**
 * Shared runtime layer for iOS 26 Liquid Glass:
 * 1. Pointer-tracked specular highlight CSS vars (zero React re-renders).
 * 2. Edge-only convex lens SVG displacement filter with subtle RGB dispersion.
 */
export default function LiquidGlassEffects() {
  const [mapUrl, setMapUrl] = useState<string | null>(null);

  // Generate convex rim map once on client and flag <html> when ready so CSS
  // never applies an empty SVG filter on first paint / SSR / jsdom.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedTransparency = window.matchMedia?.(
      '(prefers-reduced-transparency: reduce)',
    )?.matches;
    if (reducedTransparency) return;

    const root = document.documentElement;
    if (!supportsSvgBackdropFilter()) {
      root.dataset.glassFallback = 'static';
      return () => {
        delete root.dataset.glassFallback;
      };
    }

    const url = buildConvexRimMap();
    if (!url) return;
    setMapUrl(url);
    root.dataset.liquidRefract = 'ready';
    return () => {
      delete root.dataset.liquidRefract;
    };
  }, []);

  // Delegated passive pointer listener updates CSS vars directly on hovered glass.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    if (reducedMotion || coarsePointer) return;

    let activeEl: HTMLElement | null = null;
    let rafId = 0;
    let nextX = 0;
    let nextY = 0;

    const flush = () => {
      rafId = 0;
      if (!activeEl) return;
      const rect = activeEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const px = ((nextX - rect.left) / rect.width) * 100;
      const py = ((nextY - rect.top) / rect.height) * 100;
      activeEl.style.setProperty('--pointer-x', `${px.toFixed(1)}%`);
      activeEl.style.setProperty('--pointer-y', `${py.toFixed(1)}%`);
      activeEl.style.setProperty('--pointer-opacity', '1');
    };

    const clearActive = () => {
      if (!activeEl) return;
      activeEl.style.setProperty('--pointer-opacity', '0');
      activeEl = null;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(SHEEN_SELECTOR) ?? null;
      if (target !== activeEl) {
        clearActive();
        activeEl = target;
      }
      if (!activeEl) return;
      nextX = event.clientX;
      nextY = event.clientY;
      if (!rafId) rafId = window.requestAnimationFrame(flush);
    };

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', clearActive);
    window.addEventListener('blur', clearActive);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', clearActive);
      window.removeEventListener('blur', clearActive);
      if (rafId) window.cancelAnimationFrame(rafId);
      clearActive();
    };
  }, []);

  // Touch screens have no hover pointer: scroll progress moves the sheen so
  // the glass still catches light instead of sitting flat (see the
  // `(pointer: coarse)` block in globals.css).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    if (reducedMotion || !coarsePointer) return;

    let rafId = 0;
    const apply = () => {
      rafId = 0;
      const root = document.documentElement;
      const max = Math.max(1, root.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / max));
      root.style.setProperty('--scroll-sheen-y', `${(8 + progress * 74).toFixed(1)}%`);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(apply);
    };

    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
      document.documentElement.style.removeProperty('--scroll-sheen-y');
    };
  }, []);

  if (!mapUrl) return null;

  return (
    <svg
      width="0"
      height="0"
      className="pointer-events-none fixed opacity-0"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter
          id="liquid-glass-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={mapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="rimMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="rimMap"
            scale="13"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispR"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="rimMap"
            scale="10"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="rimMap"
            scale="7"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feColorMatrix
            in="dispR"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="chanR"
          />
          <feColorMatrix
            in="dispG"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="chanG"
          />
          <feColorMatrix
            in="dispB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="chanB"
          />
          <feBlend in="chanR" in2="chanG" mode="screen" result="chanRG" />
          <feBlend in="chanRG" in2="chanB" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}
