'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, ChevronDown, Layers, Link2, Palette } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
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
  isAutoQuickLinkIcon,
  isQuickLinkUrl,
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
 * Create/edit dialog for a quick link. Compact by design: name, URL, and a
 * live preview row whose icon opens the picker only when needed. The icon
 * follows the real website by default until the user picks another one.
 */
export function QuickLinkDialog({ open, onOpenChange, link, onSubmit }: QuickLinkDialogProps) {
  const { tr } = useI18n();
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState<QuickLinkIconKey>('favicon');
  const [color, setColor] = useState<string>(DEFAULT_QUICK_LINK_COLOR);
  const [stagingUrl, setStagingUrl] = useState('');
  const [devUrl, setDevUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [iconTab, setIconTab] = useState<'all' | 'general' | 'brand'>('all');
  const [iconManuallyPicked, setIconManuallyPicked] = useState(false);
  const [showIcons, setShowIcons] = useState(false);
  const [showEnvs, setShowEnvs] = useState(false);

  // Reset the form each time the dialog opens (or the edited link changes).
  useEffect(() => {
    if (!open) return;
    setLabel(link?.label ?? '');
    setUrl(link?.url ?? '');
    const initialIcon = link?.icon ?? 'favicon';
    // Legacy links stored `link` before the real-site icon existed: treat
    // them as auto so they show the site's own icon until changed.
    setIcon(isAutoQuickLinkIcon(initialIcon) ? 'favicon' : initialIcon);
    setIconManuallyPicked(Boolean(link) && !isAutoQuickLinkIcon(initialIcon));
    setColor(link?.color || DEFAULT_QUICK_LINK_COLOR);
    setStagingUrl(link?.envs?.staging ?? '');
    setDevUrl(link?.envs?.development ?? '');
    setShowEnvs(Boolean(link?.envs?.staging || link?.envs?.development));
    setShowIcons(false);
  }, [open, link]);

  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl);
    // Keep auto icon until the user deliberately picks another one.
    if (!iconManuallyPicked) setIcon('favicon');
  };

  const previewMeta = useMemo(() => describeQuickLink(url), [url]);
  const selectedIconOption = QUICK_LINK_ICON_OPTIONS.find((option) => option.key === icon);
  const previewIconLabel = selectedIconOption
    ? tr(selectedIconOption.label, selectedIconOption.labelEn ?? selectedIconOption.label)
    : tr('จากเว็บไซต์', 'Website icon');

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
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {link ? tr('แก้ไขควิกลิ้งค์', 'Edit quick link') : tr('เพิ่มควิกลิ้งค์', 'New quick link')}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-3">
            {/* Compact live preview. The icon doubles as the picker toggle. */}
            <div className="flex items-center gap-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-2.5">
              <button
                type="button"
                onClick={() => setShowIcons((shown) => !shown)}
                aria-label={tr('เปลี่ยนไอคอน', 'Change icon')}
                aria-expanded={showIcons}
                title={previewIconLabel}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-md bg-[var(--surface)] ring-1 ring-[var(--hairline)] transition-all active:scale-[0.95] hover:ring-[var(--hairline-strong)]"
                style={{ backgroundColor: `color-mix(in srgb, ${color} 9%, var(--surface))` }}
              >
                <QuickLinkIcon icon={icon} url={url} size={20} color={color} />
              </button>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold tracking-tight text-[var(--ink)]">
                  {label || tr('ชื่อลิงก์', 'Link name')}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-[var(--ink-muted)]">
                  {previewMeta.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowIcons((shown) => !shown)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] transition-all hover:bg-[var(--surface)] active:scale-[0.95]"
              >
                <Palette size={13} aria-hidden="true" />
                {tr('ไอคอน', 'Icon')}
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className={`transition-transform duration-200 ${showIcons ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            <InsetField
              id="ql-label"
              label={tr('ชื่อลิงก์', 'Name')}
              value={label}
              onChange={setLabel}
              placeholder={tr('เช่น Gmail', 'e.g. Gmail')}
              icon={<Bookmark size={16} aria-hidden="true" />}
              required
            />
            <InsetField
              id="ql-url"
              label="URL"
              value={url}
              onChange={handleUrlChange}
              placeholder="https://... หรือ /dashboard"
              icon={<Link2 size={16} aria-hidden="true" />}
              required
            />

            {showIcons && (
              <div className="space-y-2.5 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-subtle)] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-semibold text-[var(--ink-secondary)]">
                    {previewIconLabel}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {(
                      [
                        ['all', tr('ทั้งหมด', 'All')],
                        ['general', tr('ทั่วไป', 'General')],
                        ['brand', tr('แบรนด์', 'Brands')],
                      ] as const
                    ).map(([tab, text]) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setIconTab(tab)}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition-all active:scale-[0.95] ${
                          iconTab === tab
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--ink-muted)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-36 overflow-y-auto rounded-apple-md bg-[var(--surface)] p-1.5 ring-1 ring-[var(--hairline)]">
                  <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
                    {filteredOptions.map((option) => {
                      const OptionIcon = QUICK_LINK_ICON_MAP[option.key];
                      const active = icon === option.key;
                      const optionLabel = tr(option.label, option.labelEn ?? option.label);
                      return (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => {
                            setIconManuallyPicked(option.key !== 'favicon');
                            setIcon(option.key);
                            if (option.brandColor && color === DEFAULT_QUICK_LINK_COLOR) {
                              setColor(option.brandColor);
                            }
                          }}
                          title={optionLabel}
                          aria-label={optionLabel}
                          className={[
                            'flex h-9 w-9 items-center justify-center rounded-apple-md transition-all duration-150 active:scale-[0.95]',
                            active
                              ? 'bg-[var(--surface)] ring-2 ring-[var(--accent)]'
                              : 'hover:bg-[var(--surface-grouped)] ring-1 ring-transparent',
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
                          'h-6 w-6 rounded-full transition-all duration-150 ring-offset-2 ring-offset-[var(--surface-subtle)]',
                          active
                            ? 'ring-2 ring-[var(--ink)]'
                            : 'ring-1 ring-[var(--hairline-strong)] hover:scale-105',
                        ].join(' ')}
                        style={{ backgroundColor: preset }}
                      />
                    );
                  })}
                  <label className="relative flex h-6 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-[var(--surface)] px-2 text-[var(--ink-muted)] ring-1 ring-[var(--hairline-strong)] transition-all hover:text-[var(--ink)]">
                    <Palette size={12} aria-hidden="true" />
                    <span className="ml-1 text-[11px] font-semibold">{tr('อื่นๆ', 'Custom')}</span>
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
            )}

            <div className="rounded-apple-widget border border-[var(--hairline)]">
              <button
                type="button"
                onClick={() => setShowEnvs((shown) => !shown)}
                aria-expanded={showEnvs}
                className="flex w-full items-center gap-2 rounded-apple-widget px-3 py-2 text-left transition-colors hover:bg-[var(--surface-grouped)] active:scale-[0.99]"
              >
                <Layers size={14} aria-hidden="true" className="text-[var(--ink-tertiary)]" />
                <span className="flex-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
                  Staging / Dev
                </span>
                <ChevronDown
                  size={14}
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
          </DialogBody>

          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full rounded-full bg-[var(--surface-grouped)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-[0.95] sm:w-auto"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[13px] font-bold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.95] disabled:opacity-60 sm:w-auto"
            >
              <Check size={14} aria-hidden="true" />
              {link ? tr('บันทึก', 'Save') : tr('เพิ่มลิงก์', 'Add link')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default QuickLinkDialog;
