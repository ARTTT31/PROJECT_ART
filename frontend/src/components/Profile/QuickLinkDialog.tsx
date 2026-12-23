'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, ChevronDown, Info, Layers, Link2, Palette } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { InsetField } from './SectionCard';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showToast } from '@/utils/sweetalert';
import {
  QUICK_LINK_ICON_MAP,
  QUICK_LINK_ICON_OPTIONS,
  describeQuickLink,
  getQuickLinkFaviconUrl,
  isExternalUrl,
  isQuickLinkUrl,
  matchBrandIconByUrl,
  type QuickLink,
  type QuickLinkEnvironment,
  type QuickLinkIconKey,
} from '@/utils/quickLinks';
import { QuickLinkIcon } from '@/components/QuickLinkIcon';
import {
  DEFAULT_QUICK_LINK_COLOR,
  QUICK_LINK_COLOR_PRESETS,
} from '@/utils/quickLinkColors';

export interface QuickLinkFormValues {
  label: string;
  url: string;
  icon: QuickLinkIconKey;
  color: string;
  /** Optional alternate destinations (internal tools only). */
  envs?: Partial<Record<QuickLinkEnvironment, string>>;
}

interface QuickLinkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The link being edited, or null when creating a new one. */
  link: QuickLink | null;
  onSubmit: (values: QuickLinkFormValues) => Promise<boolean>;
}

/**
 * Create/edit dialog for a quick link. It owns its form state and validation so
 * the settings page does not have to track five extra fields, and hands the
 * whole set to the page, which owns persistence.
 */
