import { offlineScope, readCached, writeCached } from '@/lib/offline/localStore';
import { QUICK_NOTES_STORAGE_KEY, QUICK_NOTES_UPDATED_EVENT } from '@/lib/quickNotes';
import { translateText } from '@/lib/i18n/translate';

// Mirrors the backend caps (app/schemas/user.py) so a hopeless save is refused
// before it leaves the browser.
export const MAX_NOTES = 50;
export const MAX_NOTE_LENGTH = 200;

export interface QuickNote {
  id: string;
  text: string;
  done: boolean;
}

export interface NotesResponse {
  notes?: QuickNote[];
}

export const NOTES_OFFLINE_KEY = QUICK_NOTES_STORAGE_KEY;

// Module-level cache scoped to the signed-in account so a second user on the
// same tab never sees the previous account's notes.
let notesCache: { userId: string; notes: QuickNote[] } | null = null;

export function readNotesCache(): QuickNote[] | null {
  if (notesCache && notesCache.userId === offlineScope()) return notesCache.notes;
  const cached = readCached<NotesResponse>(NOTES_OFFLINE_KEY);
  return cached && Array.isArray(cached.data.notes) ? cached.data.notes : null;
}

export function writeNotesCache(notes: QuickNote[]) {
  notesCache = { userId: offlineScope(), notes };
  writeCached<NotesResponse>(NOTES_OFFLINE_KEY, { notes });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(QUICK_NOTES_UPDATED_EVENT));
  }
}

/** Test helper: clear the cache so each case starts from a clean slate. */
export function resetQuickNotesCache() {
  notesCache = null;
}

export function newNoteId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `n-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function apiErrorMessage(status: number, body: unknown, requestId: string | null): string {
  const payload = body as { detail?: unknown; code?: unknown } | null;
  const suffix = requestId
    ? translateText(' · รหัสคำขอ {id}', ' · Request ID {id}', { id: requestId })
    : '';

  if (payload?.code === 'csrf_failed') {
    return translateText(
      'ตรวจสอบความปลอดภัยไม่สำเร็จ กรุณารีเฟรชหน้าแล้วลองอีกครั้ง{id}',
      'Security check failed. Refresh the page and try again{id}',
      { id: suffix },
    );
  }
  if (status === 401)
    return translateText(
      'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง{id}',
      'Your session expired. Sign in again{id}',
      { id: suffix },
    );
  if (status === 403)
    return translateText(
      'บัญชีนี้ไม่มีสิทธิ์บันทึกรายการ{id}',
      'This account cannot save notes{id}',
      { id: suffix },
    );
  if (status >= 500)
    return translateText(
      'เซิร์ฟเวอร์บันทึกไม่สำเร็จ (HTTP {status}){id}',
      'The server could not save (HTTP {status}){id}',
      { status, id: suffix },
    );

  if (Array.isArray(payload?.detail)) {
    const messages = payload.detail
      .map((issue) => (issue && typeof issue === 'object' ? (issue as { msg?: unknown }).msg : null))
      .filter((message): message is string => typeof message === 'string');
    if (messages.length)
      return translateText('ข้อมูลไม่ถูกต้อง: {detail}{id}', 'Invalid data: {detail}{id}', {
        detail: messages.join(' · '),
        id: suffix,
      });
  }
  if (typeof payload?.detail === 'string') return `${payload.detail}${suffix}`;
  return translateText('บันทึกไม่สำเร็จ (HTTP {status}){id}', 'Could not save (HTTP {status}){id}', {
    status,
    id: suffix,
  });
}

export function requestErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message === 'Request timeout') {
    return translateText(
      'การเชื่อมต่อใช้เวลานานเกินไป ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง',
      'The connection took too long. Check your internet and try again',
    );
  }
  if (error instanceof TypeError)
    return translateText(
      'เชื่อมต่อระบบบันทึกไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง',
      'Could not reach the save service. Check your internet and try again',
    );
  return error instanceof Error && error.message
    ? error.message
    : translateText('เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ', 'Something went wrong');
}
