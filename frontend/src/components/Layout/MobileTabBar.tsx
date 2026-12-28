'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Camera, Home, User } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useGlassSpotlight } from '@/hooks/useGlassSpotlight';
import { hapticTap } from '@/utils/haptics';

interface TabItem {
  href: string;
  labelTh: string;
  labelEn: string;
  icon: typeof Home;
}

const TABS: readonly TabItem[] = [
  { href: '/dashboard', labelTh: 'หน้าแรก', labelEn: 'Home', icon: Home },
  { href: '/camera', labelTh: 'กล้อง', labelEn: 'Camera', icon: Camera },
  { href: '/notifications', labelTh: 'แจ้งเตือน', labelEn: 'Alerts', icon: Bell },
  { href: '/profile', labelTh: 'โปรไฟล์', labelEn: 'Profile', icon: User },
];

/**
 * iOS 26 floating Liquid Glass tab bar for mobile viewports with a sliding
 * spring indicator pill. Hidden on desktop (`lg:hidden`) where Sidebar lives.
 */
export default function MobileTabBar() {
  const pathname = usePathname();
  const { tr } = useI18n();
  const { onPointerMove } = useGlassSpotlight<HTMLElement>();
  const navRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const activeIndex = TABS.findIndex(
    ({ href }) => pathname === href || (href !== '/dashboard' && pathname.startsWith(href)),
  );

  useEffect(() => {
    const updateThumb = () => {
      if (activeIndex < 0) {
        setThumb(null);
        return;
      }
      const el = itemRefs.current[activeIndex];
      if (!el) return;
      setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    };
    updateThumb();
    if (typeof ResizeObserver === 'undefined' || !navRef.current) return;
    const observer = new ResizeObserver(updateThumb);
    observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [activeIndex]);

  return (
    <nav
      ref={navRef}
      onPointerMove={onPointerMove}
      aria-label={tr('แถบนำทางหลักบนมือถือ', 'Mobile primary navigation')}
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-around rounded-full liquid-glass-floating liquid-glass-refract p-1.5 lg:hidden"
    >
      {thumb && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className="liquid-glass-pill pointer-events-none absolute bottom-1.5 top-1.5 left-0 rounded-full transition-[transform,width] duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)]"
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
          }}
        />
      )}
      {TABS.map(({ href, labelTh, labelEn, icon: Icon }, index) => {
        const active = index === activeIndex;
        return (
          <Link
            key={href}
            ref={(node) => {
              itemRefs.current[index] = node;
            }}
            href={href}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              if (!active) hapticTap();
            }}
            className={`relative z-10 flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-3 py-2 text-[11px] font-semibold transition-[color,transform] duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] active:scale-[0.94] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              active
                ? 'text-[var(--accent-text)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Icon size={18} aria-hidden="true" />
            <span className="truncate">{tr(labelTh, labelEn)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
