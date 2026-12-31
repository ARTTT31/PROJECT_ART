'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Sparkles,
  Timer as TimerIcon,
  CheckCircle2,
} from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { useToast } from '@/components/Toast/ToastProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';

export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';

interface ModeConfig {
  label: string;
  labelEn: string;
  duration: number; // in seconds
  tag: string;
  tagEn: string;
}

const MODES: Record<TimerMode, ModeConfig> = {
  focus: { label: 'โฟกัส', labelEn: 'Focus', duration: 25 * 60, tag: '25 นาที', tagEn: '25 min' },
  shortBreak: { label: 'พักสั้น', labelEn: 'Short break', duration: 5 * 60, tag: '5 นาที', tagEn: '5 min' },
  longBreak: { label: 'พักยาว', labelEn: 'Long break', duration: 15 * 60, tag: '15 นาที', tagEn: '15 min' },
};

let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  try {
    if (!sharedAudioCtx && typeof window !== 'undefined') {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        sharedAudioCtx = new AudioContextClass();
      }
    }
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playGentleChime() {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Dual-tone harmonic chime (D5 -> A5 -> D6)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.25);
    gain1.gain.setValueAtTime(0.12, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.9);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.15);
    osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.45);
    gain2.gain.setValueAtTime(0.12, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.15);
    osc2.stop(now + 1.2);
  } catch {
    // Audio context unavailable or blocked by browser policy
  }
}

const FOCUS_STORAGE_NAME = 'focus-timer-state';

function focusStorageKey(): string {
  return scopedStorageKey(FOCUS_STORAGE_NAME);
}

function todayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface StoredFocusState {
  mode: TimerMode;
  targetEndTime: number | null;
  timeLeft: number;
  completedSessions: number;
  sessionsDate: string;
}

function readStoredFocusState(): StoredFocusState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(focusStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredFocusState>;
    const validMode: TimerMode =
      parsed.mode === 'shortBreak' || parsed.mode === 'longBreak' ? parsed.mode : 'focus';
    const today = todayStamp();
    return {
      mode: validMode,
      targetEndTime: typeof parsed.targetEndTime === 'number' ? parsed.targetEndTime : null,
      timeLeft: typeof parsed.timeLeft === 'number' ? parsed.timeLeft : MODES[validMode].duration,
      completedSessions:
        parsed.sessionsDate === today && typeof parsed.completedSessions === 'number'
          ? parsed.completedSessions
          : 0,
      sessionsDate: today,
    };
  } catch {
    return null;
  }
}

