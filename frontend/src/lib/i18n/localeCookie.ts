/**
 * The interface language also travels in a cookie.
 *
 * It is stored in localStorage because it is a per-device display choice, but
 * the browser tab title is server-rendered, and `generateMetadata()` cannot read
 * localStorage. Mirrors the choice into a small readable cookie so the title is
 * already in the right language on first paint; without the cookie the server
 * keeps Thai, which is the default.
 */

export const LOCALE_COOKIE = 'app_locale';
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export type CookieLocale = 'th' | 'en';

export function parseLocaleCookie(value: string | undefined | null): CookieLocale {
  return value === 'en' ? 'en' : 'th';
}

export function localeCookie(locale: CookieLocale): string {
  return `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
}
