'use client';

import { Check, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { MAX_NOTE_LENGTH, type QuickNote } from './storage';

export function QuickNoteRow({
  note,
  editingText,
  onToggle,
  onStartEdit,
  onEditChange,
  onCommitEdit,
  onCancelEdit,
  onRemove,
  focusEditInput,
}: {
  note: QuickNote;
  editingText: string | null;
  onToggle: (id: string) => void;
  onStartEdit: (note: QuickNote) => void;
  onEditChange: (id: string, text: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onRemove: (id: string) => void;
  focusEditInput: (element: HTMLInputElement | null) => void;
}) {
  const { tr } = useI18n();
  const isEditing = editingText !== null;

  return (
    <li
      className={`group flex items-center gap-2 rounded-apple-widget px-2 py-1.5 transition-colors ${
        note.done ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface-grouped)] hover:bg-[var(--surface-chip)]'
      }`}
    >
      <button
        type="button"
        onClick={() => onToggle(note.id)}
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
          <Check
            className={`h-[13px] w-[13px] text-white transition-all duration-150 stroke-[2] ${
              note.done ? 'scale-100 opacity-100' : 'scale-50 opacity-0'
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {isEditing ? (
        <input
          ref={focusEditInput}
          type="text"
          value={editingText}
          onChange={(event) => onEditChange(note.id, event.target.value)}
          onBlur={onCommitEdit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onCommitEdit();
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              onCancelEdit();
            }
          }}
          maxLength={MAX_NOTE_LENGTH}
          aria-label={tr('แก้ไข {text}', 'Edit {text}', { text: note.text })}
          className="min-w-0 flex-1 rounded-apple-md border border-[var(--accent)]/40 bg-[var(--surface)] px-2 py-[3px] text-[16px] sm:text-[13px] text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
      ) : (
        <button
          type="button"
          onClick={() => onStartEdit(note)}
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
        onClick={() => onRemove(note.id)}
        aria-label={tr('ลบ {text}', 'Delete {text}', { text: note.text })}
        className="shrink-0 rounded-full p-1.5 text-[var(--ink-tertiary)] transition-all hover:bg-[var(--surface)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
      >
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </li>
  );
}
