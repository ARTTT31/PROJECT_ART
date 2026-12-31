'use client';

import { useState } from 'react';
import { AtSign, CheckCircle2, Eye, EyeOff, Lock, Mail, ShieldAlert, User, UserPlus } from 'lucide-react';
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
import { InsetField } from '@/components/Profile/SectionCard';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';
import type { CreateUserForm } from './userManagementModel';

export default function UserCreatePanel({
  form,
  onFormChange,
  isSaving,
  onSave,
  onCancel,
}: {
  form: CreateUserForm;
  onFormChange: (patch: Partial<CreateUserForm>) => void;
  isSaving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { tr } = useI18n();
  const [showPassword, setShowPassword] = useState(false);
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
              <UserPlus size={18} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-[16px] font-bold tracking-tight text-[var(--ink)]">
                {tr('สร้างผู้ใช้งานใหม่', 'Create new user')}
              </DialogTitle>
              <DialogDescription className="text-[13px] text-[var(--ink-muted)]">
                {tr(
                  'บัญชีใช้งานได้ทันทีหลังสร้าง — แจ้งรหัสผ่านให้ผู้ใช้อย่างปลอดภัย',
                  'Account is active immediately — share the password securely.',
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogBody className="min-h-0 flex-1 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InsetField
                id="create-username"
                label={tr('ชื่อผู้ใช้ (Username) *', 'Username *')}
                value={form.username}
                onChange={(username) => onFormChange({ username })}
                placeholder={tr('อย่างน้อย 3 ตัวอักษร', 'At least 3 characters')}
                icon={<AtSign size={16} aria-hidden="true" />}
                autoComplete="off"
                required
              />
              <InsetField
                id="create-display-name"
                label={tr('ชื่อที่แสดง (Display name) *', 'Display name *')}
                value={form.display_name}
                onChange={(display_name) => onFormChange({ display_name })}
                placeholder={tr('ชื่อ-นามสกุล', 'Full name')}
                icon={<User size={16} aria-hidden="true" />}
                required
              />
              <InsetField
                id="create-email"
                type="email"
                label={tr('อีเมล *', 'Email *')}
                value={form.email}
                onChange={(email) => onFormChange({ email })}
                placeholder="name@example.com"
                icon={<Mail size={16} aria-hidden="true" />}
                autoComplete="off"
                required
              />
              <InsetField
                id="create-password"
                type={showPassword ? 'text' : 'password'}
                label={tr('รหัสผ่าน *', 'Password *')}
                value={form.password}
                onChange={(password) => onFormChange({ password })}
                placeholder={tr('อย่างน้อย 8 ตัวอักษร', 'At least 8 characters')}
                icon={<Lock size={16} aria-hidden="true" />}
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
                autoComplete="new-password"
                required
              />
            </div>

            <div>
              <span className="mb-2 ml-1 block text-[12px] font-bold text-[var(--ink-secondary)]">
                {tr('สิทธิ์การใช้งาน', 'Role')}
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(['user', 'admin'] as const).map((role) => {
                  const active = form.role === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        hapticTap();
                        onFormChange({ role });
                      }}
                      aria-pressed={active}
                      className={`group relative flex items-center gap-3 rounded-apple-lg p-3.5 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        active
                          ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                          : 'bg-[var(--surface-subtle)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
                          active
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--surface-chip)] text-[var(--ink-faint)]'
                        }`}
                      >
                        {role === 'admin' ? (
                          <ShieldAlert size={18} aria-hidden="true" />
                        ) : (
                          <User size={18} aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 pr-5">
                        <span className="block text-[13.5px] font-semibold text-[var(--ink)]">
                          {role === 'admin'
                            ? tr('ผู้ดูแลระบบ (Admin)', 'Admin')
                            : tr('ผู้ใช้งานทั่วไป (User)', 'User')}
                        </span>
                        <span className="mt-0.5 block text-[12px] leading-snug text-[var(--ink-muted)]">
                          {role === 'admin'
                            ? tr('จัดการระบบทั้งหมดได้', 'Full system administration access')
                            : tr('เข้าถึงเฉพาะฟีเจอร์ที่อนุญาต', 'Access granted workspace pages only')}
                        </span>
                      </div>
                      {active && (
                        <CheckCircle2
                          size={18}
                          aria-hidden="true"
                          className="absolute right-3.5 top-3.5 text-[var(--accent-text)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="rounded-apple-lg bg-[var(--surface-subtle)] px-4 py-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'ผู้ใช้ใหม่จะได้สิทธิ์หน้าตามค่าเริ่มต้นของระบบ — การเปิด/ปิดหน้าทั้ง workspace ตั้งค่าได้ที่การ์ด “เปิด/ปิดหน้าใช้งาน”',
                'New users receive default workspace page access — manage global availability in the Page availability card.',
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
              type="submit"
              variant="primary"
              size="md"
              pill
              loading={isSaving}
              disabled={isSaving}
              className="w-full px-6 font-bold sm:w-auto"
            >
              {!isSaving && <UserPlus size={14} aria-hidden="true" />}
              {isSaving ? tr('กำลังสร้าง...', 'Creating...') : tr('สร้างผู้ใช้', 'Create user')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
