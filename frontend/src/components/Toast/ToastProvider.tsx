'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { X, CheckCircle, AlertTriangle, AlertCircle, Info } from 'lucide-react';
import { onRateLimited } from '@/lib/api/rateLimit';
import { translateText } from '@/lib/i18n/translate';

/* ── Types ────────────────────────────────────────────── */

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

interface ToastContextValue {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
  success: (title: string, message?: string) => string;
  error: (title: string, message?: string) => string;
  warning: (title: string, message?: string) => string;
  info: (title: string, message?: string) => string;
}

/* ── Context ──────────────────────────────────────────── */

const ToastContext = createContext<ToastContextValue | null>(null);

let toastCounter = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<Toast, 'id'>): string => {
      const id = `toast-${++toastCounter}`;
      const duration = toast.duration ?? 4000;
      const newToast: Toast = { ...toast, id };

      setToasts((prev) => [...prev.slice(-4), newToast]); // max 5 visible

      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }

      return id;
    },
    [removeToast],
  );

  const success = useCallback(
    (title: string, message?: string) => addToast({ type: 'success', title, message }),
    [addToast],
  );
  const error = useCallback(
    (title: string, message?: string) =>
      addToast({ type: 'error', title, message, duration: 6000 }),
    [addToast],
  );
  const warning = useCallback(
    (title: string, message?: string) => addToast({ type: 'warning', title, message }),
    [addToast],
  );
  const info = useCallback(
    (title: string, message?: string) => addToast({ type: 'info', title, message }),
    [addToast],
  );

  // A 429 from anywhere in the app is explained here once: the API sends
  // `Retry-After`, so the message can say how long the wait is instead of the
  // generic "something failed" each screen used to show.
  useEffect(
    () =>
      onRateLimited(({ retryAfter }) => {
        addToast({
          type: 'warning',
          title: translateText('ทำรายการถี่เกินไป', 'Too many requests'),
          message: translateText(
            'กรุณารออีก {seconds} วินาที แล้วลองใหม่อีกครั้ง',
            'Please wait {seconds}s and try again',
            { seconds: retryAfter },
          ),
          duration: Math.min(Math.max(retryAfter, 5), 12) * 1000,
        });
      }),
    [addToast],
  );

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, addToast, removeToast, success, error, warning, info }),
    [toasts, addToast, removeToast, success, error, warning, info],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a <ToastProvider>');
  }
  return ctx;
}

/* ── Toast Container & Item ───────────────────────────── */

const typeConfig: Record<
  ToastType,
  { icon: React.ReactNode; alertClass: string; iconBg: string; iconColor: string }
> = {
  success: {
    icon: <CheckCircle size={20} aria-hidden="true" />,
    alertClass: 'alert-success',
    iconBg: 'bg-[var(--success-soft)]',
    iconColor: 'text-[var(--success-ink)]',
  },
  error: {
    icon: <AlertCircle size={20} aria-hidden="true" />,
    alertClass: 'alert-error',
    iconBg: 'bg-[var(--danger-soft)]',
    iconColor: 'text-[var(--danger-ink)]',
  },
  warning: {
    icon: <AlertTriangle size={20} aria-hidden="true" />,
    alertClass: 'alert-warning',
    iconBg: 'bg-[var(--warning-soft)]',
    iconColor: 'text-[var(--warning-ink)]',
  },
  info: {
    icon: <Info size={20} aria-hidden="true" />,
    alertClass: 'alert-info',
    iconBg: 'bg-[var(--info-soft)]',
    iconColor: 'text-[var(--info-ink)]',
  },
};

function ToastContainer({ toasts, onRemove }: { toasts: Toast[]; onRemove: (id: string) => void }) {
  if (toasts.length === 0) return null;

  return (
    // iOS notification banner style: drops from the top below the notch /
    // Dynamic Island on phones, and sits top-right on desktop.
    <div
      className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[var(--z-toast,1100)] flex flex-col items-center gap-2.5 sm:inset-x-auto sm:right-6 sm:top-16 sm:items-end"
      aria-label={translateText('การแจ้งเตือน', 'Notifications')}
      role="region"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onRemove={onRemove} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onRemove }: { toast: Toast; onRemove: (id: string) => void }) {
  const config = typeConfig[toast.type];
  const cardRef = useRef<HTMLDivElement>(null);
  const startYRef = useRef<number | null>(null);
  const deltaYRef = useRef(0);

  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    startYRef.current = event.touches[0]?.clientY ?? null;
    deltaYRef.current = 0;
  };

  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (startYRef.current === null || !cardRef.current) return;
    const delta = Math.min(0, (event.touches[0]?.clientY ?? 0) - startYRef.current);
    deltaYRef.current = delta;
    cardRef.current.style.transition = 'none';
    cardRef.current.style.transform = `translateY(${delta}px)`;
    cardRef.current.style.opacity = `${Math.max(0.2, 1 + delta / 110)}`;
  };

  const onTouchEnd = () => {
    if (startYRef.current === null || !cardRef.current) return;
    const shouldDismiss = deltaYRef.current < -36;
    startYRef.current = null;
    deltaYRef.current = 0;
    if (shouldDismiss) {
      onRemove(toast.id);
      return;
    }
    cardRef.current.style.transition = '';
    cardRef.current.style.transform = '';
    cardRef.current.style.opacity = '';
  };

  return (
    <div
      ref={cardRef}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className="pointer-events-auto flex w-[min(92vw,400px)] touch-pan-x items-center gap-3 rounded-[22px] liquid-glass-floating liquid-glass-refract p-3.5 animate-slide-in-top transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,1.18,0.48,1)]"
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-md ${config.iconBg} ${config.iconColor}`}
      >
        {config.icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold tracking-tight text-[var(--ink)]">{toast.title}</p>
        {toast.message && (
          <p className="mt-0.5 text-[13px] font-medium leading-snug text-[var(--ink-muted)] line-clamp-2">
            {toast.message}
          </p>
        )}
      </div>
      <button
        onClick={() => onRemove(toast.id)}
        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        aria-label={translateText('ปิดการแจ้งเตือน', 'Close notification')}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export default ToastProvider;
