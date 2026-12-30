'use client';

import { Camera, ChevronLeft, ChevronRight } from 'lucide-react';
import CameraTile from '@/components/Camera/CameraTile';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { UseCameraStreamsReturn } from '@/hooks/camera/useCameraStreams';
import type { UseCameraWallReturn } from '@/hooks/camera/useCameraWall';
import type { CameraStreamConfig } from '@/types';

interface CameraWallProps {
  cameraData: UseCameraStreamsReturn;
  wall: UseCameraWallReturn;
  onOpenEdit: (cam: CameraStreamConfig) => void;
}

/**
 * The camera wall: responsive grid of camera tiles with playback controls.
 * View switching, refresh, and add live in the page header card above.
 */
export default function CameraWall({
  cameraData,
  wall,
  onOpenEdit,
}: CameraWallProps) {
  const { tr } = useI18n();
  const {
    streams,
    activeCamera,
    streamRefreshKeys,
    handleHlsState,
    markOffline,
    handleLevels,
    wakeManagedPath,
  } = cameraData;
  const {
    viewCount,
    sharp,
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
      <div
        ref={videoContainerRef}
        className={
          isFullscreen
            ? viewCount === 4
              ? 'grid h-dvh w-screen grid-cols-2 grid-rows-2 gap-1 bg-black'
              : viewCount === 2
                ? 'grid h-dvh w-screen grid-cols-1 gap-1 bg-black sm:grid-cols-2'
                : 'grid h-dvh w-screen grid-cols-1 bg-black'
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
                    className="liquid-glass-control-dark absolute left-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white transition-all duration-150 hover:bg-black/65 active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white sm:flex"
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
                    className="liquid-glass-control-dark absolute right-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white transition-all duration-150 hover:bg-black/65 active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white sm:flex"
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
