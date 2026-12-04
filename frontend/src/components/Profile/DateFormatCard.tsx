'use client';

import { useEffect, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { savePreferences, usePreferences, type DateEra, type UiLocale } from '@/hooks/usePreferences';
import { formatLongDate } from '@/utils/dateFormat';
import { useI18n } from '@/lib/i18n/I18nProvider';

const ERA_OPTIONS: Array<{ value: DateEra; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { value: 'th', label: 'พ.ศ.', labelEn: 'BE', hint: 'เช่น 2569', hintEn: 'e.g. 2569' },
  { value: 'intl', label: 'ค.ศ.', labelEn: 'CE', hint: 'เช่น 2026', hintEn: 'e.g. 2026' },
];

const LOCALE_OPTIONS: Array<{ value: UiLocale; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { value: 'th', label: 'ภาษาไทย', labelEn: 'Thai', hint: 'พฤหัสบดี 5 พฤศจิกายน', hintEn: 'Thu 5 November' },
  { value: 'en', label: 'English', labelEn: 'English', hint: 'Thursday 5 November', hintEn: 'Thursday 5 November' },
];

function Segmented<T extends string>({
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
    <div>
      <p className="mb-2 text-[12px] font-bold text-[var(--ink-secondary)]">{label}</p>
      <div
        className="grid grid-cols-2 gap-2 rounded-apple-lg bg-[var(--surface-grouped)] p-1.5 ring-1 ring-[var(--hairline)]"
        role="group"
        aria-label={label}
      >
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={selected}
              className={`!flex min-w-0 items-center justify-between gap-2 rounded-apple-md px-3.5 py-2 text-left transition-all duration-150 active:scale-[0.98] ${
                selected
                  ? 'bg-[var(--surface)] text-[var(--ink)] ring-1 ring-[var(--hairline)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]'
              }`}
            >
              <span
                className={`truncate text-[13px] font-bold ${
                  selected ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'
                }`}
              >
                {tr(option.label, option.labelEn)}
              </span>
              {/* The example date is the first thing to go when the segment is
                  half a phone wide; the label must never be the one truncated. */}
              <span className="hidden shrink-0 text-[11px] font-normal text-[var(--ink-tertiary)] sm:inline">
                {tr(option.hint, option.hintEn)}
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
    >
      <div className="space-y-4">
        <Segmented
          label={t('card.dateTime.era')}
          value={preferences.era}
          options={ERA_OPTIONS}
          onChange={(next) => savePreferences({ era: next })}
        />
        <Segmented
          label={t('card.dateTime.lang')}
          value={preferences.locale}
          options={LOCALE_OPTIONS}
          onChange={(next) => savePreferences({ locale: next })}
        />

        <div className="rounded-apple-widget bg-[var(--surface-subtle)] px-4 py-3 ring-1 ring-[var(--hairline)]">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-tertiary)]">
            {t('card.dateTime.preview')}
          </p>
          <p className="mt-1 text-[14px] font-bold text-[var(--ink)]">
            {preview || '—'}
          </p>
        </div>

        <p className="px-1 text-[11px] text-[var(--ink-tertiary)]">
          {t('card.dateTime.hint')}
        </p>
      </div>
    </SectionCard>
  );
}

export default DateFormatCard;
