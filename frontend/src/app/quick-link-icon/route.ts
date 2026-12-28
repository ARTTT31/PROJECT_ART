import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { NextResponse } from 'next/server';
import { isPrivateIpv4, isPrivateIpv6, isPublicExternalHostname } from '@/utils/publicHost';

/**
 * Resolves a quick link's real website icon the way a browser bookmark does:
 * read the page's `<link rel="icon">` / `apple-touch-icon` tags first, then
 * `/favicon.ico`, then public favicon caches. The browser cannot read
 * cross-origin HTML itself, so this route does it server-side and keeps the
 * image bytes in memory for a day.
 *
 * Only public http(s) hosts are fetched here (SSRF guard, checked again on
 * every redirect hop). Private/LAN hosts are loaded directly by the client
 * from their own origin instead.
 */

export const dynamic = 'force-dynamic';

const MAX_HTML_BYTES = 512 * 1024;
const MAX_ICON_BYTES = 1024 * 1024;
const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 4;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

interface CachedIcon {
  contentType: string | null;
  body: ArrayBuffer | null;
  expiresAt: number;
}

const cache = new Map<string, CachedIcon>();

function readCache(key: string): CachedIcon | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  // Refresh recency so the cap drops the least recently used entry.
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function writeCache(key: string, entry: CachedIcon) {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function isPublicExternalUrl(url: URL): boolean {
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    isPublicExternalHostname(url.hostname)
  );
}

/** Reject hostnames whose DNS records point at private, loopback, or metadata IPs. */
async function resolvesToPublicIps(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const literalVersion = isIP(host);
  if (literalVersion === 4) return !isPrivateIpv4(host);
  if (literalVersion === 6) return !isPrivateIpv6(host);
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records.length) return false;
    return records.every((record) =>
      record.family === 4 ? !isPrivateIpv4(record.address) : !isPrivateIpv6(record.address),
    );
  } catch {
    return false;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer as ArrayBuffer;
}

/** Fetch a public URL, following redirects only to other public http(s) URLs. */
async function fetchPublic(
  target: string,
  accept: string,
): Promise<{ res: Response; finalUrl: URL } | null> {
  let current: URL;
  try {
    current = new URL(target);
  } catch {
    return null;
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isPublicExternalUrl(current)) return null;
    if (!(await resolvesToPublicIps(current.hostname))) return null;
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          accept,
          'user-agent': 'Mozilla/5.0 (compatible; ARTWorkspaceQuickLinkIcon/1.0)',
        },
      });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location) return null;
      try {
        current = new URL(location, current);
      } catch {
        return null;
      }
      continue;
    }
    return res.ok ? { res, finalUrl: current } : null;
  }
  return null;
}

async function readLimited(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Identify common icon formats from magic bytes; content-type headers lie. */
function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && (bytes[2] === 0x01 || bytes[2] === 0x02) && bytes[3] === 0x00) {
    return 'image/x-icon';
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, 512))
    .trimStart()
    .toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function readAttribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/** Icon URLs declared in the page, regular icons before apple-touch-icons. */
function extractIconCandidates(html: string, pageUrl: string): string[] {
  const found: Array<{ href: string; priority: number; size: number }> = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const relValue = (readAttribute(tag, 'rel') ?? '').toLowerCase();
    const relTokens = relValue.split(/\s+/);
    const isIcon = relTokens.includes('icon');
    const isAppleTouch = relValue.includes('apple-touch-icon');
    if (!isIcon && !isAppleTouch) continue;

    const rawHref = (readAttribute(tag, 'href') ?? '').trim();
    if (!rawHref || rawHref.toLowerCase().startsWith('data:')) continue;

    let href: string;
    try {
      href = new URL(decodeHtmlEntities(rawHref), pageUrl).href;
    } catch {
      continue;
    }

    const sizeText = (readAttribute(tag, 'sizes') ?? '').toLowerCase();
    const size = sizeText
      .split(/\s+/)
      .reduce((max, part) => {
        const width = Number(part.split('x')[0]);
        return Number.isFinite(width) ? Math.max(max, width) : max;
      }, 0);

    found.push({ href, priority: isIcon && !isAppleTouch ? 0 : 1, size });
  }
  found.sort((a, b) => a.priority - b.priority || b.size - a.size);
  return [...new Set(found.map((entry) => entry.href))];
}

async function resolveIcon(pageKey: string, pageUrl: URL, size: number): Promise<CachedIcon> {
  const cached = readCache(pageKey);
  if (cached) return cached;

  let base = pageUrl;
  const candidates: string[] = [];

  const page = await fetchPublic(pageUrl.href, 'text/html,application/xhtml+xml');
  if (page) {
    base = page.finalUrl;
    const bytes = await readLimited(page.res, MAX_HTML_BYTES);
    if (bytes) {
      const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      candidates.push(...extractIconCandidates(html, base.href));
    }
  }

  const hostname = base.hostname.toLowerCase();
  candidates.push(
    `${base.origin}/favicon.ico`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=${size}`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(hostname)}.ico`,
  );

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const fetched = await fetchPublic(candidate, 'image/*,*/*;q=0.8');
    if (!fetched) continue;
    const bytes = await readLimited(fetched.res, MAX_ICON_BYTES);
    if (!bytes || bytes.byteLength === 0) continue;
    const contentType = sniffImageType(bytes);
    if (!contentType) continue;
    const entry: CachedIcon = {
      contentType,
      body: toArrayBuffer(bytes),
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    writeCache(pageKey, entry);
    return entry;
  }

  const miss: CachedIcon = {
    contentType: null,
    body: null,
    expiresAt: Date.now() + FAILURE_TTL_MS,
  };
  writeCache(pageKey, miss);
  return miss;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  let pageUrl: URL;
  try {
    pageUrl = new URL(params.get('url') ?? '');
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!isPublicExternalUrl(pageUrl)) {
    return new NextResponse(null, { status: 400 });
  }

  pageUrl.hash = '';
  const rawSize = Number(params.get('sz'));
  const size = Number.isFinite(rawSize) ? Math.min(Math.max(Math.round(rawSize), 16), 128) : 64;
  const icon = await resolveIcon(`${pageUrl.href}|${size}`, pageUrl, size);

  if (!icon.body || !icon.contentType) {
    return new NextResponse(null, {
      status: 404,
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  }

  return new NextResponse(icon.body, {
    status: 200,
    headers: {
      'Content-Type': icon.contentType,
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'X-Content-Type-Options': 'nosniff',
      // Sandboxed CSP ensures an attacker-supplied SVG opened directly cannot
      // execute scripts on this app's origin.
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
