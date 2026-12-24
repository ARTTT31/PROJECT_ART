'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Building2, Camera, Check, Loader2, RotateCcw, Save, Upload } from 'lucide-react';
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
 * Workspace branding card — redesigned for effortless icon picking and a clean
 * identity studio layout (no nested boxy previews).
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
  const displayNamePreview = formCompanyName.trim() || companyName || tr('ชื่อของคุณ', 'Your name');
  const displayTaglinePreview = formCompanyTagline.trim() || companyTagline || tr('พร้อมใช้งาน', 'Ready');

  return (
    <SectionCard
      icon={<Building2 size={19} aria-hidden="true" />}
      iconBg="bg-[var(--warning-soft)]"
      iconColor="text-[var(--warning-ink)]"
      iconRing="ring-[var(--warning-soft)]"
      title={tr(copy.title, copy.titleEn)}
      subtitle={tr(copy.subtitle, copy.subtitleEn)}
    >
      <form onSubmit={handleSaveBranding} className="space-y-4 sm:space-y-5">
        {/* ── Identity Studio: Interactive Logo + Name & Tagline ── */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingLogo(true);
          }}
          onDragLeave={() => setIsDraggingLogo(false)}
          onDrop={handleLogoDrop}
          className={`flex flex-col gap-3.5 rounded-apple-lg p-3.5 transition-all sm:flex-row sm:items-start sm:gap-5 sm:p-5 ${
            isDraggingLogo
              ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
              : 'bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline)]'
          }`}
        >
          {/* Logo upload tile */}
          <div className="flex flex-row items-center gap-3.5 sm:flex-col sm:items-center sm:gap-2 sm:pt-1">
            <button
              type="button"
              onClick={() => brandLogoInputRef.current?.click()}
              disabled={isBusyLogo}
              aria-label={brandLogoUrl ? tr('เปลี่ยนโลโก้', 'Change logo') : tr('อัปโหลดโลโก้', 'Upload logo')}
              title={tr('คลิกหรือลากไฟล์มาวาง (PNG, JPG, GIF, WebP ไม่เกิน 1MB)', 'Click or drag image (PNG, JPG, GIF, WebP up to 1 MB)')}
              className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-[16px] bg-[var(--surface)] ring-1 ring-[var(--hairline-strong)] transition-all duration-150 hover:ring-[var(--accent)] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-60 sm:h-[68px] sm:w-[68px] sm:rounded-[18px]"
            >
              <Image
                src={brandLogoUrl || '/workspace-mark.svg'}
                alt={
                  brandLogoUrl
                    ? tr('โลโก้ที่ตั้งไว้', 'Custom logo')
                    : tr('โลโก้เริ่มต้นของระบบ', 'Default workspace logo')
                }
                width={68}
                height={68}
                className="h-full w-full object-contain p-1.5"
              />
              {isUploadingBrandLogo ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                  <Loader2 size={18} className="animate-spin text-white" />
                </div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                  <Camera size={16} aria-hidden="true" />
                  <span className="text-[10px] font-semibold">
                    {tr('เปลี่ยน', 'Edit')}
                  </span>
                </div>
              )}
            </button>

            <div className="flex flex-col items-start gap-1 sm:items-center">
              <button
                type="button"
                onClick={() => brandLogoInputRef.current?.click()}
                disabled={isBusyLogo}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] transition-opacity hover:opacity-80 disabled:opacity-50"
              >
                <Upload size={12} aria-hidden="true" />
                <span>{brandLogoUrl ? tr('เปลี่ยนโลโก้', 'Change logo') : tr('อัปโหลดโลโก้', 'Upload logo')}</span>
              </button>
              {brandLogoUrl && (
                <button
                  type="button"
                  onClick={handleResetBrandLogo}
                  disabled={isBusyLogo}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-50"
                >
                  <RotateCcw size={11} aria-hidden="true" />
                  <span>{tr('ใช้โลโก้เดิม', 'Reset logo')}</span>
                </button>
              )}
              <span className="text-[10px] text-[var(--ink-tertiary)] sm:hidden">
                {tr('PNG, JPG, GIF, WebP ไม่เกิน 1MB', 'PNG, JPG, GIF, WebP up to 1 MB')}
              </span>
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

            {/* Name & Tagline fields + subtle live sidebar preview chip */}
          <div className="min-w-0 flex-1 space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:gap-3.5 md:grid-cols-2">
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
                  className="w-full rounded-apple-md border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)] sm:px-3.5 sm:py-2.5"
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
                  className="w-full rounded-apple-md border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:bg-[var(--surface-chip)] disabled:text-[var(--ink-muted)] sm:px-3.5 sm:py-2.5"
                />
              </div>
            </div>

            {/* Live mini-preview + save button row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
              <div className="hidden max-w-full items-center gap-2.5 rounded-full bg-[var(--surface)] py-1 pl-1.5 pr-3.5 ring-1 ring-[var(--hairline)] sm:inline-flex">
                <Image
                  src={brandLogoUrl || '/workspace-mark.svg'}
                  alt=""
                  width={22}
                  height={22}
                  aria-hidden="true"
                  className="h-[22px] w-[22px] shrink-0 rounded-full object-contain"
                />
                <div className="min-w-0 truncate text-[12px]">
                  <span className="font-bold text-[var(--ink)]">{displayNamePreview}</span>
                  <span className="mx-1.5 text-[var(--ink-tertiary)]">·</span>
                  <span className="text-[var(--ink-muted)]">{displayTaglinePreview}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingBranding}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-[0.96] disabled:opacity-50 sm:w-auto"
              >
                {isSavingBranding ? (
                  <>
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    <span>{tr('กำลังบันทึก...', 'Saving...')}</span>
                  </>
                ) : (
                  <>
                    <Save size={14} aria-hidden="true" />
                    <span>{tr(copy.saveLabel, copy.saveLabelEn)}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* ── Ready-Made Icon Gallery ── */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 px-0.5">
            <span className="text-[13px] font-semibold text-[var(--ink)]">
              {tr('ชุดชื่อและโลโก้สำเร็จรูป', 'Ready-made presets')}
            </span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              {tr('เลือกแล้วบันทึกให้ทันที', 'Saves immediately when selected')}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5 lg:grid-cols-6">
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
                  className={`group relative flex flex-col items-center gap-1.5 rounded-apple-md px-1.5 py-2 text-center transition-all duration-150 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:gap-2 sm:rounded-apple-lg sm:px-2 sm:py-2.5 ${
                    active
                      ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
                      : 'bg-[var(--surface-grouped)] hover:bg-[var(--surface-subtle)] ring-1 ring-transparent hover:ring-[var(--hairline)]'
                  }`}
                >
                  <div className="relative">
                    <Image
                      src={preset.logo}
                      alt=""
                      width={40}
                      height={40}
                      aria-hidden="true"
                      className="h-9 w-9 rounded-[11px] transition-transform duration-150 group-hover:scale-105 sm:h-10 sm:w-10 sm:rounded-[13px]"
                    />
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)] text-white ring-2 ring-[var(--surface)]"
                      >
                        <Check size={9} />
                      </span>
                    )}
                  </div>
                  <span
                    className={`line-clamp-2 w-full text-[10px] font-semibold leading-tight sm:text-[11px] ${
                      active ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'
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
