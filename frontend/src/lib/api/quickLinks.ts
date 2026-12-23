'use client';

import { fetchWithAuth } from './fetchWithAuth';
import { serializeQuickLinks, type QuickLink } from '@/utils/quickLinks';

export type SaveQuickLinksResult =
  | { ok: true; raw: string }
  | { ok: false; raw: string; reason: 'server'; data: unknown }
  | { ok: false; raw: string; reason: 'network' };

/**
 * Persist the whole quick-link list through the profile quick-links endpoint.
 *
 * The API takes the entire array as one JSON string, so callers pass the list
 * they want stored and get back the exact text to put into the session. The
 * profile page needs the server message on failure; the sidebar only needs
 * yes/no, so both use this one wrapper instead of each duplicating the POST.
 */
export async function saveQuickLinks(links: QuickLink[]): Promise<SaveQuickLinksResult> {
  const raw = serializeQuickLinks(links);
  try {
    const response = await fetchWithAuth('/api/v1/profile/quick-links', {
      method: 'POST',
      body: JSON.stringify({ quick_links: raw }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return { ok: false, raw, reason: 'server', data };
    }
    return { ok: true, raw };
  } catch {
    return { ok: false, raw, reason: 'network' };
  }
}

/** Persist the list and return the stored text, or `null` on any failure. */
export async function persistQuickLinks(links: QuickLink[]): Promise<string | null> {
  const result = await saveQuickLinks(links);
  return result.ok ? result.raw : null;
}
