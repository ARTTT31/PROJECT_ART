'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Mail } from 'lucide-react';
import AuthPageShell from '@/components/Auth/AuthPageShell';
import { getApiBaseUrl } from '@/lib/api/apiBase';
import { useI18n } from '@/lib/i18n/I18nProvider';
import '@/styles/auth.css';

const apiBaseUrl = getApiBaseUrl();
const VERIFY_ENDPOINT = `${apiBaseUrl}/api/v1/auth/verify-email`;
const RESEND_ENDPOINT = `${apiBaseUrl}/api/v1/auth/resend-verification`;

type VerifyState = 'checking' | 'verifying' | 'success' | 'error';

export default function VerifyEmailPage() {
  const { tr } = useI18n();
  const [state, setState] = useState<VerifyState>('checking');
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendDone, setResendDone] = useState(false);
  const [resendError, setResendError] = useState('');
  const startedRef = useRef(false);

  const handleResend = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = resendEmail.trim();
    if (!trimmed || resending) return;
    setResending(true);
    setResendError('');
    try {
      const response = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: trimmed }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(
          body.detail ||
            tr('ส่งอีเมลยืนยันไม่สำเร็จ กรุณาลองใหม่', 'Could not send verification email. Please try again.'),
        );
      }
      setResendDone(true);
    } catch (err) {
      setResendError(
        err instanceof Error
          ? err.message
          : tr('ส่งอีเมลยืนยันไม่สำเร็จ กรุณาลองใหม่', 'Could not send verification email. Please try again.'),
      );
    } finally {
      setResending(false);
    }
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setState('error');
      setMessage(
        tr(
          'ลิงก์ยืนยันอีเมลไม่ถูกต้องหรือหมดอายุ กรุณาติดต่อผู้ดูแลระบบ',
          'This verification link is invalid or has expired. Please contact your administrator',
        ),
      );
      return;
    }

    setState('verifying');
    fetch(VERIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            body.detail ||
              tr(
                'ลิงก์ยืนยันอีเมลไม่ถูกต้องหรือหมดอายุ กรุณาติดต่อผู้ดูแลระบบ',
                'This verification link is invalid or has expired. Please contact your administrator',
              ),
          );
        }
        setState('success');
      })
      .catch((error: Error) => {
        setState('error');
        setMessage(error.message);
      });
  }, [tr]);

  return (
    <AuthPageShell tagline={tr('ยืนยันอีเมลของคุณ', 'Verify your email')}>
      <div className="login-form">
        {(state === 'checking' || state === 'verifying') && (
          <div
            role="status"
            aria-live="polite"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              padding: '20px 0',
            }}
          >
            <Loader2 size={26} className="login-submit-spinner" aria-hidden="true" />
            <span className="text-[var(--ink-tertiary)]" style={{ fontSize: 14 }}>
              {tr('กำลังยืนยันอีเมล...', 'Verifying email…')}
            </span>
          </div>
        )}

        {state === 'success' && (
          <div className="login-notice" role="status" aria-live="polite">
            <span className="login-notice-title">
              <CheckCircle2 size={16} aria-hidden="true" style={{ verticalAlign: '-2px' }} />{' '}
              {tr('ยืนยันอีเมลสำเร็จ', 'Email verified')}
            </span>
            {tr('บัญชีของคุณพร้อมใช้งานแล้ว เข้าสู่ระบบได้เลย', 'Your account is ready. You can sign in now.')}
          </div>
        )}

        {state === 'error' && (
          <div role="alert" aria-live="polite" className="login-error">
            <AlertCircle size={16} aria-hidden="true" className="login-error-icon" />
            {message}
          </div>
        )}

        {state === 'success' ? (
          <Link href="/login" className="login-submit" style={{ textDecoration: 'none' }}>
            <span>{tr('ไปหน้าเข้าสู่ระบบ', 'Go to sign in')}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        ) : (
          state === 'error' && (
            <>
              {resendDone ? (
                <div className="login-notice" role="status" aria-live="polite">
                  <span className="login-notice-title">
                    <CheckCircle2 size={16} aria-hidden="true" style={{ verticalAlign: '-2px' }} />{' '}
                    {tr('ส่งลิงก์ใหม่แล้ว', 'Link sent')}
                  </span>
                  {tr(
                    'หากอีเมลนี้ยังไม่ได้ยืนยัน เราได้ส่งลิงก์ยืนยันฉบับใหม่ให้แล้ว กรุณาตรวจกล่องจดหมาย',
                    'If this email is still unverified, we sent a new verification link. Please check your inbox.',
                  )}
                </div>
              ) : (
                <form onSubmit={handleResend} className="space-y-3 border-t border-[var(--hairline)] pt-4">
                  <label htmlFor="resend-verify-email" className="login-field">
                    <span>{tr('ขอลิงก์ยืนยันอีเมลใหม่', 'Request a new verification link')}</span>
                    <div className="login-input-wrap">
                      <Mail size={18} aria-hidden="true" />
                      <input
                        id="resend-verify-email"
                        type="email"
                        value={resendEmail}
                        onChange={(event) => setResendEmail(event.target.value)}
                        placeholder="name@example.com"
                        required
                        autoComplete="email"
                        disabled={resending}
                      />
                    </div>
                  </label>
                  {resendError && (
                    <div role="alert" aria-live="polite" className="login-error">
                      <AlertCircle size={16} aria-hidden="true" className="login-error-icon" />
                      {resendError}
                    </div>
                  )}
                  <button type="submit" disabled={resending || !resendEmail.trim()} className="login-submit">
                    {resending ? (
                      <>
                        <Loader2 size={18} className="login-submit-spinner" aria-hidden="true" />
                        <span>{tr('กำลังส่ง...', 'Sending…')}</span>
                      </>
                    ) : (
                      <>
                        <span>{tr('ส่งลิงก์ยืนยันอีกครั้ง', 'Resend verification email')}</span>
                        <ArrowRight size={18} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}
              <Link
                href="/login"
                className="login-switch"
                style={{ textAlign: 'center', textDecoration: 'none' }}
              >
                {tr('กลับไปหน้าเข้าสู่ระบบ', 'Back to sign in')}
              </Link>
            </>
          )
        )}
      </div>
    </AuthPageShell>
  );
}
