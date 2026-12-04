'use client';

import { Check, CheckCircle2, Edit, Loader2, ShieldAlert, User, X } from 'lucide-react';
import Switch from '@/components/ui/Switch';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { AdminUser } from './userManagementModel';

export default function UserEditPanel({
  user,
  currentUserId,
  role,
  onRoleChange,
  isActive,
  onIsActiveChange,
  isSaving,
  resettingTwoFactorId,
  onSave,
  onCancel,
  onResetTwoFactor,
}: {
  user: AdminUser;
  currentUserId?: number | null;
  role: string;
  onRoleChange: (role: string) => void;
  isActive: boolean;
  onIsActiveChange: (active: boolean) => void;
  isSaving: boolean;
  resettingTwoFactorId: number | null;
  onSave: () => void;
  onCancel: () => void;
  onResetTwoFactor: (user: AdminUser) => void;
}) {
  const { tr } = useI18n();
  return (
    <div className="overflow-hidden rounded-apple-lg bg-[var(--surface)] ring-1 ring-[var(--hairline)]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-6 py-5">
        <div className="flex items-center gap-3 mb-3 sm:mb-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Edit size={18} aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[15px] font-bold tracking-tight text-[var(--ink)]">
              {tr(`แก้ไขผู้ใช้งาน: ${user.name}`, `Edit user: ${user.name}`)}
            </h3>
            <p className="text-[13px] text-[var(--ink-muted)]">{user.email || user.username}</p>
          </div>
        </div>
        <button
          onClick={onCancel}
          aria-label={tr('ปิดการแก้ไขผู้ใช้', 'Close edit user panel')}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-chip)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip-2)] self-end sm:self-auto"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="p-6 space-y-6">
        {/* Status */}
        <div>
          <span className="mb-2 block text-[12px] font-bold tracking-wide uppercase text-[var(--ink-muted)]">
            {tr('สถานะการใช้งาน', 'Account status')}
          </span>
          <div className="flex items-center justify-between gap-4 rounded-apple-lg bg-[var(--surface-subtle)] p-4 ring-1 ring-[var(--hairline)]">
            <div className="min-w-0">
              <span className="block text-[14px] font-semibold text-[var(--ink)]">
                {tr('เปิดใช้งานบัญชี (Active)', 'Account active')}
              </span>
              <span className="block text-[12px] text-[var(--ink-muted)]">
                {tr('ผู้ใช้สามารถเข้าสู่ระบบและใช้งานได้ตามปกติ', 'User can sign in and access enabled workspace features')}
              </span>
            </div>
            <Switch
              checked={isActive}
              onChange={onIsActiveChange}
              label={tr('เปิดใช้งานบัญชีนี้', 'Enable this account')}
            />
          </div>
        </div>

        {/* Two-factor authentication */}
        <div>
          <span className="mb-2 block text-[12px] font-bold tracking-wide uppercase text-[var(--ink-muted)]">
            {tr('ความปลอดภัย (2FA)', 'Security (2FA)')}
          </span>
          <div className="flex flex-col gap-3 rounded-apple-lg bg-[var(--surface-subtle)] p-4 ring-1 ring-[var(--hairline)] sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="block text-[14px] font-semibold text-[var(--ink)]">
                {user.two_factor_enabled
                  ? tr('เปิดใช้งานการยืนยันสองขั้นตอน', 'Two-factor authentication enabled')
                  : tr('ยังไม่ได้เปิดใช้งาน 2FA', '2FA not enabled')}
              </span>
              <span className="block text-[12px] text-[var(--ink-muted)]">
                {user.two_factor_enabled
                  ? tr(
                      'ใช้เมื่อผู้ใช้ทำเครื่องและรหัสสำรองหาย — การรีเซ็ตจะล้างรหัสทั้งหมด',
                      'Use if the user lost both device and recovery codes — clears all 2FA secrets',
                    )
                  : tr('บัญชีนี้เข้าสู่ระบบด้วยรหัสผ่านเพียงอย่างเดียว', 'Signs in with password only')}
              </span>
            </div>
            {user.two_factor_enabled && (
              <button
                type="button"
                onClick={() => onResetTwoFactor(user)}
                disabled={currentUserId === user.id || resettingTwoFactorId === user.id}
                title={
                  currentUserId === user.id
                    ? tr('ปิด 2FA ของตัวเองได้ที่หน้าตั้งค่าความปลอดภัย', 'Disable your own 2FA under profile security settings')
                    : tr('ล้างรหัส 2FA ของบัญชีนี้', 'Clear 2FA secrets for this account')
                }
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)] transition-all duration-150 hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {resettingTwoFactorId === user.id ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldAlert size={12} aria-hidden="true" />
                )}
                {tr('รีเซ็ต 2FA', 'Reset 2FA')}
              </button>
            )}
          </div>
        </div>

        {/* Role */}
        <div>
          <span className="mb-2 block text-[12px] font-bold tracking-wide uppercase text-[var(--ink-muted)]">
            {tr('สิทธิ์การใช้งาน (Role)', 'Role')}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* User Role Card */}
            <div
              onClick={() => onRoleChange('user')}
              className={`group relative flex cursor-pointer items-start gap-3 rounded-apple-lg p-4 transition-all duration-200 ${
                role === 'user'
                  ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                  : 'bg-[var(--surface-subtle)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
                  role === 'user'
                    ? 'bg-[var(--accent)] text-white scale-110'
                    : 'bg-[var(--surface-chip)] text-[var(--ink-faint)] group-hover:text-[var(--ink-muted)]'
                }`}
              >
                <User size={18} aria-hidden="true" />
              </div>
              <div>
                <span
                  className={`block text-[14px] font-semibold transition-colors ${
                    role === 'user' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {tr('ผู้ใช้งานทั่วไป (User)', 'User')}
                </span>
                <span className="block mt-0.5 text-[12px] text-[var(--ink-muted)] leading-relaxed">
                  {tr('เข้าถึงเฉพาะฟีเจอร์ที่ได้รับอนุญาต', 'Access granted workspace pages only')}
                </span>
              </div>
              {role === 'user' && (
                <div className="absolute right-4 top-4 text-[var(--accent-text)] animate-in zoom-in duration-200">
                  <CheckCircle2 size={20} aria-hidden="true" />
                </div>
              )}
            </div>

            {/* Admin Role Card */}
            <div
              onClick={() => onRoleChange('admin')}
              className={`group relative flex cursor-pointer items-start gap-3 rounded-apple-lg p-4 transition-all duration-200 ${
                role === 'admin'
                  ? 'bg-[var(--surface)] ring-2 ring-[var(--info-soft)]'
                  : 'bg-[var(--surface-subtle)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
                  role === 'admin'
                    ? 'bg-[var(--info-ink)] text-white scale-110'
                    : 'bg-[var(--surface-chip)] text-[var(--ink-faint)] group-hover:text-[var(--ink-muted)]'
                }`}
              >
                <ShieldAlert size={18} aria-hidden="true" />
              </div>
              <div>
                <span
                  className={`block text-[14px] font-semibold transition-colors ${
                    role === 'admin' ? 'text-[var(--info-ink)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {tr('ผู้ดูแลระบบ (Admin)', 'Admin')}
                </span>
                <span className="block mt-0.5 text-[12px] text-[var(--ink-muted)] leading-relaxed">
                  {tr('มีสิทธิ์สูงสุดในการจัดการระบบทั้งหมด', 'Full system administration access')}
                </span>
              </div>
              {role === 'admin' && (
                <div className="absolute right-4 top-4 text-[var(--info-ink)] animate-in zoom-in duration-200">
                  <CheckCircle2 size={20} aria-hidden="true" />
                </div>
              )}
            </div>
          </div>
        </div>

        <p className="rounded-apple-lg bg-[var(--surface-subtle)] px-4 py-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
          {tr(
            'การเปิด/ปิดหน้าของทั้ง workspace ตั้งค่าได้ที่การ์ด “เปิด/ปิดหน้าใช้งาน” ด้านบนของหน้าจัดการระบบ',
            'Workspace-wide page availability is configured in the Page availability card above.',
          )}
        </p>
      </div>

      <div className="border-t border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-6 py-4 flex flex-col-reverse sm:flex-row justify-end gap-3">
        <button
          onClick={onCancel}
          className="w-full sm:w-auto rounded-full bg-[var(--surface-grouped)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-[0.95]"
        >
          {tr('ยกเลิก', 'Cancel')}
        </button>
        <button
          onClick={onSave}
          disabled={isSaving}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.95] disabled:opacity-50"
        >
          {isSaving ? (
            tr('กำลังบันทึก...', 'Saving...')
          ) : (
            <>
              <Check size={14} aria-hidden="true" /> {tr('บันทึกการแก้ไข', 'Save changes')}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
