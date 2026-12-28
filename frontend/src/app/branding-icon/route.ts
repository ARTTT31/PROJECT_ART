import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';

/**
 * The tab icon and the PWA manifest must follow the workspace logo an admin
 * uploaded, but a manifest cannot point at a `data:` URL and the logo lives in
 * the database. This route resolves the two cases to a real PNG: the stored
 * logo through the API, or the bundled app mark when no logo is set.
 */
const API_BASE = (
  process.env.API_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:8080'
).replace(/\/$/, '');

const MIN_SIZE = 32;
const MAX_SIZE = 512;
const DEFAULT_SIZE = 192;

export const dynamic = 'force-dynamic';

/** Copy into a plain ArrayBuffer, which is what a Response body accepts. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer as ArrayBuffer;
}

/** 1x1 transparent PNG, used only when the bundled icon file is missing. */
const TRANSPARENT_PNG = toArrayBuffer(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  ),
);

function parseSize(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SIZE;
  return Math.min(Math.max(Math.round(parsed), MIN_SIZE), MAX_SIZE);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const size = parseSize(url.searchParams.get('size'));
  const isSafe = url.searchParams.get('safe') === '1' || url.searchParams.get('maskable') === '1';
  const rawUserId = url.searchParams.get('u');
  let userId = rawUserId && /^\d+$/.test(rawUserId) ? Number(rawUserId) : null;
  let hasPersonalLogo = Boolean(userId);
  let resolvedFromCookie = false;

  if (!userId) {
    const cookieHeader = request.headers.get('cookie');
    if (cookieHeader) {
      try {
        const personalRes = await fetch(`${API_BASE}/api/v1/profile/workspace-branding`, {
          cache: 'no-store',
          headers: { cookie: cookieHeader },
        });
        if (personalRes.ok) {
          const personal = (await personalRes.json()) as {
            user_id?: number | null;
            workspace_logo?: string | null;
          };
          if (personal.workspace_logo && personal.user_id) {
            userId = personal.user_id;
            hasPersonalLogo = true;
            resolvedFromCookie = true;
          }
        }
      } catch {
        // Fall through to workspace-wide logo.
      }
    }
  }

  let hasLogo = hasPersonalLogo;
  if (!hasLogo) {
    try {
      const res = await fetch(`${API_BASE}/api/v1/system/branding`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { brand_logo_url?: unknown };
        hasLogo = typeof data.brand_logo_url === 'string' && data.brand_logo_url.length > 0;
      }
    } catch {
      // Backend unreachable: fall back to the bundled icon instead of a broken tab.
    }
  }

  const fallbackName =
    size > 200
      ? isSafe
        ? 'icon-maskable-512.png'
        : 'icon-512.png'
      : isSafe
        ? 'icon-maskable-192.png'
        : 'icon-192.png';

  // Responses resolved from the caller's cookie must never enter a shared CDN
  // cache, or one user's personal logo can be served to another visitor.
  const headers: Record<string, string> = resolvedFromCookie
    ? {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
      }
    : {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
        ...(rawUserId ? {} : { Vary: 'Cookie' }),
      };

  if (hasLogo) {
    try {
      const logoRes = await fetch(
        `${API_BASE}/api/v1/system/branding/logo.png?size=${size}${isSafe ? '&safe=1' : ''}${userId ? `&u=${userId}` : ''}`,
        { cache: 'no-store' },
      );
      if (logoRes.ok) {
        return new NextResponse(await logoRes.arrayBuffer(), { status: 200, headers });
      }
    } catch {
      // Fall through to the bundled icon if the logo fetch fails.
    }
  }

  // The favicon is requested on every page, so a missing bundled file must not
  // turn into a 500 on every page. A 1x1 transparent PNG keeps the response a
  // valid image; the tab simply shows no custom icon.
  let fallbackBytes: ArrayBuffer;
  try {
    fallbackBytes = toArrayBuffer(await readFile(join(process.cwd(), 'public', fallbackName)));
  } catch {
    fallbackBytes = TRANSPARENT_PNG;
  }
  return new NextResponse(fallbackBytes, { status: 200, headers });
}
