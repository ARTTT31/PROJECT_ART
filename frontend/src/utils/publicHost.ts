/**
 * Host checks shared by the browser bundle (`quickLinks.ts`) and the server
 * icon resolver route (`app/quick-link-icon/route.ts`). Kept free of React and
 * icon imports so the route handler can use it.
 */

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    octets.push(value);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

/** True when an IPv4 address is non-public (private, loopback, CGNAT, reserved, multicast). */
export function isPrivateIpv4(host: string): boolean {
  const octets = parseIpv4Octets(host);
  if (!octets) return false;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/3)
  return false;
}

/** True when an IPv6 address literal (no brackets) is non-public. */
export function isPrivateIpv6(raw: string): boolean {
  const host = raw.split('%', 1)[0].trim().toLowerCase();
  if (!host.includes(':')) return false;
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('::ffff:')) {
    const tail = host.slice('::ffff:'.length);
    if (tail.includes('.')) return isPrivateIpv4(tail);
    // Hex-encoded IPv4-mapped IPv6 (e.g. ::ffff:7f00:1)
    const parts = tail.split(':');
    if (parts.length === 2 && /^[0-9a-f]{1,4}$/.test(parts[0]) && /^[0-9a-f]{1,4}$/.test(parts[1])) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      return isPrivateIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^f[cd]:/.test(host)) return true; // fc00::/7 ULA
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true; // fe80::/10 link-local
  if (host.startsWith('ff')) return true; // multicast
  if (host.startsWith('2001:db8:') || host.startsWith('2001:0db8:')) return true; // documentation
  return false;
}

/** True when a hostname is a public domain or public IPv4 worth asking a favicon service about. */
export function isPublicExternalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || !host.includes('.')) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return false;
  }
  if (host.includes(':')) return false; // IPv6 literal
  if (/^0x[0-9a-f]+$/.test(host) || /^\d+$/.test(host)) return false;
  if (isPrivateIpv4(host)) return false;
  return true;
}
