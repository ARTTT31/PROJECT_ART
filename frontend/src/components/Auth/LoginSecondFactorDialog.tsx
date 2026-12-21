'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  KeyRound,
  Loader2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useI18n } from '@/lib/i18n/I18nProvider';

/** Digits in an authenticator code, and cells in the segmented field. */
export const TOTP_CODE_LENGTH = 6;

/**
 * Normalise a recovery code while it is typed or pasted.
 *
 * Codes are shown as `ABCDE-12345`, but a paste usually arrives without the
 * dash, in lowercase, or with a space — the field only upper-cased, so a pasted
 * `abcde 12345` went to the API as-is and came back looking like a wrong code.
 */
export function normalizeRecoveryCode(value: string): string {
  const raw = value
    .replace(/[^0-9a-z]/gi, '')
    .toUpperCase()
    .slice(0, 10);
  return raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw;
}

interface LoginSecondFactorDialogProps {
  open: boolean;
  isSubmitting: boolean;
  isRecoveryMode: boolean;
  code: string;
  error: string;
  cooldown: number;
  trustDevice: boolean;
  onClose: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCodeChange: (value: string) => void;
  onToggleRecovery: () => void;
  onTrustDeviceChange: (value: boolean) => void;
  /** Six digits is the whole code, so it submits itself. */
  onComplete: (code: string, trustDevice: boolean) => void;
}

/**
 * The second-factor modal, kept out of the login page.
 *
 * It only renders and reports; the page owns the request so the dialog does not
 * need to know how a session is created.
 */
