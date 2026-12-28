'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Camera, Home, User } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';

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
 * iOS 26 floating Liquid Glass tab bar for mobile viewports.
 * Hidden on desktop (`lg:hidden`) where the floating Sidebar takes over.
 */
export default function MobileTabBar() {
  const pathname = usePathname();
  const { tr } = useI18n();

  return (
    <nav
      aria-label={tr('แถบนำทางหลักบนมือถือ', 'Mobile primary navigation')}
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-around rounded-full liquid-glass-floating p-1.5 lg:hidden"
    >
      {TABS.map(({ href, labelTh, labelEn, icon: Icon }) => {
        const active =
          pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              if (!active && typeof navigator !== 'undefined') {
                navigator.vibrate?.(8);
              }
            }}
            className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-3 py-2 text-[11px] font-semibold transition-[color,transform,background-color] duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] active:scale-[0.94] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              active
                ? 'liquid-glass-pill text-[var(--accent-text)]'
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
