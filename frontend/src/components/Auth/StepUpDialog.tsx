'use client';

import { useState } from 'react';
import { AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { verifyStepUp } from '@/lib/api/stepUp';
import { normalizeRecoveryCode } from '@/components/Auth/LoginSecondFactorDialog';
import { useI18n } from '@/lib/i18n/I18nProvider';

/**
 * Asks for the 2FA code again before a dangerous action.
 *
 * The API refuses the action with `step_up_required`; the caller opens this
 * dialog, and a verified code is what turns the retry into a success. A wrong
 * code keeps the dialog open with the reason, like the login dialog.
 */
export function StepUpDialog({
  open,
  onOpenChange,
  onVerified,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: () => void;
}) {
  const { tr } = useI18n();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setCode('');
    setError('');
  };

  const submit = async (value: string) => {
    const trimmed = value.trim();
    const normalized = /^\d+$/.test(trimmed) ? trimmed : normalizeRecoveryCode(trimmed);
    if (normalized.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await verifyStepUp(normalized);
      if (!result.ok) {
        setError(result.message || tr('รหัสยืนยันไม่ถูกต้อง', 'Invalid verification code'));
        setCode('');
        return;
      }
      reset();
      onVerified();
    } catch {
      setError(tr('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง', 'Could not reach the server. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md focus:ring-0!">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <ShieldCheck size={22} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[18px]">{tr('ยืนยันตัวตนอีกครั้ง', 'Verify your identity')}</DialogTitle>
              <DialogDescription className="mt-1 text-[13px] leading-relaxed">
                {tr(
                  'รายการนี้เปลี่ยนความปลอดภัยของบัญชี กรุณากรอกรหัส 6 หลักจากแอป Authenticator หรือรหัสกู้คืนของคุณ',
                  'This changes account security. Enter the 6-digit code from your authenticator app or a recovery code.',
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(code);
          }}
        >
          <DialogBody className="space-y-3">
            <label htmlFor="step-up-code" className="sr-only">
              {tr('รหัสยืนยัน 6 หลัก หรือรหัสกู้คืน', '6-digit code or recovery code')}
            </label>
            <input
              id="step-up-code"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              maxLength={11}
              value={code}
              onChange={(event) => {
                const raw = event.target.value;
                const value = /^\d*$/.test(raw.trim()) ? raw.trim().slice(0, 6) : normalizeRecoveryCode(raw);
                setCode(value);
                // Six digits is a complete authenticator code; recovery codes
                // (10 characters) still use the button.
                if (/^\d{6}$/.test(value) && !busy) void submit(value);
              }}
              placeholder={tr('123456 หรือ ABCDE-12345', '123456 or ABCDE-12345')}
              disabled={busy}
              aria-invalid={Boolean(error)}
              className="liquid-glass-well w-full rounded-apple-widget px-4 py-3 text-center font-mono text-[18px] font-bold tracking-[0.15em] text-[var(--ink)] placeholder:font-sans placeholder:text-[15px] placeholder:font-medium placeholder:tracking-normal placeholder:text-[var(--ink-tertiary)] focus:bg-[var(--surface)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-60"
            />

            {error && (
              <p
                role="alert"
                className="flex items-start gap-1.5 rounded-apple-md bg-[var(--danger-soft)] px-3 py-2 text-[12px] font-medium leading-relaxed text-[var(--danger-ink)]"
              >
                <AlertCircle size={14} className="mt-px shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}
          </DialogBody>

          <DialogFooter>
            <Button
              variant="ghost"
              pill
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
              disabled={busy}
            >
              {tr('ยกเลิก', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              pill
              loading={busy}
              disabled={busy || code.trim().length < 6}
              className="px-5 font-bold"
            >
              {busy ? (
                <span>{tr('กำลังตรวจสอบ…', 'Verifying…')}</span>
              ) : (
                <>
                  <span>{tr('ยืนยัน', 'Confirm')}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default StepUpDialog;
