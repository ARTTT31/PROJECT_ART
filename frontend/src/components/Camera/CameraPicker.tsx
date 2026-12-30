'use client';

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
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
import { GripVertical, Pencil, Share2, Trash2 } from 'lucide-react';
import { useRef, type KeyboardEventHandler } from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useIosContextMenu, type IosContextMenuItem } from '@/components/ui/IosContextMenu';
import { hapticTap } from '@/utils/haptics';

export interface CameraPickerItem {
  id: string;
  name: string;
  location?: string;
  /** Already-localised state word, e.g. "ออนไลน์" or "กำลังโหลด". */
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
 * Cards are the list: tap to show, and drag a card to change which camera fills
 * which tile (the wall follows this order, and so does the saved camera config).
 * The whole card is the drag activator — a grip-only handle is too small to find
 * — while a mouse must travel 8px and a finger must rest 220ms before a drag
 * starts, so a tap stays a tap. The grip keeps the card reachable from the
 * keyboard.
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
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // A drop still fires a click on the card under the pointer; that click must
  // not also toggle the camera on or off the wall.
  const droppedAt = useRef(0);
  const pickAfterDrag = (id: string) => {
    if (Date.now() - droppedAt.current < 300) return;
    onPick(id);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    droppedAt.current = Date.now();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((item) => item.id === active.id);
    const to = items.findIndex((item) => item.id === over.id);
    if (from === -1 || to === -1) return;
    hapticTap();
    onReorder(arrayMove(items, from, to).map((item) => item.id));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => {
        droppedAt.current = 0;
      }}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        droppedAt.current = Date.now();
      }}
    >
      <SortableContext items={items.map((item) => item.id)} strategy={rectSortingStrategy}>
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2" role="list">
          {items.map((item) => (
            <SortableCameraCard
              key={item.id}
              item={item}
              onPick={pickAfterDrag}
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
  // Pointer drag starts anywhere on the card; the keyboard entry key lives on the
  // grip only, so Space on the pick button still just picks.
  const { onKeyDown, ...pointerListeners } = (listeners ?? {}) as Record<string, unknown>;

  const menuItems: IosContextMenuItem[] = [
    ...(item.canShare && !item.sharedBy && onShare
      ? [
          {
            key: 'share',
            label: tr('แชร์กล้อง', 'Share camera'),
            icon: Share2,
            onSelect: () => onShare(item.id),
          },
        ]
      : []),
    ...(!item.sharedBy
      ? [
          {
            key: 'edit',
            label: tr('แก้ไขกล้อง', 'Edit camera'),
            icon: Pencil,
            onSelect: () => onEdit(item.id),
          },
        ]
      : []),
    {
      key: 'delete',
      label: tr('ลบกล้อง', 'Delete camera'),
      icon: Trash2,
      destructive: true,
      onSelect: () => onDelete(item.id),
    },
  ];
  const { triggerProps, menu } = useIosContextMenu({
    items: menuItems,
    ariaLabel: item.name,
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
      {/* The card itself drags (listeners on the wrapper); the grip is a sibling
          of the buttons, never inside one, and carries the keyboard/ARIA keys. */}
      <div
        {...pointerListeners}
        onContextMenu={triggerProps.onContextMenu}
        className={[
          'flex w-full select-none items-center justify-between gap-3 rounded-apple-widget border px-3.5 py-3 transition-colors duration-150',
          isDragging ? 'cursor-grabbing' : 'cursor-grab',
          item.onWall
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
            : 'border-[var(--hairline)] bg-[var(--surface)] hover:bg-[var(--surface-grouped)]',
        ].join(' ')}
      >
        <button
          type="button"
          {...attributes}
          onKeyDown={onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined}
          aria-label={`${moveLabel} — ${item.name}`}
          className="-ml-1 flex shrink-0 cursor-grab items-center justify-center rounded-apple-md p-1 text-[var(--ink-tertiary)] transition-colors hover:text-[var(--ink-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:cursor-grabbing"
        >
          <GripVertical size={15} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            hapticTap();
            onPick(item.id);
          }}
          aria-pressed={item.onWall || item.selected}
          className="flex min-w-0 flex-1 flex-col items-start justify-center text-left transition-transform duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.98]"
        >
          <span className="w-full truncate text-[14px] font-semibold leading-5 text-[var(--ink)]">
            {item.name}
          </span>
          {item.sharedBy ? (
            <span className="mt-1 inline-flex max-w-full items-center truncate rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--accent-text)]">
              {tr('แชร์โดย {name}', 'Shared by {name}', { name: item.sharedBy })}
            </span>
          ) : item.location ? (
            <span className="mt-0.5 w-full truncate text-[12px] leading-4 text-[var(--ink-muted)]">
              {item.location}
            </span>
          ) : null}
        </button>

        <div
          onPointerDown={(event) => event.stopPropagation()}
          className="flex shrink-0 flex-col items-end justify-between gap-1.5"
        >
          <span className="liquid-glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-none text-[var(--ink-secondary)]">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`}
              aria-hidden="true"
            />
            {item.statusText}
          </span>

          <div className="flex items-center gap-0.5">
            {item.canShare && !item.sharedBy && onShare && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onShare(item.id);
                }}
                className="rounded-apple-md p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                aria-label={tr('แชร์ {name} ให้ผู้ใช้อื่น', 'Share {name} with another user', {
                  name: item.name,
                })}
              >
                <Share2 size={14} aria-hidden="true" />
              </button>
            )}
            {!item.sharedBy && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onEdit(item.id);
                }}
                className="rounded-apple-md p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                aria-label={tr('แก้ไข {name}', 'Edit {name}', { name: item.name })}
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(item.id);
              }}
              className="rounded-full p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-ink)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
              aria-label={tr('ลบ {name}', 'Delete {name}', { name: item.name })}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {menu}
    </li>
  );
}
