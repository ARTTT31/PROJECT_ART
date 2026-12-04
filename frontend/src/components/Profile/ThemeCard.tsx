'use client';

import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from 'lucide-react';
import { SectionCard } from './SectionCard';
import SegmentedControl from '@/components/ui/SegmentedControl';
import {
  THEME_ACCENTS,
  THEME_MODES,
  useTheme,
  type ThemeMode,
} from '@/context/ThemeContext';
import { showToast } from '@/utils/sweetalert';
import { useI18n } from '@/lib/i18n/I18nProvider';

const MODE_ICON: Record<ThemeMode, React.ReactNode> = {
  system: <Monitor size={16} aria-hidden="true" />,
  light: <Sun size={16} aria-hidden="true" />,
  dark: <Moon size={16} aria-hidden="true" />,
};

/**
 * A near-black preset (graphite) melts into a dark card, so its chip is drawn
 * lifted. Only the swatch is lifted — the theme keeps the exact preset colour.
 */
function swatchFill(color: string, dark: boolean) {
  if (!dark) return color;
  const [r, g, b] = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16));
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma < 0.32 ? `color-mix(in srgb, ${color} 70%, white)` : color;
}

/**
 * Theme card: appearance (light / dark / follow the OS) and the accent colour
 * used by buttons, links, focus rings and selected states.
 *
 * The choice is stored per browser on purpose — it is a display preference, so
 * a shared account on a second device should not inherit this screen's dark mode.
 * That is why the card says nothing about it: the labels below describe what the
 * controls do, and a footer explaining storage scope only competed with them.
 */
export function ThemeCard() {
  const { t, tr } = useI18n();
  const { mode, accent, resolvedMode, setMode, setAccent, resetTheme } = useTheme();

  const handleReset = () => {
    resetTheme();
    showToast(tr('กลับไปใช้ธีมเริ่มต้นแล้ว', 'Theme reset to default'), 'success');
  };

  const selectedAccent =
    THEME_ACCENTS.find((entry) => entry.id === accent) ?? THEME_ACCENTS[0];

  const modeSummary =
    mode === 'system'
      ? `${tr('ตามระบบ', 'System')} · ${
          resolvedMode === 'dark' ? tr('มืด', 'Dark') : tr('สว่าง', 'Light')
        }`
      : mode === 'dark'
        ? tr('มืด', 'Dark')
        : tr('สว่าง', 'Light');

  return (
    <SectionCard
      icon={<Palette size={19} aria-hidden="true" />}
      iconBg="bg-[var(--accent-soft)]"
      iconColor="text-[var(--accent-text)]"
      iconRing="ring-[var(--accent-ring)]"
      title={t('card.theme.title')}
      subtitle={t('card.theme.subtitle')}
      action={
        <button
          type="button"
          onClick={handleReset}
          aria-label={tr('กลับไปใช้ค่าเริ่มต้น', 'Reset to default')}
          title={tr('กลับไปใช้ค่าเริ่มต้น', 'Reset to default')}
          className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full bg-[var(--surface)] text-[12px] font-bold text-[var(--ink-muted)] ring-1 ring-[var(--hairline)] transition-all hover:bg-[var(--surface-grouped)] active:scale-[0.95] sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
        >
          <RotateCcw size={12} aria-hidden="true" />
          <span className="hidden sm:inline">{tr('ค่าเริ่มต้น', 'Default')}</span>
        </button>
      }
    >
      <div className="space-y-3">
        {/* Appearance */}
        <div className="rounded-apple-lg bg-[var(--surface-grouped)] p-3 ring-1 ring-[var(--hairline)] sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              {tr('โหมดการแสดงผล', 'Appearance mode')}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)] ring-1 ring-[var(--hairline)]">
              {MODE_ICON[mode]}
              <span className="tabular-nums">{modeSummary}</span>
            </span>
          </div>
          <SegmentedControl
            label={tr('โหมดการแสดงผล', 'Appearance mode')}
            fullWidth
            value={mode}
            onChange={setMode}
            options={THEME_MODES.map((option) => ({
              value: option.id,
              label: tr(option.label, option.labelEn ?? option.label),
              // A phone's segment is ~85px wide; the icon alone takes a fifth of
              // that, so "ตามระบบ" was truncated to "ตามร…".
              icon: <span className="hidden sm:inline-flex">{MODE_ICON[option.id]}</span>,
            }))}
          />
        </div>

        {/* Accent */}
        <div className="rounded-apple-lg bg-[var(--surface-grouped)] p-3 ring-1 ring-[var(--hairline)] sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              {tr('สีหลัก (Accent)', 'Accent color')}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)] ring-1 ring-[var(--hairline)]">
              <span
                aria-hidden="true"
                style={{
                  backgroundColor: swatchFill(
                    selectedAccent.color,
                    resolvedMode === 'dark',
                  ),
                }}
                className="h-2.5 w-2.5 rounded-full ring-1 ring-[var(--swatch-edge)]"
              />
              {tr(selectedAccent.label, selectedAccent.labelEn ?? selectedAccent.label)}
            </span>
          </div>
          {/* Swatch tiles: a round colour disc with the name underneath. The
              disc is the thing being chosen, so it is the largest element — a
              small square beside a label made every preset look the same at a
              glance, and the name is still there for anyone who cannot tell two
              greens apart. Selection shows on the disc (check) and on the tile
              (accent ring), so it reads at 44px without growing the control. */}
          <div
            role="radiogroup"
            aria-label={tr('สีหลัก', 'Accent color')}
            className="grid grid-cols-4 gap-2 sm:grid-cols-6"
          >
            {THEME_ACCENTS.map((option) => {
              const selected = accent === option.id;
              const optionLabel = tr(option.label, option.labelEn ?? option.label);
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={tr('ใช้สี {label}', 'Use {label} accent', { label: optionLabel })}
                  title={optionLabel}
                  id={`theme-accent-${option.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setAccent(option.id)}
                  onKeyDown={(event) => {
                    const ids = THEME_ACCENTS.map((entry) => entry.id);
                    const current = ids.indexOf(accent);
                    if (current === -1) return;
                    let next = current;
                    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                      next = (current + 1) % ids.length;
                    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                      next = (current - 1 + ids.length) % ids.length;
                    } else if (event.key === 'Home') {
                      next = 0;
                    } else if (event.key === 'End') {
                      next = ids.length - 1;
                    } else {
                      return;
                    }
                    event.preventDefault();
                    setAccent(ids[next]);
                    document.getElementById(`theme-accent-${ids[next]}`)?.focus();
                  }}
                  className={`group flex min-w-0 flex-col items-center gap-1.5 rounded-apple-md px-1 py-2.5 transition-all duration-apple-1 active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    selected
                      ? 'bg-[var(--accent-soft-weak)] ring-[1.5px] ring-[var(--accent)]'
                      : 'bg-[var(--surface)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface-subtle)] hover:ring-[var(--hairline-strong)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      backgroundColor: swatchFill(
                        option.color,
                        resolvedMode === 'dark',
                      ),
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full shadow-[inset_0_1px_1px_rgba(255,255,255,0.3)] ring-1 ring-[var(--swatch-edge)] transition-transform duration-apple-1 group-active:scale-[0.94]"
                  >
                    {selected && (
                      <Check
                        size={14}
                        aria-hidden="true"
                        className="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]"
                      />
                    )}
                  </span>
                  <span
                    className={`w-full truncate text-center text-[11px] font-semibold leading-tight ${
                      selected ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {tr(option.label, option.labelEn ?? option.label)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

export default ThemeCard;
