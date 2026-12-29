'use client';

import { Check, CheckCircle2, Edit, ShieldAlert, User } from 'lucide-react';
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
import Switch from '@/components/ui/Switch';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';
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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !isSaving) onCancel();
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-3 pr-8">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Edit size={18} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="truncate text-[16px] font-bold tracking-tight text-[var(--ink)]">
                {tr(`แก้ไขผู้ใช้งาน: ${user.name}`, `Edit user: ${user.name}`)}
              </DialogTitle>
              <DialogDescription className="truncate text-[12.5px] text-[var(--ink-muted)]">
                {user.email || user.username}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="min-h-0 flex-1 space-y-5">
          {/* Status */}
          <div>
            <span className="mb-2 ml-1 block text-[12px] font-bold text-[var(--ink-secondary)]">
              {tr('สถานะการใช้งาน', 'Account status')}
            </span>
            <div className="ios-grouped-list flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-[var(--ink)]">
                  {tr('เปิดใช้งานบัญชี', 'Account active')}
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
            <span className="mb-2 ml-1 block text-[12px] font-bold text-[var(--ink-secondary)]">
              {tr('ความปลอดภัย (2FA)', 'Security (2FA)')}
            </span>
            <div className="ios-grouped-list flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-[var(--ink)]">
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
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  pill
                  loading={resettingTwoFactorId === user.id}
                  disabled={currentUserId === user.id || resettingTwoFactorId === user.id}
                  onClick={() => onResetTwoFactor(user)}
                  title={
                    currentUserId === user.id
                      ? tr('ปิด 2FA ของตัวเองได้ที่หน้าตั้งค่าความปลอดภัย', 'Disable your own 2FA under profile security settings')
                      : tr('ล้างรหัส 2FA ของบัญชีนี้', 'Clear 2FA secrets for this account')
                  }
                  className="shrink-0 font-bold"
                >
                  {resettingTwoFactorId !== user.id && <ShieldAlert size={12} aria-hidden="true" />}
                  {tr('รีเซ็ต 2FA', 'Reset 2FA')}
                </Button>
              )}
            </div>
          </div>

          {/* Role */}
          <div>
            <span className="mb-2 ml-1 block text-[12px] font-bold text-[var(--ink-secondary)]">
              {tr('สิทธิ์การใช้งาน', 'Role')}
            </span>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={role === 'user'}
                onClick={() => {
                  hapticTap();
                  onRoleChange('user');
                }}
                className={`group relative flex items-start gap-3 rounded-apple-lg p-3.5 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  role === 'user'
                    ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                    : 'bg-[var(--surface-subtle)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
                    role === 'user'
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--surface-chip)] text-[var(--ink-faint)] group-hover:text-[var(--ink-muted)]'
                  }`}
                >
                  <User size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0 pr-5">
                  <span
                    className={`block text-[13.5px] font-semibold transition-colors ${
                      role === 'user' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {tr('ผู้ใช้งานทั่วไป (User)', 'User')}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--ink-muted)]">
                    {tr('เข้าถึงเฉพาะฟีเจอร์ที่อนุญาต', 'Access granted workspace pages only')}
                  </span>
                </div>
                {role === 'user' && (
                  <CheckCircle2
                    size={18}
                    aria-hidden="true"
                    className="absolute right-3.5 top-3.5 text-[var(--accent-text)] animate-in zoom-in duration-150"
                  />
                )}
              </button>

              <button
                type="button"
                aria-pressed={role === 'admin'}
                onClick={() => {
                  hapticTap();
                  onRoleChange('admin');
                }}
                className={`group relative flex items-start gap-3 rounded-apple-lg p-3.5 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--info-ink)] ${
                  role === 'admin'
                    ? 'bg-[var(--surface)] ring-2 ring-[var(--info-ink)]'
                    : 'bg-[var(--surface-subtle)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
                    role === 'admin'
                      ? 'bg-[var(--info-ink)] text-white'
                      : 'bg-[var(--surface-chip)] text-[var(--ink-faint)] group-hover:text-[var(--ink-muted)]'
                  }`}
                >
                  <ShieldAlert size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0 pr-5">
                  <span
                    className={`block text-[13.5px] font-semibold transition-colors ${
                      role === 'admin' ? 'text-[var(--info-ink)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {tr('ผู้ดูแลระบบ (Admin)', 'Admin')}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--ink-muted)]">
                    {tr('จัดการระบบทั้งหมดได้', 'Full system administration access')}
                  </span>
                </div>
                {role === 'admin' && (
                  <CheckCircle2
                    size={18}
                    aria-hidden="true"
                    className="absolute right-3.5 top-3.5 text-[var(--info-ink)] animate-in zoom-in duration-150"
                  />
                )}
              </button>
            </div>
          </div>

          <p className="rounded-apple-lg bg-[var(--surface-subtle)] px-4 py-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
            {tr(
              'การเปิด/ปิดหน้าของทั้ง workspace ตั้งค่าได้ที่การ์ด “เปิด/ปิดหน้าใช้งาน” ด้านบนของหน้าจัดการระบบ',
              'Workspace-wide page availability is configured in the Page availability card above.',
            )}
          </p>
        </DialogBody>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button
            variant="secondary"
            size="md"
            pill
            onClick={onCancel}
            disabled={isSaving}
            className="w-full px-5 font-semibold sm:w-auto"
          >
            {tr('ยกเลิก', 'Cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            pill
            loading={isSaving}
            disabled={isSaving}
            onClick={onSave}
            className="w-full px-6 font-bold sm:w-auto"
          >
            {!isSaving && <Check size={14} aria-hidden="true" />}
            {isSaving ? tr('กำลังบันทึก...', 'Saving...') : tr('บันทึกการแก้ไข', 'Save changes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
