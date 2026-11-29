'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Camera, Pencil, Share2, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';

export interface CameraPickerItem {
  id: string;
  name: string;
  location?: string;
  /** Already-localised state word, e.g. "LIVE" or "กำลังโหลด". */
  statusText: string;
  /** Semantic dot colour class, e.g. `bg-[var(--success)]`. */
  dotClass: string;
  /** This camera is one of the tiles on the wall. */
  onWall: boolean;
  /** The 1-up view is showing this camera. */
  selected: boolean;
  /** A saved RTSP camera: it has credentials, so it can be copied to another account. */
  canShare?: boolean;
  /** Another account shared this camera; it is view only and shows general info. */
  sharedBy?: string;
}

interface CameraPickerProps {
  items: CameraPickerItem[];
  /** Tapping a card picks it (swap in 1-up, toggle on the wall in 2-up/4-up). */
  onPick: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  /** Copy this camera's connection to another account. */
  onShare?: (id: string) => void;
  /** Fired once per drop, with the new order of every id. */
  onReorder: (ids: string[]) => void;
}

/**
 * The camera list under the wall.
 *
 * Cards are the list: tap to show, and drag the grip to change which camera
 * fills which tile (the wall follows this order, and so does the saved camera
 * config). Drag is pointer-distance gated so a tap never turns into a reorder,
 * and the same handle works from the keyboard.
 */
export default function CameraPicker({
  items,
  onPick,
  onEdit,
  onDelete,
  onShare,
  onReorder,
}: CameraPickerProps) {
  const { tr } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((item) => item.id === active.id);
    const to = items.findIndex((item) => item.id === over.id);
    if (from === -1 || to === -1) return;
    onReorder(arrayMove(items, from, to).map((item) => item.id));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={items.map((item) => item.id)} strategy={rectSortingStrategy}>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="list">
          {items.map((item) => (
            <SortableCameraCard
              key={item.id}
              item={item}
              onPick={onPick}
              onEdit={onEdit}
              onDelete={onDelete}
              onShare={onShare}
              moveLabel={tr('ลากเพื่อสลับตำแหน่ง', 'Drag to reorder')}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableCameraCard({
  item,
  onPick,
  onEdit,
  onDelete,
  onShare,
  moveLabel,
}: {
  item: CameraPickerItem;
  onPick: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onShare?: (id: string) => void;
  moveLabel: string;
}) {
  const { tr } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: transition || 'transform 0.2s ease',
        zIndex: isDragging ? 30 : undefined,
        opacity: isDragging ? 0.9 : 1,
      }}
      className="group relative"
    >
      <button
        type="button"
        onClick={() => onPick(item.id)}
        aria-pressed={item.onWall || item.selected}
        className={[
          'flex w-full items-center gap-2.5 rounded-apple-widget border px-2.5 py-2 pr-20 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          item.onWall
            ? 'border-[var(--accent)] bg-[var(--surface)]'
            : 'border-[var(--hairline)] bg-[var(--surface)] hover:bg-[var(--surface-grouped)]',
        ].join(' ')}
      >
        {/* The grip is the drag handle; the rest of the card stays a plain tap. */}
        <span
          {...attributes}
          {...listeners}
          role="button"
          tabIndex={0}
          aria-label={`${moveLabel} — ${item.name}`}
          title={moveLabel}
          className={[
            'flex h-8 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-apple-md active:cursor-grabbing',
            item.onWall
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-ring)]'
              : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)]',
          ].join(' ')}
        >
          <Camera size={14} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`}
              aria-hidden="true"
            />
            <span className="truncate text-[12.5px] font-semibold text-[var(--ink)]">
              {item.name}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-[var(--ink-muted)]">
            {item.sharedBy
              ? tr('แชร์โดย {name}', 'Shared by {name}', { name: item.sharedBy })
              : item.statusText}
            {!item.sharedBy && item.location ? ` · ${item.location}` : ''}
          </span>
        </span>
      </button>
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
        {item.canShare && !item.sharedBy && onShare && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onShare(item.id);
            }}
            className="rounded-apple-md p-1.5 text-[var(--ink-faint)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label={tr('แชร์ {name} ให้ผู้ใช้อื่น', 'Share {name} with another user', {
              name: item.name,
            })}
          >
            <Share2 size={12} aria-hidden="true" />
          </button>
        )}
        {!item.sharedBy && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onEdit(item.id);
            }}
            className="rounded-apple-md p-1.5 text-[var(--ink-faint)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label={tr('แก้ไข {name}', 'Edit {name}', { name: item.name })}
          >
            <Pencil size={12} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(item.id);
          }}
          className="rounded-apple-md p-1.5 text-[var(--ink-faint)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
          aria-label={tr('ลบ {name}', 'Delete {name}', { name: item.name })}
        >
          <Trash2 size={12} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}
