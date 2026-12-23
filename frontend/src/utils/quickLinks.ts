'use client';

import type { ComponentType, CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  SiGoogle,
  SiGoogledrive,
  SiGmail,
  SiGithub,
  SiLine,
  SiFacebook,
  SiYoutube,
  SiX,
  SiApple,
  SiInstagram,
  SiTiktok,
  SiDiscord,
  SiTelegram,
  SiNotion,
  SiFigma,
  SiTrello,
  SiSpotify,
  SiWhatsapp,
  SiReddit,
  SiDocker,
} from '@icons-pack/react-simple-icons';
import { ALL_PAGES, canAccessPage, type PageAccessSubject } from './accessiblePages';
import { isPublicExternalHostname } from './publicHost';

export { isPublicExternalHostname };
import {
  Bookmark,
  Briefcase,
  Calendar,
  FileText,
  Globe,
  Link as LinkIcon,
  Mail,
  Settings,
  Star,
  Home,
  Database,
  Users,
  Heart,
  Music,
  Camera,
  ShoppingBag,
  MapPin,
  Phone,
  Clock,
  Bell,
  BarChart3,
  Code,
  Image,
  Video,
  Zap,
  Shield,
  BookOpen,
  Coffee,
  Gamepad2,
  Headphones,
  Layers,
  Monitor,
  Palette,
  Rocket,
  Tag,
  Target,
  TrendingUp,
  Wifi,
  Wrench,
} from 'lucide-react';

export type QuickLinkIconKey =
  | 'favicon'
  | 'link'
  | 'globe'
  | 'calendar'
  | 'file'
  | 'bookmark'
  | 'star'
  | 'settings'
  | 'mail'
  | 'briefcase'
  | 'home'
  | 'database'
  | 'users'
  | 'heart'
  | 'music'
  | 'camera'
  | 'shopping'
  | 'mappin'
  | 'phone'
  | 'clock'
  | 'bell'
  | 'chart'
  | 'code'
  | 'image'
  | 'video'
  | 'zap'
  | 'shield'
  | 'book'
  | 'coffee'
  | 'gamepad'
  | 'headphones'
  | 'layers'
  | 'monitor'
  | 'palette'
  | 'rocket'
  | 'tag'
  | 'target'
  | 'trending'
  | 'wifi'
  | 'wrench'
  | 'google'
  | 'googledrive'
  | 'gmail'
  | 'github'
  | 'line'
  | 'facebook'
  | 'youtube'
  | 'x'
  | 'apple'
  | 'instagram'
  | 'tiktok'
  | 'discord'
  | 'telegram'
  | 'notion'
  | 'figma'
  | 'trello'
  | 'spotify'
  | 'whatsapp'
  | 'reddit'
  | 'docker';

