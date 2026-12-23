import { QUICK_LINK_ICON_MAP, type QuickLinkIconKey } from './icons';
import { isExternalUrl } from './favicon';

/** Alternate destinations a single shortcut can point at (internal tools). */
export type QuickLinkEnvironment = 'staging' | 'development';

export type QuickLinkEnvironmentKey = 'production' | QuickLinkEnvironment;

/** Sidebar chip text; short on purpose, the row is narrow. */
export const QUICK_LINK_ENVIRONMENT_LABELS: Record<QuickLinkEnvironmentKey, string> = {
  production: 'PROD',
  staging: 'STG',
  development: 'DEV',
};

export const QUICK_LINK_ENV_KEYS: QuickLinkEnvironment[] = ['staging', 'development'];

export interface QuickLink {
  id: string;
  label: string;
  url: string;
  icon: QuickLinkIconKey;
  color?: string;
  /** Optional alternate URLs; `url` is always the production destination. */
  envs?: Partial<Record<QuickLinkEnvironment, string>>;
}

/**
 * A destination this app is willing to render: an absolute http(s) URL or a
 * single-slash in-app path. Protocol-relative (`//host`) and other schemes
 * (`javascript:`, `data:`, `file:`) are rejected — the server applies the same
 * rule in `backend/app/domain/quick_links.py`.
 */
export function isQuickLinkUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/')) return true;
  return isExternalUrl(trimmed);
}

/**
 * True when another quick link already points at this URL. The server drops
 * duplicate URLs when it sanitises the list, so the dialog checks this first
 * instead of reporting a save that would silently lose the new row.
 */
export function hasQuickLinkUrl(
  links: readonly Pick<QuickLink, 'id' | 'url'>[],
  url: string,
  excludeId?: string | null,
): boolean {
  const target = url.trim();
  if (!target) return false;
  return links.some((link) => link.id !== excludeId && link.url.trim() === target);
}

/**
 * Human-readable summary of a quick link's destination, used by the settings
 * card and the create/edit dialog so both describe a link the same way.
 */
export function describeQuickLink(url: string) {
  const value = url.trim();
  if (!value) {
    return {
      tone: 'ยังไม่ระบุ',
      toneEn: 'Not set',
      title: 'รอระบุปลายทาง',
      titleEn: 'Destination pending',
      subtitle: 'ลิงก์นี้จะแสดงใน Sidebar',
    };
  }
  if (isExternalUrl(value)) {
    try {
      const parsed = new URL(value);
      return {
        tone: 'ภายนอก',
        toneEn: 'External',
        title: parsed.hostname.replace(/^www\./, '') || value,
        titleEn: parsed.hostname.replace(/^www\./, '') || value,
        subtitle: parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : 'ลิงก์ภายนอก',
      };
    } catch {
      return {
        tone: 'ภายนอก',
        toneEn: 'External',
        title: value,
        titleEn: value,
        subtitle: 'ลิงก์ภายนอก',
      };
    }
  }
  return {
    tone: 'ภายใน',
    toneEn: 'Internal',
    title: 'เส้นทางภายในระบบ',
    titleEn: 'In-app route',
    subtitle: value,
  };
}

const MAIN_MENU_PATHS = new Set(['/dashboard', '/camera', '/admin', '/profile', '/audit']);

function isMainMenuQuickLink(id: string | null, url: string): boolean {
  if (id && id.startsWith('seed-')) return true;
  const trimmed = url.trim().replace(/\/+$/, '');
  return MAIN_MENU_PATHS.has(trimmed);
}

function normalizeEnvironments(raw: unknown): QuickLink['envs'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const envs: Partial<Record<QuickLinkEnvironment, string>> = {};
  for (const key of QUICK_LINK_ENV_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && isQuickLinkUrl(value)) envs[key] = value.trim();
  }
  return Object.keys(envs).length > 0 ? envs : undefined;
}

function normalizeQuickLink(input: any): QuickLink | null {
  if (!input || typeof input !== 'object') return null;

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : null;
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  const icon = (typeof input.icon === 'string' ? input.icon : '') as QuickLinkIconKey;
  const color = typeof input.color === 'string' ? input.color.trim() : undefined;
  const envs = normalizeEnvironments(input.envs);

  if (!label || !url) return null;
  if (isMainMenuQuickLink(id, url)) return null;
  if (!Object.prototype.hasOwnProperty.call(QUICK_LINK_ICON_MAP, icon)) return null;

  // ถ้าไม่มี id ให้สร้างแบบเบื้องต้น (ไว้ key ใน React)
  const safeId =
    id ??
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `ql_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  return { id: safeId, label, url, icon, color, envs };
}

/**
 * A new id for a link created outside the profile form (the sidebar's "save
 * this page" suggestion). Kept at module scope so no component render path
 * calls an impure generator.
 */
export function newQuickLinkId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `ql_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function parseQuickLinks(raw: string | null | undefined): QuickLink[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeQuickLink).filter(Boolean) as QuickLink[];
  } catch {
    return [];
  }
}

export function serializeQuickLinks(links: QuickLink[]) {
  // กันข้อมูลแปลก ๆ
  const cleaned = links.map((l) => normalizeQuickLink(l)).filter(Boolean) as QuickLink[];
  return JSON.stringify(cleaned);
}
