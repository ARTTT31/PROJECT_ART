'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Building2, Camera, Check, Loader2, RotateCcw, Save, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SectionCard } from './SectionCard';
import { useBranding } from '@/context/BrandingContext';
import { BRAND_PRESETS, type BrandPreset } from '@/lib/brandingPresets';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm, showError, showSuccess, showToast } from '@/utils/sweetalert';

const MAX_LOGO_BYTES = 1 * 1024 * 1024;
const ACCEPTED_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ACCEPTED_LOGO_ATTR = ACCEPTED_LOGO_TYPES.join(',');

function validateLogoFile(
  file: File,
  tr: (th: string, en: string) => string,
): string | null {
  if (file.size > MAX_LOGO_BYTES) {
    return tr('ขนาดไฟล์รูปภาพห้ามเกิน 1MB', 'Image file size must not exceed 1 MB');
  }
  if (!ACCEPTED_LOGO_TYPES.includes(file.type)) {
    return tr(
      'รองรับเฉพาะไฟล์รูปภาพ JPG, PNG, GIF, WebP เท่านั้น (ไม่รองรับ SVG)',
      'Only JPG, PNG, GIF, or WebP images are supported (SVG not allowed)',
    );
  }
  return null;
}

const COPY = {
  personal: {
    title: 'ชื่อและโลโก้',
    titleEn: 'Name and logo',
    subtitle: 'ชื่อและโลโก้ที่แสดงเฉพาะบัญชีของคุณ',
    subtitleEn: 'Displayed for your account only',
    nameLabel: 'ชื่อที่ใช้แสดง',
    nameLabelEn: 'Display name',
    namePlaceholder: 'เช่น ทีมของฉัน',
    namePlaceholderEn: 'e.g. My Team',
    saveLabel: 'บันทึก',
    saveLabelEn: 'Save',
    savedMessage: 'บันทึกชื่อและโลโก้เรียบร้อยแล้ว',
    savedMessageEn: 'Name and logo saved',
    resetConfirm: 'ยืนยันการใช้โลโก้เดิมหรือไม่?',
    resetConfirmEn: 'Restore the default logo?',
    resetBody: 'โลโก้ที่อัปโหลดไว้จะถูกแทนที่ด้วยโลโก้ของระบบ',
    resetBodyEn: 'Your uploaded logo will be replaced by the workspace default.',
    resetDone: 'กลับไปใช้โลโก้เดิมเรียบร้อยแล้ว',
    resetDoneEn: 'Restored default logo',
  },
  workspace: {
    title: 'ชื่อและโลโก้',
    titleEn: 'Name and logo',
    subtitle: 'ใช้ทั้งแถบเมนู หน้าเข้าสู่ระบบ และเป็นค่าเริ่มต้นของทุกบัญชี',
    subtitleEn: 'Shown in the sidebar, sign-in page, and as the default for new accounts',
    nameLabel: 'ชื่อที่ใช้แสดง',
    nameLabelEn: 'Display name',
    namePlaceholder: 'เช่น ทีมของฉัน หรือ ครอบครัวใจดี',
    namePlaceholderEn: 'e.g. Acme Studio',
    saveLabel: 'บันทึก',
    saveLabelEn: 'Save',
    savedMessage: 'บันทึกชื่อและโลโก้เรียบร้อยแล้ว',
    savedMessageEn: 'Workspace name and logo saved',
    resetConfirm: 'ยืนยันการใช้โลโก้เริ่มต้นของระบบหรือไม่?',
    resetConfirmEn: 'Restore the workspace default logo?',
    resetBody: 'โลโก้ที่อัปโหลดไว้จะถูกแทนที่ด้วยโลโก้มาตรฐานของระบบ',
    resetBodyEn: 'Your uploaded logo will be replaced by the system default logo.',
    resetDone: 'กลับไปใช้โลโก้เริ่มต้นเรียบร้อยแล้ว',
    resetDoneEn: 'Restored system default logo',
  },
} as const;

/**
 * Compact, uncluttered workspace branding card:
 * - One flat row: clickable/droppable logo squircle + name & tagline inputs
 * - Clean action footer: upload/reset on the left, save on the right
 * - Compact borderless preset icon strip underneath (no heavy card-in-card)
 */
