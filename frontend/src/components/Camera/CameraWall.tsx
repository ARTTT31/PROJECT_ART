'use client';

import {
  Camera,
  ChevronLeft,
  ChevronRight,
  History,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import SegmentedControl from '@/components/ui/SegmentedControl';
import CameraTile from '@/components/Camera/CameraTile';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { UseCameraStreamsReturn } from '@/hooks/camera/useCameraStreams';
import type { UseCameraWallReturn } from '@/hooks/camera/useCameraWall';
import type { CameraStreamConfig } from '@/types';

interface CameraWallProps {
  cameraData: UseCameraStreamsReturn;
  wall: UseCameraWallReturn;
  onOpenPlayback: () => void;
  onOpenEdit: (cam: CameraStreamConfig) => void;
  onOpenAdd: () => void;
}

/**
 * The camera wall: view-count switch, sharp toggle, toolbar and the tiles with
 * their controls. Playing starts on its own — there is no "play stream" step.
 */
export default function CameraWall({
  cameraData,
  wall,
  onOpenPlayback,
  onOpenEdit,
  onOpenAdd,
}: CameraWallProps) {
  const { tr } = useI18n();
  const {
    streams,
    activeCamera,
    refreshing,
    handleRefresh,
    streamRefreshKeys,
    handleHlsState,
    markOffline,
    handleLevels,
    wakeManagedPath,
  } = cameraData;
  const {
    viewCount,
    applyViewCount,
    sharp,
    setSharp,
    singleRendition,
    isFullscreen,
    videoContainerRef,
    slots,
    isPlaying,
    stepCamera,
    toggleStream,
    refreshCamera,
    toggleFullscreen,
    removeFromWall,
    focusCamera,
  } = wall;

  return (
    <section className="w-full">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SegmentedControl
            label={tr('จำนวนกล้องที่แสดงพร้อมกัน', 'Cameras shown at once')}
            className="w-auto"
            value={String(viewCount)}
            onChange={(next) => applyViewCount(Number(next) as 1 | 2 | 4)}
            options={[
              { value: '1', label: tr('1 กล้อง', '1 cam') },
              { value: '2', label: tr('2 กล้อง', '2 cams') },
              { value: '4', label: tr('4 กล้อง', '4 cams') },
            ]}
          />
          {/* Only the grid tiles are capped to their box, so the switch has
              nothing to trade in 1-up (it stays visible but explains that),
              and says the same when the manifest offers one rendition. */}
          <button
            type="button"
            onClick={() => setSharp((value) => !value)}
            aria-pressed={sharp}
            disabled={viewCount === 1 || singleRendition}
            title={
              viewCount === 1
                ? tr(
                    '1 กล้องเล่นที่ความละเอียดเต็มอยู่แล้ว ปุ่มนี้ใช้ในโหมด 2/4 กล้อง',
                    'One camera already plays at full resolution; this switch applies in the 2 and 4 camera views',
                  )
                : singleRendition
                  ? tr(
                      'สตรีมนี้ส่งความละเอียดระดับเดียว จึงไม่มีระดับให้สลับ',
                      'This stream publishes a single rendition, so there is nothing to switch',
                    )
                  : tr(
                      'ปิดการลดความละเอียดตามขนาดช่อง เพื่อภาพที่คมที่สุด (ใช้เน็ตมากขึ้น)',
                      'Keep the full resolution instead of matching the tile size (uses more bandwidth)',
                    )
            }
            className={[
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              sharp && viewCount > 1 && !singleRendition
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-ring)]'
                : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
            ].join(' ')}
          >
            <Sparkles size={12} aria-hidden="true" />
            <span className="hidden sm:inline">{tr('ชัดสุด', 'Sharp')}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenPlayback}
            disabled={!activeCamera?.managedId}
            title={
              activeCamera?.managedId
                ? tr('ดูภาพที่บันทึกไว้ ย้อนหลัง 7 วัน', 'Replay the last 7 days of recordings')
                : tr(
                    'กล้องที่บันทึกไว้บนเซิร์ฟเวอร์เท่านั้นที่มีภาพย้อนหลัง',
                    'Only cameras saved on the server have recordings',
                  )
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <History size={12} aria-hidden="true" />
            {/* A phone gets the icon and its aria-label; three labelled
                buttons plus the view switch did not fit one row. */}
            <span className="hidden sm:inline">{tr('ภาพย้อนหลัง', 'Playback')}</span>
            <span className="sr-only sm:hidden">{tr('ภาพย้อนหลัง', 'Playback')}</span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw
              size={12}
              className={refreshing ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{tr('รีเฟรช', 'Refresh')}</span>
            <span className="sr-only sm:hidden">{tr('รีเฟรช', 'Refresh')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--accent-border)] transition-all duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.95]"
            aria-label={tr('เพิ่มกล้องใหม่', 'Add a camera')}
          >
            <Plus size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{tr('เพิ่มกล้อง', 'Add camera')}</span>
            <span className="sr-only sm:hidden">{tr('เพิ่มกล้อง', 'Add camera')}</span>
          </button>
        </div>
      </div>

      <div
        ref={videoContainerRef}
        className={
          isFullscreen
            ? 'grid h-screen w-screen grid-cols-1 bg-black'
            : `grid gap-2 ${viewCount === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`
        }
      >
        {slots.map((cam, index) =>
          cam ? (
            <div
              key={cam.id}
              className={[
                isFullscreen
                  ? 'relative h-full w-full overflow-hidden bg-black'
                  : viewCount === 1
                    ? // One picture takes the whole column: capping the width to keep
                      // it inside the window left black gutters on both sides, which
                      // read as a broken player. Height follows 16:9 and the page
                      // scrolls the little that overflows.
                      'relative aspect-video w-full overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-black'
                    : 'relative aspect-video overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-black',
                !isFullscreen && viewCount > 1 && activeCamera?.id === cam.id
                  ? 'ring-2 ring-[var(--accent)]'
                  : '',
              ].join(' ')}
            >
              <CameraTile
                camera={cam}
                playing={isPlaying(cam.id)}
                refreshKey={streamRefreshKeys[cam.id] ?? 0}
                compact={viewCount > 1}
                sharp={sharp}
                onHlsState={handleHlsState}
                onOffline={markOffline}
                onLevels={handleLevels}
                onTogglePlay={() => toggleStream(cam.id)}
                onRefresh={() => {
                  refreshCamera(cam.id);
                  wakeManagedPath(cam.id);
                }}
                onFullscreen={viewCount === 1 ? toggleFullscreen : undefined}
                isFullscreen={isFullscreen}
                onEdit={() => onOpenEdit(cam)}
                onFocus={() => focusCamera(cam.id)}
                onRemove={viewCount > 1 ? () => removeFromWall(cam.id) : undefined}
              />
              {viewCount === 1 && streams.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      stepCamera(-1);
                    }}
                    aria-label={tr('กล้องก่อนหน้า', 'Previous camera')}
                    className="absolute left-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-sm transition-all duration-150 hover:bg-black/75 active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <ChevronLeft size={20} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      stepCamera(1);
                    }}
                    aria-label={tr('กล้องถัดไป', 'Next camera')}
                    className="absolute right-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-sm transition-all duration-150 hover:bg-black/75 active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <ChevronRight size={20} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              key={`empty-slot-${index}`}
              className="flex aspect-video flex-col items-center justify-center gap-1 rounded-apple-lg border border-dashed border-[var(--hairline)] bg-[var(--surface)] px-4 text-center text-[12px] font-medium text-[var(--ink-tertiary)]"
            >
              <Camera size={18} aria-hidden="true" />
              {tr('ช่องว่าง — แตะกล้องด้านล่างเพื่อเพิ่ม', 'Empty slot — tap a camera below')}
            </div>
          ),
        )}
      </div>
    </section>
  );
}
