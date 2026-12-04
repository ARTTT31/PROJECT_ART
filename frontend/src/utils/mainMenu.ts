'use client';

import type { LucideIcon } from 'lucide-react';
import {
  Home,
  Cctv,
  User,
  Calendar,
  BarChart3,
  FileText,
  Settings,
  Shield,
  Layers,
  Sparkles,
} from 'lucide-react';

export interface MainMenuItemConfig {
  id: string;
  name: string;
  nameEn?: string;
  href: string;
  icon: string;
  enabled: boolean;
  isWip?: boolean;
  wipLabel?: string;
  required?: boolean;
  /** Only accounts with the admin role see this item in the sidebar. */
  adminOnly?: boolean;
  description?: string;
  descriptionEn?: string;
}

export const MAIN_MENU_ICON_MAP: Record<string, LucideIcon> = {
  home: Home,
  camera: Cctv,
  user: User,
  calendar: Calendar,
  chart: BarChart3,
  file: FileText,
  settings: Settings,
  shield: Shield,
  layers: Layers,
  sparkles: Sparkles,
};

export const DEFAULT_MAIN_MENU_ITEMS: MainMenuItemConfig[] = [
  {
    id: 'dashboard',
    name: 'หน้าหลัก',
    nameEn: 'Dashboard',
    href: '/dashboard',
    icon: 'home',
    enabled: true,
    required: true,
    description: 'ศูนย์รวมแดชบอร์ด วิดเจ็ต และข้อมูลประจำวัน',
    descriptionEn: 'Dashboard, widgets, and daily overview',
  },
  {
    id: 'admin',
    name: 'จัดการระบบ',
    nameEn: 'Admin',
    href: '/admin',
    icon: 'shield',
    enabled: true,
    adminOnly: true,
    description: 'รวมเครื่องมือจัดการระบบไว้ที่เดียว',
    descriptionEn: 'All workspace management tools in one place',
  },
  {
    id: 'profile',
    name: 'โปรไฟล์',
    nameEn: 'Profile',
    href: '/profile',
    icon: 'user',
    enabled: true,
    // This page hosts the menu settings themselves; hiding it would strand the
    // account that hid it, so it stays on like the dashboard.
    required: true,
    description: 'จัดการข้อมูลส่วนตัว ความปลอดภัย และการตั้งค่า',
    descriptionEn: 'Manage your account, security, and preferences',
  },
  {
    id: 'camera',
    name: 'กล้องวงจรปิด',
    nameEn: 'Camera',
    href: '/camera',
    icon: 'camera',
    enabled: true,
    description: 'ระบบมอนิเตอร์กล้อง CCTV สดและ Snapshot',
    descriptionEn: 'Live CCTV monitoring and snapshots',
  },
];

export const MAIN_MENU_STORAGE_KEY = 'artMainMenuConfigV4';

export function parseMainMenuConfig(raw: string | null | undefined): MainMenuItemConfig[] {
  if (!raw) return DEFAULT_MAIN_MENU_ITEMS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_MAIN_MENU_ITEMS;

    const defaultMap = new Map(DEFAULT_MAIN_MENU_ITEMS.map((item) => [item.id, item]));
    const seen = new Set<string>();
    const ordered: MainMenuItemConfig[] = [];

    for (const saved of parsed) {
      if (!saved || typeof saved.id !== 'string') continue;
      const fallback = defaultMap.get(saved.id);
      if (!fallback) continue;
      seen.add(fallback.id);
      ordered.push({
        ...fallback,
        enabled: fallback.required ? true : Boolean(saved.enabled),
      });
    }

    for (const fallback of DEFAULT_MAIN_MENU_ITEMS) {
      if (!seen.has(fallback.id)) ordered.push(fallback);
    }

    return ordered;
  } catch {
    return DEFAULT_MAIN_MENU_ITEMS;
  }
}

export function serializeMainMenuConfig(items: MainMenuItemConfig[]): string {
  const minimal = items.map(({ id, enabled }) => ({ id, enabled }));
  return JSON.stringify(minimal);
}
