import { ALL_PAGES, canAccessPage, type PageAccessSubject } from '../accessiblePages';
import type { QuickLink } from './model';

// ── Page-access awareness ────────────────────────────────────────────────────
// A quick link can point at an in-app route, so it has to obey the same
// permission gate as the main menu. A browser bookmark cannot know that this
// account may not open /camera — this is what makes the link part of the
// workspace instead of a URL that happens to be stored here.

/** In-app routes only an admin may open. */
const ADMIN_ONLY_SEGMENTS = ['admin', 'audit'];

/** The page id an in-app URL belongs to, or null for external/root links. */
export function quickLinkPageId(url: string): string | null {
  if (!url.startsWith('/') || url.startsWith('//')) return null;
  const [path] = url.split(/[?#]/);
  const segment = path.split('/').filter(Boolean)[0];
  return segment ?? null;
}

/** Whether this link should be rendered for this account. */
export function isQuickLinkVisible(
  link: Pick<QuickLink, 'url'>,
  user: PageAccessSubject | null | undefined,
): boolean {
  const pageId = quickLinkPageId(link.url);
  if (!pageId) return true;
  if (ADMIN_ONLY_SEGMENTS.includes(pageId)) return user?.role === 'admin';
  // Only the pages this product knows about have a permission of their own;
  // an unknown deep route is not a reason to hide the link.
  if (!(ALL_PAGES as readonly string[]).includes(pageId)) return true;
  return canAccessPage(user, pageId);
}
