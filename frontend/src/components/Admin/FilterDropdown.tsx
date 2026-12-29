'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { hapticTap } from '@/utils/haptics';
import type { FilterOption } from './userManagementModel';

export default function FilterDropdown({
  ariaLabel,
  value,
  onChange,
  options,
  align = 'left',
  textOnly = false,
}: {
  ariaLabel: string;
  value: string;
  onChange: (val: string) => void;
  options: FilterOption[];
  align?: 'left' | 'right';
  /** Render labels without option icons (selection checkmark remains visible). */
  textOnly?: boolean;
}) {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  const close = useCallback((refocus = true) => {
    setIsOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const updatePlacement = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const minWidth = Math.max(rect.width, 175);
    const maxWidth = 240;
    const width = Math.min(maxWidth, Math.max(minWidth, 175));
    const margin = 8;
    const preferredLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.min(Math.max(margin, preferredLeft), window.innerWidth - width - margin);
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeUp = spaceBelow < 240 && rect.top > spaceBelow;
    setPlacement({
      left,
      minWidth,
      ...(placeUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
    });
  }, [align]);

  useEffect(() => {
    if (!isOpen) return;
    updatePlacement();
    setActive(Math.max(0, options.findIndex((opt) => opt.value === value)));
    menuRef.current?.focus({ preventScroll: true });

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      }
    };

    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      close(false);
    };

    const handleResize = () => updatePlacement();

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, updatePlacement, options, value, close]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (options.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((current) => (current + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current) => (current - 1 + options.length) % options.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = options[active];
      if (opt) {
        hapticTap();
        onChange(opt.value);
        close(true);
      }
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  return (
    <div className="relative w-full sm:w-auto">
      {/* Visual Custom Dropdown Button */}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => {
          hapticTap();
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            hapticTap();
            setIsOpen(true);
          }
        }}
        style={{ minHeight: '42px', height: '42px', borderRadius: '9999px' }}
        className={`w-full sm:w-auto inline-flex items-center justify-between gap-2.5 rounded-full border px-4 text-[13px] font-bold transition-all active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          isOpen
            ? 'border-[var(--accent)] bg-[var(--surface)] ring-2 ring-[var(--accent-ring)] text-[var(--ink)]'
            : value
              ? 'border-[var(--accent-border)] bg-[var(--accent-soft-weak)] text-[var(--accent-text)] hover:bg-[var(--accent-soft)]'
              : 'border-[var(--hairline)] bg-[var(--surface-grouped)] text-[var(--ink)] hover:bg-[var(--surface-chip-2)]'
        }`}
      >
        <span className="inline-flex items-center gap-2 truncate">
          {!textOnly && selectedOption.icon}
          <span>{selectedOption.label}</span>
        </span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[var(--accent-text)]' : 'text-[var(--ink-tertiary)]'
          }`}
        />
      </button>

      {/* Portaled Liquid Glass Popover Menu — escapes ancestor backdrop-filter */}
      {isOpen &&
        placement &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            style={{
              position: 'fixed',
              left: placement.left,
              top: placement.top,
              bottom: placement.bottom,
              minWidth: placement.minWidth,
              maxWidth: 240,
            }}
            className="z-[70] overflow-hidden rounded-apple-lg liquid-glass-popover p-1.5 outline-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="space-y-0.5">
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === active;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActive(idx)}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      hapticTap();
                      onChange(opt.value);
                      close(true);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-apple-md px-3 py-2 text-[13px] font-semibold transition-all duration-150 ${
                      isSelected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : isActive
                          ? 'bg-[var(--surface-grouped)] text-[var(--ink)]'
                          : 'text-[var(--ink)] hover:bg-[var(--surface-grouped)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      {!textOnly && opt.icon}
                      <span>{opt.label}</span>
                    </span>
                    {isSelected && (
                      <Check size={14} aria-hidden="true" className="shrink-0 text-[var(--accent-text)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}

      {/* Accessible native select for test automation & screen readers */}
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="sr-only"
        tabIndex={-1}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
