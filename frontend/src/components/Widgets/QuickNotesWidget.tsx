'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCheck, ListTodo, Loader2, Plus, RotateCcw, RotateCw } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import {
  clearPending,
  isOffline,
  readPending,
  writePending,
} from '@/lib/offline/localStore';
import { useOnlineStatus } from '@/lib/offline/useOnlineStatus';
import { readUserCookie } from '@/lib/api/userCookie';
import { hapticTap, hapticSuccess } from '@/utils/haptics';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  MAX_NOTE_LENGTH,
  MAX_NOTES,
  NOTES_OFFLINE_KEY,
  apiErrorMessage,
  newNoteId,
  readNotesCache,
  requestErrorMessage,
  resetQuickNotesCache,
  writeNotesCache,
  type NotesResponse,
  type QuickNote,
} from './quickNotes/storage';
import { QuickNoteRow } from './quickNotes/QuickNoteRow';

export { resetQuickNotesCache };

export default function QuickNotesWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { t, tr } = useI18n();
  const [notes, setNotes] = useState<QuickNote[]>(() => readNotesCache() ?? []);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(() => readNotesCache() === null);
  const [saving, setSaving] = useState(false);
  const [pendingSync, setPendingSync] = useState(() => readPending(NOTES_OFFLINE_KEY) !== null);
  const online = useOnlineStatus();
  const [error, setError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const focusDraft = () => draftInputRef.current?.focus();
    window.addEventListener('workspace:focus-quick-note', focusDraft);
    return () => window.removeEventListener('workspace:focus-quick-note', focusDraft);
  }, []);

  const pendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [clearedAt, setClearedAt] = useState<number | null>(null);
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
  const revisionRef = useRef(0);

  const load = useCallback(async () => {
    const startedAtRevision = revisionRef.current;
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
      if (revisionRef.current !== startedAtRevision) return;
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
    writeNotesCache(next);
    writePending(NOTES_OFFLINE_KEY, { notes: next });
    setSaving(true);
    setPendingSync(true);

    const save = async () => {
      try {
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
          if (sequence === saveSequenceRef.current) setHasConflict(true);
          throw new Error(
            tr(
              'มีข้อมูลใหม่จากอุปกรณ์อื่น กรุณาโหลดหน้าใหม่',
              'Updated from another device, please reload',
            ),
          );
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
          setHasConflict(false);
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
      if (pendingRef.current) {
        clearTimeout(pendingRef.current);
        pendingRef.current = null;
        void persist(latestRef.current);
      }
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (undoClearRef.current) clearTimeout(undoClearRef.current.timer);
      if (undoDeleteRef.current) clearTimeout(undoDeleteRef.current.timer);
    };
  }, [load, persist]);

  useEffect(() => {
    const flush = () => {
      if (!readPending(NOTES_OFFLINE_KEY)) return;
      void persist(latestRef.current);
    };
    if (!isOffline()) flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [persist]);

  const update = useCallback(
    (next: QuickNote[]) => {
      revisionRef.current += 1;
      latestRef.current = next;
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
      { id: newNoteId(), text: text.slice(0, MAX_NOTE_LENGTH), done: false },
    ]);
    draftInputRef.current?.focus();
  };

  const toggleNote = (id: string) => {
    hapticTap();
    update(latestRef.current.map((note) => (note.id === id ? { ...note, done: !note.done } : note)));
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

    const restored = [...latestRef.current];
    restored.splice(Math.min(entry.index, restored.length), 0, entry.note);
    update(restored);
    hapticTap();
  };

  const commitEdit = () => {
    if (!editing) return;
    const text = editing.text.trim().slice(0, MAX_NOTE_LENGTH);
    const current = latestRef.current.find((note) => note.id === editing.id);
    setEditing(null);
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
            <h3 className="text-[16px] font-semibold tracking-tight text-[var(--ink)]">{tr('โน้ตด่วน / To-do วันนี้', 'Quick notes / today’s to-dos')}</h3>
            <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)]">{tr('ตรวจสอบรายการที่บันทึกไว้', 'Review your saved items')}</p>
          </div>
        </div>
        <div role="alert" className="mt-5 rounded-apple-widget border border-[var(--danger-soft)] bg-[var(--danger-soft)] p-4 text-[13px] leading-relaxed text-[var(--danger-ink)]">
          <div className="flex items-start gap-2.5">
            <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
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
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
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
          {completed > 0 && clearedAt === null && (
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
          )}
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      {(deletedAt !== null || clearedAt !== null) && (
        <div
          role="status"
          className="mt-2.5 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--surface-grouped)] px-3 py-1.5 text-[12px] text-[var(--ink-secondary)]"
        >
          <span className="min-w-0 truncate">
            {clearedAt !== null
              ? tr('ล้างรายการที่เสร็จแล้ว', 'Cleared completed items')
              : tr('ลบโน้ตแล้ว', 'Note deleted')}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {deletedAt !== null && (
              <button
                type="button"
                onClick={undoDelete}
                aria-label={tr('เลิกทำการลบโน้ต', 'Undo deleting the note')}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                {tr('เลิกทำ', 'Undo')}
              </button>
            )}
            {clearedAt !== null && (
              <button
                type="button"
                onClick={undoClear}
                aria-label={tr('เลิกทำการล้างรายการ', 'Undo clearing the list')}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                {tr('เลิกทำ', 'Undo')}
              </button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-apple-widget border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3.5 py-3 text-[12px] font-medium leading-relaxed text-[var(--danger-ink)]">
          <span className="flex min-w-0 items-start gap-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              if (hasConflict) {
                clearPending(NOTES_OFFLINE_KEY);
                setPendingSync(false);
                setHasConflict(false);
                setError(null);
                void load();
                return;
              }
              void persist(latestRef.current);
            }}
            className="shrink-0 rounded-full px-2 py-1 font-semibold text-[var(--accent-text)] hover:bg-[var(--surface)]"
          >
            {hasConflict ? t('notes.reloadLatest') : tr('ลองอีกครั้ง', 'Try again')}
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
          className="min-w-0 flex-1 rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[16px] sm:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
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

        {notes.map((note) => (
          <QuickNoteRow
            key={note.id}
            note={note}
            editingText={editing?.id === note.id ? editing.text : null}
            onToggle={toggleNote}
            onStartEdit={(target) => setEditing({ id: target.id, text: target.text })}
            onEditChange={(id, text) => setEditing({ id, text })}
            onCommitEdit={commitEdit}
            onCancelEdit={() => setEditing(null)}
            onRemove={removeNote}
            focusEditInput={focusEditInput}
          />
        ))}
      </ul>
    </section>
  );
}
