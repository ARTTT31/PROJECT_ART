'use client';

import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { SectionCard, InsetField } from './SectionCard';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useToast } from '@/components/Toast/ToastProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useAuth } from '@/hooks/useAuth';

/**
 * Two-factor authentication (TOTP) for the signed-in account.
 *
 * Three states, deliberately not one toggle:
 *  - ``idle``    — off, or on and nothing being edited.
 *  - ``setup``   — a secret exists but is NOT active; the account is still
 *                  protected by the password alone until a code proves the
 *                  authenticator works.
 *  - ``codes``   — recovery codes, shown exactly once.
 * Disabling asks for the password AND a live code, so a stolen session cannot
 * strip the second factor.
 */

type Phase = 'idle' | 'setup' | 'codes' | 'disable';

interface SetupData {
  secret: string;
  otpauth_uri: string;
}

const STATUS_ENDPOINT = '/api/v1/auth/2fa/status';
const SETUP_ENDPOINT = '/api/v1/auth/2fa/setup';
const ENABLE_ENDPOINT = '/api/v1/auth/2fa/enable';
const DISABLE_ENDPOINT = '/api/v1/auth/2fa/disable';

/** Read the API's Thai error text without assuming a JSON shape. */
async function errorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json();
    return body?.detail || body?.message || fallback;
  } catch {
    return fallback;
  }
}

