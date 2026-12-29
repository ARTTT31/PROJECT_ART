'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CheckCircle2, Circle, Eye, EyeOff, Info, KeyRound, Lock, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { hapticTap } from '@/utils/haptics';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { isStepUpRequired } from '@/lib/api/stepUp';
import { useStepUp } from '@/components/Auth/useStepUp';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showError, showSuccess, showToast } from '@/utils/sweetalert';
import type { AuthUser } from '@/types';
import { InsetField, SectionCard } from './SectionCard';

/**
 * "รหัสผ่าน & ความปลอดภัย" — the self-service password change.
 *
 * The strength meter and its live checklist live here with the form, so the
 * account tab can stay a thin composition of cards.
 */
export default function PasswordCard({ user }: { user: AuthUser | null }) {
  const { tr } = useI18n();
  const router = useRouter();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStrength, setPasswordStrength] = useState(0);
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const { promptStepUp, stepUpDialog } = useStepUp();

  useEffect(() => {
    if (!newPassword) {
      setPasswordStrength(0);
      return;
    }
    let strength = 0;
    if (newPassword.length >= 8) strength++;
    if (newPassword.length >= 12) strength++;
    if (/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)) strength++;
    if (/\d/.test(newPassword)) strength++;
    if (/[^a-zA-Z0-9]/.test(newPassword)) strength++;
    setPasswordStrength(strength);
  }, [newPassword]);

  const strengthMeta = getStrengthLabel(passwordStrength, tr);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword) {
      showToast(tr('กรุณากรอกรหัสผ่านปัจจุบัน', 'Please enter your current password'), 'warning');
      return;
    }
    if (!newPassword) {
      showToast(tr('กรุณากรอกรหัสผ่านใหม่', 'Please enter a new password'), 'warning');
      return;
    }
    if (newPassword.length < 8) {
      showToast(
        tr('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร', 'New password must be at least 8 characters'),
        'warning',
      );
      return;
    }
    if (!confirmPassword) {
      showToast(tr('กรุณากรอกยืนยันรหัสผ่านใหม่', 'Please confirm your new password'), 'warning');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast(
        tr('รหัสผ่านยืนยันไม่ตรงกับรหัสผ่านใหม่', 'Confirmation password does not match'),
        'warning',
      );
      return;
    }
    if (passwordStrength < 3) {
      showToast(
        tr(
          'รหัสผ่านยังไม่แข็งแรงพอ กรุณาเพิ่มตัวเลขหรืออักขระพิเศษ',
          'Password is too weak — add numbers or special characters',
        ),
        'warning',
      );
      return;
    }
    if (!user) {
      showError(tr('เซสชันหมดอายุ', 'Session expired'), tr('กรุณาเข้าสู่ระบบใหม่', 'Please sign in again'));
      router.push('/login');
      return;
    }

    setIsChangingPassword(true);
    try {
      const send = () =>
        fetchWithAuth('/api/v1/profile/change-password', {
          method: 'POST',
          body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
        });

      let response = await send();
      let data = await response.json().catch(() => null);
      // A 2FA account has to type its code again: a borrowed session must not be
      // able to rotate the password and lock the real owner out.
      if (response.status === 403 && isStepUpRequired(data)) {
        if (!(await promptStepUp())) return;
        response = await send();
        data = await response.json().catch(() => null);
      }
      if (response.ok) {
        showSuccess(
          tr('สำเร็จ', 'Success'),
          data.message || tr('เปลี่ยนรหัสผ่านใหม่สำเร็จแล้ว!', 'Password changed successfully.'),
        );
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        showError(
          tr('เกิดข้อผิดพลาด', 'Error'),
          apiMessage(data, tr('เกิดข้อผิดพลาดในการเปลี่ยนรหัสผ่าน', 'Could not change password')),
        );
      }
    } catch (error) {
      console.error('Password change error:', error);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้', 'Could not reach the server'),
      );
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <SectionCard
      icon={<Lock size={18} aria-hidden="true" />}
      iconBg="bg-[var(--danger-soft)]"
      iconColor="text-[var(--danger-ink)]"
      iconRing="ring-[var(--danger-soft)]"
      title={tr('รหัสผ่าน & ความปลอดภัย', 'Password & Security')}
      subtitle={tr('เปลี่ยนรหัสผ่านเพื่อความปลอดภัยของบัญชีคุณ', 'Update your password to keep your account secure')}
    >
      {stepUpDialog}
      <form onSubmit={handleChangePassword} className="space-y-4">
        <InsetField
          id="current-password"
          label={tr('รหัสผ่านปัจจุบัน', 'Current password')}
          type={showOldPassword ? 'text' : 'password'}
          value={oldPassword}
          onChange={setOldPassword}
          placeholder={tr('กรอกรหัสผ่านปัจจุบัน', 'Enter current password')}
          icon={<Lock size={16} aria-hidden="true" />}
          autoComplete="current-password"
          trailing={
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setShowOldPassword(!showOldPassword);
              }}
              className="p-1.5 text-[var(--ink-faint)] hover:text-[var(--ink-secondary)] transition-colors"
              aria-label={
                showOldPassword ? tr('ซ่อนรหัสผ่าน', 'Hide password') : tr('แสดงรหัสผ่าน', 'Show password')
              }
            >
              {showOldPassword ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          }
        />
        <InsetField
          id="new-password"
          label={tr('รหัสผ่านใหม่', 'New password')}
          type={showNewPassword ? 'text' : 'password'}
          value={newPassword}
          onChange={setNewPassword}
          placeholder={tr('อย่างน้อย 8 ตัวอักษร', 'At least 8 characters')}
          icon={<KeyRound size={16} aria-hidden="true" />}
          autoComplete="new-password"
          trailing={
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setShowNewPassword(!showNewPassword);
              }}
              className="p-1.5 text-[var(--ink-faint)] hover:text-[var(--ink-secondary)] transition-colors"
              aria-label={
                showNewPassword ? tr('ซ่อนรหัสผ่าน', 'Hide password') : tr('แสดงรหัสผ่าน', 'Show password')
              }
            >
              {showNewPassword ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          }
        />

        {/* Strength Meter */}
        {newPassword && (
          <div className="-mt-1 rounded-apple-lg bg-[var(--surface-subtle)] p-3.5 ring-1 ring-[var(--hairline)]">
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <span className="text-[var(--ink-muted)]">{tr('ระดับความปลอดภัย', 'Strength')}</span>
              <span className={`font-bold ${strengthMeta.text}`}>{strengthMeta.label}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-chip)]">
              <div
                className={`h-full transition-all duration-300 ${strengthMeta.color}`}
                style={{ width: `${Math.min(100, (passwordStrength / 5) * 100)}%` }}
              />
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
              <span className={`inline-flex items-center gap-1 ${newPassword.length >= 8 ? 'text-[var(--success-ink)] font-semibold' : ''}`}>
                {newPassword.length >= 8 ? <CheckCircle2 size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                {tr('อย่างน้อย 8 ตัวอักษร', 'At least 8 characters')}
              </span>
              <span
                className={`inline-flex items-center gap-1 ${
                  /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)
                    ? 'text-[var(--success-ink)] font-semibold'
                    : ''
                }`}
              >
                {/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) ? <CheckCircle2 size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                {tr('พิมพ์เล็ก+ใหญ่', 'Upper & lowercase')}
              </span>
              <span className={`inline-flex items-center gap-1 ${newPassword.length >= 12 ? 'text-[var(--success-ink)] font-semibold' : ''}`}>
                {newPassword.length >= 12 ? <CheckCircle2 size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                {tr('12 ตัวอักษรขึ้นไป', '12+ characters')}
              </span>
              <span className={`inline-flex items-center gap-1 ${/\d/.test(newPassword) ? 'text-[var(--success-ink)] font-semibold' : ''}`}>
                {/\d/.test(newPassword) ? <CheckCircle2 size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                {tr('มีตัวเลข', 'Includes a number')}
              </span>
              <span
                className={`inline-flex items-center gap-1 col-span-2 ${
                  /[^a-zA-Z0-9]/.test(newPassword)
                    ? 'text-[var(--success-ink)] font-semibold'
                    : ''
                }`}
              >
                {/[^a-zA-Z0-9]/.test(newPassword) ? <CheckCircle2 size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                {tr('มีอักขระพิเศษ (!@#$%)', 'Special character (!@#$%)')}
              </span>
            </div>
          </div>
        )}

        <InsetField
          id="confirm-new-password"
          label={tr('ยืนยันรหัสผ่านใหม่', 'Confirm new password')}
          type={showConfirmPassword ? 'text' : 'password'}
          value={confirmPassword}
          onChange={setConfirmPassword}
          placeholder={tr('กรอกรหัสผ่านใหม่อีกครั้ง', 'Re-enter new password')}
          icon={<KeyRound size={16} aria-hidden="true" />}
          autoComplete="new-password"
          trailing={
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setShowConfirmPassword(!showConfirmPassword);
              }}
              className="p-1.5 text-[var(--ink-faint)] hover:text-[var(--ink-secondary)] transition-colors"
              aria-label={
                showConfirmPassword
                  ? tr('ซ่อนรหัสผ่าน', 'Hide password')
                  : tr('แสดงรหัสผ่าน', 'Show password')
              }
            >
              {showConfirmPassword ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          }
        />

        {confirmPassword && (
          <div
            className={`-mt-1 flex items-center gap-1.5 rounded-apple-lg px-3 py-2 text-[12px] font-semibold ring-1 ${
              newPassword === confirmPassword
                ? 'bg-[var(--success-soft)] text-[var(--success-ink)] ring-[var(--success-soft)]'
                : 'bg-[var(--danger-soft)] text-[var(--danger-ink)] ring-[var(--danger-soft)]'
            }`}
          >
            {newPassword === confirmPassword ? (
              <>
                <Check size={14} aria-hidden="true" /> {tr('รหัสผ่านยืนยันตรงกัน', 'Passwords match')}
              </>
            ) : (
              <>
                <Info size={14} aria-hidden="true" /> {tr('รหัสผ่านยืนยันยังไม่ตรงกัน', 'Passwords do not match')}
              </>
            )}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            pill
            loading={isChangingPassword}
            disabled={isChangingPassword}
            className="w-full px-6 font-bold sm:w-auto"
          >
            {!isChangingPassword && <Save size={14} aria-hidden="true" />}
            {isChangingPassword ? tr('กำลังบันทึก…', 'Saving…') : tr('อัปเดตรหัสผ่านใหม่', 'Update password')}
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

function getStrengthLabel(strength: number, tr: (th: string, en: string) => string) {
  if (strength <= 1) return { label: tr('อ่อนแอ', 'Weak'), color: 'bg-[var(--danger)]', text: 'text-[var(--danger-ink)]' };
  if (strength === 2) return { label: tr('ปานกลาง', 'Fair'), color: 'bg-[var(--warning)]', text: 'text-[var(--warning-ink)]' };
  if (strength === 3) return { label: tr('ดี', 'Good'), color: 'bg-[var(--success)]', text: 'text-[var(--success-ink)]' };
  if (strength === 4) return { label: tr('แข็งแรง', 'Strong'), color: 'bg-[var(--success)]', text: 'text-[var(--success-ink)]' };
  return { label: tr('ปลอดภัยสูง', 'Very strong'), color: 'bg-[var(--success)]', text: 'text-[var(--success-ink)]' };
}
