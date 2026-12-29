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
  const { t } = useI18n();
  const isDark = resolvedMode === 'dark';

  return (
    <div
      role="group"
      aria-label={t('auth.theme.settings')}
      className="auth-theme-toggle liquid-glass-pill"
    >
      <button
        type="button"
        onClick={() => {
          hapticTap();
          setMode(isDark ? 'light' : 'dark');
        }}
        aria-label={t(isDark ? 'auth.theme.toLight' : 'auth.theme.toDark')}
        title={t(isDark ? 'auth.theme.light' : 'auth.theme.dark')}
        className="auth-theme-btn"
      >
        {isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      </button>
      <span aria-hidden="true" className="auth-theme-divider" />
      <button
        type="button"
        onClick={() => {
          hapticTap();
          const next = ambient === 'off' ? 'subtle' : ambient === 'subtle' ? 'vivid' : 'off';
          setAmbient(next);
        }}
        aria-pressed={ambient !== 'off'}
        aria-label={t('auth.theme.ambientToggle')}
        title={`${t('auth.theme.ambientTitle')}: ${t(`theme.ambient.${ambient}`)}`}
        className={`auth-theme-btn ${ambient !== 'off' ? 'auth-theme-btn--active' : ''}`}
      >
        <Sparkles size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
