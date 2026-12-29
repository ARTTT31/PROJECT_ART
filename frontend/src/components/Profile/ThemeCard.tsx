'use client';

import { Check, Monitor, Moon, Palette, RotateCcw, Sparkles, Sun } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import {
  THEME_ACCENTS,
  THEME_MODES,
  useTheme,
  type AmbientMode,
  type CardSurfaceMode,
  type ThemeMode,
} from '@/context/ThemeContext';
import { showToast } from '@/utils/sweetalert';
import { useI18n } from '@/lib/i18n/I18nProvider';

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

const MODE_ICON: Record<ThemeMode, React.ReactNode> = {
  system: <Monitor size={14} aria-hidden="true" />,
  light: <Sun size={14} aria-hidden="true" />,
  dark: <Moon size={14} aria-hidden="true" />,
};

/**
 * Miniature macOS-style window thumbnail that updates its accent bar live as
 * the user clicks different colour orbs.
 */
function ModePreview({ mode, accentColor }: { mode: ThemeMode; accentColor: string }) {
  if (mode === 'system') {
    return (
      <div className="relative h-11 w-full overflow-hidden rounded-apple-sm ring-1 ring-black/10 sm:h-13">
        {/* Light half */}
        <div className="absolute inset-0 flex bg-white">
          <div className="w-[30%] bg-neutral-100 p-1.5">
            <div className="h-1.5 w-3/4 rounded-full bg-neutral-300" />
            <div
              className="mt-1.5 h-2 w-full rounded-[3px]"
              style={{ backgroundColor: accentColor }}
            />
            <div className="mt-1 h-1.5 w-4/5 rounded-full bg-neutral-200" />
          </div>
          <div className="flex-1 p-2">
            <div className="h-1.5 w-1/2 rounded-full bg-neutral-200" />
            <div className="mt-1.5 h-5 w-full rounded-[4px] bg-neutral-100" />
          </div>
        </div>
        {/* Dark diagonal half */}
        <div
          className="absolute inset-0 flex bg-neutral-900"
          style={{ clipPath: 'polygon(52% 0, 100% 0, 100% 100%, 42% 100%)' }}
        >
          <div className="w-[30%] bg-neutral-800" />
          <div className="flex-1 p-2">
            <div className="h-1.5 w-3/4 rounded-full bg-neutral-700" />
            <div className="mt-1.5 h-5 w-full rounded-[4px] bg-neutral-800" />
            <div
              className="ml-auto mt-1 h-1.5 w-6 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
          </div>
        </div>
      </div>
    );
  }

  const isDark = mode === 'dark';
  return (
    <div
      className={`flex h-11 w-full overflow-hidden rounded-apple-sm ring-1 sm:h-13 ${
        isDark ? 'bg-neutral-900 ring-white/10' : 'bg-white ring-black/10'
      }`}
    >
      {/* Mini sidebar */}
      <div className={`w-[30%] p-1.5 ${isDark ? 'bg-neutral-800/90' : 'bg-neutral-100'}`}>
        <div className="mb-1.5 flex gap-0.5">
          <span className="h-1 w-1 rounded-full bg-neutral-400/60" />
          <span className="h-1 w-1 rounded-full bg-neutral-400/60" />
          <span className="h-1 w-1 rounded-full bg-neutral-400/60" />
        </div>
        <div
          className="h-2 w-full rounded-[3px]"
          style={{ backgroundColor: accentColor }}
        />
        <div className={`mt-1 h-1.5 w-4/5 rounded-full ${isDark ? 'bg-neutral-700' : 'bg-neutral-200'}`} />
        <div className={`mt-1 h-1.5 w-3/5 rounded-full ${isDark ? 'bg-neutral-700' : 'bg-neutral-200'}`} />
      </div>
      {/* Mini main pane */}
      <div className="flex flex-1 flex-col justify-between p-2">
        <div className="space-y-1.5">
          <div className={`h-1.5 w-2/5 rounded-full ${isDark ? 'bg-neutral-700' : 'bg-neutral-200'}`} />
          <div className={`h-4 w-full rounded-[4px] ${isDark ? 'bg-neutral-800' : 'bg-neutral-100'}`} />
        </div>
        <div className="flex justify-end">
          <div
            className="h-2 w-7 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Theme card: visual light/dark/system previews + smooth borderless colour orbs
 * + compact live accent UI preview strip.
 */
export function ThemeCard() {
  const { t, tr } = useI18n();
  const {
    mode,
    accent,
    ambient,
    cardSurface,
    resolvedMode,
    setMode,
    setAccent,
    setAmbient,
    setCardSurface,
    resetTheme,
  } = useTheme();

  const handleReset = () => {
    resetTheme();
    showToast(tr('กลับไปใช้ธีมเริ่มต้นแล้ว', 'Theme reset to default'), 'success');
  };

  const selectedAccent =
    THEME_ACCENTS.find((entry) => entry.id === accent) ?? THEME_ACCENTS[0];
  const activeSwatchColor = swatchFill(selectedAccent.color, resolvedMode === 'dark');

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
      icon={<Palette size={18} aria-hidden="true" />}
      iconBg="bg-[var(--accent-soft)]"
      iconColor="text-[var(--accent-text)]"
      iconRing="ring-[var(--accent-ring)]"
      title={t('card.theme.title')}
      subtitle={t('card.theme.subtitle')}
      inlineAction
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
      <div className="space-y-5">
        {/* ── Appearance Mode Visual Picker ── */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[var(--ink)]">
              {tr('โหมดการแสดงผล', 'Appearance mode')}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
              {MODE_ICON[mode]}
              <span className="tabular-nums">{modeSummary}</span>
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label={tr('โหมดการแสดงผล', 'Appearance mode')}
            className="grid grid-cols-3 gap-3"
          >
            {THEME_MODES.map((option) => {
              const selected = mode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setMode(option.id)}
                  className={`group flex flex-col gap-2 rounded-apple-lg p-2 text-left transition-all duration-150 active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    selected
                      ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
                      : 'bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline)] hover:ring-[var(--hairline-strong)]'
                  }`}
                >
                  <ModePreview mode={option.id} accentColor={activeSwatchColor} />
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span
                      className={`inline-flex items-center gap-1 truncate text-[12px] font-semibold ${
                        selected ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      <span className="hidden sm:inline-flex">{MODE_ICON[option.id]}</span>
                      {tr(option.label, option.labelEn ?? option.label)}
                    </span>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white"
                      >
                        <Check size={10} />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Accent Colour Orbs (borderless, Apple macOS style) ── */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[var(--ink)]">
              {tr('สีหลัก (Accent)', 'Accent color')}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
              <span
                aria-hidden="true"
                style={{ backgroundColor: activeSwatchColor }}
                className="h-2.5 w-2.5 rounded-full ring-1 ring-[var(--swatch-edge)]"
              />
              {tr(selectedAccent.label, selectedAccent.labelEn ?? selectedAccent.label)}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label={tr('สีหลัก', 'Accent color')}
            className="grid grid-cols-6 gap-x-1 gap-y-2.5 rounded-apple-lg bg-[var(--surface-grouped)] px-2.5 py-3 sm:grid-cols-12 sm:gap-x-1 sm:px-3"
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
                  className="group flex flex-col items-center gap-1.5 rounded-apple-md py-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span
                    aria-hidden="true"
                    style={{
                      backgroundColor: swatchFill(
                        option.color,
                        resolvedMode === 'dark',
                      ),
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full shadow-[inset_0_1px_2px_rgba(255,255,255,0.35),inset_0_-1px_2px_rgba(0,0,0,0.12)] transition-all duration-150 group-hover:scale-110 group-active:scale-95 sm:h-7 sm:w-7 ${
                      selected
                        ? 'scale-105 ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface-grouped)]'
                        : 'ring-1 ring-[var(--swatch-edge)]'
                    }`}
                  >
                    {selected && (
                      <Check
                        size={14}
                        aria-hidden="true"
                        className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
                      />
                    )}
                  </span>
                  <span
                    className={`max-w-full truncate text-[11px] leading-tight transition-colors ${
                      selected
                        ? 'font-bold text-[var(--ink)]'
                        : 'font-medium text-[var(--ink-secondary)] group-hover:text-[var(--ink)]'
                    }`}
                  >
                    {optionLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {/* ── Liquid Glass Ambient Backdrop (off / subtle / vivid) ── */}
        <div className="ios-grouped-list">
          <div className="ios-grouped-row flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="ios-squircle-icon bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Sparkles size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                  {t('theme.ambient.title')}
                </p>
                <p className="truncate text-[11px] text-[var(--ink-muted)]">
                  {t('theme.ambient.desc')}
                </p>
              </div>
            </div>
            <SegmentedControl<AmbientMode>
              label={t('theme.ambient.toggle')}
              value={ambient}
              onChange={setAmbient}
              options={[
                { value: 'off', label: t('theme.ambient.off') },
                { value: 'subtle', label: t('theme.ambient.subtle') },
                { value: 'vivid', label: t('theme.ambient.vivid') },
              ]}
            />
          </div>
        </div>

        {/* ── Widget card surface: solid (default) or Liquid Glass ── */}
        <div className="ios-grouped-list">
          <div className="ios-grouped-row flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="ios-squircle-icon bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Sparkles size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                  {t('theme.card.title')}
                </p>
                <p className="truncate text-[11px] text-[var(--ink-muted)]">
                  {t('theme.card.desc')}
                </p>
              </div>
            </div>
            <SegmentedControl<CardSurfaceMode>
              label={t('theme.card.toggle')}
              value={cardSurface}
              onChange={setCardSurface}
              options={[
                { value: 'solid', label: t('theme.card.solid') },
                { value: 'glass', label: t('theme.card.glass') },
              ]}
            />
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

export default ThemeCard;
