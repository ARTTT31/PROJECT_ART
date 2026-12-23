import { isPublicExternalHostname } from '../publicHost';

/** True for an absolute http(s) URL; internal paths and other schemes are false. */
export function isExternalUrl(url: string) {
  return /^https?:\/\//i.test(url);
}

/**
 * Returns a Google S2 favicon URL for a public external http(s) URL, or `null`
 * for internal paths, invalid URLs, or private/LAN hosts.
 */
export function getQuickLinkFaviconUrl(url: string, size = 64): string | null {
  const trimmed = url.trim();
  if (!isExternalUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    if (!isPublicExternalHostname(hostname)) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=${size}`;
  } catch {
    return null;
  }
}

/**
 * Real-site icon sources tried in order until one loads. For public sites the
 * server resolver goes first: like a browser bookmark, it reads the page's
 * `<link rel="icon">` tags (the browser cannot read cross-origin HTML itself).
 * Google's favicon service, DuckDuckGo's icon cache and `/favicon.ico` stay as
 * fallbacks. Private/LAN hosts skip public services and load the site's own
 * icon files directly from the browser.
 */
export function getQuickLinkFaviconSources(url: string, size = 64): string[] {
  const trimmed = url.trim();
  if (!isExternalUrl(trimmed)) return [];
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return [];
  }
  const hostname = parsed.hostname.toLowerCase();
  const origin = parsed.origin;
  const sources = isPublicExternalHostname(hostname)
    ? [
        `/quick-link-icon?url=${encodeURIComponent(trimmed)}&sz=${size}`,
        getQuickLinkFaviconUrl(trimmed, size) ?? '',
        `https://icons.duckduckgo.com/ip3/${encodeURIComponent(hostname)}.ico`,
        `${origin}/favicon.ico`,
      ]
    : [
        `${origin}/favicon.ico`,
        `${origin}/apple-touch-icon.png`,
        `${origin}/apple-touch-icon-precomposed.png`,
      ];
  return sources.filter((source, index) => source && sources.indexOf(source) === index);
}
