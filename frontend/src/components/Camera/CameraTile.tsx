'use client';

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import {
  Camera,
  CameraOff,
  Download,
  X,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import HlsPlayer, { type HlsPlayerState } from './HlsPlayer';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { normalizeHlsUrl } from '@/utils/cameraUrl';
import { showToast } from '@/utils/sweetalert';
import { hapticTap } from '@/utils/haptics';
import type { CameraStreamConfig } from '@/types';

interface CameraTileProps {
  camera: CameraStreamConfig;
  /** The stream is allowed to run (visible tile and not paused by the user). */
  playing: boolean;
  refreshKey: number;
  /** Grid tile: cheaper HLS profile, no full control bar. */
  compact?: boolean;
  /** Ignore the per-level resolution cap — sharper, more bandwidth. */
  sharp?: boolean;
  onHlsState?: (cameraId: string, state: HlsPlayerState) => void;
  onOffline?: (cameraId: string) => void;
  /** Number of renditions the manifest offers, for the quality switch. */
  onLevels?: (cameraId: string, count: number) => void;
  onTogglePlay?: () => void;
  onRefresh?: () => void;
  onFullscreen?: () => void;
  isFullscreen?: boolean;
  onEdit?: () => void;
  /** Clicking the picture focuses this camera (multi-view) or swaps it in (1-up). */
  onFocus?: () => void;
  /** Grid tile: empty this slot without putting another camera in it. */
  onRemove?: () => void;
  /** Grid tile: expand this single camera to fill the wall, or return to grid. */
  onToggleMaximize?: () => void;
  isMaximized?: boolean;
}

/**
 * One camera picture.
 *
 * The same component draws the big focused tile and the small grid tiles, so a
 * multi-camera wall cannot drift from what the single view shows. Small tiles
 * pass `compact`, which is what keeps four simultaneous HLS streams affordable:
 * hls.js then caps the rendition to the tile's pixel size instead of pulling the
 * full resolution into a 300 px box.
 */
export default function CameraTile({
  camera,
  playing,
  refreshKey,
  compact = false,
  sharp = false,
  onHlsState,
  onOffline,
  onLevels,
  onTogglePlay,
  onRefresh,
  onFullscreen,
  isFullscreen,
  onEdit,
  onFocus,
  onRemove,
  onToggleMaximize,
  isMaximized = false,
}: CameraTileProps) {
  const { tr } = useI18n();
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [hlsState, setHlsState] = useState<HlsPlayerState>('idle');
  const [controlsVisible, setControlsVisible] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const dragOrigin = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

  const revealControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (playing && !failed) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        hideTimerRef.current = null;
      }, 3000);
    }
  };

  useEffect(() => {
    revealControls();
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, failed, camera.id]);

  const touchDistance = (touches: React.TouchList) => {
    const a = touches[0];
    const b = touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (compact || event.touches.length !== 2) return;
    pinchStart.current = { dist: touchDistance(event.touches), zoom };
  };

  const handleTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!pinchStart.current || compact || event.touches.length !== 2) return;
    const dist = touchDistance(event.touches);
    if (pinchStart.current.dist <= 0) return;
    const next = Math.max(1, Math.min(3, pinchStart.current.zoom * (dist / pinchStart.current.dist)));
    setZoom(Math.round(next * 100) / 100);
    if (next <= 1.05) setPan({ x: 0, y: 0 });
  };

  const handleTouchEnd = () => {
    pinchStart.current = null;
    if (zoom < 1.1) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  // Reset digital zoom whenever the user switches cameras or enters compact mode.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [camera.id, compact]);

  const cycleZoom = () => {
    hapticTap();
    setZoom((prev) => {
      const next = prev < 1.5 ? 2 : prev < 2.5 ? 3 : 1;
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const clampPan = (x: number, y: number, scale: number) => {
    const limit = ((scale - 1) / (2 * scale)) * 100;
    return {
      x: Math.max(-limit, Math.min(limit, x)),
      y: Math.max(-limit, Math.min(limit, y)),
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (compact || zoom <= 1) return;
    dragOrigin.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current || zoom <= 1) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const dx = ((event.clientX - dragOrigin.current.x) / rect.width) * 100;
    const dy = ((event.clientY - dragOrigin.current.y) / rect.height) * 100;
    setPan(clampPan(dragOrigin.current.px + dx, dragOrigin.current.py + dy, zoom));
  };

  const handlePointerUp = () => {
    dragOrigin.current = null;
  };

  const handleSnapshot = () => {
    const root = containerRef.current;
    if (!root) return;
    const video = root.querySelector('video');
    const img = root.querySelector('img');
    const source = video && video.videoWidth > 0 ? video : img;
    if (!source) {
      showToast(tr('ยังไม่มีภาพให้บันทึก', 'No frame ready to capture'), 'info');
      return;
    }
    try {
      const width = video ? video.videoWidth : (img?.naturalWidth ?? 0);
      const height = video ? video.videoHeight : (img?.naturalHeight ?? 0);
      if (!width || !height) {
        showToast(tr('ยังไม่มีภาพให้บันทึก', 'No frame ready to capture'), 'info');
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(source, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const safeName = (camera.name || 'camera').replace(/[^\w\u0E00-\u0E7F-]+/g, '-');
      link.download = `${safeName}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      link.href = dataUrl;
      link.click();
      showToast(tr('บันทึกภาพนิ่งแล้ว', 'Snapshot saved'), 'success');
    } catch {
      showToast(
        tr('ไม่สามารถบันทึกภาพจากแหล่งนี้ได้ (CORS)', 'Cannot capture frame from this source'),
        'warning',
      );
    }
  };

  // Top-level Refresh bumps `refreshKey` without calling each tile's button,
  // so clear any previous failure whenever a fresh attempt is requested.
  useEffect(() => {
    setFailed(false);
  }, [refreshKey]);

  // A snapshot camera refreshes on its own clock; the tile owns it so a wall of
  // four cameras does not need four timers in the page component.
  useEffect(() => {
    if (camera.streamType !== 'snapshot' || !playing) return;
    // 1s is a legitimate snapshot interval; the old floor of 2s silently
    // stretched every faster camera's refresh rate.
    const seconds = Math.max(1, camera.refreshInterval || 3);
    const timer = window.setInterval(() => setSnapshotTick((tick) => tick + 1), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [camera.streamType, camera.refreshInterval, playing]);

  const goOffline = () => {
    setFailed(true);
    onOffline?.(camera.id);
  };

  const snapshotUrl =
    camera.url && camera.streamType === 'snapshot'
      ? `${camera.url}${camera.url.includes('?') ? '&' : '?'}_t=${snapshotTick}`
      : camera.url;

  // "LIVE" means a frame is on screen, not just that the tile is allowed to
  // play — a waking or failing stream must not look healthy.
  // `playing` is what the player is allowed to do; `live` is what it reports.
  // Feeding `live` back into the player deadlocks the start: it is disabled
  // until it reports a frame, and a disabled player never reports one.
  const hlsPlaying = camera.streamType === 'hls' && hlsState === 'playing';
  const hlsBusy =
    camera.streamType === 'hls' &&
    playing &&
    !failed &&
    (hlsState === 'idle' || hlsState === 'waking' || hlsState === 'connecting');
  const live = !failed && (camera.streamType === 'hls' ? hlsPlaying : playing);
  const badge =
    failed || hlsState === 'error'
      ? tr('ออฟไลน์', 'Offline')
      : live || hlsBusy
        ? null
        : tr('หยุด', 'Paused');
  const showOverlay = controlsVisible || Boolean(badge) || !playing || failed;
  const label = camera.name || tr('กล้อง', 'Camera');

  return (
    <div
      ref={containerRef}
      className={`group relative h-full w-full overflow-hidden bg-black ${compact ? 'rounded-apple-lg' : ''} ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
      onClick={zoom > 1 ? undefined : onFocus}
      onDoubleClick={
        onToggleMaximize
          ? () => onToggleMaximize()
          : onFullscreen
            ? () => onFullscreen()
            : undefined
      }
      onPointerMove={(event) => {
        revealControls();
        handlePointerMove(event);
      }}
      onPointerDown={(event) => {
        revealControls();
        handlePointerDown(event);
      }}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onTouchStart={(event) => {
        revealControls();
        handleTouchStart(event);
      }}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Clicking the picture focuses it. The keyboard entry point is a real
          button rather than role/tabIndex on this wrapper: the wrapper also
          holds the player's own buttons, and nesting interactive elements made
          Space activate two things at once. */}
      {onFocus && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onFocus();
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-20 focus:rounded-full focus:bg-white focus:px-3 focus:py-1 focus:text-[12px] focus:font-semibold focus:text-black"
        >
          {tr('โฟกัสกล้อง {name}', 'Focus {name}', { name: label })}
        </button>
      )}
      {failed ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-4 text-center">
          <CameraOff size={compact ? 22 : 34} className="text-white/50" aria-hidden="true" />
          <p className="text-[13px] font-medium text-white/85">
            {tr('ออฟไลน์', 'Offline')}
          </p>
          {onRefresh && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setFailed(false);
                onRefresh();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white active:scale-[0.95] ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[12px]'}`}
            >
              <RefreshCw size={compact ? 11 : 13} aria-hidden="true" />
              {tr('ลองใหม่', 'Try again')}
            </button>
          )}
        </div>
      ) : camera.streamType === 'hls' && !camera.url ? (
        // A managed camera with no HLS URL means the backend has no MediaMTX
        // origin configured. It used to fall through to the "simulated" tile,
        // which made a broken deployment look like a demo mode.
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-4 text-center">
          <CameraOff size={compact ? 22 : 34} className="text-white/50" aria-hidden="true" />
          <p className="text-[13px] font-medium text-white/85">
            {tr('ยังเชื่อมต่อไม่ได้', 'Unavailable')}
          </p>
        </div>
      ) : camera.streamType === 'hls' && camera.url ? (
        <div
          className="h-full w-full transition-transform duration-150 ease-out"
          style={
            zoom > 1
              ? { transform: `scale(${zoom}) translate(${pan.x}%, ${pan.y}%)` }
              : undefined
          }
        >
          <HlsPlayer
            key={camera.id}
            src={normalizeHlsUrl(camera.url)}
            enabled={playing && !failed}
            refreshKey={refreshKey}
            label={label}
            compact={compact}
            sharp={sharp}
            fill={isFullscreen}
            onStateChange={(state) => {
              setHlsState(state);
              onHlsState?.(camera.id, state);
            }}
            onStatusChange={(status) => {
              if (status === 'offline') onOffline?.(camera.id);
            }}
            onLevels={(count) => onLevels?.(camera.id, count)}
          />
        </div>
      ) : camera.streamType === 'snapshot' && snapshotUrl ? (
        // No `key`: remounting the <img> every tick threw away the decoded frame
        // and flashed the tile. Changing `src` keeps the old frame on screen
        // until the new one arrives.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={snapshotUrl}
          alt={label}
          className={`h-full w-full ${isFullscreen ? 'object-cover' : 'object-contain'}`}
          onError={goOffline}
        />
      ) : camera.streamType === 'mjpeg' && camera.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${camera.id}-${refreshKey}`}
          src={camera.url}
          alt={label}
          className={`h-full w-full ${isFullscreen ? 'object-cover' : 'object-contain'}`}
          onError={goOffline}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[var(--surface-grouped)]">
          <div className="flex flex-col items-center gap-2 text-[var(--ink-muted)]">
            <Camera size={compact ? 22 : 44} className="animate-pulse" aria-hidden="true" />
            <span className="font-medium text-[11px]">
              {tr('โหมดจำลอง {resolution}', 'Simulated {resolution}', {
                resolution: camera.resolution || '1080p',
              })}
            </span>
          </div>
        </div>
      )}

      {/* Name plate: fades out after 3s of idle while playing, returns on move/tap/focus. */}
      <div
        className={[
          'pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 bg-gradient-to-b from-black/70 to-transparent transition-opacity duration-300',
          compact ? 'px-2 py-1.5' : 'justify-end px-3 py-2.5',
          showOverlay ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
        ].join(' ')}
      >
        {compact && (
          <p className="mr-auto truncate text-[12px] font-semibold text-white drop-shadow">
            {label}
          </p>
        )}
        {badge && (
          <span className="liquid-glass-control-dark flex shrink-0 items-center rounded-full px-2 py-[2px] text-[11px] font-bold text-white/95">
            {badge}
          </span>
        )}
        {compact && onRefresh && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setFailed(false);
              onRefresh();
            }}
            className="liquid-glass-control-dark pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-black/70 hover:text-white active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
            aria-label={tr('รีเฟรชกล้องนี้', 'Refresh this camera')}
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        )}
        {compact && onToggleMaximize && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              hapticTap();
              onToggleMaximize();
            }}
            className="liquid-glass-control-dark pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-black/70 hover:text-white active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
            aria-label={
              isMaximized
                ? tr('กลับไปมุมรวม', 'Back to grid')
                : tr('ขยายกล้องนี้', 'Expand this camera')
            }
          >
            {isMaximized ? (
              <Minimize2 size={12} aria-hidden="true" />
            ) : (
              <Maximize2 size={12} aria-hidden="true" />
            )}
          </button>
        )}
        {compact && onRemove && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            className="liquid-glass-control-dark pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-black/70 hover:text-white active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
            aria-label={tr('เอากล้องออกจากช่องนี้', 'Remove this camera from the wall')}
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Full controls only for the focused tile: auto-fade after 3s of idle while playing. */}
      {!compact && !failed && (
        <div
          className={[
            'pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2.5 pt-8 transition-opacity duration-300 sm:px-4 sm:pb-3 sm:pt-10',
            showOverlay ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
          ].join(' ')}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-[14px] font-semibold text-white sm:text-[15px]">{label}</p>
              {onEdit && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEdit();
                  }}
                  className="liquid-glass-control-dark pointer-events-auto inline-flex rounded-full p-1.5 text-white transition-colors hover:bg-black/65 active:scale-[0.95]"
                  aria-label={tr('แก้ไขข้อมูลกล้องนี้', 'Edit this camera')}
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="hidden truncate text-[12px] text-white/70 sm:block">{camera.location}</p>
          </div>
          <div className="liquid-glass-control-dark pointer-events-auto flex items-center gap-0.5 rounded-full p-0.5 sm:p-1">
            {camera.streamType === 'hls' && onTogglePlay && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  hapticTap();
                  onTogglePlay();
                }}
                className="rounded-full p-2 text-white transition-colors hover:bg-white/15 active:scale-[0.95]"
                aria-label={
                  playing
                    ? tr('หยุดสตรีมเพื่อประหยัดแบนด์วิดท์', 'Pause the stream')
                    : tr('เล่นสตรีมอีกครั้ง', 'Resume the stream')
                }
              >
                {playing ? (
                  <Pause size={16} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
              </button>
            )}
            {camera.streamType !== 'simulated' && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  hapticTap();
                  handleSnapshot();
                }}
                className="rounded-full p-2 text-white transition-colors hover:bg-white/15 active:scale-[0.95]"
                aria-label={tr('บันทึกภาพนิ่ง', 'Capture snapshot')}
                title={tr('บันทึกภาพนิ่ง', 'Capture snapshot')}
              >
                <Download size={16} aria-hidden="true" />
              </button>
            )}
            {camera.streamType === 'hls' && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  cycleZoom();
                }}
                className="inline-flex items-center gap-1 rounded-full p-2 text-white transition-colors hover:bg-white/15 active:scale-[0.95]"
                aria-label={
                  zoom === 1
                    ? tr('ซูมภาพ', 'Zoom in')
                    : tr('เปลี่ยนระดับซูม ({zoom}x)', 'Change zoom ({zoom}x)', { zoom })
                }
                title={zoom > 1 ? `${zoom}x` : tr('ซูมภาพ', 'Zoom in')}
              >
                {zoom >= 3 ? (
                  <ZoomOut size={16} aria-hidden="true" />
                ) : (
                  <ZoomIn size={16} aria-hidden="true" />
                )}
                {zoom > 1 && (
                  <span className="pr-0.5 text-[11px] font-semibold">
                    {Number(zoom.toFixed(1))}x
                  </span>
                )}
              </button>
            )}
            {onRefresh && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setFailed(false);
                  onRefresh();
                }}
                className="rounded-full p-2 text-white transition-colors hover:bg-white/15 active:scale-[0.95]"
                aria-label={tr('รีเฟรชกล้องนี้', 'Refresh this camera')}
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            )}
            {onFullscreen && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onFullscreen();
                }}
                className="rounded-full p-2 text-white transition-colors hover:bg-white/15 active:scale-[0.95]"
                aria-label={
                  isFullscreen ? tr('ย่อหน้าจอ', 'Exit full screen') : tr('ขยายเต็มจอ', 'Full screen')
                }
              >
                {isFullscreen ? (
                  <Minimize2 size={16} aria-hidden="true" />
                ) : (
                  <Maximize2 size={16} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
