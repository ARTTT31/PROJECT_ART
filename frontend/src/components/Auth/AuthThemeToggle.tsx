'use client';

import { Moon, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';

/**
 * Compact floating Liquid Glass toggle on auth pages so users can switch
 * Light/Dark and preview the optional Ambient Glass backdrop before signing in.
 */
export default function AuthThemeToggle() {
  const { resolvedMode, ambient, setMode, setAmbient } = useTheme();
  const { tr } = useI18n();
  const isDark = resolvedMode === 'dark';

  return (
    <div
      role="group"
      aria-label={tr('ตั้งค่าการแสดงผล', 'Display settings')}
      className="auth-theme-toggle liquid-glass-pill"
    >
      <button
        type="button"
        onClick={() => {
          hapticTap();
          setMode(isDark ? 'light' : 'dark');
        }}
        aria-label={isDark ? tr('เปลี่ยนเป็นโหมดสว่าง', 'Switch to light mode') : tr('เปลี่ยนเป็นโหมดมืด', 'Switch to dark mode')}
        title={isDark ? tr('โหมดสว่าง', 'Light mode') : tr('โหมดมืด', 'Dark mode')}
        className="auth-theme-btn"
      >
        {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
      </button>
      <span aria-hidden="true" className="auth-theme-divider" />
      <button
        type="button"
        onClick={() => {
          hapticTap();
          setAmbient(!ambient);
        }}
        aria-pressed={ambient}
        aria-label={tr('เปิด/ปิดแสงสีพื้นหลัง (Ambient Glass)', 'Toggle ambient glass backdrop')}
        title={tr('แสงสีพื้นหลัง (Ambient Glass)', 'Ambient glass backdrop')}
        className={`auth-theme-btn ${ambient ? 'auth-theme-btn--active' : ''}`}
      >
        <Sparkles size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
