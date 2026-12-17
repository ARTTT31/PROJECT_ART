'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCheck, ListTodo, Loader2, Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import {
  clearPending,
  isOffline,
  offlineScope,
  readCached,
  readPending,
  writeCached,
  writePending,
} from '@/lib/offline/localStore';
import { useOnlineStatus } from '@/lib/offline/useOnlineStatus';
import { readUserCookie } from '@/lib/api/userCookie';
import { QUICK_NOTES_STORAGE_KEY, QUICK_NOTES_UPDATED_EVENT } from '@/lib/quickNotes';
import { hapticTap, hapticSuccess } from '@/utils/haptics';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { translateText } from '@/lib/i18n/translate';

// Mirrors the backend caps (app/schemas/user.py) so a hopeless save is refused
// before it leaves the browser.
const MAX_NOTES = 50;
const MAX_NOTE_LENGTH = 200;

interface QuickNote {
  id: string;
  text: string;
  done: boolean;
}

interface NotesResponse {
  notes?: QuickNote[];
}

const NOTES_OFFLINE_KEY = QUICK_NOTES_STORAGE_KEY;

// Module-level cache. Opening the dashboard remounts this widget, and refetching
// on every mount made the card flash its spinner each time. Keeping the last
// list here lets a remount paint instantly and then revalidate in the background.
//
// The cache is scoped to the signed-in account: a module-level array used to
// survive sign-out, so a second user on the same tab could see (and, before the
// background revalidation, even save) the previous account's notes.
let notesCache: { userId: string; notes: QuickNote[] } | null = null;

function readNotesCache(): QuickNote[] | null {
  if (notesCache && notesCache.userId === offlineScope()) return notesCache.notes;
  // The module cache is empty on a fresh page load; localStorage is what keeps
  // the list readable when the page is opened without a connection.
  const cached = readCached<NotesResponse>(NOTES_OFFLINE_KEY);
  return cached && Array.isArray(cached.data.notes) ? cached.data.notes : null;
}

function writeNotesCache(notes: QuickNote[]) {
  notesCache = { userId: offlineScope(), notes };
  writeCached<NotesResponse>(NOTES_OFFLINE_KEY, { notes });
  // The daily digest counts these notes; they must not keep
  // showing a stale count after a tick, a clear or a delete.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(QUICK_NOTES_UPDATED_EVENT));
  }
}

