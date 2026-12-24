'use client';

import { useEffect, useState } from 'react';
import { CalendarRange, Check } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { savePreferences, usePreferences, type DateEra, type UiLocale } from '@/hooks/usePreferences';
import { formatLongDate } from '@/utils/dateFormat';
import { useI18n } from '@/lib/i18n/I18nProvider';

const ERA_OPTIONS: Array<{ value: DateEra; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { value: 'th', label: 'พ.ศ.', labelEn: 'BE', hint: 'เช่น 2569', hintEn: 'e.g. 2569' },
  { value: 'intl', label: 'ค.ศ.', labelEn: 'CE', hint: 'เช่น 2026', hintEn: 'e.g. 2026' },
];

const LOCALE_OPTIONS: Array<{ value: UiLocale; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { value: 'th', label: 'ภาษาไทย', labelEn: 'Thai', hint: 'พฤหัสบดี 5 พฤศจิกายน', hintEn: 'Thu 5 Nov' },
  { value: 'en', label: 'English', labelEn: 'English', hint: 'Thursday 5 November', hintEn: 'Thu 5 Nov' },
];

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; labelEn: string; hint: string; hintEn: string }>;
  onChange: (next: T) => void;
}) {
  const { tr } = useI18n();
  return (
    <div className="space-y-2.5">
      <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">{label}</p>
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label={label}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={`group flex min-w-0 items-center justify-between gap-2 rounded-apple-lg px-3.5 py-3 text-left transition-all duration-150 active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                selected
                  ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
                  : 'bg-[var(--surface-grouped)] ring-1 ring-[var(--hairline)] hover:ring-[var(--hairline-strong)]'
              }`}
            >
              <div className="min-w-0">
                <div
                  className={`truncate text-[13px] font-bold leading-tight ${
                    selected ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {tr(option.label, option.labelEn)}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                  {tr(option.hint, option.hintEn)}
                </div>
              </div>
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
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Year era and language used for dates across the workspace. */
export function DateFormatCard() {
  const { t } = useI18n();
  const preferences = usePreferences();
  // Formatted after mount: the server render has no reliable "today".
  const [preview, setPreview] = useState('');

  useEffect(() => {
    setPreview(formatLongDate(new Date(), preferences));
  }, [preferences]);

  return (
    <SectionCard
      icon={<CalendarRange size={19} aria-hidden="true" />}
      iconBg="bg-[var(--info-soft)]"
      iconColor="text-[var(--info-ink)]"
      iconRing="ring-[var(--info-soft)]"
      title={t('card.dateTime.title')}
      subtitle={t('card.dateTime.subtitle')}
      action={
        preview ? (
          <span className="hidden shrink-0 items-center rounded-full bg-[var(--surface-grouped)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)] sm:inline-flex">
            {preview}
          </span>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ChoiceGroup
            label={t('card.dateTime.era')}
            value={preferences.era}
            options={ERA_OPTIONS}
            onChange={(next) => savePreferences({ era: next })}
          />
          <ChoiceGroup
            label={t('card.dateTime.lang')}
            value={preferences.locale}
            options={LOCALE_OPTIONS}
            onChange={(next) => savePreferences({ locale: next })}
          />
        </div>

        {/* Mobile preview strip (desktop shows it cleanly in the header) */}
        <div className="flex items-center justify-between gap-2 rounded-apple-md bg-[var(--surface-grouped)] px-3.5 py-2 sm:hidden">
          <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
            {t('card.dateTime.preview')}
          </span>
          <span className="truncate text-[12px] font-bold text-[var(--ink)]">
            {preview || '—'}
          </span>
        </div>

        <p className="text-[11px] text-[var(--ink-tertiary)]">
          {t('card.dateTime.hint')}
        </p>
      </div>
    </SectionCard>
  );
}

export default DateFormatCard;
