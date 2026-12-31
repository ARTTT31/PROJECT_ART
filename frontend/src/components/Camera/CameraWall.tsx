'use client';

import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { Camera, ChevronLeft, ChevronRight, Grid2x2, Minimize2 } from 'lucide-react';
import CameraTile from '@/components/Camera/CameraTile';
import { CAMERA_VIEW_COUNTS, getCameraGridClasses } from '@/lib/camera/helpers';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';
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
 * View switching, refresh, and add live in the page header card above, and a
 * compact floating bar appears inside fullscreen mode.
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
    maximizedCameraId,
    videoContainerRef,
    slots,
    isPlaying,
    applyViewCount,
    stepCamera,
    toggleStream,
    refreshCamera,
    toggleFullscreen,
    toggleMaximizeCamera,
    removeFromWall,
    focusCamera,
  } = wall;

  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const [fsBarVisible, setFsBarVisible] = useState(true);
  const fsHideTimerRef = useRef<number | null>(null);

  const revealFsBar = () => {
    setFsBarVisible(true);
    if (fsHideTimerRef.current !== null) {
      window.clearTimeout(fsHideTimerRef.current);
      fsHideTimerRef.current = null;
    }
    if (isFullscreen) {
      fsHideTimerRef.current = window.setTimeout(() => {
        setFsBarVisible(false);
        fsHideTimerRef.current = null;
      }, 3000);
    }
  };

  useEffect(() => {
    revealFsBar();
    return () => {
      if (fsHideTimerRef.current !== null) {
        window.clearTimeout(fsHideTimerRef.current);
        fsHideTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);
  const maximizedCamera = maximizedCameraId
    ? streams.find((cam) => cam.id === maximizedCameraId) ?? null
    : null;
  const visibleSlots = maximizedCamera ? [maximizedCamera] : slots;
  const effectiveViewCount = maximizedCamera ? 1 : viewCount;

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (effectiveViewCount !== 1 || streams.length < 2 || event.touches.length !== 1) {
      swipeStart.current = null;
      return;
    }
    const touch = event.touches[0];
    swipeStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!swipeStart.current || effectiveViewCount !== 1 || streams.length < 2) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.current.x;
    const dy = touch.clientY - swipeStart.current.y;
    swipeStart.current = null;
    if (Math.abs(dx) >= 60 && Math.abs(dy) <= 45) {
      hapticTap();
      stepCamera(dx < 0 ? 1 : -1);
    }
  };

  return (
    <section className="w-full">
      <div
        ref={videoContainerRef}
        onPointerMove={isFullscreen ? revealFsBar : undefined}
        onPointerDown={isFullscreen ? revealFsBar : undefined}
        onTouchStart={(event) => {
          if (isFullscreen) revealFsBar();
          handleTouchStart(event);
        }}
        onTouchEnd={handleTouchEnd}
        className={
          isFullscreen
            ? 'fixed inset-0 z-[9999] h-dvh w-screen overflow-hidden bg-black'
            : 'relative w-full'
        }
      >
        {isFullscreen && (
          <div
            className={[
              'pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3 pb-5 pt-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] text-white transition-opacity duration-300',
              fsBarVisible ? 'opacity-100' : 'opacity-0 hover:opacity-100 focus-within:opacity-100',
            ].join(' ')}
          >
            <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto">
              {maximizedCamera && (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    toggleMaximizeCamera(maximizedCamera.id);
                  }}
                  className="mr-1 inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/80 active:scale-[0.95]"
                >
                  <Grid2x2 size={14} aria-hidden="true" />
                  <span>{tr('กลับมุมรวม', 'Back to grid')}</span>
                </button>
              )}
              {CAMERA_VIEW_COUNTS.map((count) => {
                const active = !maximizedCamera && viewCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      applyViewCount(count);
                    }}
                    aria-pressed={active}
                    className={[
                      'min-h-[34px] min-w-[34px] shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold backdrop-blur-sm transition-colors active:scale-[0.95]',
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-black/50 text-white/90 hover:bg-black/75 hover:text-white',
                    ].join(' ')}
                  >
                    {count}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                hapticTap();
                toggleFullscreen();
              }}
              aria-label={tr('ย่อหน้าจอ', 'Exit full screen')}
              className="pointer-events-auto inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/80 active:scale-[0.95]"
            >
              <Minimize2 size={15} aria-hidden="true" />
              <span className="hidden sm:inline">{tr('ออกจากเต็มจอ', 'Exit')}</span>
            </button>
          </div>
        )}

        <div
          className={[
            'transition-all duration-300 ease-[var(--ease-ios-standard)]',
            isFullscreen ? 'h-full w-full' : '',
            getCameraGridClasses(effectiveViewCount, isFullscreen),
          ].join(' ')}
        >
          {visibleSlots.map((cam, index) =>
            cam ? (
              <div
                key={cam.id}
                className={[
                  isFullscreen
                    ? 'relative h-full w-full min-h-0 overflow-hidden bg-black'
                    : effectiveViewCount === 1
                      ? 'relative aspect-video w-full overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-black'
                      : 'relative aspect-video overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-black',
                  !isFullscreen && effectiveViewCount > 1 && activeCamera?.id === cam.id
                    ? 'ring-2 ring-[var(--accent)]'
                    : '',
                ].join(' ')}
              >
                <CameraTile
                  camera={cam}
                  playing={isPlaying(cam.id)}
                  refreshKey={streamRefreshKeys[cam.id] ?? 0}
                  compact={effectiveViewCount > 1}
                  sharp={sharp}
                  onHlsState={handleHlsState}
                  onOffline={markOffline}
                  onLevels={handleLevels}
                  onTogglePlay={() => toggleStream(cam.id)}
                  onRefresh={() => {
                    refreshCamera(cam.id);
                    wakeManagedPath(cam.id);
                  }}
                  onFullscreen={effectiveViewCount === 1 && !maximizedCamera ? toggleFullscreen : undefined}
                  isFullscreen={isFullscreen}
                  onToggleMaximize={
                    viewCount > 1 ? () => toggleMaximizeCamera(cam.id) : undefined
                  }
                  isMaximized={maximizedCamera?.id === cam.id}
                  onEdit={() => onOpenEdit(cam)}
                  onFocus={() => focusCamera(cam.id)}
                  onRemove={effectiveViewCount > 1 ? () => removeFromWall(cam.id) : undefined}
                />
                {effectiveViewCount === 1 && streams.length > 1 && !maximizedCamera && (
                  <>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        hapticTap();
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
                        hapticTap();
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
                className={[
                  'flex flex-col items-center justify-center gap-1 border border-dashed px-4 text-center text-[12px] font-medium',
                  isFullscreen
                    ? 'h-full w-full min-h-0 border-white/15 bg-white/[0.03] text-white/40'
                    : 'aspect-video rounded-apple-lg border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink-tertiary)]',
                ].join(' ')}
              >
                <Camera size={18} aria-hidden="true" />
                {tr('ช่องว่าง — แตะกล้องด้านล่างเพื่อเพิ่ม', 'Empty slot — tap a camera below')}
              </div>
            ),
          )}
        </div>
      </div>
    </section>
  );
}
