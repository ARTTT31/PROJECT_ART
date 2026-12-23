/**
 * Host checks shared by the browser bundle (`quickLinks.ts`) and the server
 * icon resolver route (`app/quick-link-icon/route.ts`). Kept free of React and
 * icon imports so the route handler can use it.
 */

const PRIVATE_IPV4_PATTERN =
  /^(?:0|10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}$|^169\.254\.\d{1,3}\.\d{1,3}$|^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$|^192\.168\.\d{1,3}\.\d{1,3}$/;

/** True when a hostname is a public domain worth asking a favicon service about. */
export function isPublicExternalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || !host.includes('.')) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  if (host.includes(':')) return false; // IPv6 literal
  if (PRIVATE_IPV4_PATTERN.test(host)) return false;
  return true;
}
