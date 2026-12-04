'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Building2, Check, Loader2, Save, Upload } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { useBranding } from '@/context/BrandingContext';
import { BRAND_PRESETS, type BrandPreset } from '@/lib/brandingPresets';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm, showError, showSuccess, showToast } from '@/utils/sweetalert';

const MAX_LOGO_BYTES = 1 * 1024 * 1024;
const ACCEPTED_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ACCEPTED_LOGO_ATTR = ACCEPTED_LOGO_TYPES.join(',');

/** Mirrors the validation the upload endpoint applies, so the user gets the
 *  message before a pointless round-trip. */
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
 * Workspace branding card — one card for everyone.
 *
 * An ordinary account edits its own name/tagline/logo, which only changes what
 * that account sees. An admin edits the workspace-wide branding instead, so the
 * sidebar, the sign-in page and the default for new accounts all follow from
 * this single card.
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

  // An admin edit goes to the workspace branding, so a leftover personal
  // override from an earlier session has to be cleared or it would keep
  // shadowing the new value in this account's own sidebar.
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
    // The logo has its own immediate-save flow; sending it here would re-upload
    // a 20–40KB data URL on every name change.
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

  /**
   * A ready-made preset saves the name, tagline and logo in one request. The
   * logo is a PNG data URL, so it goes through the same fields as a manual
   * upload — no extra endpoint involved.
   */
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

  const handleLogoDrop = async (e: React.DragEvent<HTMLDivElement>) => {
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

  return (
    <SectionCard
      icon={<Building2 size={19} aria-hidden="true" />}
      iconBg="bg-[var(--warning-soft)]"
      iconColor="text-[var(--warning-ink)]"
      iconRing="ring-[var(--warning-soft)]"
      title={tr(copy.title, copy.titleEn)}
      subtitle={tr(copy.subtitle, copy.subtitleEn)}
    >
      <form onSubmit={handleSaveBranding} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="branding-company-name"
              className="block text-[13px] font-semibold text-[var(--ink)] mb-1.5"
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
              className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)] disabled:cursor-not-allowed"
            />
          </div>

          <div>
            <label
              htmlFor="branding-company-tagline"
              className="block text-[13px] font-semibold text-[var(--ink)] mb-1.5"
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
              className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)] disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Ready-made name + logo combinations */}
        <div className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5">
          <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--ink-tertiary)]">
              {tr('ชุดชื่อและโลโก้สำเร็จรูป', 'Ready-made presets')}
            </span>
            <span className="text-[11px] text-[var(--ink-tertiary)]">
              {tr('เลือกแล้วบันทึกให้ทันที', 'Saves immediately when selected')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                  className={`flex items-center gap-2 rounded-apple-widget border px-2.5 py-2 text-left transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-ring)]'
                      : 'border-[var(--hairline)] bg-[var(--surface)] hover:border-[var(--hairline-strong)]'
                  }`}
                >
                  <Image
                    src={preset.logo}
                    alt=""
                    width={26}
                    height={26}
                    aria-hidden="true"
                    className="h-[26px] w-[26px] shrink-0 rounded-apple-md"
                  />
                  {/* Two lines rather than an ellipsis: at 360px each chip is
                      ~119px wide, which cut "ART Workspace" to "ART Works...". */}
                  <span className="line-clamp-2 min-w-0 flex-1 text-[12px] font-semibold leading-tight text-[var(--ink)]">
                    {preset.name}
                  </span>
                  {active && (
                    <Check
                      size={13}
                      className="shrink-0 text-[var(--accent-text)]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Logo + Live Preview Box */}
        <div
          onDragOver={(e) => {
            // Always swallow the drop so dragging a file onto the card does not
            // navigate the tab to that file.
            e.preventDefault();
            setIsDraggingLogo(true);
          }}
          onDragLeave={() => setIsDraggingLogo(false)}
          onDrop={handleLogoDrop}
          className={`rounded-apple-widget border bg-[var(--surface-grouped)] p-4 transition-all ${
            isDraggingLogo
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-ring)]'
              : 'border-[var(--hairline)]'
          }`}
        >
          <span className="text-[12px] font-bold text-[var(--ink-tertiary)] uppercase tracking-wider block mb-2">
            {tr('ตัวอย่างในเมนูด้านข้าง', 'Sidebar preview')}
          </span>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex items-center gap-3 rounded-apple-lg bg-[var(--glass-95)] p-3 border border-[var(--hairline)] max-w-sm">
              <div className="relative shrink-0">
                <Image
                  src={brandLogoUrl || '/workspace-mark.svg'}
                  alt={
                    brandLogoUrl
                      ? tr('โลโก้ที่ตั้งไว้', 'Custom logo')
                      : tr('โลโก้เริ่มต้นของระบบ', 'Default workspace logo')
                  }
                  width={36}
                  height={36}
                  className="h-9 w-9 rounded-apple-widget object-contain"
                />
                {isUploadingBrandLogo && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-apple-widget bg-black/40">
                    <Loader2 size={14} className="animate-spin text-white" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold text-[var(--ink)]">
                  {formCompanyName.trim() || companyName || tr('ชื่อของคุณ', 'Your name')}
                </div>
                <div className="truncate text-[11px] text-[var(--ink-tertiary)]">
                  {formCompanyTagline.trim() || companyTagline || tr('พร้อมใช้งาน', 'Ready')}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => brandLogoInputRef.current?.click()}
                disabled={isBusyLogo}
                title={tr('PNG, JPG, GIF หรือ WebP ขนาดไม่เกิน 1MB', 'PNG, JPG, GIF or WebP up to 1 MB')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95 disabled:opacity-50"
              >
                {isUploadingBrandLogo ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={13} aria-hidden="true" />
                )}
                {isUploadingBrandLogo
                  ? tr('กำลังอัปโหลด...', 'Uploading...')
                  : brandLogoUrl
                    ? tr('เปลี่ยนโลโก้', 'Change logo')
                    : tr('อัปโหลดโลโก้', 'Upload logo')}
              </button>
              {brandLogoUrl && (
                <button
                  type="button"
                  onClick={handleResetBrandLogo}
                  disabled={isBusyLogo}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)] transition-all hover:bg-[var(--surface-grouped)] active:scale-95 disabled:opacity-50"
                >
                  {tr('ใช้โลโก้เดิม', 'Reset logo')}
                </button>
              )}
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

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSavingBranding}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95 disabled:opacity-50"
          >
            {isSavingBranding ? (
              <>
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                <span>{tr('กำลังบันทึก...', 'Saving...')}</span>
              </>
            ) : (
              <>
                <Save size={15} aria-hidden="true" />
                <span>{tr(copy.saveLabel, copy.saveLabelEn)}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}

export default BrandingCard;
