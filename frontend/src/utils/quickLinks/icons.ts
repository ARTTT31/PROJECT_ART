import type { ComponentType, CSSProperties } from 'react';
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
import { isExternalUrl } from './favicon';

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
