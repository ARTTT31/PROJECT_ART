'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_KEY = 'art_pwa_install_dismissed';

interface InstallSnapshot {
  /** The deferred browser event, or null when the page cannot prompt. */
  prompt: BeforeInstallPromptEvent | null;
  installed: boolean;
}

const SERVER_SNAPSHOT: InstallSnapshot = { prompt: null, installed: false };

let snapshot: InstallSnapshot = SERVER_SNAPSHOT;
let captureAttached = false;
const subscribers = new Set<() => void>();

function publish(next: Partial<InstallSnapshot>) {
  snapshot = { ...snapshot, ...next };
  subscribers.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}

function getSnapshot(): InstallSnapshot {
  return snapshot;
}

function getServerSnapshot(): InstallSnapshot {
  return SERVER_SNAPSHOT;
}

/**
 * Listen for the browser's install event once for the whole page.
 *
 * Two components ask for this state (the floating banner and the header
 * button), and a listener per hook instance meant the event was stored twice
 * and `preventDefault()` was called twice.
 *
 * `preventDefault()` is deliberately NOT called: Chrome answers it with
 * "Banner not shown: beforeinstallpromptevent.preventDefault() called…"
 * whenever the custom banner goes unclicked for the rest of the session — a
 * console error on every page for a purely cosmetic suppression. Calling
 * `prompt()` from our own button still works without it, and the browser's own
 * install affordance (an icon in the address bar) is left in place.
 */
function attachCapture() {
  if (captureAttached || typeof window === 'undefined') return;
  captureAttached = true;

  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (standalone) publish({ installed: true });

  window.addEventListener('beforeinstallprompt', (event) => {
    publish({ prompt: event as BeforeInstallPromptEvent });
  });

  window.addEventListener('appinstalled', () => {
    publish({ prompt: null, installed: true });
  });
}

// Attached at module load (the client chunk) so the event is caught even when it
// fires before hydration.
attachCapture();

/**
 * Forget the captured event and the installed flag. The state is module-wide
 * (one page, one install prompt), so a test that renders two components in a
 * row would otherwise inherit the previous case.
 */
export function resetPwaInstallState() {
  snapshot = SERVER_SNAPSHOT;
  subscribers.forEach((notify) => notify());
}

export function usePwaInstall() {
  const { prompt: deferredPrompt, installed: isInstalled } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const [isIOS, setIsIOS] = useState(false);
  const [isIPad, setIsIPad] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent;
    const isDesktopIPad =
      window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
    const ipad = /iPad/.test(ua) || isDesktopIPad;
    const ios =
      (/iPad|iPhone|iPod/.test(ua) || isDesktopIPad) &&
      !(window as unknown as { MSStream?: unknown }).MSStream;
    setIsIPad(ipad);
    setIsIOS(ios);
    setIsDismissed(sessionStorage.getItem(DISMISS_KEY) === '1');
  }, []);

  const promptInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'manual_ios' | 'unavailable'
  > => {
    if (isInstalled) return 'unavailable';

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          publish({ installed: true, prompt: null });
        } else {
          publish({ prompt: null });
        }
        return choice.outcome;
      } catch (err) {
        console.error('Install prompt error:', err);
        return 'unavailable';
      }
    }

    if (isIOS) {
      return 'manual_ios';
    }

    return 'unavailable';
  }, [deferredPrompt, isInstalled, isIOS]);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore sessionStorage errors
    }
  }, []);

  const isInstallable = !isInstalled && !isDismissed && (!!deferredPrompt || isIOS);

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isIPad,
    canPromptDirectly: !!deferredPrompt,
    promptInstall,
    dismiss,
  };
}