export default function FocusTimerWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const [mode, setMode] = useState<TimerMode>('focus');
  const [timeLeft, setTimeLeft] = useState<number>(MODES.focus.duration);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [completedSessions, setCompletedSessions] = useState<number>(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [hydrated, setHydrated] = useState<boolean>(false);

  const activeDuration = MODES[mode].duration;
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const targetEndTimeRef = useRef<number | null>(null);
  const timeLeftRef = useRef(timeLeft);
  const modeRef = useRef(mode);
  const soundEnabledRef = useRef(soundEnabled);
  const toastRef = useRef(toast);
  const trRef = useRef(tr);

  useEffect(() => {
    toastRef.current = toast;
    trRef.current = tr;
  }, [toast, tr]);

  useEffect(() => {
    const stored = readStoredFocusState();
    if (stored) {
      setMode(stored.mode);
      setCompletedSessions(stored.completedSessions);
      if (stored.targetEndTime && stored.targetEndTime > Date.now()) {
        const remaining = Math.max(0, Math.ceil((stored.targetEndTime - Date.now()) / 1000));
        targetEndTimeRef.current = stored.targetEndTime;
        setTimeLeft(remaining);
        setIsRunning(remaining > 0);
      } else {
        setTimeLeft(stored.timeLeft >= 0 ? stored.timeLeft : MODES[stored.mode].duration);
      }
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      const payload: StoredFocusState = {
        mode,
        targetEndTime: isRunning ? targetEndTimeRef.current : null,
        timeLeft,
        completedSessions,
        sessionsDate: todayStamp(),
      };
      window.localStorage.setItem(focusStorageKey(), JSON.stringify(payload));
    } catch {
      // Private mode
    }
  }, [hydrated, mode, isRunning, timeLeft, completedSessions]);

  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Switch mode handler
  const handleModeChange = useCallback(
    (newMode: TimerMode) => {
      setIsRunning(false);
      targetEndTimeRef.current = null;
      setMode(newMode);
      setTimeLeft(MODES[newMode].duration);
    },
    [],
  );

  // Timer interval effect with wall-clock drift compensation; depends only on
  // `isRunning` so the interval is not torn down and recreated every second.
  useEffect(() => {
    if (isRunning) {
      if (!targetEndTimeRef.current) {
        targetEndTimeRef.current = Date.now() + timeLeftRef.current * 1000;
      }

      const tick = () => {
        if (!targetEndTimeRef.current) return;
        const remaining = Math.max(0, Math.ceil((targetEndTimeRef.current - Date.now()) / 1000));
        setTimeLeft(remaining);
        if (remaining <= 0) {
          if (timerRef.current) clearInterval(timerRef.current);
          setIsRunning(false);
          targetEndTimeRef.current = null;
          if (soundEnabledRef.current) {
            playGentleChime();
          }
          const completedMode = modeRef.current;
          if (completedMode === 'focus') {
            setCompletedSessions((s) => s + 1);
            toastRef.current.success(trRef.current('จบรอบโฟกัสแล้ว! พักสักครู่', 'Focus session complete! Take a break'));
          } else {
            toastRef.current.info(trRef.current('หมดเวลาพักแล้ว พร้อมเริ่มรอบถัดไป', 'Break finished! Ready for the next round'));
          }
        }
      };

      timerRef.current = setInterval(tick, 500);

      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          tick();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    } else {
      targetEndTimeRef.current = null;
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    }
  }, [isRunning]);

  // Reset timer handler
  const handleReset = useCallback(() => {
    setIsRunning(false);
    targetEndTimeRef.current = null;
    setTimeLeft(MODES[mode].duration);
  }, [mode]);

  // Toggle running handler
  const handleTogglePlay = useCallback(() => {
    ensureAudioContext();
    if (timeLeft === 0) {
      setTimeLeft(MODES[mode].duration);
      targetEndTimeRef.current = Date.now() + MODES[mode].duration * 1000;
    } else if (!isRunning) {
      targetEndTimeRef.current = Date.now() + timeLeft * 1000;
    } else {
      targetEndTimeRef.current = null;
    }
    setIsRunning((r) => !r);
  }, [mode, timeLeft, isRunning]);

  // Format time MM:SS
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Circular progress calculation
  const progress = activeDuration > 0 ? (activeDuration - timeLeft) / activeDuration : 0;
  const circleRadius = 42;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeOffset = circumference - progress * circumference;

  return (
    <div
      data-testid="focus-timer-widget"
      className="flex h-full min-h-[220px] flex-col justify-between rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5 transition-colors"
    >
      {/* Top Bar: Title & Resize / Sound */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-apple-md bg-[var(--surface-chip)] text-[var(--accent)]">
            <TimerIcon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              {tr('โฟกัส & จับเวลา', 'Focus timer')}
            </h3>
            {width === 1 && (
              <p className="text-[11px] text-[var(--ink-muted)]">
                {tr(MODES[mode].label, MODES[mode].labelEn)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={
              soundEnabled
                ? tr('ปิดเสียงเตือน', 'Mute alert sound')
                : tr('เปิดเสียงเตือน', 'Enable alert sound')
            }
            title={
              soundEnabled
                ? tr('ปิดเสียงเตือน', 'Mute alert sound')
                : tr('เปิดเสียงเตือน', 'Enable alert sound')
            }
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] transition-colors active:scale-[0.95]"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} />}
        </div>
      </div>

      {/* Middle Content */}
      <div className="my-auto py-2">
        {width === 1 ? (
          /* Size S: Compact Ring & Controls */
          <div className="flex flex-col items-center gap-2.5">
            {/* Mode mini pill */}
            <div className="inline-flex rounded-full bg-[var(--surface-chip)] p-0.5 text-[11px]">
              {(['focus', 'shortBreak', 'longBreak'] as TimerMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleModeChange(m)}
                  className={`rounded-full px-2 py-0.5 font-medium transition-all duration-150 active:scale-[0.95] ${
                    mode === m
                      ? 'bg-[var(--surface)] text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tr(MODES[m].label, MODES[m].labelEn)}
                </button>
              ))}
            </div>

            {/* Countdown digits with mini circular progress */}
            <div className="relative flex items-center justify-center">
              <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r={circleRadius}
                  className="stroke-[var(--hairline)]"
                  strokeWidth="6"
                  fill="none"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={circleRadius}
                  className="stroke-[var(--accent)] transition-all duration-300 ease-linear"
                  strokeWidth="6"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span className="font-mono text-2xl font-bold tracking-tight tabular-nums text-[var(--ink)]">
                  {formattedTime}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {isRunning
                    ? tr('กำลังทำงาน', 'Running')
                    : timeLeft === 0
                      ? tr('เสร็จสิ้น', 'Done')
                      : tr('หยุดชั่วคราว', 'Paused')}
                </span>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-transform active:scale-[0.95] hover:opacity-95"
              >
                {isRunning ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{tr('พัก', 'Pause')}</span>
                    <span className="sr-only">{tr(' (หยุดชั่วคราว)', ' timer')}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{tr('เริ่ม', 'Start')}</span>
                    <span className="sr-only">{tr('จับเวลา', ' timer')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={tr('รีเซ็ตเวลา', 'Reset timer')}
                title={tr('รีเซ็ตเวลา', 'Reset timer')}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface-chip)] text-[var(--ink-secondary)] transition-transform hover:text-[var(--ink)] active:scale-[0.95]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : width === 2 ? (
          /* Size M: Two Column / Mode Selector & Timer */
          <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
            {/* Left: Mode Tabs & Info */}
            <div className="flex flex-col gap-3">
              <div className="inline-flex rounded-full bg-[var(--surface-chip)] p-1 text-xs">
                {(['focus', 'shortBreak', 'longBreak'] as TimerMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleModeChange(m)}
                    className={`flex-1 rounded-full py-1 text-center font-medium transition-all duration-150 active:scale-[0.95] ${
                      mode === m
                        ? 'bg-[var(--surface)] text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {tr(MODES[m].label, MODES[m].labelEn)}
                  </button>
                ))}
              </div>

              <div className="rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3">
                <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                  <span>{tr('เป้าหมายรอบวันนี้', "Today's sessions")}</span>
                  <span className="font-semibold text-[var(--ink)]">
                    {tr(`${completedSessions} รอบ`, `${completedSessions} rounds`)}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  {[0, 1, 2, 3].map((dot) => (
                    <div
                      key={dot}
                      className={`h-2 flex-1 rounded-full transition-colors ${
                        dot < completedSessions % 4 || completedSessions >= 4
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--surface-chip)]'
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
                  {tr(
                    'ครบ 4 รอบโฟกัส แนะนำให้พักยาว 15 นาที',
                    'Take a 15-minute long break after every 4 focus rounds',
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isRunning ? tr('หยุดชั่วคราว', 'Pause') : tr('เริ่มโฟกัส', 'Start focus')}
                  className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-transform active:scale-[0.95] hover:opacity-95"
                >
                  {isRunning ? (
                    <>
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>{tr('หยุดชั่วคราว', 'Pause')}</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>{tr('เริ่มโฟกัส', 'Start focus')}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label={tr('รีเซ็ตเวลา', 'Reset timer')}
                  className="flex h-9 items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-chip)] px-3 text-xs font-medium text-[var(--ink-secondary)] transition-transform hover:text-[var(--ink)] active:scale-[0.95]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('รีเซ็ต', 'Reset')}</span>
                </button>
              </div>
            </div>

            {/* Right: Circular Timer */}
            <div className="flex flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                <svg className="h-36 w-36 -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={circleRadius}
                    className="stroke-[var(--hairline)]"
                    strokeWidth="6"
                    fill="none"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={circleRadius}
                    className="stroke-[var(--accent)] transition-all duration-300 ease-linear"
                    strokeWidth="6"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeOffset}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="font-mono text-3xl font-bold tracking-tight tabular-nums text-[var(--ink)]">
                    {formattedTime}
                  </span>
                  <span className="text-xs font-medium text-[var(--ink-muted)]">
                    {tr(MODES[mode].label, MODES[mode].labelEn)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Size L: Full 3-Column View with Analytics & Tips */
          <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-4">
            {/* Mode & Timer */}
            <div className="flex flex-col items-center gap-2">
              <div className="relative flex items-center justify-center">
                <svg className="h-36 w-36 -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={circleRadius}
                    className="stroke-[var(--hairline)]"
                    strokeWidth="6"
                    fill="none"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={circleRadius}
                    className="stroke-[var(--accent)] transition-all duration-300 ease-linear"
                    strokeWidth="6"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeOffset}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="font-mono text-3xl font-bold tracking-tight tabular-nums text-[var(--ink)]">
                    {formattedTime}
                  </span>
                  <span className="text-xs font-medium text-[var(--ink-muted)]">
                    {tr(MODES[mode].label, MODES[mode].labelEn)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-white transition-transform active:scale-[0.95]"
                >
                  {isRunning ? <Pause className="h-3 w-3 fill-current" aria-hidden="true" /> : <Play className="h-3 w-3 fill-current" aria-hidden="true" />}
                  <span>{isRunning ? tr('หยุดชั่วคราว', 'Pause') : tr('เริ่ม', 'Start')}</span>
                  {!isRunning && <span className="sr-only">{tr('จับเวลา', ' timer')}</span>}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label={tr('รีเซ็ตเวลา', 'Reset timer')}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface-chip)] text-[var(--ink-secondary)] active:scale-[0.95]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Mode Selector */}
            <div className="flex flex-col gap-2.5">
              <span className="text-xs font-semibold text-[var(--ink)]">
                {tr('เลือกโหมดการทำงาน', 'Select mode')}
              </span>
              {(['focus', 'shortBreak', 'longBreak'] as TimerMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleModeChange(m)}
                  className={`flex items-center justify-between rounded-apple-md border p-2.5 text-xs font-medium transition-all active:scale-[0.95] ${
                    mode === m
                      ? 'border-[var(--accent)] bg-[var(--surface-grouped)] text-[var(--accent)]'
                      : 'border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tr(MODES[m].label, MODES[m].labelEn)}</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {tr(MODES[m].tag, MODES[m].tagEn)}
                  </span>
                </button>
              ))}
            </div>

            {/* Stats and Productivity Tips */}
            <div className="flex flex-col gap-2.5 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>{tr('สรุปผลผลิตวันนี้', "Today's summary")}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--ink-secondary)]">
                  {tr('รอบที่เสร็จสมบูรณ์', 'Completed rounds')}
                </span>
                <span className="font-semibold text-[var(--ink)]">
                  {tr(`${completedSessions} รอบ`, `${completedSessions} rounds`)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--ink-secondary)]">
                  {tr('เวลาโฟกัสสะสม', 'Total focus time')}
                </span>
                <span className="font-semibold text-[var(--ink)]">
                  {tr(`${completedSessions * 25} นาที`, `${completedSessions * 25} min`)}
                </span>
              </div>
              <div className="mt-1 flex items-start gap-1.5 rounded-apple-md bg-[var(--surface)] p-2 text-[11px] text-[var(--ink-muted)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {tr(
                    'เทคนิค Pomodoro ช่วยลดความล้าของสมองและเพิ่มความต่อเนื่องในการทำงาน',
                    'The Pomodoro technique helps reduce mental fatigue and maintain deep focus.',
                  )}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Subtle Status */}
      <div className="flex items-center justify-between border-t border-[var(--hairline)] pt-2 text-[11px] text-[var(--ink-muted)]">
        <span>{tr(`รอบที่สำเร็จ: ${completedSessions}`, `Completed: ${completedSessions}`)}</span>
        <span className="inline-flex items-center gap-1">
          {soundEnabled
            ? <><Volume2 className="h-3 w-3" aria-hidden="true" /> {tr('เสียงเปิด', 'Sound on')}</>
            : <><VolumeX className="h-3 w-3" aria-hidden="true" /> {tr('เสียงปิด', 'Sound muted')}</>}
        </span>
      </div>
    </div>
  );
}
