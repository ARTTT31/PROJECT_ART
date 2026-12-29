'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { translateText } from '@/lib/i18n/translate';

/**
 * Centralized Dialog Component - Radix UI + Liquid Glass Styling
 *
 * Features:
 * - WCAG AAA compliant with automatic focus management
 * - Focus trap with ESC key support
 * - Liquid Glass UI: Semi-transparent overlay with backdrop-blur
 * - Restores focus to trigger element on close
 * - Follows Workspace design system (16px max radius)
 */

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

function DialogOverlay({
  className,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn(
        // Liquid Glass UI: Semi-transparent overlay with backdrop blur
        'fixed inset-0 z-[1000]',
        'bg-[var(--scrim)] backdrop-blur-md',
        // Smooth fade-in animation
        'data-[state=open]:animate-in data-[state=closed]:animate-out',
        'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        className,
      )}
      {...props}
    />
  );
}
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

function DialogContent({
  className,
  children,
  hideCloseButton = false,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Content> & {
  hideCloseButton?: boolean;
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  const dragStartY = React.useRef<number | null>(null);
  const dragOffsetY = React.useRef(0);

  // Lift the bottom sheet above the software keyboard. iOS keeps the layout
  // viewport tall and shrinks only visualViewport, so a fixed bottom sheet
  // would otherwise sit underneath the keys.
  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty('--keyboard-inset', `${Math.round(inset)}px`);
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      document.documentElement.style.removeProperty('--keyboard-inset');
    };
  }, []);

  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      sheetRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  const onGrabStart = (event: React.TouchEvent<HTMLSpanElement>) => {
    dragStartY.current = event.touches[0]?.clientY ?? null;
    dragOffsetY.current = 0;
  };

  const onGrabMove = (event: React.TouchEvent<HTMLSpanElement>) => {
    if (dragStartY.current === null || !sheetRef.current) return;
    const delta = Math.max(0, (event.touches[0]?.clientY ?? 0) - dragStartY.current);
    dragOffsetY.current = delta;
    sheetRef.current.style.transform = `translateY(${delta}px)`;
    sheetRef.current.style.transition = 'none';
  };

  const onGrabEnd = () => {
    if (!sheetRef.current) return;
    const shouldClose = dragOffsetY.current > 90;
    sheetRef.current.style.transition = '';
    sheetRef.current.style.transform = '';
    dragStartY.current = null;
    dragOffsetY.current = 0;
    if (shouldClose) closeRef.current?.click();
  };

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setRefs}
        className={cn(
          // Positioning: iOS bottom sheet on mobile, centered modal on sm+
          'fixed inset-x-0 bottom-[var(--keyboard-inset,0px)] z-[1001] sm:inset-x-auto sm:bottom-auto sm:left-[50%] sm:top-[50%]',
          'sm:translate-x-[-50%] sm:translate-y-[-50%]',
          // Sizing
          'w-full max-w-none sm:w-[calc(100vw-2rem)] sm:max-w-lg',
          'max-h-[calc(92dvh-var(--keyboard-inset,0px))] sm:max-h-[calc(100dvh-2rem)]',
          // iOS 26 Liquid Glass: bottom-sheet radius on mobile, squircle on desktop
          'liquid-glass-floating liquid-glass-refract rounded-t-[28px] rounded-b-none pb-[env(safe-area-inset-bottom)] sm:rounded-[24px] sm:pb-0',
          // Overflow handling
          'overflow-hidden',
          // Focus styles
          'focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)] focus:ring-offset-2',
          // Animations with iOS spring curve
          'data-[state=open]:animate-in data-[state=closed]:animate-out',
          'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom',
          'sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95',
          'sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%]',
          'sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%]',
          // Duration & iOS deceleration curve
          'duration-[var(--dur-ios-sheet)] ease-[var(--ease-ios-standard)]',
          className,
        )}
        {...props}
      >
        {/* iOS Sheet Grabber with swipe-down to close (mobile only) */}
        <span
          aria-hidden="true"
          onTouchStart={onGrabStart}
          onTouchMove={onGrabMove}
          onTouchEnd={onGrabEnd}
          className="mx-auto flex h-6 w-20 cursor-grab items-center justify-center touch-none sm:hidden"
        >
          <span className="block h-1 w-9 rounded-full bg-[var(--ink-divider)]" />
        </span>
        {children}
        <DialogPrimitive.Close
          ref={closeRef}
          className={cn(
            // Keep mounted as a ref target for swipe-down dismissal when hidden visually.
            hideCloseButton && 'sr-only',
            // Positioning
            'absolute right-4 top-4',
            // Sizing
            'h-8 w-8',
            // Styling
            'rounded-full',
            'inline-flex items-center justify-center',
            // Colors
            'text-[var(--ink-tertiary)] hover:text-[var(--ink)]',
            'hover:bg-[var(--surface-chip)]',
            // Transitions
            'transition-all duration-150 active:scale-[0.95]',
            // Focus ring
            'focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]',
            // Disabled state
            'disabled:pointer-events-none disabled:opacity-50',
          )}
          aria-label={translateText('ปิดหน้าต่าง', 'Close dialog')}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // Layout
      'flex flex-col gap-2',
      // Spacing
      'px-6 pt-6 pb-4',
      // Border separator
      'border-b border-[var(--hairline)]',
      className,
    )}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // Layout
      'flex flex-col-reverse sm:flex-row sm:justify-end',
      // Spacing
      'gap-2 px-6 py-4',
      // Border separator
      'border-t border-[var(--hairline)]',
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

