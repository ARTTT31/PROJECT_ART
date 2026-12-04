/**
 * User-Agent parsing utilities for session display
 */

import type { ParsedUA } from '@/types';
import { getActiveLocale, translateText } from '@/lib/i18n/translate';

/**
 * Parse a User-Agent string into human-readable browser + OS info.
 * Intentionally lightweight — no external dependency needed.
 */
export function parseUserAgent(ua: string | null | undefined): ParsedUA {
  const unknown = translateText('ไม่ระบุ', 'Unknown');
  if (!ua) {
    return { browser: unknown, os: unknown, isMobile: false };
  }

  const lower = ua.toLowerCase();

  // Version lookups run against the lowercased string on purpose: user agents
  // spell tokens with inconsistent capitalisation ("Mac OS X", "Android 14",
  // "Chrome/120"), so matching the original would silently drop every version.

  // ── OS ───────────────────────────────────────────────
  let os = unknown;
  if (lower.includes('windows')) {
    if (lower.includes('windows nt 10')) os = 'Windows 10/11';
    else if (lower.includes('windows nt 6.3')) os = 'Windows 8.1';
    else if (lower.includes('windows nt 6.2')) os = 'Windows 8';
    else if (lower.includes('windows nt 6.1')) os = 'Windows 7';
    else os = 'Windows';
  } else if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ipod')) {
    // Must be checked before 'mac os x': iOS agents contain "like Mac OS X",
    // so ordering these the other way round reports every iPhone as a Mac.
    const ver = lower.match(/os (\d+[._]\d+)/);
    os = ver ? `iOS ${ver[1].replace('_', '.')}` : 'iOS';
  } else if (lower.includes('android')) {
    const ver = lower.match(/android (\d+(\.\d+)?)/);
    os = ver ? `Android ${ver[1]}` : 'Android';
  } else if (lower.includes('mac os x')) {
    const ver = lower.match(/mac os x (\d+[._]\d+)/);
    os = ver ? `macOS ${ver[1].replace('_', '.')}` : 'macOS';
  } else if (lower.includes('linux')) {
    os = 'Linux';
  } else if (lower.includes('cros')) {
    os = 'Chrome OS';
  }

  // ── Browser ──────────────────────────────────────────
  let browser = unknown;
  if (lower.includes('edg/')) {
    const ver = lower.match(/edg\/(\d+)/);
    browser = ver ? `Edge ${ver[1]}` : 'Edge';
  } else if (lower.includes('opr/') || lower.includes('opera')) {
    const ver = lower.match(/opr\/(\d+)/);
    browser = ver ? `Opera ${ver[1]}` : 'Opera';
  } else if (lower.includes('firefox/')) {
    const ver = lower.match(/firefox\/(\d+)/);
    browser = ver ? `Firefox ${ver[1]}` : 'Firefox';
  } else if (lower.includes('chrome/') && !lower.includes('edg/')) {
    const ver = lower.match(/chrome\/(\d+)/);
    browser = ver ? `Chrome ${ver[1]}` : 'Chrome';
  } else if (lower.includes('safari/') && !lower.includes('chrome')) {
    const ver = lower.match(/version\/(\d+(\.\d+)?)/);
    browser = ver ? `Safari ${ver[1]}` : 'Safari';
  }

  const isMobile = /mobile|android|iphone|ipad|ipod|phone/i.test(ua);

  return { browser, os, isMobile };
}

/** Labels that are too coarse to tell two devices apart. */
const GENERIC_DEVICE_LABELS = new Set(['mobile', 'desktop', 'tablet']);

/**
 * A human device name: the stored label when specific, otherwise browser + OS
 * parsed from the user agent. Shared by the admin panel and the profile's own
 * device list so both describe a session the same way.
 */
export function describeDevice(
  userAgent: string | null | undefined,
  deviceLabel: string | null | undefined,
): string {
  if (deviceLabel && !GENERIC_DEVICE_LABELS.has(deviceLabel.toLowerCase())) {
    return deviceLabel;
  }
  const parsed = parseUserAgent(userAgent);
  const parts = [parsed.browser, parsed.os].filter(
    (part) => part && part !== 'ไม่ระบุ' && part !== 'Unknown',
  );
  if (parts.length > 0) return parts.join(' · ');
  return deviceLabel || translateText('ไม่ระบุอุปกรณ์', 'Unknown device');
}

/**
 * Format an ISO date string into a relative + absolute Thai display.
 * e.g. "2 ชั่วโมงที่แล้ว · 14:30 9 มิ.ย."
 *
 * `{ seconds: false }` drops the seconds from the absolute half. Use it where
 * the exact second is noise — an expiry hours away reads worse as "18 ธ.ค.
 * 10:59:44" than as "18 ธ.ค. 10:59".
 */
export function formatRelativeTime(
  isoDate: string | null | undefined,
  options: { seconds?: boolean } = {},
): {
  relative: string;
  absolute: string;
} {
  if (!isoDate) {
    return { relative: translateText('ไม่ระบุ', 'Unknown'), absolute: '' };
  }

  const localeTag = getActiveLocale() === 'en' ? 'en-US' : 'th-TH';
  const date = new Date(isoDate);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  let relative = '';
  if (diffSec < 60) {
    relative = translateText('เมื่อสักครู่', 'Just now');
  } else if (diffMin < 60) {
    relative = translateText('{count} นาทีที่แล้ว', '{count} min ago', { count: diffMin });
  } else if (diffHour < 24) {
    relative = translateText('{count} ชั่วโมงที่แล้ว', '{count} hr ago', { count: diffHour });
  } else if (diffDay < 30) {
    relative = translateText('{count} วันที่แล้ว', '{count} days ago', { count: diffDay });
  } else {
    relative = date.toLocaleDateString(localeTag, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  const absolute =
    date.toLocaleTimeString(localeTag, {
      hour: '2-digit',
      minute: '2-digit',
      ...(options.seconds === false ? {} : { second: '2-digit' }),
    }) +
    ' ' +
    date.toLocaleDateString(localeTag, { day: 'numeric', month: 'short' });

  return { relative, absolute };
}

/**
 * Format an API timestamp for display.
 * 
 * API ส่งค่า naive UTC string (เช่น `2026-11-16T08:37:03`) โดยไม่มี offset.
 * ฟังก์ชันนี้เติม `Z` ให้และแปลงเป็นเวลาไทย (Asia/Bangkok).
 */
export function formatAPITimestamp(value: string | null | undefined): string {
  if (!value) return '';
  const iso = /[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(getActiveLocale() === 'en' ? 'en-US' : 'th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
