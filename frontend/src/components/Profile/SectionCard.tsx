'use client';

import React from 'react';

// ─────────────────────────────────────────────────────────────
// Section Card Component
// ─────────────────────────────────────────────────────────────

interface SectionCardProps {
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  iconRing: string;
  title: string;
  subtitle: string;
  badge?: string;
  action?: React.ReactNode;
  /** Keep a small icon-only action pinned beside the title on mobile. */
  inlineAction?: boolean;
  children: React.ReactNode;
}

export function SectionCard({
  icon,
  iconBg,
  iconColor,
  iconRing,
  title,
  subtitle,
  badge,
  action,
  inlineAction = false,
  children,
}: SectionCardProps) {
  return (
    <section className="ios-grouped-list flex h-full flex-col transition-all duration-200">
      {/* A narrow screen stacks the action under the copy unless it's a compact icon control. */}
      <div
        className={`flex gap-2 border-b border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 ${
          inlineAction ? 'flex-row items-center justify-between' : 'flex-col'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget ${iconBg} ${iconColor} ring-1 ${iconRing}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-[var(--ink)] leading-snug">
                {title}
              </h2>
              {badge && (
                <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink-muted)] ring-1 ring-[var(--hairline)]">
                  {badge}
                </span>
              )}
            </div>
            <p className="text-[12px] leading-snug text-[var(--ink-muted)]">
              {subtitle}
            </p>
          </div>
        </div>
        {action && (
          <div className={`shrink-0 ${inlineAction ? 'self-center' : 'self-start sm:self-auto'}`}>
            {action}
          </div>
        )}
      </div>
      <div className="flex-1 p-5 sm:p-6">{children}</div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────
// Inset Text Field (iOS Grouped Style)
// ─────────────────────────────────────────────────────────────

interface InsetFieldProps {
  id?: string;
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  icon: React.ReactNode;
  trailing?: React.ReactNode;
  required?: boolean;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  readOnly?: boolean;
  hint?: string;
}

export function InsetField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  icon,
  trailing,
  required,
  autoComplete,
  inputMode,
  readOnly,
  hint,
}: InsetFieldProps) {
  const inputId = id || `field-${label.replace(/[^a-zA-Z0-9ก-๙]/g, '-').toLowerCase()}`;

  return (
    <div>
      <div className="mb-1.5 ml-1 flex items-center justify-between">
        <label
          htmlFor={inputId}
          className="block text-[12px] font-bold text-[var(--ink-secondary)] cursor-pointer"
        >
          {label}
        </label>
        {hint && <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">{hint}</span>}
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[var(--ink-tertiary)]">
          {icon}
        </span>
        <input
          id={inputId}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          autoComplete={autoComplete}
          inputMode={inputMode}
          readOnly={readOnly}
          className={[
            'relative z-0 w-full rounded-apple-widget py-3 text-[16px] sm:text-[14px] font-medium text-[var(--ink)] placeholder:text-[var(--ink-faint)] transition-all duration-150',
            readOnly
              ? 'bg-[var(--surface-grouped-2)] cursor-default select-text'
              : 'liquid-glass-well focus:border-[color-mix(in_srgb,var(--accent)_55%,transparent)] focus:bg-[var(--surface)] focus:outline-hidden focus:shadow-[0_0_0_4px_var(--accent-ring)]',
            trailing ? '!pr-12' : '!pr-4',
          ].join(' ')}
          style={{ paddingLeft: '2.75rem' }}
        />
        {trailing && <div className="absolute right-2 top-1/2 z-10 -translate-y-1/2">{trailing}</div>}
      </div>
    </div>
  );
}

export default SectionCard;