function DialogTitle({
  className,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn(
        // Typography (from design system: Title scale)
        'text-xl font-semibold leading-tight tracking-tight',
        // Color (Ink from design system)
        'text-[var(--ink)]',
        className,
      )}
      {...props}
    />
  );
}
DialogTitle.displayName = DialogPrimitive.Title.displayName;

function DialogDescription({
  className,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn(
        // Typography (from design system: Body scale)
        'text-sm leading-relaxed',
        // Color (Muted from design system)
        'text-[var(--ink-secondary)]',
        className,
      )}
      {...props}
    />
  );
}
DialogDescription.displayName = DialogPrimitive.Description.displayName;

/**
 * DialogTitleSR — visually hidden DialogTitle for screen readers only.
 *
 * Use this when a dialog has no visible header but still needs an accessible
 * name to satisfy Radix UI's ARIA requirements and avoid the console warning:
 *   "Missing `Description` or `aria-describedby={undefined}`"
 *
 * Usage:
 *   <DialogContent>
 *     <DialogTitleSR>ชื่อ Dialog สำหรับ screen reader</DialogTitleSR>
 *     <DialogDescriptionSR>คำอธิบายสั้นๆ สำหรับ screen reader</DialogDescriptionSR>
 *     {children}
 *   </DialogContent>
 */
function DialogTitleSR({
  className,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title ref={ref} className={cn('sr-only', className)} {...props} />;
}
DialogTitleSR.displayName = 'DialogTitleSR';

/**
 * DialogDescriptionSR — visually hidden DialogDescription for screen readers only.
 * Pair with DialogTitleSR when a dialog has no visible header section.
 */
function DialogDescriptionSR({
  className,
  ref,
  ...props
}: React.ComponentPropsWithRef<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description ref={ref} className={cn('sr-only', className)} {...props} />;
}
DialogDescriptionSR.displayName = 'DialogDescriptionSR';

const DialogBody = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // Scrollable content area
      'overflow-y-auto',
      'max-h-[calc(100dvh-14rem)]',
      // Spacing
      'px-6 py-4',
      className,
    )}
    {...props}
  />
);
DialogBody.displayName = 'DialogBody';

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogTitleSR,
  DialogDescription,
  DialogDescriptionSR,
  DialogBody,
};
