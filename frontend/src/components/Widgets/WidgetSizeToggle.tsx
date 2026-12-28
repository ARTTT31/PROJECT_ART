'use client';

import clsx from 'clsx';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';

interface WidgetSizeToggleProps {
  value: number;
  onChange: (next: number) => void;
  sizes?: number[];
  className?: string;
}

/**
 * ปุ่มสลับขนาดวิดเจ็ต — Apple Design System v2.0
 * Container: white pill with ring-1 ring-[var(--hairline)]
 * Active:    bg-[var(--ink)] text-white
 * Default:   text-[var(--ink-muted)] hover:bg-[var(--surface-grouped)]
 */
const sizeDescriptions: Record<number, { th: string; en: string }> = {
  1: { th: 'ขนาดเล็ก (1 คอลัมน์)', en: 'Small (1 column)' },
  2: { th: 'ขนาดกลาง (2 คอลัมน์)', en: 'Medium (2 columns)' },
  3: { th: 'ขนาดใหญ่ (เต็มความกว้าง)', en: 'Large (full width)' },
};

export default function WidgetSizeToggle({
  value,
  onChange,
  sizes = [1, 2, 3],
  className,
}: WidgetSizeToggleProps) {
  const { tr } = useI18n();
  return (
    <div
      className={clsx(
        'liquid-glass-well inline-flex items-center gap-0.5 rounded-full p-0.5',
        className,
      )}
      role="group"
      aria-label={tr('ปรับขนาดวิดเจ็ต', 'Resize widget')}
    >
      {sizes.map((size) => {
        const label = size === 1 ? 'S' : size === 2 ? 'M' : size === 3 ? 'L' : String(size);
        const isActive = value === size;
        const entry = sizeDescriptions[size];
        const description = entry
          ? tr(entry.th, entry.en)
          : tr(`ขนาด ${size}`, `Size ${size}`);
        return (
          <button
            key={size}
            type="button"
            onClick={() => {
              if (!isActive) hapticTap();
              onChange(size);
            }}
            aria-pressed={isActive}
            aria-label={tr(`ปรับเป็น ${description}`, `Set size to ${description}`)}
            title={description}
            className={clsx(
              // `small-control` opts out of the 44px touch-target rule in globals.css:
              // that rule is right for page actions, but inside a widget tile it turned
              // this 24px pill into a 44px block that pushed the content out of view.
              'small-control h-6 min-w-[26px] rounded-full px-2 text-[11px] font-bold transition-all duration-150 active:scale-[0.95]',
              'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              isActive
                ? 'liquid-glass-pill text-[var(--ink)]'
                : 'bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
