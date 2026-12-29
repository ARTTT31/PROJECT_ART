'use client';

import { hapticTap } from '@/utils/haptics';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name — a switch has no visible text of its own. */
  label: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/**
 * Apple switch (51 × 31 with a 27px knob). Use this for an on/off setting
 * instead of a clickable row or a checkbox, which is what iOS does.
 */
export function Switch({ checked, onChange, label, disabled = false, id, className }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        hapticTap();
        onChange(!checked);
      }}
      className={[
        // `small-control` opts out of the global 24×44px button target in
        // globals.css; that rule also sets `justify-content: center`, which
        // pushed the flex knob to the middle of the track and made it hang
        // out of the right edge when checked.
        'small-control group relative inline-flex h-[31px] w-[51px] shrink-0 rounded-full',
        'transition-colors duration-apple-2 ease-apple',
        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]',
        'disabled:opacity-40',
        checked
          ? 'bg-[var(--success)] bg-gradient-to-b from-white/25 to-black/10 shadow-[inset_0_1px_2px_rgba(0,0,0,0.18),inset_0_-1px_0_rgba(255,255,255,0.30)]'
          : 'bg-[var(--surface-chip)] bg-gradient-to-b from-white/20 to-black/[0.04] ring-1 ring-[var(--hairline)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.10),inset_0_-1px_0_rgba(255,255,255,0.45)]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          // Positioned against the track, not centred by the button's flex
          // context, so the 22px travel always lands 2px from the far edge.
          // Stretches slightly on press like iOS 26's liquid glass switch thumb.
          'pointer-events-none absolute top-[2px] left-0 h-[27px] w-[27px] rounded-full',
          'bg-gradient-to-b from-white/95 to-white/70 ring-1 ring-white/60 backdrop-blur-[8px]',
          'shadow-[inset_0_1px_0_rgba(255,255,255,0.98),inset_0_-1px_1px_rgba(0,0,0,0.06),0_3px_8px_rgba(0,0,0,0.18),0_1px_2px_rgba(0,0,0,0.10)]',
          'transition-[transform,width] duration-apple-2 ease-apple-spring',
          'group-active:w-[33px]',
          checked
            ? 'translate-x-[22px] group-active:translate-x-[16px]'
            : 'translate-x-[2px]',
        ].join(' ')}
      />
    </button>
  );
}

export default Switch;