export type QuickLinkIconComponent = ComponentType<{
  size?: number | string;
  className?: string;
  color?: string;
  style?: CSSProperties;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

/** Alternate destinations a single shortcut can point at (internal tools). */
export type QuickLinkEnvironment = 'staging' | 'development';

export type QuickLinkEnvironmentKey = 'production' | QuickLinkEnvironment;

/** Sidebar chip text; short on purpose, the row is narrow. */
export const QUICK_LINK_ENVIRONMENT_LABELS: Record<QuickLinkEnvironmentKey, string> = {
  production: 'PROD',
  staging: 'STG',
  development: 'DEV',
};

export interface QuickLink {
  id: string;
  label: string;
  url: string;
  icon: QuickLinkIconKey;
  color?: string;
  /** Optional alternate URLs; `url` is always the production destination. */
  envs?: Partial<Record<QuickLinkEnvironment, string>>;
}

export const QUICK_LINK_ICON_MAP: Record<QuickLinkIconKey, QuickLinkIconComponent> = {
  favicon: Globe,
  link: LinkIcon,
  globe: Globe,
  calendar: Calendar,
  file: FileText,
  bookmark: Bookmark,
  star: Star,
  settings: Settings,
  mail: Mail,
  briefcase: Briefcase,
  home: Home,
  database: Database,
  users: Users,
  heart: Heart,
  music: Music,
  camera: Camera,
  shopping: ShoppingBag,
  mappin: MapPin,
  phone: Phone,
  clock: Clock,
  bell: Bell,
  chart: BarChart3,
  code: Code,
  image: Image,
  video: Video,
  zap: Zap,
  shield: Shield,
  book: BookOpen,
  coffee: Coffee,
  gamepad: Gamepad2,
  headphones: Headphones,
  layers: Layers,
  monitor: Monitor,
  palette: Palette,
  rocket: Rocket,
  tag: Tag,
  target: Target,
  trending: TrendingUp,
  wifi: Wifi,
  wrench: Wrench,
  google: SiGoogle,
  googledrive: SiGoogledrive,
  gmail: SiGmail,
  github: SiGithub,
  line: SiLine,
  facebook: SiFacebook,
  youtube: SiYoutube,
  x: SiX,
  apple: SiApple,
  instagram: SiInstagram,
  tiktok: SiTiktok,
  discord: SiDiscord,
  telegram: SiTelegram,
  notion: SiNotion,
  figma: SiFigma,
  trello: SiTrello,
  spotify: SiSpotify,
  whatsapp: SiWhatsapp,
  reddit: SiReddit,
  docker: SiDocker,
};

export type QuickLinkIconCategory = 'general' | 'brand';

export interface QuickLinkIconOption {
  key: QuickLinkIconKey;
  label: string;
  labelEn?: string;
  category: QuickLinkIconCategory;
  brandColor?: string;
}

export const QUICK_LINK_ICON_OPTIONS: QuickLinkIconOption[] = [
  // Auto / Website Favicon
  {
    key: 'favicon',
    label: 'จากเว็บไซต์ (อัตโนมัติ)',
    labelEn: 'Website icon (Auto)',
    category: 'general',
  },

  // General UI Icons (the legacy `link` key stays valid in the map but is not
  // offered: the real site icon / globe covers it without duplicating it)
  { key: 'globe', label: 'เว็บไซต์', labelEn: 'Website', category: 'general' },
  { key: 'calendar', label: 'ปฏิทิน', labelEn: 'Calendar', category: 'general' },
  { key: 'file', label: 'ไฟล์/เอกสาร', labelEn: 'File / document', category: 'general' },
  { key: 'bookmark', label: 'บุ๊คมาร์ค', labelEn: 'Bookmark', category: 'general' },
  { key: 'star', label: 'รายการโปรด', labelEn: 'Favourites', category: 'general' },
  { key: 'settings', label: 'ตั้งค่า', labelEn: 'Settings', category: 'general' },
  { key: 'mail', label: 'อีเมล', labelEn: 'Email', category: 'general' },
  { key: 'briefcase', label: 'งาน/โปรเจกต์', labelEn: 'Work / project', category: 'general' },
  { key: 'home', label: 'หน้าแรก', labelEn: 'Home', category: 'general' },
  { key: 'database', label: 'ฐานข้อมูล', labelEn: 'Database', category: 'general' },
  { key: 'users', label: 'ผู้ใช้', labelEn: 'Users', category: 'general' },
  { key: 'heart', label: 'หัวใจ', labelEn: 'Heart', category: 'general' },
  { key: 'music', label: 'เพลง', labelEn: 'Music', category: 'general' },
  { key: 'camera', label: 'กล้อง', labelEn: 'Camera', category: 'general' },
  { key: 'shopping', label: 'ช้อปปิ้ง', labelEn: 'Shopping', category: 'general' },
  { key: 'mappin', label: 'แผนที่', labelEn: 'Map', category: 'general' },
  { key: 'phone', label: 'โทรศัพท์', labelEn: 'Phone', category: 'general' },
  { key: 'clock', label: 'นาฬิกา', labelEn: 'Clock', category: 'general' },
  { key: 'bell', label: 'กระดิ่ง', labelEn: 'Bell', category: 'general' },
  { key: 'chart', label: 'กราฟ', labelEn: 'Chart', category: 'general' },
  { key: 'code', label: 'โค้ด', labelEn: 'Code', category: 'general' },
  { key: 'image', label: 'รูปภาพ', labelEn: 'Image', category: 'general' },
  { key: 'video', label: 'วิดีโอ', labelEn: 'Video', category: 'general' },
  { key: 'zap', label: 'สายฟ้า', labelEn: 'Bolt', category: 'general' },
  { key: 'shield', label: 'โล่', labelEn: 'Shield', category: 'general' },
  { key: 'book', label: 'หนังสือ', labelEn: 'Book', category: 'general' },
  { key: 'coffee', label: 'กาแฟ', labelEn: 'Coffee', category: 'general' },
  { key: 'gamepad', label: 'เกม', labelEn: 'Games', category: 'general' },
  { key: 'headphones', label: 'หูฟัง', labelEn: 'Headphones', category: 'general' },
  { key: 'layers', label: 'ชั้น', labelEn: 'Layers', category: 'general' },
  { key: 'monitor', label: 'จอ', labelEn: 'Display', category: 'general' },
  { key: 'palette', label: 'จานสี', labelEn: 'Palette', category: 'general' },
  { key: 'rocket', label: 'จรวด', labelEn: 'Rocket', category: 'general' },
  { key: 'tag', label: 'แท็ก', labelEn: 'Tag', category: 'general' },
  { key: 'target', label: 'เป้าหมาย', labelEn: 'Target', category: 'general' },
  { key: 'trending', label: 'แนวโน้ม', labelEn: 'Trending', category: 'general' },
  { key: 'wifi', label: 'ไวไฟ', labelEn: 'Wi-Fi', category: 'general' },
  { key: 'wrench', label: 'ประแจ', labelEn: 'Wrench', category: 'general' },

  // Brand & Social Icons
  { key: 'google', label: 'Google', category: 'brand', brandColor: '#4285F4' },
  { key: 'googledrive', label: 'Google Drive', category: 'brand', brandColor: '#34A853' },
  { key: 'gmail', label: 'Gmail', category: 'brand', brandColor: '#EA4335' },
  { key: 'github', label: 'GitHub', category: 'brand', brandColor: '#24292e' },
  { key: 'line', label: 'LINE', category: 'brand', brandColor: '#06C755' },
  { key: 'facebook', label: 'Facebook', category: 'brand', brandColor: '#1877F2' },
  { key: 'youtube', label: 'YouTube', category: 'brand', brandColor: '#FF0000' },
  { key: 'x', label: 'X (Twitter)', category: 'brand', brandColor: '#000000' },
  { key: 'apple', label: 'Apple', category: 'brand', brandColor: '#000000' },
  { key: 'instagram', label: 'Instagram', category: 'brand', brandColor: '#E4405F' },
  { key: 'tiktok', label: 'TikTok', category: 'brand', brandColor: '#000000' },
  { key: 'discord', label: 'Discord', category: 'brand', brandColor: '#5865F2' },
  { key: 'telegram', label: 'Telegram', category: 'brand', brandColor: '#26A5E4' },
  { key: 'notion', label: 'Notion', category: 'brand', brandColor: '#000000' },
  { key: 'figma', label: 'Figma', category: 'brand', brandColor: '#F24E1E' },
  { key: 'trello', label: 'Trello', category: 'brand', brandColor: '#0052CC' },
  { key: 'spotify', label: 'Spotify', category: 'brand', brandColor: '#1DB954' },
  { key: 'whatsapp', label: 'WhatsApp', category: 'brand', brandColor: '#25D366' },
  { key: 'reddit', label: 'Reddit', category: 'brand', brandColor: '#FF4500' },
  { key: 'docker', label: 'Docker', category: 'brand', brandColor: '#2496ED' },
];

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

/** True for the "use the real website icon" state (including legacy links). */
export function isAutoQuickLinkIcon(icon: QuickLinkIconKey): boolean {
  return icon === 'favicon' || icon === 'link';
}

const DOMAIN_BRAND_RULES: ReadonlyArray<{ match: readonly string[]; icon: QuickLinkIconKey }> = [
  { match: ['mail.google.com'], icon: 'gmail' },
  { match: ['drive.google.com'], icon: 'googledrive' },
  { match: ['google.com', 'google.co.th'], icon: 'google' },
  { match: ['github.com'], icon: 'github' },
  { match: ['line.me'], icon: 'line' },
  { match: ['facebook.com', 'fb.com'], icon: 'facebook' },
  { match: ['youtube.com', 'youtu.be'], icon: 'youtube' },
  { match: ['x.com', 'twitter.com'], icon: 'x' },
  { match: ['apple.com', 'icloud.com'], icon: 'apple' },
  { match: ['instagram.com'], icon: 'instagram' },
  { match: ['tiktok.com'], icon: 'tiktok' },
  { match: ['discord.com', 'discord.gg'], icon: 'discord' },
  { match: ['t.me', 'telegram.org'], icon: 'telegram' },
  { match: ['notion.so', 'notion.site'], icon: 'notion' },
  { match: ['figma.com'], icon: 'figma' },
  { match: ['trello.com'], icon: 'trello' },
  { match: ['spotify.com'], icon: 'spotify' },
  { match: ['whatsapp.com', 'wa.me'], icon: 'whatsapp' },
  { match: ['reddit.com'], icon: 'reddit' },
  { match: ['docker.com'], icon: 'docker' },
];

/** Matches a URL hostname against the built-in brand icon set (used as fallback or hint). */
export function matchBrandIconByUrl(url: string): QuickLinkIconKey | null {
  const trimmed = url.trim();
  if (!isExternalUrl(trimmed)) return null;
  try {
    const hostname = new URL(trimmed).hostname.toLowerCase().replace(/^www\./, '');
    for (const rule of DOMAIN_BRAND_RULES) {
      if (rule.match.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) {
        return rule.icon;
      }
    }
    return null;
  } catch {
    return null;
  }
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
 * A destination this app is willing to render: an absolute http(s) URL or a
 * single-slash in-app path. Protocol-relative (`//host`) and other schemes
 * (`javascript:`, `data:`, `file:`) are rejected — the server applies the same
 * rule in `backend/app/core/quick_links.py`.
 */
export function isQuickLinkUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/')) return true;
  return isExternalUrl(trimmed);
}

const QUICK_LINK_ENV_KEYS: QuickLinkEnvironment[] = ['staging', 'development'];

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

export interface QuickLinkEnvironmentOption {
  key: QuickLinkEnvironmentKey;
  label: string;
  url: string;
}

/** Every destination this link offers, production first. */
export function quickLinkEnvironmentOptions(link: QuickLink): QuickLinkEnvironmentOption[] {
  const options: QuickLinkEnvironmentOption[] = [
    { key: 'production', label: QUICK_LINK_ENVIRONMENT_LABELS.production, url: link.url },
  ];
  for (const key of QUICK_LINK_ENV_KEYS) {
    const url = link.envs?.[key];
    if (url) options.push({ key, label: QUICK_LINK_ENVIRONMENT_LABELS[key], url });
  }
  return options;
}

/** The URL for a chosen environment; unknown values fall back to production. */
export function resolveQuickLinkUrl(
  link: QuickLink,
  environment: string | null | undefined,
): string {
  if (!environment || environment === 'production') return link.url;
  return link.envs?.[environment as QuickLinkEnvironment] ?? link.url;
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
