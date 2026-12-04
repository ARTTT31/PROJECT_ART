import { formatAPITimestamp } from '@/utils/userAgent';
import type { ReactNode } from 'react';
import { ShieldAlert, User } from 'lucide-react';

// Define a simplified User type for admin management
export interface AdminUser {
  id: number;
  email: string | null;
  username: string | null;
  name: string;
  role: string;
  is_active: boolean;
  /** Whether this account signs in with a TOTP second factor. */
  two_factor_enabled?: boolean;
  accessible_pages: string | null;
  deleted_at?: string | null;
  /** Sign-up lifecycle: null (normal), 'pending', 'rejected'. */
  status?: string | null;
  /** Last successful sign-in, ISO string. */
  last_login?: string | null;
  /** Most recent session activity, ISO string. */
  last_activity?: string | null;
  /** Live devices for this account, counted by the admin list endpoint. */
  active_sessions?: number;
}

/** A soft-deleted account, as returned by `GET /api/v1/users/deleted`. */
export interface TrashUser extends AdminUser {
  deleted_at: string;
  days_remaining: number;
  purge_at: string;
}

/** Admin-created account form state. */
export interface CreateUserForm {
  username: string;
  display_name: string;
  email: string;
  password: string;
  role: string;
  pages: string[];
}

export const AVAILABLE_PAGES = [
  { id: 'dashboard', label: 'หน้าหลัก (Dashboard)', labelEn: 'Dashboard' },
  { id: 'profile', label: 'หน้าโปรไฟล์ (Profile)', labelEn: 'Profile' },
  { id: 'camera', label: 'กล้อง (Camera)', labelEn: 'Camera' },
];

export const PAGE_SIZE = 10;

/** Label for a trash row's remaining restore window. */
export const remainingLabel = (days: number, locale: 'th' | 'en' = 'th') =>
  days <= 0
    ? locale === 'en'
      ? 'Expired'
      : 'หมดเวลาแล้ว'
    : locale === 'en'
      ? `${days} day(s) left`
      : `กู้คืนได้อีก ${days} วัน`;

/**
 * Format an API timestamp for the trash table. The backend stores naive UTC, so
 * a value without a zone suffix is read as UTC — without that, a deletion made
 * this morning shows up as yesterday evening in a UTC+7 browser.
 */
export const formatDateTime = (value: string): string => formatAPITimestamp(value);

/** Short localized title for an HTTP failure, shared by the action handlers. */
export const statusTitle = (status: number, locale: 'th' | 'en' = 'th'): string => {
  if (status === 400) return locale === 'en' ? 'Invalid request' : 'ทำรายการไม่ได้';
  if (status === 401 || status === 403) return locale === 'en' ? 'Unauthorized' : 'ไม่ได้รับอนุญาต';
  if (status === 404) return locale === 'en' ? 'Not found' : 'ไม่พบข้อมูล';
  if (status === 409) return locale === 'en' ? 'Duplicate data' : 'ข้อมูลซ้ำ';
  if (status === 422) return locale === 'en' ? 'Invalid data' : 'ข้อมูลไม่ถูกต้อง';
  if (status === 429) return locale === 'en' ? 'Too many requests' : 'ทำรายการบ่อยเกินไป';
  return locale === 'en' ? 'Error' : 'เกิดข้อผิดพลาด';
};

/**
 * Readable message out of an API error body. FastAPI answers validation
 * failures with `detail` as a list of field errors, while our own handlers send
 * a plain string — the create form surfaces both.
 */
export const apiMessage = (data: unknown, fallback: string): string => {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: string; loc?: unknown[] };
    if (first?.msg) {
      const field = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : undefined;
      return field ? `${field}: ${first.msg}` : first.msg;
    }
  }
  return fallback;
};

/** Human-readable identifier for confirm dialogs, toasts and aria-labels. */
export const displayLabel = (u: AdminUser) => u.email || u.username || u.name;

export interface FilterOption {
  value: string;
  label: string;
  labelEn?: string;
  icon?: ReactNode;
}

export const ROLE_OPTIONS: FilterOption[] = [
  {
    value: '',
    label: 'ทุกสิทธิ์',
    labelEn: 'All roles',
    icon: <User size={13} className="text-[var(--ink-tertiary)]" />,
  },
  {
    value: 'admin',
    label: 'Admin',
    labelEn: 'Admin',
    icon: <ShieldAlert size={13} className="text-[var(--info-ink)]" />,
  },
  {
    value: 'user',
    label: 'User',
    labelEn: 'User',
    icon: <User size={13} className="text-[var(--ink-secondary)]" />,
  },
];

// Status filter is text-only on purpose: the coloured dots and icons added
// noise to a short list the admin reads at a glance.
export const STATUS_OPTIONS: FilterOption[] = [
  { value: '', label: 'ทุกสถานะ', labelEn: 'All statuses' },
  { value: 'active', label: 'ใช้งานปกติ', labelEn: 'Active' },
  { value: 'suspended', label: 'ระงับบัญชี', labelEn: 'Suspended' },
  { value: 'pending', label: 'รออนุมัติ', labelEn: 'Pending' },
  { value: 'trash', label: 'ถังขยะ (ลบแล้ว)', labelEn: 'Trash (deleted)' },
];
