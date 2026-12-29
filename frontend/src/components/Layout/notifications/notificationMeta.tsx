import { AlertTriangle, CloudRain, Fuel, Info, Palmtree, ShieldAlert, Sparkles } from 'lucide-react';
import type { Notification } from '@/lib/notifications/store';

export type NotificationLevel = Notification['level'];
export type NotificationType = Notification['type'];

export const levelIcon: Record<NotificationLevel, React.ReactNode> = {
  info: <Info size={14} className="text-[var(--info-ink)] shrink-0 mt-0.5" />,
  warning: <AlertTriangle size={14} className="text-[var(--warning)] shrink-0 mt-0.5" />,
  danger: <ShieldAlert size={14} className="text-[var(--danger)] shrink-0 mt-0.5" />,
};

export const typeIcon: Record<NotificationType, React.ReactNode> = {
  holiday: <Palmtree size={14} className="text-[var(--success-ink)]" />,
  weather: <CloudRain size={14} className="text-[var(--info-ink)]" />,
  oilprice: <Fuel size={14} className="text-[var(--warning-ink)]" />,
  system: <Sparkles size={14} className="text-[var(--info-ink)]" />,
};

export const levelMeta: Record<
  NotificationLevel,
  { th: string; en: string; itemClass: string; badgeClass: string; iconWrapClass: string }
> = {
  info: {
    th: 'ข้อมูล',
    en: 'Info',
    itemClass: 'bg-[color-mix(in_srgb,var(--info-soft)_55%,var(--surface))] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--info-soft)] text-[var(--info-ink)]',
    iconWrapClass: 'bg-[var(--info-soft)] text-[var(--info-ink)]',
  },
  warning: {
    th: 'แจ้งเตือน',
    en: 'Warning',
    itemClass: 'bg-[color-mix(in_srgb,var(--warning-soft)_55%,var(--surface))] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
    iconWrapClass: 'bg-[var(--warning-soft)] text-[var(--warning-ink)]',
  },
  danger: {
    th: 'สำคัญเร่งด่วน',
    en: 'Critical',
    itemClass: 'bg-[color-mix(in_srgb,var(--danger-soft)_55%,var(--surface))] border-[var(--hairline)]',
    badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
    iconWrapClass: 'bg-[var(--danger-soft)] text-[var(--danger-ink)]',
  },
};

export const typeLabel: Record<NotificationType, { th: string; en: string }> = {
  holiday: { th: 'วันหยุด', en: 'Holiday' },
  weather: { th: 'สภาพอากาศ', en: 'Weather' },
  oilprice: { th: 'ราคาน้ำมัน', en: 'Oil price' },
  system: { th: 'ระบบ', en: 'System' },
};
