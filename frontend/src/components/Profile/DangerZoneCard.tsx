'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertOctagon, Loader2, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showError, showSuccess } from '@/utils/sweetalert';
import { InsetField, SectionCard } from './SectionCard';

const CONFIRM_WORD = 'ลบบัญชี';

/**
 * PDPA right to erasure, from the account owner's side.
 *
 * The API (`DELETE /profile/me`) has existed since the security pass but only
 * an admin could reach a delete control, so a user asking for their data to be
 * removed had to ask someone else. The password is typed again here because the
 * backend demands it: a stolen session alone must not erase an account.
 */
export default function DangerZoneCard() {
  const router = useRouter();
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const confirmed = confirmation.trim() === CONFIRM_WORD;

  const close = () => {
    setOpen(false);
    setPassword('');
    setConfirmation('');
  };

  const handleDelete = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!password || !confirmed) return;

    setSubmitting(true);
    try {
      const response = await fetchWithAuth('/api/v1/profile/me', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        showError(tr('ลบบัญชีไม่สำเร็จ', 'Could not delete the account'), apiMessage(body, ''));
        return;
      }
      close();
      showSuccess(
        tr('ลบบัญชีแล้ว', 'Account deleted'),
        tr('ขอบคุณที่ใช้งาน ระบบจะพากลับไปหน้าเข้าสู่ระบบ', 'Thanks for using it. Signing you out.'),
      );
      // The server cleared its cookies; drop the client's copy before leaving.
      localStorage.removeItem('user');
      localStorage.removeItem('session_id');
      window.dispatchEvent(new Event('auth-logout'));
      router.replace('/login');
    } catch {
      showError(
        tr('เชื่อมต่อไม่ได้', 'Connection failed'),
        tr('ไม่สามารถติดต่อเซิร์ฟเวอร์ได้', 'Could not reach the server'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SectionCard
      icon={<AlertOctagon size={19} aria-hidden="true" />}
      iconBg="bg-[var(--danger-soft)]"
      iconColor="text-[var(--danger-ink)]"
      iconRing="ring-[var(--danger-soft)]"
      title={tr('ลบบัญชีของฉัน', 'Delete my account')}
      subtitle={tr(
        'ลบบัญชีและข้อมูลทั้งหมดของคุณอย่างถาวร',
        'Permanently remove your account and everything it holds',
      )}
    >
      <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
        {tr(
          'บัญชีจะถูกย้ายไปถังขยะเป็นเวลา 30 วัน กู้คืนได้โดยผู้ดูแลระบบ แล้วจึงถูกลบถาวร กล้อง รายรับรายจ่าย โน้ต และการตั้งค่าทั้งหมดจะหายไปด้วย — ดาวน์โหลดข้อมูลสำรองก่อนได้จาก “ข้อมูลและสำรอง”',
          'The account is moved to the trash for 30 days (an admin can restore it) and then erased for good. Cameras, finance entries, notes and settings go with it — export a copy first from “Data & backup”.',
        )}
      </p>
      <div className="mt-4">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--danger-soft)] px-4 py-2 text-[12.5px] font-semibold text-[var(--danger-ink)] ring-1 ring-[var(--danger-soft)] transition-all duration-150 hover:bg-[var(--danger)] hover:text-white active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
        >
          <Trash2 size={14} aria-hidden="true" />
          {tr('ลบบัญชีของฉัน', 'Delete my account')}
        </button>
      </div>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{tr('ยืนยันการลบบัญชี', 'Confirm account deletion')}</DialogTitle>
            <DialogDescription>
              {tr(
                'พิมพ์ “{word}” และรหัสผ่านของคุณเพื่อยืนยัน การกระทำนี้ย้อนกลับเองไม่ได้',
                'Type “{word}” and your password to confirm. You cannot undo this yourself.',
                { word: CONFIRM_WORD },
              )}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDelete}>
            <DialogBody className="space-y-3">
              <InsetField
                id="delete-account-confirm"
                label={tr('พิมพ์คำยืนยัน', 'Type the confirmation word')}
                value={confirmation}
                onChange={setConfirmation}
                placeholder={CONFIRM_WORD}
                icon={<AlertOctagon size={16} aria-hidden="true" />}
                autoComplete="off"
              />
              <InsetField
                id="delete-account-password"
                label={tr('รหัสผ่านปัจจุบัน', 'Current password')}
                type="password"
                value={password}
                onChange={setPassword}
                placeholder={tr('กรอกรหัสผ่านเพื่อยืนยัน', 'Enter your password')}
                icon={<Trash2 size={16} aria-hidden="true" />}
                autoComplete="current-password"
                required
              />
            </DialogBody>
            <DialogFooter>
              <button
                type="button"
                onClick={close}
                className="rounded-full px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)]"
              >
                {tr('ยกเลิก', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting || !password || !confirmed}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger)] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 size={13} aria-hidden="true" />
                )}
                {tr('ลบบัญชีถาวร', 'Delete account')}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}
