'use client';

import { useEffect, useState } from 'react';
import { Check, Mail, User } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { showError, showSuccess } from '@/utils/sweetalert';
import { useAuth } from '@/hooks/useAuth';
import type { AuthUser } from '@/types';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { InsetField, SectionCard } from './SectionCard';

/**
 * "ข้อมูลส่วนตัว" — the name/email form.
 *
 * Split out of the profile page so the account tab is one card with one job;
 * the page only passes the account in and hears about saved changes.
 */
export default function AccountDetailsCard({
  user,
  onUpdated,
}: {
  user: AuthUser | null;
  onUpdated: (patch: { name: string; email: string }) => void;
}) {
  const { updateUser } = useAuth();
  const { tr } = useI18n();
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // The session can arrive after the first paint, and a save from another card
  // can rename the account; follow the prop without clobbering what is typed.
  useEffect(() => {
    setName(user?.name || '');
    setEmail(user?.email || '');
  }, [user?.id, user?.name, user?.email]);

  const trimmedName = name.trim();
  const trimmedEmail = email.trim();
  const isDirty =
    trimmedName !== (user?.name || '').trim() ||
    trimmedEmail !== (user?.email || '').trim();

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isDirty) return;
    setIsSavingProfile(true);
    try {
      const response = await fetchWithAuth('/api/v1/profile/me', {
        method: 'PUT',
        body: JSON.stringify({ name: trimmedName, email: trimmedEmail }),
      });
      const data = await response.json();
      if (response.ok) {
        updateUser({ name: trimmedName, email: trimmedEmail });
        onUpdated({ name: trimmedName, email: trimmedEmail });
        window.dispatchEvent(new Event('user-profile-updated'));
        showSuccess(
          tr('สำเร็จ', 'Success'),
          data.message || tr('อัปเดตข้อมูลโปรไฟล์เรียบร้อยแล้ว!', 'Profile updated.'),
        );
      } else {
        showError(
          tr('เกิดข้อผิดพลาด', 'Error'),
          apiMessage(data, tr('เกิดข้อผิดพลาดในการอัปเดตโปรไฟล์', 'Could not update profile')),
        );
      }
    } catch (error) {
      console.error('Profile update error:', error);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้', 'Could not reach the server'),
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <SectionCard
      icon={<User size={18} aria-hidden="true" />}
      iconBg="bg-[var(--success-soft)]"
      iconColor="text-[var(--success-ink)]"
      iconRing="ring-[var(--success-soft)]"
      title={tr('ข้อมูลส่วนตัว', 'Account details')}
      subtitle={tr(
        'อัปเดตชื่อที่แสดงและอีเมลสำหรับใช้งานในระบบ',
        'Update your display name and sign-in email.',
      )}
    >
      <form onSubmit={handleUpdateProfile} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <InsetField
            id="profile-name"
            label={tr('ชื่อที่แสดง', 'Display name')}
            value={name}
            onChange={setName}
            placeholder={tr('เช่น สมชาย ใจดี', 'e.g. Alex Morgan')}
            icon={<User size={16} aria-hidden="true" />}
            required
          />
          <InsetField
            id="profile-email"
            label={tr('อีเมลสำหรับเข้าสู่ระบบ', 'Sign-in email')}
            type="email"
            value={email}
            onChange={setEmail}
            placeholder="name@company.com"
            icon={<Mail size={16} aria-hidden="true" />}
            required
            autoComplete="email"
          />
        </div>
        <div className="flex justify-end pt-1">
          <Button
            type="submit"
            variant="primary"
            size="md"
            pill
            loading={isSavingProfile}
            disabled={isSavingProfile || !isDirty}
            className="w-full px-6 font-bold sm:w-auto"
          >
            {!isSavingProfile && <Check size={14} aria-hidden="true" />}
            {isSavingProfile
              ? tr('กำลังบันทึก…', 'Saving…')
              : tr('บันทึกข้อมูลส่วนตัว', 'Save account details')}
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}
