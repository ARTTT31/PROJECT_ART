/**
 * Apple-style Haptic Feedback Utility for Mobile & PWA.
 *
 * Uses the Web Vibration API (navigator.vibrate) with micro-pulses
 * calibrated to match Apple HIG physical feedback.
 * Gracefully no-ops in unsupported browsers or desktop environments.
 */

/**
 * iOS Safari 17.4+ does not implement navigator.vibrate(), but toggling a
 * native `<input type="checkbox" switch>` label triggers the Taptic Engine.
 */
function triggerIosSwitchHaptic(): boolean {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOS) return false;

  try {
    let label = document.getElementById('art-ios-haptic-label') as HTMLLabelElement | null;
    if (!label) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = 'art-ios-haptic-input';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      input.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
      label = document.createElement('label');
      label.id = 'art-ios-haptic-label';
      label.htmlFor = input.id;
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
      document.body.appendChild(input);
      document.body.appendChild(label);
    }
    label.click();
    return true;
  } catch {
    return false;
  }
}

export function triggerHaptic(pattern: number | number[]): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      return navigator.vibrate(pattern);
    } catch {
      return false;
    }
  }
  return triggerIosSwitchHaptic();
}

/**
 * Light tap (8-10ms) for switches, tab switches, and button presses.
 */
export function hapticTap(): boolean {
  return triggerHaptic(10);
}

/**
 * Success feedback ([12ms, 40ms, 12ms]) for completing tasks, saving forms, export.
 */
export function hapticSuccess(): boolean {
  return triggerHaptic([12, 40, 12]);
}

/**
 * Warning feedback ([30ms, 50ms, 30ms]) for destructive actions, validation errors.
 */
export function hapticWarning(): boolean {
  return triggerHaptic([30, 50, 30]);
}

/**
 * React hook wrapper for haptics.
 */
export function useHaptics() {
  return {
    tap: hapticTap,
    success: hapticSuccess,
    warning: hapticWarning,
  };
}
