'use client';

import { useRef } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  id?: string;
  loading?: boolean;
  size?: 'sm' | 'md';
  autoFocus?: boolean;
  autoComplete?: string;
  className?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  onClear?: () => void;
  ref?: React.RefObject<HTMLInputElement | null>;
}

/**
 * iOS Liquid Glass pill search input with leading search/spinner icon,
 * 16px mobile font size (prevents iOS Safari auto-zoom), and a custom
 * circular clear button instead of the native browser cancel glyph.
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  id,
  loading = false,
  size = 'md',
  autoFocus = false,
  autoComplete = 'off',
  className = '',
  onKeyDown,
  onClear,
  ref,
}: SearchFieldProps) {
  const { t } = useI18n();
  const localRef = useRef<HTMLInputElement | null>(null);
  const inputRef = ref ?? localRef;

  const isSm = size === 'sm';
  const heightClass = isSm ? 'h-9 min-h-[36px]' : 'h-[42px] min-h-[42px]';
  const iconSize = isSm ? 14 : 15;

  const handleClear = () => {
    hapticTap();
    onChange('');
    onClear?.();
    inputRef.current?.focus();
  };

  return (
    <div className={`relative flex items-center ${className}`}>
      {loading ? (
        <Loader2
          size={iconSize}
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 z-10 animate-spin text-[var(--accent-text)]"
        />
      ) : (
        <Search
          size={iconSize}
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 z-10 text-[var(--ink-tertiary)]"
        />
      )}
      <input
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        enterKeyHint="search"
        className={`liquid-glass-well relative z-0 w-full rounded-full ${heightClass} ${
          isSm ? '!pl-9 text-[16px] sm:text-[12.5px]' : '!pl-10 text-[16px] sm:text-[13px]'
        } ${
          value ? '!pr-9' : '!pr-4'
        } font-medium text-[var(--ink)] outline-hidden transition-all placeholder:text-[var(--ink-tertiary)] focus:border-[color-mix(in_srgb,var(--accent)_55%,transparent)] focus:bg-[var(--surface)] focus:shadow-[0_0_0_4px_var(--accent-ring)] [&::-webkit-search-cancel-button]:hidden`}
      />
      {value && (
        <button
          type="button"
          onClick={handleClear}
          aria-label={t('common.clearSearch')}
          className="absolute right-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface-chip)] text-[var(--ink-muted)] transition-all hover:bg-[var(--surface-chip-2)] hover:text-[var(--ink)] active:scale-[0.9] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <X size={12} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export default SearchField;
