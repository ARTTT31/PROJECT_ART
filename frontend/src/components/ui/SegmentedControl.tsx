'use client';

import { useEffect, useRef, useState } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group, e.g. "ตัวกรองประวัติ". */
  label: string;
  /** Stretch to the container width with equal segments. */
  fullWidth?: boolean;
  className?: string;
}

/**
 * Apple Liquid Glass segmented control with a sliding spring-animated thumb.
 * Arrow keys move the selection, matching native radio-group behavior.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  useEffect(() => {
    const updateThumb = () => {
      const btn = buttonRefs.current[selectedIndex];
      const group = groupRef.current;
      if (!btn || !group) return;
      setThumb({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    updateThumb();
    if (typeof ResizeObserver === 'undefined' || !groupRef.current) return;
    const observer = new ResizeObserver(updateThumb);
    observer.observe(groupRef.current);
    return () => observer.disconnect();
  }, [selectedIndex, options.length]);

  const selectAt = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    buttonRefs.current[index]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>, index: number) => {
    const last = options.length - 1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      selectAt(index === last ? 0 : index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      selectAt(index === 0 ? last : index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectAt(last);
    }
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      className={[
        'relative items-center gap-0.5 rounded-full bg-[var(--surface-chip)]/65 p-0.5 backdrop-blur-md ring-1 ring-[var(--hairline)]',
        fullWidth ? 'flex w-full' : 'inline-flex',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {thumb && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className="liquid-glass-pill pointer-events-none absolute bottom-0.5 top-0.5 rounded-full transition-[transform,width] duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)]"
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
          }}
        />
      )}
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttonRefs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              if (option.value !== value && typeof navigator !== 'undefined') {
                navigator.vibrate?.(8);
              }
              onChange(option.value);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={[
              'relative z-10 inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-apple-footnote font-semibold sm:gap-1.5 sm:px-3.5',
              'transition-[color,transform] duration-apple-1 ease-apple active:scale-[0.97]',
              'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              fullWidth ? 'min-w-0 flex-1' : '',
              selected
                ? 'text-[var(--ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedControl;