export default function LoginSecondFactorDialog({
  open,
  isSubmitting,
  isRecoveryMode,
  code,
  error,
  cooldown,
  trustDevice,
  onClose,
  onCancel,
  onSubmit,
  onCodeChange,
  onToggleRecovery,
  onTrustDeviceChange,
  onComplete,
}: LoginSecondFactorDialogProps) {
  const { tr } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  // Switching between the app code and a recovery code keeps the cursor in the
  // field the user is about to type into.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [isRecoveryMode, open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || isSubmitting) return;
        onClose();
      }}
    >
      <DialogContent
        // The panel itself is not the focused control; only the code field
        // needs a focus ring, so the dialog's default one is turned off.
        className="max-w-[420px] focus:ring-0!"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogHeader className="gap-0 border-b-0 px-6 pb-2 pt-6">
          <div className="flex items-start gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]">
              {isRecoveryMode ? (
                <KeyRound size={22} aria-hidden="true" />
              ) : (
                <ShieldCheck size={22} aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 pt-0.5">
              <DialogTitle className="text-[19px] font-bold tracking-[-0.01em]">
                {isRecoveryMode
                  ? tr('เข้าสู่ระบบด้วยรหัสสำรอง', 'Sign in with recovery code')
                  : tr('ยืนยันตัวตน 2 ขั้นตอน', 'Two-step verification')}
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-[12.5px] leading-relaxed">
                {isRecoveryMode
                  ? tr(
                      'กรอกรหัสกู้คืน 10 ตัวอักษรของคุณ (เช่น ABCDE-12345)',
                      'Enter your 10-character recovery code (e.g. ABCDE-12345)',
                    )
                  : tr(
                      'กรอกรหัส 6 หลักจากแอป Authenticator',
                      'Enter the 6-digit code from your authenticator app',
                    )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={onSubmit}>
          <DialogBody className="space-y-4 px-6 pb-1 pt-3">
            {/* Trust Device — placed above the OTP box because the 6th digit
                auto-submits immediately. */}
            <label
              htmlFor="login-trust-device"
              className={`group flex cursor-pointer items-center gap-3 rounded-apple-lg px-3 py-2.5 transition-colors select-none ${trustDevice ? 'bg-[var(--accent-soft-weak)]' : 'bg-[var(--surface-grouped)] hover:bg-[var(--surface-grouped-2)]'}`}
            >
              <input
                id="login-trust-device"
                type="checkbox"
                checked={trustDevice}
                onChange={(event) => onTrustDeviceChange(event.target.checked)}
                disabled={isSubmitting}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-md transition-colors ${trustDevice ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface)] text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)]'}`}
              >
                <ShieldCheck size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold leading-snug text-[var(--ink)]">
                  {tr('จดจำอุปกรณ์นี้ 30 วัน', 'Trust this device for 30 days')}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-tertiary)]">
                  {tr('ข้ามการยืนยัน 2FA ในเบราว์เซอร์นี้', 'Skip 2FA in this browser')}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-[27px] w-[46px] shrink-0 items-center rounded-full transition-colors duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent)] peer-focus-visible:ring-offset-2 ${trustDevice ? 'bg-[var(--success)]' : 'bg-[var(--surface-chip)]'}`}
              >
                <span
                  className="inline-block h-[23px] w-[23px] rounded-full bg-white shadow-xs transition-transform duration-200 ease-out"
                  style={{ transform: trustDevice ? 'translateX(21px)' : 'translateX(2px)' }}
                />
              </span>
            </label>

            {isRecoveryMode ? (
              <>
                <label htmlFor="login-totp" className="sr-only">
                  {tr('รหัสกู้คืน', 'Recovery code')}
                </label>
                <input
                  id="login-totp"
                  ref={inputRef}
                  name="one-time-code"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="one-time-code"
                  maxLength={11}
                  value={code}
                  onChange={(event) => onCodeChange(normalizeRecoveryCode(event.target.value))}
                  placeholder="ABCDE-12345"
                  disabled={isSubmitting}
                  aria-invalid={Boolean(error)}
                  className="login-otp-recovery w-full rounded-apple-md bg-[var(--surface-grouped)] px-4 py-3.5 text-center font-mono text-[18px] font-semibold uppercase tracking-[0.18em] text-[var(--ink)] placeholder:font-sans placeholder:text-[13px] placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[var(--ink-tertiary)] disabled:opacity-60"
                />
              </>
            ) : (
              // One real input, six drawn cells: the field keeps native typing,
              // paste and autofill while the code reads as a segmented OTP.
              <div className="relative">
                <label htmlFor="login-totp" className="sr-only">
                  {tr('รหัสยืนยัน 6 หลัก', '6-digit verification code')}
                </label>
                {/* One trough, six cells: a single soft well with a lifted
                    cell for the caret reads calmer than six grey boxes with
                    their own frames. */}
                <div
                  aria-hidden="true"
                  className={`grid grid-cols-6 gap-1.5 rounded-apple-lg bg-[var(--surface-grouped)] p-1.5 transition-shadow duration-150 ${error ? 'ring-1 ring-[var(--danger)]' : ''}`}
                >
                  {Array.from({ length: TOTP_CODE_LENGTH }).map((_, index) => {
                    const digit = code[index] ?? '';
                    const isActive =
                      focused && index === Math.min(code.length, TOTP_CODE_LENGTH - 1);
                    const skin = isActive
                      ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)] shadow-2xs'
                      : digit
                        ? 'bg-[var(--surface)] ring-1 ring-[var(--hairline-strong)]'
                        : 'bg-[var(--surface)] ring-1 ring-transparent';
                    return (
                      <div
                        key={index}
                        className={`flex h-[52px] items-center justify-center rounded-apple-md text-[21px] font-semibold tabular-nums text-[var(--ink)] transition-all duration-150 ${skin}`}
                      >
                        {digit ? (
                          digit
                        ) : isActive ? (
                          <span className="h-5 w-[2px] animate-pulse rounded-full bg-[var(--accent)]" />
                        ) : (
                          <span className="h-1 w-1 rounded-full bg-[var(--ink-faint)]" />
                        )}
                      </div>
                    );
                  })}
                </div>
                <input
                  id="login-totp"
                  ref={inputRef}
                  name="one-time-code"
                  type="text"
                  inputMode="numeric"
                  autoCapitalize="off"
                  autoComplete="one-time-code"
                  maxLength={TOTP_CODE_LENGTH}
                  value={code}
                  onChange={(event) => {
                    const digits = event.target.value
                      .replace(/\D/g, '')
                      .slice(0, TOTP_CODE_LENGTH);
                    onCodeChange(digits);
                    if (
                      digits.length === TOTP_CODE_LENGTH &&
                      !isSubmitting &&
                      cooldown === 0
                    ) {
                      onComplete(digits, trustDevice);
                    }
                  }}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(error)}
                  // The drawn cells are the focus indicator; the real input stays
                  // invisible, so the page-wide focus outline is suppressed here.
                  className="login-otp-input absolute inset-0 z-10 h-full w-full cursor-text rounded-apple-md bg-transparent text-transparent caret-transparent outline-none disabled:cursor-not-allowed"
                />
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="flex items-start gap-1.5 rounded-apple-md bg-[var(--danger-soft)] px-3 py-2 text-[12px] font-medium leading-relaxed text-[var(--danger)]"
              >
                <AlertCircle size={14} className="mt-px shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}

            {/* Mode switch button */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onToggleRecovery}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-weak)] active:scale-[0.98] disabled:opacity-50"
              >
                {isRecoveryMode ? (
                  <>
                    <Smartphone size={13} aria-hidden="true" />
                    <span>{tr('ใช้รหัสจากแอป Authenticator', 'Use Authenticator code')}</span>
                  </>
                ) : (
                  <>
                    <KeyRound size={13} aria-hidden="true" />
                    <span>
                      {tr('ทำโทรศัพท์หาย? ใช้รหัสกู้คืน', 'Lost your phone? Use a recovery code')}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Cooldown / hint line */}
            <div className="space-y-2.5">
              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] leading-snug text-[var(--ink-tertiary)]">
                <Clock size={12} aria-hidden="true" className="shrink-0" />
                <span>
                  {cooldown > 0
                    ? tr(
                        'ลองใหม่ได้ในอีก {seconds} วินาที',
                        'You can try again in {seconds}s',
                        { seconds: cooldown },
                      )
                    : isRecoveryMode
                      ? tr(
                          'รหัสสำรองแต่ละชุดสามารถใช้งานได้เพียงครั้งเดียว',
                          'Each recovery code can be used only once',
                        )
                      : tr('รหัสจะเปลี่ยนทุก 30 วินาที', 'The code changes every 30 seconds')}
                </span>
              </p>
            </div>
          </DialogBody>

          <DialogFooter className="flex flex-col gap-1.5 border-t-0 px-6 pb-6 pt-1">
            <button
              type="submit"
              disabled={isSubmitting || cooldown > 0 || code.trim().length < 6}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] text-[14px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-40"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  <span>{tr('กำลังตรวจสอบ…', 'Verifying…')}</span>
                </>
              ) : (
                <>
                  <span>{tr('ยืนยันและเข้าสู่ระบบ', 'Verify and sign in')}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="h-10 w-full rounded-full text-[13px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.98] disabled:opacity-40"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