export function BrandingCard({ isAdmin = false }: { isAdmin?: boolean }) {
  const { tr } = useI18n();
  const {
    companyName,
    companyTagline,
    brandLogoUrl,
    workspaceName,
    workspaceTagline,
    workspaceLogo,
    updateBranding,
    uploadBrandLogo,
    updateWorkspaceBranding,
    uploadWorkspaceLogo,
  } = useBranding();

  const copy = isAdmin ? COPY.workspace : COPY.personal;
  const initialName = isAdmin ? companyName : workspaceName;
  const initialTagline = isAdmin ? companyTagline : workspaceTagline;

  const clearPersonal = async (fields: { name?: boolean; tagline?: boolean; logo?: boolean }) => {
    const payload: {
      workspace_name?: string;
      workspace_tagline?: string;
      workspace_logo?: string;
    } = {};
    if (fields.name && workspaceName) payload.workspace_name = '';
    if (fields.tagline && workspaceTagline) payload.workspace_tagline = '';
    if (fields.logo && workspaceLogo) payload.workspace_logo = '';
    if (Object.keys(payload).length > 0) await updateWorkspaceBranding(payload);
  };

  const [formCompanyName, setFormCompanyName] = useState(initialName);
  const [formCompanyTagline, setFormCompanyTagline] = useState(initialTagline);
  const [isSavingBranding, setIsSavingBranding] = useState(false);

  const brandLogoInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingBrandLogo, setIsUploadingBrandLogo] = useState(false);
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);

  useEffect(() => {
    setFormCompanyName(initialName);
    setFormCompanyTagline(initialTagline);
  }, [initialName, initialTagline]);

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = formCompanyName.trim();
    if (!name) {
      showToast(tr('กรุณากรอกชื่อก่อนบันทึก', 'Please enter a name before saving'), 'warning');
      return;
    }

    setIsSavingBranding(true);
    const res = isAdmin
      ? await updateBranding({
          company_name: name,
          company_tagline: formCompanyTagline.trim(),
        })
      : await updateWorkspaceBranding({
          workspace_name: name,
          workspace_tagline: formCompanyTagline.trim(),
        });
    if (res.success && isAdmin) await clearPersonal({ name: true, tagline: true });
    setIsSavingBranding(false);

    if (res.success) {
      showSuccess(tr('สำเร็จ', 'Success'), tr(copy.savedMessage, copy.savedMessageEn));
    } else {
      showError(
        tr('เกิดข้อผิดพลาด', 'Error'),
        res.error || tr('ไม่สามารถบันทึกข้อมูลได้', 'Could not save branding'),
      );
    }
  };

  const uploadLogoFile = async (file: File) => {
    const problem = validateLogoFile(file, tr);
    if (problem) {
      showToast(problem, 'warning');
      return;
    }

    setIsUploadingBrandLogo(true);
    const res = isAdmin ? await uploadBrandLogo(file) : await uploadWorkspaceLogo(file);
    if (res.success && isAdmin) await clearPersonal({ logo: true });
    setIsUploadingBrandLogo(false);
    if (brandLogoInputRef.current) brandLogoInputRef.current.value = '';

    if (res.success) {
      showSuccess(tr('สำเร็จ', 'Success'), tr('เปลี่ยนโลโก้เรียบร้อยแล้ว!', 'Logo updated.'));
    } else {
      showError(
        tr('อัปโหลดไม่สำเร็จ', 'Upload failed'),
        res.error || tr('ไม่สามารถอัปโหลดโลโก้ได้', 'Could not upload logo'),
      );
    }
  };

  const applyPreset = async (preset: BrandPreset) => {
    if (isBusyLogo) return;

    setIsSavingBranding(true);
    const res = isAdmin
      ? await updateBranding({
          company_name: preset.name,
          company_tagline: preset.tagline,
          brand_logo_url: preset.logo,
        })
      : await updateWorkspaceBranding({
          workspace_name: preset.name,
          workspace_tagline: preset.tagline,
          workspace_logo: preset.logo,
        });
    if (res.success && isAdmin) await clearPersonal({ name: true, tagline: true, logo: true });
    setIsSavingBranding(false);

    if (res.success) {
      setFormCompanyName(preset.name);
      setFormCompanyTagline(preset.tagline);
      showSuccess(
        tr('ใช้ชุดสำเร็จรูปแล้ว', 'Preset applied'),
        tr('ตั้งชื่อและโลโก้เป็น “{name}” เรียบร้อย', 'Applied branding preset “{name}”', {
          name: preset.name,
        }),
      );
    } else {
      showError(
        tr('เกิดข้อผิดพลาด', 'Error'),
        res.error || tr('ไม่สามารถบันทึกชุดที่เลือกได้', 'Could not apply preset'),
      );
    }
  };

  const handleLogoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadLogoFile(file);
  };

  const handleLogoDrop = async (e: React.DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsDraggingLogo(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await uploadLogoFile(file);
  };

  const handleResetBrandLogo = async () => {
    const confirmed = await showConfirm(
      tr(copy.resetConfirm, copy.resetConfirmEn),
      tr(copy.resetBody, copy.resetBodyEn),
    );
    if (!confirmed.isConfirmed) return;

    setIsUploadingBrandLogo(true);
    const res = isAdmin
      ? await updateBranding({ brand_logo_url: '' })
      : await updateWorkspaceBranding({ workspace_logo: '' });
    if (res.success && isAdmin) await clearPersonal({ logo: true });
    setIsUploadingBrandLogo(false);

    if (res.success) {
      showSuccess(tr('สำเร็จ', 'Success'), tr(copy.resetDone, copy.resetDoneEn));
    } else {
      showError(
        tr('เกิดข้อผิดพลาด', 'Error'),
        res.error || tr('ไม่สามารถรีเซ็ตโลโก้ได้', 'Could not reset logo'),
      );
    }
  };

  const isBusyLogo = isUploadingBrandLogo || isSavingBranding;
  const isDirty =
    formCompanyName.trim() !== initialName.trim() ||
    formCompanyTagline.trim() !== initialTagline.trim();

  return (
    <SectionCard
      icon={<Building2 size={18} aria-hidden="true" />}
      iconBg="bg-[var(--warning-soft)]"
      iconColor="text-[var(--warning-ink)]"
      iconRing="ring-[var(--warning-soft)]"
      title={tr(copy.title, copy.titleEn)}
      subtitle={tr(copy.subtitle, copy.subtitleEn)}
      badge={isAdmin ? tr('ทั้งระบบ', 'Workspace-wide') : tr('ส่วนตัว', 'This account')}
    >
      {isAdmin && (
        <p className="mb-4 rounded-apple-md bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12px] font-medium leading-relaxed text-[var(--warning-ink)]">
          {tr(
            'การเปลี่ยนแปลงในส่วนนี้มีผลกับทุกคนในระบบ หน้าเข้าสู่ระบบ และค่าเริ่มต้นของบัญชีใหม่',
            'Changes here apply workspace-wide, including the sign-in page and default branding for new accounts.',
          )}
        </p>
      )}
      <form
        onSubmit={handleSaveBranding}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingLogo(true);
        }}
        onDragLeave={() => setIsDraggingLogo(false)}
        onDrop={handleLogoDrop}
        className={`space-y-4 rounded-apple-lg transition-all ${
          isDraggingLogo ? 'bg-[var(--accent-soft)] p-3 ring-2 ring-[var(--accent)]' : ''
        }`}
      >
        {/* ── Single flat identity row: Logo + Name + Tagline ── */}
        <div className="flex items-start gap-3.5 sm:items-end sm:gap-4">
          <button
            type="button"
            onClick={() => brandLogoInputRef.current?.click()}
            disabled={isBusyLogo}
            aria-label={brandLogoUrl ? tr('เปลี่ยนโลโก้', 'Change logo') : tr('อัปโหลดโลโก้', 'Upload logo')}
            title={tr('คลิกหรือลากรูปมาวาง (PNG, JPG, GIF, WebP ไม่เกิน 1MB)', 'Click or drag image (PNG, JPG, GIF, WebP up to 1 MB)')}
            className="group relative mt-0.5 h-14 w-14 shrink-0 overflow-hidden rounded-apple-widget bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline-strong)] transition-all duration-150 hover:ring-[var(--accent)] active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-60 sm:mt-0 sm:h-11 sm:w-11 sm:rounded-apple-md"
          >
            <Image
              src={brandLogoUrl || '/workspace-mark.svg'}
              alt={
                brandLogoUrl
                  ? tr('โลโก้ที่ตั้งไว้', 'Custom logo')
                  : tr('โลโก้เริ่มต้นของระบบ', 'Default workspace logo')
              }
              width={56}
              height={56}
              className="h-full w-full object-cover"
            />
            {isUploadingBrandLogo ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                <Loader2 size={16} className="animate-spin text-white" />
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                <Camera size={16} aria-hidden="true" />
              </div>
            )}
          </button>

          <div className="grid min-w-0 flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
            <div>
              <label
                htmlFor="branding-company-name"
                className="mb-1 block text-[12px] font-semibold text-[var(--ink-secondary)]"
              >
                {tr(copy.nameLabel, copy.nameLabelEn)} <span className="text-[var(--danger-ink)]">*</span>
              </label>
              <input
                id="branding-company-name"
                type="text"
                value={formCompanyName}
                onChange={(e) => setFormCompanyName(e.target.value)}
                placeholder={tr(copy.namePlaceholder, copy.namePlaceholderEn)}
                disabled={isSavingBranding}
                required
                className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)]"
              />
            </div>

            <div>
              <label
                htmlFor="branding-company-tagline"
                className="mb-1 block text-[12px] font-semibold text-[var(--ink-secondary)]"
              >
                {tr('คำโปรย (ไม่บังคับ)', 'Tagline (optional)')}
              </label>
              <input
                id="branding-company-tagline"
                type="text"
                value={formCompanyTagline}
                onChange={(e) => setFormCompanyTagline(e.target.value)}
                placeholder={tr('เช่น ทำงานให้ง่ายขึ้นทุกวัน', 'e.g. Work simpler every day')}
                disabled={isSavingBranding}
                className="liquid-glass-well w-full rounded-apple-widget px-3.5 py-2.5 text-[16px] sm:text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)]"
              />
            </div>
          </div>

          <input
            ref={brandLogoInputRef}
            type="file"
            accept={ACCEPTED_LOGO_ATTR}
            onChange={handleLogoFileSelect}
            className="hidden"
            aria-label={tr('เลือกรูปโลโก้ของทีม', 'Select team logo image')}
          />
        </div>

        {/* ── Clean action bar ── */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            <button
              type="button"
              onClick={() => brandLogoInputRef.current?.click()}
              disabled={isBusyLogo}
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent-text)] transition-opacity hover:opacity-80 disabled:opacity-50"
            >
              <Upload size={14} aria-hidden="true" />
              <span>{brandLogoUrl ? tr('เปลี่ยนโลโก้', 'Change logo') : tr('อัปโหลดโลโก้', 'Upload logo')}</span>
            </button>
            {brandLogoUrl && (
              <button
                type="button"
                onClick={handleResetBrandLogo}
                disabled={isBusyLogo}
                className="inline-flex items-center gap-1 font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-50"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>{tr('ใช้โลโก้เดิม', 'Reset logo')}</span>
              </button>
            )}
            <span className="hidden text-[11px] text-[var(--ink-tertiary)] sm:inline">
              {tr('PNG, JPG, GIF, WebP ≤ 1MB · บันทึกทันทีเมื่ออัปโหลด', 'PNG, JPG, GIF, WebP ≤ 1 MB · Saves immediately on upload')}
            </span>
          </div>

          <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:items-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              pill
              loading={isSavingBranding}
              disabled={isSavingBranding || !isDirty || !formCompanyName.trim()}
              className="w-full px-5 py-2 font-bold sm:w-auto"
            >
              {!isSavingBranding && <Save size={14} aria-hidden="true" />}
              <span>{isSavingBranding ? tr('กำลังบันทึก...', 'Saving...') : tr(copy.saveLabel, copy.saveLabelEn)}</span>
            </Button>
            <span className="text-[11px] text-[var(--ink-tertiary)]">
              {isDirty
                ? tr('มีการเปลี่ยนแปลงชื่อหรือคำโปรยที่ยังไม่บันทึก', 'Unsaved text changes')
                : tr('ข้อความจะบันทึกเมื่อกดปุ่มบันทึก', 'Text fields save on button press')}
            </span>
          </div>
        </div>

        {/* ── Compact Preset Strip (no heavy tiles) ── */}
        <div className="border-t border-[var(--hairline)] pt-3.5">
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              {tr('ชุดชื่อและโลโก้สำเร็จรูป', 'Ready-made presets')}
            </span>
            <span className="text-[11px] text-[var(--ink-tertiary)]">
              {tr('เลือกแล้วบันทึกทันที', 'Saves on click')}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-x-1.5 gap-y-2.5 sm:grid-cols-6">
            {BRAND_PRESETS.map((preset) => {
              const active =
                formCompanyName.trim() === preset.name && brandLogoUrl === preset.logo;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  disabled={isBusyLogo}
                  aria-pressed={active}
                  aria-label={tr('ใช้ชุด {name}', 'Use preset {name}', { name: preset.name })}
                  className="group flex flex-col items-center gap-1 rounded-apple-md py-1 text-center transition-all active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <div className="relative">
                    <Image
                      src={preset.logo}
                      alt=""
                      width={34}
                      height={34}
                      aria-hidden="true"
                      className={`h-8 w-8 rounded-apple-md transition-all duration-150 group-hover:scale-105 sm:h-9 sm:w-9 ${
                        active
                          ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface)]'
                          : 'ring-1 ring-[var(--hairline)]'
                      }`}
                    />
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--accent)] text-white ring-2 ring-[var(--surface)]"
                      >
                        <Check size={8} />
                      </span>
                    )}
                  </div>
                  <span
                    className={`w-full truncate px-0.5 text-[11px] leading-tight ${
                      active
                        ? 'font-bold text-[var(--ink)]'
                        : 'font-medium text-[var(--ink-secondary)] group-hover:text-[var(--ink)]'
                    }`}
                  >
                    {preset.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </SectionCard>
  );
}

export default BrandingCard;