export function SecurityCard() {
  const { tr } = useI18n();
  const toast = useToast();
  // The admin console reads this flag from the session; reflect a change here
  // immediately so the admin does not have to reload before it opens.
  const { updateUser } = useAuth();

  const [enabled, setEnabled] = useState(false);
  const [codesLeft, setCodesLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<Phase>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [setup, setSetup] = useState<SetupData | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetchWithAuth(STATUS_ENDPOINT);
      if (!response.ok) return;
      const body = await response.json();
      setEnabled(Boolean(body?.data?.enabled));
      setCodesLeft(Number(body?.data?.recovery_codes_remaining) || 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const reset = () => {
    setPhase('idle');
    setSetup(null);
    setCode('');
    setPassword('');
    setShowPassword(false);
    setRecoveryCodes([]);
    setError('');
  };

  const startSetup = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetchWithAuth(SETUP_ENDPOINT, { method: 'POST' });
      if (!response.ok) {
        setError(
          await errorMessage(response, tr('เริ่มตั้งค่าไม่สำเร็จ กรุณาลองใหม่', 'Could not start setup, please try again')),
        );
        return;
      }
      const body = await response.json();
      setSetup({ secret: body.data.secret, otpauth_uri: body.data.otpauth_uri });
      setPhase('setup');
    } catch {
      setError(tr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'Could not reach server, please try again'));
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    if (code.replace(/\D/g, '').length !== 6) {
      setError(tr('กรอกรหัส 6 หลักจากแอป Authenticator', 'Enter the 6-digit code from your authenticator app'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetchWithAuth(ENABLE_ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        setError(await errorMessage(response, tr('รหัสไม่ถูกต้อง กรุณาลองใหม่', 'Invalid code, please try again')));
        return;
      }
      const body = await response.json();
      setEnabled(true);
      updateUser({ two_factor_enabled: true });
      setCodesLeft(body.data.recovery_codes?.length ?? 0);
      setRecoveryCodes(body.data.recovery_codes ?? []);
      setPhase('codes');
      setCode('');
    } catch {
      setError(tr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'Could not reach server, please try again'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDisable = async () => {
    if (!password) {
      setError(tr('กรอกรหัสผ่านเพื่อยืนยัน', 'Enter your password to confirm'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetchWithAuth(DISABLE_ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({ password, code }),
      });
      if (!response.ok) {
        setError(await errorMessage(response, tr('ปิดการใช้งานไม่สำเร็จ', 'Could not disable 2FA')));
        return;
      }
      setEnabled(false);
      updateUser({ two_factor_enabled: false });
      setCodesLeft(0);
      reset();
      toast.success(
        tr('ปิดการยืนยันสองขั้นตอนแล้ว', 'Two-factor authentication disabled'),
        tr('บัญชีของคุณจะใช้เพียงรหัสผ่าน', 'Your account now uses your password only'),
      );
    } catch {
      setError(tr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'Could not reach server, please try again'));
    } finally {
      setBusy(false);
    }
  };

  const copyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      toast.success(tr('คัดลอกแล้ว', 'Copied'), tr('เก็บรหัสสำรองไว้ในที่ปลอดภัย', 'Store your recovery codes safely'));
    } catch {
      toast.error(tr('คัดลอกไม่สำเร็จ', 'Copy failed'), tr('กรุณาเลือกข้อความแล้วคัดลอกเอง', 'Please select and copy manually'));
    }
  };

  return (
    <SectionCard
      icon={<ShieldCheck size={18} aria-hidden="true" />}
      iconBg="bg-[var(--info-soft)]"
      iconColor="text-[var(--info-ink)]"
      iconRing="ring-[var(--info-soft)]"
      title={tr('การยืนยันสองขั้นตอน (2FA)', 'Two-factor authentication (2FA)')}
      subtitle={tr(
        'เพิ่มรหัส 6 หลักจากแอป Authenticator เป็นชั้นป้องกันที่สอง',
        'Add a 6-digit authenticator code as a second layer of security',
      )}
      badge={enabled ? tr('เปิดใช้งาน', 'Enabled') : undefined}
    >
      {loading ? (
        <div className="flex items-center gap-2 py-2 text-[13px] text-[var(--ink-muted)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          {tr('กำลังตรวจสอบสถานะ…', 'Checking status…')}
        </div>
      ) : phase === 'setup' && setup ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 rounded-apple-widget bg-[var(--surface-grouped)] p-4 sm:flex-row sm:items-start">
            <div className="rounded-apple-md bg-white p-2.5 ring-1 ring-[var(--hairline)]">
              <QRCodeSVG
                value={setup.otpauth_uri}
                size={132}
                level="M"
                aria-label={tr('QR Code สำหรับเพิ่มบัญชีในแอป Authenticator', 'QR code for authenticator setup')}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                <Smartphone size={14} aria-hidden="true" />
                {tr(
                  'สแกนด้วย Google Authenticator / Microsoft Authenticator',
                  'Scan with Google Authenticator / Microsoft Authenticator',
                )}
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                {tr('สแกนไม่ได้? กรอกรหัสนี้ในแอปแทน', "Can't scan? Enter this setup key in your app")}
              </p>
              <code className="block select-all break-all rounded-apple-md bg-[var(--surface)] px-3 py-2 font-mono text-[12px] text-[var(--ink)] ring-1 ring-[var(--hairline)]">
                {setup.secret}
              </code>
            </div>
          </div>

          <InsetField
            id="totp-enable-code"
            label={tr('รหัส 6 หลักจากแอป', '6-digit code')}
            value={code}
            onChange={setCode}
            placeholder="123456"
            icon={<ShieldCheck size={16} aria-hidden="true" />}
            inputMode="numeric"
            autoComplete="one-time-code"
            hint={tr('รหัสจะเปลี่ยนทุก 30 วินาที', 'Code refreshes every 30s')}
          />

          {error && (
            <p className="flex items-start gap-1.5 text-[12px] font-medium text-[var(--danger-ink)]" role="alert">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center justify-center rounded-full px-5 py-2.5 text-[13px] font-bold text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--surface-subtle)] active:scale-[0.96]"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={confirmEnable}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50 active:scale-[0.96]"
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={14} aria-hidden="true" />
              )}
              {tr('ยืนยันและเปิดใช้งาน', 'Verify and enable')}
            </button>
          </div>
        </div>
      ) : phase === 'codes' ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-apple-widget bg-[var(--warning-soft)] p-3 text-[12px] leading-relaxed text-[var(--ink)]">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {tr(
                'เก็บรหัสสำรองเหล่านี้ไว้ให้ปลอดภัย — แต่ละรหัสใช้ได้ครั้งเดียว และจะแสดงเพียงครั้งนี้เท่านั้น ใช้แทนรหัสจากแอปเมื่อเครื่องหาย',
                'Keep these recovery codes safe — each works once and is only shown now in case you lose your device.',
              )}
            </span>
          </div>
          <ul className="grid grid-cols-2 gap-2 font-mono text-[13px] text-[var(--ink)] sm:grid-cols-2">
            {recoveryCodes.map((recovery) => (
              <li
                key={recovery}
                className="select-all rounded-apple-md bg-[var(--surface-grouped)] px-3 py-2 text-center ring-1 ring-[var(--hairline)]"
              >
                {recovery}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={copyRecoveryCodes}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--hairline-strong)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-colors duration-150 hover:bg-[var(--surface-subtle)] active:scale-[0.96]"
            >
              <Copy size={14} aria-hidden="true" />
              {tr('คัดลอกรหัสสำรอง', 'Copy recovery codes')}
            </button>
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-colors duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.96]"
            >
              {tr('บันทึกไว้แล้ว', 'Done')}
            </button>
          </div>
        </div>
      ) : enabled ? (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4 rounded-apple-widget bg-[var(--surface-grouped)] p-4">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--ink)]">
                {tr(
                  'เปิดใช้งานอยู่ — ต้องกรอกรหัสจากแอปทุกครั้งที่เข้าสู่ระบบ',
                  'Active — a code from your authenticator app is required at sign-in',
                )}
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                {tr(`รหัสสำรองคงเหลือ ${codesLeft} รหัส`, `${codesLeft} recovery code(s) remaining`)}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--success-ink)]">
              {tr('ปลอดภัย', 'Protected')}
            </span>
          </div>

          {phase === 'disable' ? (
            <div className="space-y-4">
              <InsetField
                id="totp-disable-password"
                label={tr('รหัสผ่านปัจจุบัน', 'Current password')}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={setPassword}
                placeholder={tr('กรอกรหัสผ่าน', 'Enter password')}
                icon={<ShieldCheck size={16} aria-hidden="true" />}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={tr(showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน', showPassword ? 'Hide password' : 'Show password')}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
                  >
                    {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                  </button>
                }
                autoComplete="current-password"
              />
              <InsetField
                id="totp-disable-code"
                label={tr('รหัส 6 หลักจากแอป', '6-digit code')}
                value={code}
                onChange={setCode}
                placeholder="123456"
                icon={<Smartphone size={16} aria-hidden="true" />}
                inputMode="numeric"
                autoComplete="one-time-code"
              />
              {error && (
                <p className="text-[12px] font-medium text-[var(--danger-ink)]" role="alert">
                  {error}
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={reset}
                  className="inline-flex items-center justify-center rounded-full px-5 py-2.5 text-[13px] font-bold text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--surface-subtle)] active:scale-[0.96]"
                >
                  {tr('ยกเลิก', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={confirmDisable}
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--danger)] px-6 py-2.5 text-[13px] font-bold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 active:scale-[0.96]"
                >
                  {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  {tr('ปิดการใช้งาน 2FA', 'Disable 2FA')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPhase('disable')}
                className="inline-flex items-center justify-center rounded-full border border-[var(--hairline-strong)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-colors duration-150 hover:bg-[var(--surface-subtle)] active:scale-[0.96]"
              >
                {tr('ปิดการใช้งาน', 'Disable')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">
            {tr(
              'เมื่อเปิดใช้งาน คุณจะต้องกรอกรหัส 6 หลักจากแอป Authenticator ควบคู่กับรหัสผ่านทุกครั้งที่เข้าสู่ระบบ',
              'Once enabled, you will enter a 6-digit code from your authenticator app along with your password on every sign-in.',
            )}
          </p>
          {error && (
            <p className="text-[12px] font-medium text-[var(--danger-ink)]" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={startSetup}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50 active:scale-[0.96]"
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck size={14} aria-hidden="true" />
              )}
              {tr('เปิดใช้งาน 2FA', 'Enable 2FA')}
            </button>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

export default SecurityCard;
