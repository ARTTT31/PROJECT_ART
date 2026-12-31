'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { hapticTap } from '@/utils/haptics';

export interface IosContextMenuItem {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

interface UseIosContextMenuOptions {
  items: IosContextMenuItem[];
  /** Accessible name of the menu (role="menu"). */
  ariaLabel: string;
}

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;

/** Inputs keep their native right-click menu (paste, spell-check). */
function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

/**
 * iOS long-press context menu as a hook.
 *
 * Spread `triggerProps` on the element that opens the menu and render `menu`
 * next to it. No extra DOM node is added, so the glass widget-card selector
 * (which depends on the grid's child structure) keeps matching.
 *
 * Long-press on touch or right-click from a mouse opens a Liquid Glass menu at
 * the press point; it closes on scroll, resize, Escape, backdrop press or item
 * choice. `onClickCapture` swallows the click that follows a long press so the
 * row underneath is not also activated.
 */
export function useIosContextMenu({ items, ariaLabel }: UseIosContextMenuOptions) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; origin: string } | null>(null);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const openAt = useCallback((x: number, y: number) => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    hapticTap();
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 350);
    setAnchor({ x, y });
  }, []);

  const close = useCallback(() => {
    setAnchor(null);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  useLayoutEffect(() => {
    if (!anchor) {
      return;
    }
    const rect = menuRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 200;
    const height = rect?.height ?? 0;
    const fitsRight = anchor.x + width + 8 <= window.innerWidth;
    const fitsBelow = anchor.y + height + 8 <= window.innerHeight;
    const left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(anchor.y, window.innerHeight - height - 8));
    setPosition({
      left,
      top,
      origin: `${fitsBelow ? 'top' : 'bottom'} ${fitsRight ? 'left' : 'right'}`,
    });
    const firstEnabled = itemRefs.current.find((el) => el && !el.disabled);
    firstEnabled?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    if (!anchor) return;
    const moveFocus = (delta: number, fromEdge?: 'start' | 'end') => {
      const enabled = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el && !el.disabled));
      if (enabled.length === 0) return;
      if (fromEdge === 'start') {
        enabled[0].focus({ preventScroll: true });
        return;
      }
      if (fromEdge === 'end') {
        enabled[enabled.length - 1].focus({ preventScroll: true });
        return;
      }
      const current = enabled.indexOf(document.activeElement as HTMLButtonElement);
      const next = current === -1 ? 0 : (current + delta + enabled.length) % enabled.length;
      enabled[next].focus({ preventScroll: true });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveFocus(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        moveFocus(0, 'start');
      } else if (event.key === 'End') {
        event.preventDefault();
        moveFocus(0, 'end');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [anchor, close]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' || event.button !== 0) return;
    if (isEditable(event.target)) return;
    // Preserve native touch long-press when the user already has text selected.
    if (window.getSelection()?.toString()) return;
    clearTimer();
    startRef.current = { x: event.clientX, y: event.clientY };
    timerRef.current = window.setTimeout(() => {
      const start = startRef.current;
      if (start) openAt(start.x, start.y);
      startRef.current = null;
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const start = startRef.current;
    if (!start) return;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > MOVE_CANCEL_PX) {
      clearTimer();
      startRef.current = null;
    }
  };

  const onPointerEnd = () => {
    clearTimer();
    startRef.current = null;
  };

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (isEditable(event.target)) return;
    event.preventDefault();
    clearTimer();
    startRef.current = null;
    openAt(event.clientX, event.clientY);
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (suppressClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const triggerProps: HTMLAttributes<HTMLElement> = {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onContextMenu,
    onClickCapture,
  };

  const menu =
    anchor && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[1060] bg-[var(--scrim)] backdrop-blur-[3px] transition-opacity duration-150"
            onPointerDown={(event) => {
              event.preventDefault();
              close();
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              close();
            }}
          >
            <div
              ref={menuRef}
              role="menu"
              aria-label={ariaLabel}
              className="ios-context-menu liquid-glass-popover fixed min-w-[200px] max-w-[calc(100vw-1rem)] rounded-[18px] p-1.5"
              style={{
                left: position?.left ?? anchor.x,
                top: position?.top ?? anchor.y,
                transformOrigin: position?.origin ?? 'top left',
              }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {items.map((item, index) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    ref={(node) => {
                      itemRefs.current[index] = node;
                    }}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      if (item.disabled) return;
                      hapticTap();
                      close();
                      item.onSelect();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-[14px] font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40 active:scale-[0.98] ${
                      item.destructive
                        ? 'text-[var(--danger-ink)] hover:bg-[var(--danger-soft)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-chip)]'
                    }`}
                  >
                    {Icon && <Icon size={16} aria-hidden="true" className="shrink-0 opacity-80" />}
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  return { triggerProps, menu };
}

export default useIosContextMenu;
