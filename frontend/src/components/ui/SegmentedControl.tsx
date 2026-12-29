'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { hapticTap } from '@/utils/haptics';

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
 * Apple Liquid Glass segmented control with a sliding spring-animated thumb
 * and drag-to-scrub lens physics. Arrow keys move the selection, matching
 * native radio-group behavior.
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
  const [scrubbing, setScrubbing] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    lastValue: T;
    pointerId: number;
  }>({ active: false, moved: false, startX: 0, lastValue: value, pointerId: -1 });
  const suppressClickRef = useRef(false);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const measureIndex = useCallback((index: number) => {
    const btn = buttonRefs.current[index];
    if (!btn) return null;
    return { left: btn.offsetLeft, width: btn.offsetWidth };
  }, []);

  useEffect(() => {
    const updateThumb = () => {
      if (dragRef.current.moved) return;
      const measured = measureIndex(selectedIndex);
      if (measured) setThumb(measured);
    };
    updateThumb();
    if (typeof ResizeObserver === 'undefined' || !groupRef.current) return;
    const observer = new ResizeObserver(updateThumb);
    observer.observe(groupRef.current);
    return () => observer.disconnect();
  }, [selectedIndex, options.length, measureIndex]);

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

  const findIndexAtX = (clientX: number) => {
    let closest = selectedIndex;
    let bestDist = Infinity;
    buttonRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const dist = Math.abs(clientX - (rect.left + rect.width / 2));
      if (dist < bestDist) {
        bestDist = dist;
        closest = idx;
      }
    });
    return closest;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      lastValue: value,
      pointerId: event.pointerId,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || !groupRef.current) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startX) < 6) return;

    if (!drag.moved) {
      drag.moved = true;
      setScrubbing(true);
      groupRef.current.setPointerCapture?.(event.pointerId);
    }

    const groupRect = groupRef.current.getBoundingClientRect();
    const pillWidth = thumb?.width ?? 64;
    const minLeft = 2;
    const maxLeft = Math.max(minLeft, groupRect.width - pillWidth - 2);
    const nextLeft = Math.min(maxLeft, Math.max(minLeft, event.clientX - groupRect.left - pillWidth / 2));
    setThumb({ left: nextLeft, width: pillWidth });

    const hoveredIdx = findIndexAtX(event.clientX);
    const hovered = options[hoveredIdx];
    if (hovered && hovered.value !== drag.lastValue) {
      drag.lastValue = hovered.value;
      hapticTap();
      onChange(hovered.value);
    }
  };

  const finishScrub = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const didMove = drag.moved;
    drag.active = false;
    drag.moved = false;

    if (didMove) {
      groupRef.current?.releasePointerCapture?.(event.pointerId);
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
      setScrubbing(false);
      const finalIdx = Math.max(
        0,
        options.findIndex((o) => o.value === drag.lastValue),
      );
      const measured = measureIndex(finalIdx);
      if (measured) setThumb(measured);
    }
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishScrub}
      onPointerCancel={finishScrub}
      className={[
        'relative select-none touch-pan-y items-center gap-0.5 rounded-full bg-[var(--surface-chip)]/65 p-0.5 backdrop-blur-md ring-1 ring-[var(--hairline)]',
        fullWidth ? 'flex w-full' : 'inline-flex',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {thumb && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className={[
            'pointer-events-none absolute bottom-0.5 left-0 top-0.5 rounded-full transition-[transform,width,scale,box-shadow,background-color]',
            scrubbing
              ? 'liquid-glass-lens-active scale-[1.06] duration-75'
              : 'liquid-glass-pill scale-100 duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)]',
          ].join(' ')}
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
              if (suppressClickRef.current) return;
              if (option.value !== value) hapticTap();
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
