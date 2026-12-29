'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type AmbientMode = 'off' | 'subtle' | 'vivid';
export type CardSurfaceMode = 'solid' | 'glass';
export type AccentId =
  | 'blue'
  | 'teal'
  | 'cyan'
  | 'green'
  | 'amber'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple'
  | 'indigo'
  | 'slate'
  | 'graphite';

export interface ThemeAccent {
  id: AccentId;
  label: string;
  labelEn?: string;
  /** Solid colour used for the swatch and by :root[data-accent='…']. */
  color: string;
}

/** Accent presets. The hex values mirror the `data-accent` blocks in globals.css. */
// Labels stay short on purpose: the picker puts a name under each swatch, and a
// colour is chosen by sight long before the name is read.
export const THEME_ACCENTS: ThemeAccent[] = [
  { id: 'blue', label: 'ฟ้า', labelEn: 'Blue', color: '#0066cc' },
  { id: 'teal', label: 'ทะเล', labelEn: 'Teal', color: '#0f766e' },
  { id: 'cyan', label: 'ฟ้าคราม', labelEn: 'Cyan', color: '#0e7490' },
  { id: 'green', label: 'เขียว', labelEn: 'Green', color: '#15803d' },
  { id: 'amber', label: 'อำพัน', labelEn: 'Amber', color: '#b45309' },
  { id: 'orange', label: 'ส้ม', labelEn: 'Orange', color: '#c2410c' },
  { id: 'red', label: 'แดง', labelEn: 'Red', color: '#dc2626' },
  { id: 'pink', label: 'ชมพู', labelEn: 'Pink', color: '#db2777' },
  { id: 'purple', label: 'ม่วง', labelEn: 'Purple', color: '#7c3aed' },
  { id: 'indigo', label: 'คราม', labelEn: 'Indigo', color: '#4f46e5' },
  { id: 'slate', label: 'เทาเงิน', labelEn: 'Slate', color: '#475569' },
  { id: 'graphite', label: 'ดำเทา', labelEn: 'Graphite', color: '#1d1d1f' },
];

export const THEME_MODES: { id: ThemeMode; label: string; labelEn?: string }[] = [
  { id: 'system', label: 'ตามระบบ', labelEn: 'System' },
  { id: 'light', label: 'สว่าง', labelEn: 'Light' },
  { id: 'dark', label: 'มืด', labelEn: 'Dark' },
];

export const THEME_STORAGE_KEY = 'art_theme_settings';

interface ThemeSettings {
  mode: ThemeMode;
  accent: AccentId;
  ambient: AmbientMode;
  cardSurface: CardSurfaceMode;
}

const DEFAULT_SETTINGS: ThemeSettings = {
  mode: 'system',
  accent: 'blue',
  ambient: 'subtle',
  cardSurface: 'solid',
};

interface ThemeContextValue {
  mode: ThemeMode;
  accent: AccentId;
  ambient: AmbientMode;
  cardSurface: CardSurfaceMode;
  /** What is actually painted right now ('system' resolved through the OS). */
  resolvedMode: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  setAmbient: (ambient: AmbientMode) => void;
  setCardSurface: (surface: CardSurfaceMode) => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: DEFAULT_SETTINGS.mode,
  accent: DEFAULT_SETTINGS.accent,
  ambient: DEFAULT_SETTINGS.ambient,
  cardSurface: DEFAULT_SETTINGS.cardSurface,
  resolvedMode: 'light',
  setMode: () => {},
  setAccent: () => {},
  setAmbient: () => {},
  setCardSurface: () => {},
  resetTheme: () => {},
});

function isMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

function parseAmbient(value: unknown): AmbientMode {
  if (value === 'off' || value === 'subtle' || value === 'vivid') return value;
  if (value === true) return 'subtle';
  if (value === false) return 'off';
  return DEFAULT_SETTINGS.ambient;
}

function parseCardSurface(value: unknown): CardSurfaceMode {
  return value === 'glass' ? 'glass' : 'solid';
}

function isAccent(value: unknown): value is AccentId {
  return THEME_ACCENTS.some((accent) => accent.id === value);
}

/** The settings the pre-paint script in app/layout.tsx reads; same shape/key. */
function readStoredSettings(): ThemeSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    // `JSON.parse("null")` succeeds and returns null; reading `.mode` off it
    // threw during render and took the whole app down on a corrupted value.
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
    const stored = parsed as Partial<ThemeSettings>;
    return {
      mode: isMode(stored.mode) ? stored.mode : DEFAULT_SETTINGS.mode,
      accent: isAccent(stored.accent) ? stored.accent : DEFAULT_SETTINGS.accent,
      ambient: parseAmbient(stored.ambient),
      cardSurface: parseCardSurface(stored.cardSurface),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Theme state for the whole app.
 *
 * The palette itself lives in globals.css: the provider only writes
 * `data-theme` / `data-accent` on <html>, which is also what the inline script
 * in the root layout does before the first paint. Keeping it that way means a
 * dark-mode reload never flashes white.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ThemeSettings>(readStoredSettings);
  const [prefersDark, setPrefersDark] = useState<boolean>(systemPrefersDark);

  const resolvedMode: ResolvedTheme =
    settings.mode === 'system' ? (prefersDark ? 'dark' : 'light') : settings.mode;

  // Follow the OS while the user is on "ตามระบบ".
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedMode;
    root.dataset.accent = settings.accent;
    if (settings.ambient === 'off') {
      delete root.dataset.ambient;
    } else {
      root.dataset.ambient = settings.ambient;
    }
    root.dataset.cardSurface = settings.cardSurface;
    root.style.colorScheme = resolvedMode;

    // The phone paints its status and navigation bars with `theme-color`, and the
    // two tags Next renders are keyed to the OS preference — not to the theme
    // this card picked. Setting the same colour on both keeps the chrome
    // matching what is actually on screen when the two disagree. Keep these
    // values in step with --surface-grouped in globals.css.
    const chromeColor = resolvedMode === 'dark' ? '#121214' : '#f5f5f7';
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((tag) => tag.setAttribute('content', chromeColor));
  }, [resolvedMode, settings.accent, settings.ambient, settings.cardSurface]);

  const persist = useCallback((next: ThemeSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage disabled (private mode): the choice still applies this session.
    }
  }, []);

  const setMode = useCallback(
    (mode: ThemeMode) => persist({ ...settings, mode }),
    [persist, settings],
  );
  const setAccent = useCallback(
    (accent: AccentId) => persist({ ...settings, accent }),
    [persist, settings],
  );
  const setAmbient = useCallback(
    (ambient: AmbientMode) => persist({ ...settings, ambient }),
    [persist, settings],
  );
  const setCardSurface = useCallback(
    (cardSurface: CardSurfaceMode) => persist({ ...settings, cardSurface }),
    [persist, settings],
  );
  const resetTheme = useCallback(() => persist(DEFAULT_SETTINGS), [persist]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode: settings.mode,
      accent: settings.accent,
      ambient: settings.ambient,
      cardSurface: settings.cardSurface,
      resolvedMode,
      setMode,
      setAccent,
      setAmbient,
      setCardSurface,
      resetTheme,
    }),
    [
      settings.mode,
      settings.accent,
      settings.ambient,
      settings.cardSurface,
      resolvedMode,
      setMode,
      setAccent,
      setAmbient,
      setCardSurface,
      resetTheme,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