/** Test helper: clear the cache so each case starts from a clean slate. */
export function resetQuickNotesCache() {
  notesCache = null;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `n-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function apiErrorMessage(status: number, body: unknown, requestId: string | null): string {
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

function requestErrorMessage(error: unknown): string {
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

export default function QuickNotesWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const [notes, setNotes] = useState<QuickNote[]>(() => readNotesCache() ?? []);
  const [draft, setDraft] = useState('');
  // With a cached list there is nothing to wait for: render it right away.
  const [loading, setLoading] = useState(() => readNotesCache() === null);
  const [saving, setSaving] = useState(false);
  const [pendingSync, setPendingSync] = useState(() => readPending(NOTES_OFFLINE_KEY) !== null);
  const online = useOnlineStatus();
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  // Inline rename. A note could previously only be added or deleted, so fixing a
  // typo meant deleting the line and retyping it.
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  // `?action=quick-note` on the dashboard deep-links here. The page cannot know
  // which input belongs to this widget, so it asks for focus instead of
  // reaching into the DOM by placeholder text.
  useEffect(() => {
    const focusDraft = () => draftInputRef.current?.focus();
    window.addEventListener('workspace:focus-quick-note', focusDraft);
    return () => window.removeEventListener('workspace:focus-quick-note', focusDraft);
  }, []);

  const pendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One-click clearing is still a delete, so it leaves a short window to take it
  // back instead of asking for a confirmation every time.
  const [clearedAt, setClearedAt] = useState<number | null>(null);
  // Deleting one line is as easy to misfire as clearing the list, so it gets the
  // same undo offer — one slot, so a second delete replaces it.
  const [deletedAt, setDeletedAt] = useState<number | null>(null);
  const undoDeleteRef = useRef<{
    note: QuickNote;
    index: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const undoClearRef = useRef<{ notes: QuickNote[]; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  const profileVersionRef = useRef<number | undefined>(
    (readUserCookie() as { profile_version?: number } | null)?.profile_version,
  );
  const latestRef = useRef<QuickNote[]>(notes);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveSequenceRef = useRef(0);
  // Bumped by every local edit and every completed save. A background load
  // that started before one of those must not replace the newer local list.
  const revisionRef = useRef(0);

  const load = useCallback(async () => {
    const startedAtRevision = revisionRef.current;
    // Only the first visit (no cache yet) needs the spinner; later mounts keep
    // the previous list on screen and refresh it silently.
    if (readNotesCache() === null) setLoading(true);
    setLoadError(null);
    if (isOffline()) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchWithAuth('/api/v1/profile/quick-notes');
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(apiErrorMessage(res.status, body, res.headers.get('X-Request-ID')));
      }
      const ver = res.headers?.get?.('X-Profile-Version');
      if (ver && Number.isFinite(Number(ver))) {
        profileVersionRef.current = Number(ver);
      }
      const data = (await res.json()) as NotesResponse;
      // The user edited (or another save completed) while this request was in
      // flight; its response is already stale.
      if (revisionRef.current !== startedAtRevision) return;
      // An offline edit may still be waiting to be saved; the older server copy
      // must not replace it before the flush.
      if (readPending(NOTES_OFFLINE_KEY)) {
        setPendingSync(true);
        return;
      }
      const loaded = Array.isArray(data.notes) ? data.notes : [];
      writeNotesCache(loaded);
      latestRef.current = loaded;
      setNotes(loaded);
      setPendingSync(false);
    } catch (err) {
      // With a cached list the widget stays usable offline; only a first load
      // with nothing stored shows the full error card.
      if (readNotesCache() === null) {
        setLoadError(
          tr('โหลดรายการไม่สำเร็จ: {error}', 'Could not load items: {error}', {
            error: requestErrorMessage(err),
          }),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [tr]);

  const persist = useCallback((next: QuickNote[]) => {
    const sequence = ++saveSequenceRef.current;
    // Save locally first: an offline edit must survive a reload, and this
    // snapshot is replayed once the connection is back.
    writeNotesCache(next);
    writePending(NOTES_OFFLINE_KEY, { notes: next });
    setSaving(true);
    setPendingSync(true);

    // Do not abort a write that may already have reached the database. Queue
    // snapshots in order so a slower earlier request cannot overwrite newer edits.
    const save = async () => {
      try {
        // No request while offline: the snapshot waits for the `online` event.
        if (isOffline()) return;
        const payload: { notes: QuickNote[]; base_version?: number } = { notes: next };
        if (typeof profileVersionRef.current === 'number') {
          payload.base_version = profileVersionRef.current;
        }
        const res = await fetchWithAuth('/api/v1/profile/quick-notes', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status === 409) {
          const nextVer = res.headers?.get?.('X-Profile-Version');
          if (nextVer) {
            profileVersionRef.current = Number(nextVer);
            window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: Number(nextVer) }));
          }
          throw new Error(tr('มีข้อมูลใหม่จากอุปกรณ์อื่น กรุณาโหลดหน้าใหม่', 'Updated from another device, please reload'));
        }
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(apiErrorMessage(res.status, body, res.headers.get('X-Request-ID')));
        }
        const savedVer = res.headers?.get?.('X-Profile-Version');
        if (savedVer && Number.isFinite(Number(savedVer))) {
          profileVersionRef.current = Number(savedVer);
          window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: Number(savedVer) }));
        } else if (typeof profileVersionRef.current === 'number') {
          profileVersionRef.current += 1;
          window.dispatchEvent(new CustomEvent('workspace:profile-version', { detail: profileVersionRef.current }));
        }
        if (sequence === saveSequenceRef.current) {
          revisionRef.current += 1;
          clearPending(NOTES_OFFLINE_KEY);
          writeNotesCache(next);
          setPendingSync(false);
          setError(null);
          setJustSaved(true);
          if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
          savedTimerRef.current = setTimeout(() => setJustSaved(false), 1800);
        }
      } catch (err) {
        if (sequence === saveSequenceRef.current) setError(requestErrorMessage(err));
      } finally {
        if (sequence === saveSequenceRef.current) setSaving(false);
      }
    };

    const queuedSave = saveQueueRef.current.then(save, save);
    saveQueueRef.current = queuedSave.then(
      () => undefined,
      () => undefined,
    );
    return queuedSave;
  }, [tr]);

  useEffect(() => {
    void load();
    const onVersion = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        profileVersionRef.current = next;
      }
    };
    window.addEventListener('workspace:profile-version', onVersion);
    return () => {
      window.removeEventListener('workspace:profile-version', onVersion);
      // Flush an edit made inside the debounce window when the widget unmounts;
      // the optimistic list in the cache is not on the server until this runs.
      if (pendingRef.current) {
        clearTimeout(pendingRef.current);
        pendingRef.current = null;
        void persist(latestRef.current);
      }
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (undoClearRef.current) clearTimeout(undoClearRef.current.timer);
    };
  }, [load, persist]);

  // Replay an edit queued while offline (here or in a previous session) as soon
  // as the connection is back.
  useEffect(() => {
    const flush = () => {
      if (!readPending(NOTES_OFFLINE_KEY)) return;
      void persist(latestRef.current);
    };
    if (!isOffline()) flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [persist]);

  /** Apply a change locally, then save it after the user stops typing. */
  const update = useCallback(
    (next: QuickNote[]) => {
      revisionRef.current += 1;
      latestRef.current = next;
      // Keep the cache in step with the optimistic update, so leaving and
      // returning before the debounced save finishes shows the edited list.
      writeNotesCache(next);
      setNotes(next);
      setError(null);
      setJustSaved(false);
      if (pendingRef.current) clearTimeout(pendingRef.current);
      pendingRef.current = setTimeout(() => {
        pendingRef.current = null;
        void persist(latestRef.current);
      }, 700);
    },
    [persist],
  );

  const addNote = () => {
    const text = draft.trim();
    if (!text) return;
    if (latestRef.current.length >= MAX_NOTES) {
      setError(tr('เพิ่มได้สูงสุด {count} รายการ', 'You can add up to {count} items', { count: MAX_NOTES }));
      return;
    }
    setDraft('');
    hapticSuccess();
    update([
      ...latestRef.current,
      { id: newId(), text: text.slice(0, MAX_NOTE_LENGTH), done: false },
    ]);
    // Keep the caret in the field: adding several items in a row should never
    // need a click back into the input.
    draftInputRef.current?.focus();
  };

  const toggleNote = (id: string) => {
    hapticTap();
    update(
      latestRef.current.map((note) => (note.id === id ? { ...note, done: !note.done } : note)),
    );
  };

  const removeNote = (id: string) => {
    hapticTap();
    if (editing?.id === id) setEditing(null);
    const before = latestRef.current;
    const index = before.findIndex((note) => note.id === id);
    if (index === -1) return;
    update(before.filter((note) => note.id !== id));

    if (undoDeleteRef.current) clearTimeout(undoDeleteRef.current.timer);
    undoDeleteRef.current = {
      note: before[index],
      index,
      timer: setTimeout(() => {
        undoDeleteRef.current = null;
        setDeletedAt(null);
      }, 8000),
    };
    setDeletedAt(Date.now());
  };

  const undoDelete = () => {
    const entry = undoDeleteRef.current;
    if (!entry) return;
    clearTimeout(entry.timer);
    undoDeleteRef.current = null;
    setDeletedAt(null);

    // Restore at the original position: the list order is the user's, so an undo
    // must not move the line to the bottom.
    const restored = [...latestRef.current];
    restored.splice(Math.min(entry.index, restored.length), 0, entry.note);
    update(restored);
    hapticTap();
  };

  const startEdit = (note: QuickNote) => {
    setEditing({ id: note.id, text: note.text });
  };

  const commitEdit = () => {
    if (!editing) return;
    const text = editing.text.trim().slice(0, MAX_NOTE_LENGTH);
    const current = latestRef.current.find((note) => note.id === editing.id);
    setEditing(null);
    // Empty input means "never mind", not "delete my line".
    if (text && current && text !== current.text) {
      update(latestRef.current.map((note) => (note.id === editing.id ? { ...note, text } : note)));
    }
  };

  const clearCompleted = () => {
    const before = latestRef.current;
    const kept = before.filter((note) => !note.done);
    if (kept.length === before.length) return;

    if (undoClearRef.current) clearTimeout(undoClearRef.current.timer);
    undoClearRef.current = {
      notes: before,
      timer: setTimeout(() => {
        undoClearRef.current = null;
        setClearedAt(null);
      }, 8000),
    };
    setClearedAt(Date.now());
    update(kept);
  };

  const undoClear = () => {
    const snapshot = undoClearRef.current;
    if (!snapshot) return;
    clearTimeout(snapshot.timer);
    undoClearRef.current = null;
    setClearedAt(null);
    update(snapshot.notes);
  };

  /** Move the caret/cursor to the end of a note when its editor opens. */
  const focusEditInput = (element: HTMLInputElement | null) => {
    editInputRef.current = element;
    if (!element) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  };

  const remaining = notes.filter((note) => !note.done).length;
  const completed = notes.length - remaining;

  if (loading) {
    return (
      <div
        className="flex h-full min-h-[300px] items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
        role="status"
        aria-live="polite"
        aria-label={tr('กำลังโหลดโน้ตด่วน', 'Loading quick notes')}
      >
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--success-soft)] text-[var(--success-ink)]">
            <ListTodo size={20} aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[16px] font-bold tracking-tight text-[var(--ink)]">{tr('โน้ตด่วน / To-do วันนี้', 'Quick notes / today’s to-dos')}</h3>
            <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)]">{tr('ตรวจสอบรายการที่บันทึกไว้', 'Review your saved items')}</p>
          </div>
        </div>
        <div role="alert" className="mt-5 rounded-apple-widget border border-[var(--danger-soft)] bg-[var(--danger-soft)] p-4 text-[13px] leading-relaxed text-[var(--danger-ink)]">
          <div className="flex items-start gap-2.5">
            <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button type="button" onClick={() => void load()} className="mt-3 inline-flex items-center gap-1.5 font-semibold text-[var(--accent-text)] hover:underline">
            <RotateCw size={14} aria-hidden="true" /> {tr('ลองโหลดอีกครั้ง', 'Try loading again')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="flex h-full flex-col justify-start rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="quick-notes-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--success-soft)] text-[var(--success-ink)]">
            <ListTodo size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="quick-notes-title"
              className="truncate text-[16px] font-bold tracking-tight text-[var(--ink)]"
            >
              {tr('โน้ตด่วน / To-do วันนี้', 'Quick notes / today’s to-dos')}
            </h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--ink-tertiary)]">
              <span className="truncate">
                {notes.length === 0
                  ? tr('เพิ่มรายการที่ต้องทำวันนี้', 'Add something to do today')
                  : remaining > 0
                    ? tr('เหลืออีก {count} รายการ', '{count} items left', { count: remaining })
                    : tr('ทำครบทุกอย่างแล้ว 🎉', 'All done 🎉')}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--ink-secondary)]">
                {notes.length}/{MAX_NOTES}
              </span>
              {saving && (
                <Loader2 size={10} className="shrink-0 animate-spin text-[var(--accent)]" aria-hidden="true" />
              )}
              {!saving && !justSaved && pendingSync && (
                <span className="shrink-0 font-medium text-[var(--ink-secondary)]">
                  {online ? tr('รอซิงก์', 'Waiting to sync') : tr('บันทึกในเครื่องแล้ว', 'Saved on this device')}
                </span>
              )}
              {!saving && justSaved && (
                <span className="shrink-0 font-medium text-[var(--success)]">{tr('บันทึกแล้ว', 'Saved')}</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {deletedAt !== null && (
            <button
              type="button"
              onClick={undoDelete}
              aria-label={tr('เลิกทำการลบโน้ต', 'Undo deleting the note')}
              title={tr('เลิกทำการลบโน้ต', 'Undo deleting the note')}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              <RotateCcw size={14} aria-hidden="true" />
              {tr('เลิกทำ', 'Undo')}
            </button>
          )}
          {/* Lives in the header, not above the list: it appears the moment the
              first item is ticked, and a row of its own used to shove every
              entry down as you worked down the list. */}
          {clearedAt !== null ? (
            <button
              type="button"
              onClick={undoClear}
              aria-label={tr('เลิกทำการล้างรายการ', 'Undo clearing the list')}
              title={tr('เลิกทำการล้างรายการ', 'Undo clearing the list')}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              <RotateCcw size={14} aria-hidden="true" />
              {tr('เลิกทำ', 'Undo')}
            </button>
          ) : (
            completed > 0 && (
              <button
                type="button"
                onClick={clearCompleted}
                aria-label={tr('ล้างที่เสร็จแล้ว {count} รายการ', 'Clear {count} completed items', { count: completed })}
                title={tr('ล้างที่เสร็จแล้ว ({count})', 'Clear completed ({count})', { count: completed })}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold tabular-nums text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <CheckCheck size={14} aria-hidden="true" />
                {tr('ล้าง {count}', 'Clear {count}', { count: completed })}
              </button>
            )
          )}
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-apple-widget border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3.5 py-3 text-[12px] font-medium leading-relaxed text-[var(--danger-ink)]">
          <span className="flex min-w-0 items-start gap-2">
            <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void persist(latestRef.current)}
            className="shrink-0 rounded-full px-2 py-1 font-semibold text-[var(--accent-text)] hover:bg-[var(--surface)]"
          >
            {tr('ลองอีกครั้ง', 'Try again')}
          </button>
        </div>
      )}

      <form
        className="mt-4 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addNote();
        }}
      >
        <input
          ref={draftInputRef}
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={MAX_NOTE_LENGTH}
          placeholder={tr('พิมพ์รายการที่ต้องทำ...', 'Type a to-do...')}
          aria-label={tr('รายการที่ต้องทำใหม่', 'New to-do')}
          className="min-w-0 flex-1 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={tr('เพิ่มรายการ', 'Add item')}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-95 disabled:opacity-40"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </form>

      <ul
        className="mt-2 max-h-[268px] space-y-1.5 overflow-y-auto pr-0.5"
        aria-label={tr('รายการที่ต้องทำ', 'To-do list')}
      >
        {notes.length === 0 && (
          <li className="flex min-h-[104px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-3.5 py-5 text-center text-[13px] text-[var(--ink-tertiary)]">
            <ListTodo size={20} className="mb-2 text-[var(--ink-faint)]" aria-hidden="true" />
            <span>{tr('ยังไม่มีรายการ', 'No items yet')}</span>
            <span className="mt-0.5 text-[11px]">{tr('พิมพ์รายการด้านบนเพื่อเริ่มต้น', 'Type above to get started')}</span>
          </li>
        )}

        {notes.map((note) => {
          const isEditing = editing?.id === note.id;
          return (
            <li
              key={note.id}
              className={`group flex items-center gap-2 rounded-apple-widget px-2 py-1.5 transition-colors ${
                note.done ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface-grouped)] hover:bg-[var(--surface-chip)]'
              }`}
            >
              {/* A 20px iOS-style box with the tick drawn on: the old control was
                  an 8px circle whose icon was invisible in practice, and its
                  real tap target was smaller than a fingertip. */}
              <button
                type="button"
                onClick={() => toggleNote(note.id)}
                aria-pressed={note.done}
                aria-label={
                  note.done
                    ? tr('ยกเลิกทำ {text}', 'Mark {text} as not done', { text: note.text })
                    : tr('ทำเสร็จ {text}', 'Mark {text} as done', { text: note.text })
                }
                className="-m-1 flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <span
                  className={`flex h-[20px] w-[20px] items-center justify-center rounded-apple-md border-[1.5px] transition-all duration-200 ${
                    note.done
                      ? 'border-[var(--success)] bg-[var(--success)]'
                      : 'border-[var(--ink-divider)] bg-[var(--surface)] group-hover:border-[var(--accent)] group-hover:bg-[var(--accent)]/5'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[13px] w-[13px]"
                    fill="none"
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path
                      d="M5 13.5 9.5 18 19 6.5"
                      style={{
                        stroke: note.done ? 'white' : 'transparent',
                        strokeDasharray: 26,
                        strokeDashoffset: note.done ? 0 : 26,
                        transition: 'stroke-dashoffset 200ms ease-out, stroke 120ms linear',
                      }}
                    />
                  </svg>
                </span>
              </button>

              {isEditing ? (
                <input
                  ref={focusEditInput}
                  type="text"
                  value={editing.text}
                  onChange={(event) => setEditing({ id: editing.id, text: event.target.value })}
                  onBlur={commitEdit}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      commitEdit();
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setEditing(null);
                    }
                  }}
                  maxLength={MAX_NOTE_LENGTH}
                  aria-label={tr('แก้ไข {text}', 'Edit {text}', { text: note.text })}
                  className="min-w-0 flex-1 rounded-apple-md border border-[var(--accent)]/40 bg-[var(--surface)] px-2 py-[3px] text-[13px] text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => startEdit(note)}
                  aria-label={tr('แก้ไข {text}', 'Edit {text}', { text: note.text })}
                  title={tr('คลิกเพื่อแก้ไข', 'Click to edit')}
                  className="min-w-0 flex-1 rounded-apple-md px-0.5 py-[3px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
                >
                  <span
                    className={`block break-words text-[13px] leading-snug ${
                      note.done ? 'text-[var(--ink-tertiary)] line-through' : 'text-[var(--ink)]'
                    }`}
                  >
                    {note.text}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => removeNote(note.id)}
                aria-label={tr('ลบ {text}', 'Delete {text}', { text: note.text })}
                className="shrink-0 rounded-full p-1.5 text-[var(--ink-tertiary)] transition-all hover:bg-[var(--surface)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