export function QuickLinkDialog({ open, onOpenChange, link, onSubmit }: QuickLinkDialogProps) {
  const { tr } = useI18n();
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState<QuickLinkIconKey>('link');
  const [color, setColor] = useState<string>(DEFAULT_QUICK_LINK_COLOR);
  const [stagingUrl, setStagingUrl] = useState('');
  const [devUrl, setDevUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [iconTab, setIconTab] = useState<'all' | 'general' | 'brand'>('all');
  const [iconManuallyPicked, setIconManuallyPicked] = useState(false);
  // The two environment links are optional and used by a minority of links,
  // so they start folded unless this link already has one.
  const [showEnvs, setShowEnvs] = useState(false);

  // Reset the form each time the dialog opens (or the edited link changes).
  useEffect(() => {
    if (!open) return;
    setLabel(link?.label ?? '');
    setUrl(link?.url ?? '');
    setIcon(link?.icon ?? 'link');
    setIconManuallyPicked(Boolean(link));
    setColor(link?.color || DEFAULT_QUICK_LINK_COLOR);
    setStagingUrl(link?.envs?.staging ?? '');
    setDevUrl(link?.envs?.development ?? '');
    setShowEnvs(Boolean(link?.envs?.staging || link?.envs?.development));
  }, [open, link]);

  // Auto-select the website's favicon whenever a public URL is pasted, until
  // the user manually picks an icon from the grid below.
  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl);
    if (iconManuallyPicked) return;
    if (getQuickLinkFaviconUrl(nextUrl)) {
      setIcon('favicon');
    } else {
      const matched = matchBrandIconByUrl(nextUrl);
      if (matched) setIcon(matched);
      else if (isExternalUrl(nextUrl.trim())) setIcon('globe');
      else setIcon('link');
    }
  };

  const previewMeta = useMemo(() => describeQuickLink(url), [url]);
  const selectedIconOption = QUICK_LINK_ICON_OPTIONS.find((option) => option.key === icon);
  const previewIconLabel = selectedIconOption
    ? tr(selectedIconOption.label, selectedIconOption.labelEn ?? selectedIconOption.label)
    : tr('ลิงก์', 'Link');

  const filteredOptions = useMemo(() => {
    if (iconTab === 'all') return QUICK_LINK_ICON_OPTIONS;
    return QUICK_LINK_ICON_OPTIONS.filter((option) => option.category === iconTab);
  }, [iconTab]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanLabel = label.trim();
    const cleanUrl = url.trim();
    if (!cleanLabel) {
      showToast(tr('กรุณากรอกชื่อควิกลิ้งค์', 'Please enter a quick link name'), 'warning');
      return;
    }
    if (!cleanUrl) {
      showToast(tr('กรุณากรอกลิงก์ปลายทาง', 'Please enter a destination URL'), 'warning');
      return;
    }
    if (!isQuickLinkUrl(cleanUrl)) {
      showToast(
        tr(
          'ลิงก์ต้องขึ้นต้นด้วย http://, https:// หรือ /',
          'URL must start with http://, https://, or /',
        ),
        'warning',
      );
      return;
    }

    // Optional alternate destinations. An invalid one is rejected rather than
    // dropped silently, because the user would never notice it disappeared.
    const envs: Partial<Record<QuickLinkEnvironment, string>> = {};
    for (const [key, value] of [
      ['staging', stagingUrl],
      ['development', devUrl],
    ] as Array<[QuickLinkEnvironment, string]>) {
      const clean = value.trim();
      if (!clean) continue;
      if (!isQuickLinkUrl(clean)) {
        showToast(
          tr(
            `ลิงก์ ${key} ต้องขึ้นต้นด้วย http://, https:// หรือ /`,
            `${key} URL must start with http://, https://, or /`,
          ),
          'warning',
        );
        return;
      }
      envs[key] = clean;
    }

    setIsSaving(true);
    const success = await onSubmit({
      label: cleanLabel,
      url: cleanUrl,
      icon,
      color,
      envs: Object.keys(envs).length > 0 ? envs : undefined,
    });
    setIsSaving(false);
    if (success) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Only the body scrolls: the header and the save buttons stay visible no
          matter how many icon/colour options are on screen. */}
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {link ? tr('แก้ไขควิกลิ้งค์', 'Edit quick link') : tr('สร้างควิกลิ้งค์ใหม่', 'New quick link')}
          </DialogTitle>
          <DialogDescription>
            {link
              ? tr('ปรับแต่งชื่อ ลิงก์ ไอคอน และสีของลิงก์นี้', 'Customize the name, URL, icon, and color')
              : tr('เพิ่มทางลัดสำหรับเว็บไซต์หรือหน้าที่คุณใช้งานบ่อย', 'Add a shortcut for a frequently used site or page')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-4">
            {/* Live preview: the row itself is the preview, so it needs no
                wrapper heading taking up height in a scrollable dialog. */}
            <div className="flex items-center gap-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-2.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-md"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${color} 9%, transparent)`,
                  }}
                >
                  <QuickLinkIcon icon={icon} url={url} size={17} color={color} />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold tracking-tight text-[var(--ink)]">
                    {label || tr('ชื่อลิงก์ (เช่น Gmail)', 'Link name (e.g. Gmail)')}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-[var(--ink-muted)]">
                    {tr(previewMeta.title, previewMeta.titleEn ?? previewMeta.title)}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${
                    previewMeta.tone === 'ภายนอก' || previewMeta.tone === 'External'
                      ? 'bg-[var(--info-soft)] text-[var(--info-ink)] ring-[var(--hairline)]'
                      : previewMeta.tone === 'ภายใน' || previewMeta.tone === 'Internal'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-[var(--hairline)]'
                        : 'bg-[var(--surface-chip)] text-[var(--ink-secondary)] ring-[var(--hairline)]'
                  }`}
                >
                  {tr(previewMeta.tone, previewMeta.toneEn ?? previewMeta.tone)}
                </span>
            </div>

            {/* Label + URL */}
            <div className="space-y-3">
              <InsetField
                id="ql-label"
                label={tr('ชื่อลิงก์', 'Label')}
                value={label}
                onChange={setLabel}
                placeholder={tr('เช่น Gmail, งาน IT, Dashboard', 'e.g. Gmail, IT Desk, Dashboard')}
                icon={<Bookmark size={16} aria-hidden="true" />}
                required
              />
              <InsetField
                id="ql-url"
                label={tr('URL / ที่อยู่ลิงก์', 'URL / Destination')}
                value={url}
                onChange={handleUrlChange}
                placeholder={tr('https://mail.google.com หรือ /dashboard', 'https://mail.google.com or /dashboard')}
                icon={<Link2 size={16} aria-hidden="true" />}
                required
              />
              <div className="rounded-apple-widget border border-[var(--hairline)]">
                <button
                  type="button"
                  onClick={() => setShowEnvs((shown) => !shown)}
                  aria-expanded={showEnvs}
                  className="flex w-full items-center gap-2 rounded-apple-widget px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-grouped)] active:scale-[0.99]"
                >
                  <Layers size={15} aria-hidden="true" className="text-[var(--ink-tertiary)]" />
                  <span className="flex-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
                    {tr('ลิงก์สภาพแวดล้อม (Staging / Dev)', 'Environment links (Staging / Dev)')}
                  </span>
                  <span className="text-[11px] text-[var(--ink-tertiary)]">
                    {stagingUrl.trim() || devUrl.trim() ? tr('ตั้งค่าแล้ว', 'Configured') : tr('ไม่บังคับ', 'Optional')}
                  </span>
                  <ChevronDown
                    size={15}
                    aria-hidden="true"
                    className={`text-[var(--ink-tertiary)] transition-transform duration-200 ${
                      showEnvs ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showEnvs && (
                  <div className="space-y-3 border-t border-[var(--hairline-soft)] p-3">
                    <InsetField
                      id="ql-staging"
                      label="Staging URL"
                      value={stagingUrl}
                      onChange={setStagingUrl}
                      placeholder="https://staging.example.com"
                      icon={<Layers size={16} aria-hidden="true" />}
                    />
                    <InsetField
                      id="ql-dev"
                      label="Dev URL"
                      value={devUrl}
                      onChange={setDevUrl}
                      placeholder="https://dev.example.com"
                      icon={<Layers size={16} aria-hidden="true" />}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Icon Picker (with scroll container and category tabs) */}
            <div>
              <div className="mb-1.5 ml-1 flex items-center justify-between">
                <span className="block text-[11px] font-bold tracking-wide uppercase text-[var(--ink-muted)]">
                  {tr('ไอคอน', 'Icon')} ·{' '}
                  <span className="text-[var(--accent-text)] font-normal normal-case tracking-normal">
                    {previewIconLabel}
                  </span>
                </span>
                {/* Category Filter Pills */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIconTab('all')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-full transition-all active:scale-[0.95] ${
                      iconTab === 'all'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] ring-1 ring-[var(--hairline)]'
                    }`}
                  >
                    {tr('ทั้งหมด', 'All')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIconTab('general')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-full transition-all active:scale-[0.95] ${
                      iconTab === 'general'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] ring-1 ring-[var(--hairline)]'
                    }`}
                  >
                    {tr('ทั่วไป', 'General')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIconTab('brand')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-full transition-all active:scale-[0.95] ${
                      iconTab === 'brand'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] ring-1 ring-[var(--hairline)]'
                    }`}
                  >
                    {tr('แบรนด์/บริการ', 'Brands')}
                  </button>
                </div>
              </div>
              <div className="max-h-44 overflow-y-auto rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-subtle)] p-2">
                <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                  {filteredOptions.map((option) => {
                    const OptionIcon = QUICK_LINK_ICON_MAP[option.key];
                    const active = icon === option.key;
                    const optionLabel = tr(option.label, option.labelEn ?? option.label);
                    return (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => {
                          setIconManuallyPicked(true);
                          setIcon(option.key);
                          if (
                            option.brandColor &&
                            (!color || color === DEFAULT_QUICK_LINK_COLOR)
                          ) {
                            setColor(option.brandColor);
                          }
                        }}
                        title={optionLabel}
                        aria-label={optionLabel}
                        className={[
                          'relative flex h-10 w-10 items-center justify-center rounded-apple-md transition-all duration-150 active:scale-[0.95]',
                          active
                            ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                            : 'bg-[var(--glass-60)] hover:bg-[var(--surface)] ring-1 ring-[var(--hairline)] hover:ring-[var(--hairline)]',
                        ].join(' ')}
                      >
                        {option.key === 'favicon' && getQuickLinkFaviconUrl(url) ? (
                          <QuickLinkIcon icon="favicon" url={url} size={17} />
                        ) : (
                          <OptionIcon
                            size={17}
                            aria-hidden="true"
                            className={active ? 'text-[var(--accent-text)]' : 'text-[var(--ink-secondary)]'}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Color Picker */}
            <div>
              <div className="mb-1.5 ml-1 flex items-center justify-between">
                <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--ink-muted)]">
                  {tr('สีของไอคอน', 'Icon color')}
                </span>
                <div className="flex items-center gap-1.5">
                  <div
                    className="h-4 w-4 rounded-apple-md ring-1 ring-[var(--hairline-strong)]"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-mono text-[var(--ink-muted)] uppercase">{color}</span>
                </div>
              </div>
              <div className="rounded-apple-lg bg-[var(--surface-subtle)] p-2.5 ring-1 ring-[var(--hairline)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_LINK_COLOR_PRESETS.map((preset) => {
                    const active = color === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setColor(preset)}
                        aria-label={tr(`สี ${preset}`, `Color ${preset}`)}
                        className={[
                          'h-7 w-7 rounded-apple-md transition-all duration-150 ring-offset-2 ring-offset-[var(--surface-subtle)]',
                          active
                            ? 'ring-2 ring-[var(--ink)] scale-110'
                            : 'ring-1 ring-[var(--hairline-strong)] hover:scale-105',
                        ].join(' ')}
                        style={{ backgroundColor: preset }}
                      />
                    );
                  })}
                  <label className="group relative flex h-7 cursor-pointer items-center justify-center overflow-hidden rounded-apple-md bg-[var(--surface)] text-[var(--ink-muted)] ring-1 ring-[var(--hairline-strong)] transition-all hover:text-[var(--ink)] hover:scale-105 px-2">
                    <Palette size={13} aria-hidden="true" />
                    <span className="ml-1 text-[11px] font-bold">{tr('อื่นๆ', 'Custom')}</span>
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="absolute inset-0 cursor-pointer opacity-0"
                      aria-label={tr('เลือกสีอื่นๆ', 'Pick a custom color')}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Validation hint, condensed to one wrapping line. */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-apple-md bg-[var(--surface-grouped)] px-3 py-2 text-[11px] text-[var(--ink-muted)]">
              <Info size={13} className="shrink-0 text-[var(--ink-tertiary)]" aria-hidden="true" />
              <span>{tr('รองรับ', 'Supports')}</span>
              <code className="rounded-apple-sm bg-[var(--surface)] px-1 py-0.5 text-[var(--accent-text)]">
                https://...
              </code>
              <span>{tr('สำหรับเว็บภายนอก และ', 'for external sites and')}</span>
              <code className="rounded-apple-sm bg-[var(--surface)] px-1 py-0.5 text-[var(--accent-text)]">
                /dashboard
              </code>
              <span>{tr('สำหรับหน้าในระบบ', 'for internal pages')}</span>
            </div>
          </DialogBody>

          {/* Stacked on phones with the primary action last, so it sits where
              the thumb already is. */}
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto rounded-full bg-[var(--surface-grouped)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-[0.95]"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.95] disabled:opacity-60"
            >
              <Check size={14} aria-hidden="true" />
              {link ? tr('บันทึกการแก้ไข', 'Save changes') : tr('สร้างลิงก์', 'Create link')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default QuickLinkDialog;
