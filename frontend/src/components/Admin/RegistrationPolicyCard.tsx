'use client';

import { useEffect, useState } from 'react';
import { Check, Globe, Info, Loader2, Lock, Save, ShieldCheck, UserPlus } from 'lucide-react';
import { SectionCard } from '@/components/Profile/SectionCard';
import { useBranding } from '@/context/BrandingContext';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showError, showSuccess } from '@/utils/sweetalert';

const REGISTRATION_OPTIONS = [
  {
    value: 'approval',
    icon: ShieldCheck,
    label: 'ต้องรอแอดมินอนุมัติ',
    labelEn: 'Admin approval required',
    desc: 'สมัครได้ทันที แต่แอดมินต้องกดอนุมัติก่อนจึงจะเข้าใช้งานได้',
    descEn: 'Anyone can register, but an admin must approve before sign-in',
  },
  {
    value: 'open',
    icon: Globe,
    label: 'เปิดรับสมัครอิสระ',
    labelEn: 'Open registration',
    desc: 'สมัครแล้วสามารถเข้าสู่ระบบและเริ่มใช้งานได้ทันที',
    descEn: 'New accounts can sign in and start immediately',
  },
  {
    value: 'closed',
    icon: Lock,
    label: 'ปิดรับสมัคร',
    labelEn: 'Closed',
    desc: 'ไม่อนุญาตให้บุคคลภายนอกสมัคร (แอดมินต้องสร้างให้เท่านั้น)',
    descEn: 'Self-registration disabled (admins create accounts only)',
  },
];

/**
 * Sign-up policy for the whole workspace. Styled to match the visual card
 * pickers on /profile (ring-2 accent selection + crisp icon badges).
 */
export function RegistrationPolicyCard() {
  const { tr } = useI18n();
  const { registrationMode, updateBranding } = useBranding();
  const [mode, setMode] = useState(registrationMode || 'approval');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setMode(registrationMode || 'approval');
  }, [registrationMode]);

  const handleSave = async () => {
    setIsSaving(true);
    const res = await updateBranding({ registration_mode: mode });
    setIsSaving(false);
    if (res.success) {
      showSuccess(
        tr('สำเร็จ', 'Success'),
        tr('บันทึกนโยบายการรับสมัครสมาชิกเรียบร้อยแล้ว!', 'Registration policy saved.'),
      );
    } else {
      showError(
        tr('เกิดข้อผิดพลาด', 'Error'),
        res.error || tr('ไม่สามารถบันทึกนโยบายได้', 'Could not save policy'),
      );
    }
  };

  return (
    <SectionCard
      icon={<UserPlus size={19} aria-hidden="true" />}
      iconBg="bg-[var(--info-soft)]"
      iconColor="text-[var(--info-ink)]"
      iconRing="ring-[var(--info-soft)]"
      title={tr('นโยบายการเปิดรับสมาชิกใหม่', 'Registration policy')}
      subtitle={tr(
        'กำหนดว่าใครสมัครเข้าใช้งาน workspace นี้ได้บ้าง',
        'Control who can sign up for this workspace',
      )}
    >
      <div className="space-y-4">
        <div
          role="radiogroup"
          aria-label={tr('นโยบายการรับสมัครสมาชิก', 'Registration policy')}
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          {REGISTRATION_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={isSaving}
                onClick={() => setMode(opt.value)}
                onKeyDown={(event) => {
                  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
                  const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
                  if (!forward && !backward) return;
                  event.preventDefault();
                  const index = REGISTRATION_OPTIONS.findIndex(
                    (option) => option.value === opt.value,
                  );
                  const nextIndex =
                    (index + (forward ? 1 : -1) + REGISTRATION_OPTIONS.length) %
                    REGISTRATION_OPTIONS.length;
                  setMode(REGISTRATION_OPTIONS[nextIndex].value);
                  event.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                    .item(nextIndex)
                    ?.focus();
                }}
                className={`relative flex h-full flex-col items-start rounded-apple-lg p-3.5 text-left transition-all duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  selected
                    ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
                    : 'bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline)] hover:ring-[var(--hairline-strong)]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--surface)] text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)]'
                    }`}
                  >
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-white'
                        : 'ring-1 ring-[var(--hairline-strong)]'
                    }`}
                  >
                    {selected && <Check size={10} />}
                  </span>
                </div>

                <span className="mt-2.5 text-[13px] font-bold leading-snug text-[var(--ink)]">
                  {tr(opt.label, opt.labelEn)}
                </span>

                <span className="mt-1 block text-[11px] leading-relaxed text-[var(--ink-muted)] text-balance">
                  {tr(opt.desc, opt.descEn)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 pt-0.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-[12px] text-[var(--ink-tertiary)]">
            <Info size={13} className="shrink-0" aria-hidden="true" />
            {tr(
              'มีผลกับหน้าเข้าสู่ระบบของทุกคนทันทีหลังบันทึก',
              'Takes effect immediately on the sign-in page once saved',
            )}
          </p>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || mode === (registrationMode || 'approval')}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-bold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.96] disabled:opacity-40 sm:w-auto"
          >
            {isSaving ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <Save size={15} aria-hidden="true" />
            )}
            <span>{isSaving ? tr('กำลังบันทึก...', 'Saving...') : tr('บันทึกนโยบาย', 'Save policy')}</span>
          </button>
        </div>
      </div>
    </SectionCard>
  );
}

export default RegistrationPolicyCard;
