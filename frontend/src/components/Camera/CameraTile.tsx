'use client';

import { useEffect, useState } from 'react';
import {
  Camera,
  CameraOff,
  X,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
} from 'lucide-react';
import HlsPlayer, { type HlsPlayerState } from './HlsPlayer';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { normalizeHlsUrl } from '@/utils/cameraUrl';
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
}: CameraTileProps) {
  const { tr } = useI18n();
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [hlsState, setHlsState] = useState<HlsPlayerState>('idle');

  // A snapshot camera refreshes on its own clock; the tile owns it so a wall of
  // four cameras does not need four timers in the page component.
  useEffect(() => {
    if (camera.streamType !== 'snapshot' || !playing) return;
    const seconds = Math.max(2, camera.refreshInterval || 3);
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
      ? { text: tr('ออฟไลน์', 'Offline'), tone: 'off' as const }
      : hlsBusy
        ? { text: tr('กำลังโหลด', 'Loading'), tone: 'busy' as const }
        : live
          ? { text: 'LIVE', tone: 'live' as const }
          : { text: tr('หยุด', 'Paused'), tone: 'off' as const };
  const label = camera.name || tr('กล้อง', 'Camera');

  return (
    <div
      className={`group relative h-full w-full overflow-hidden bg-black ${compact ? 'rounded-apple-md' : ''}`}
      onClick={onFocus}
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
          <CameraOff size={compact ? 24 : 42} className="text-white/50" aria-hidden="true" />
          <p className="text-[12px] font-semibold text-white/80">
            {tr('เชื่อมต่อกล้องไม่ได้', 'Camera unreachable')}
          </p>
          {!compact && camera.url && (
            <p className="max-w-full truncate text-[11px] text-white/45">{camera.url}</p>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setFailed(false);
                onRefresh();
              }}
              className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
            >
              {tr('ลองใหม่', 'Retry')}
            </button>
          )}
        </div>
      ) : camera.streamType === 'hls' && !camera.url ? (
        // A managed camera with no HLS URL means the backend has no MediaMTX
        // origin configured. It used to fall through to the "simulated" tile,
        // which made a broken deployment look like a demo mode.
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-4 text-center">
          <CameraOff size={compact ? 24 : 42} className="text-white/50" aria-hidden="true" />
          <p className="text-[12px] font-semibold text-white/80">
            {tr(
              'ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์กล้อง (MediaMTX)',
              'The camera server (MediaMTX) is not configured',
            )}
          </p>
          {!compact && (
            <p className="max-w-[360px] text-[11px] leading-relaxed text-white/45">
              {tr(
                'ผู้ดูแลระบบต้องตั้งค่า CCTV_MEDIAMTX_URL และ CCTV_CONTROL_SECRET ก่อน กล้องที่ผูกบัญชีจึงจะเล่นได้',
                'An admin has to set CCTV_MEDIAMTX_URL and CCTV_CONTROL_SECRET before a saved camera can play.',
              )}
            </p>
          )}
        </div>
      ) : camera.streamType === 'hls' && camera.url ? (
        <HlsPlayer
          key={camera.id}
          src={normalizeHlsUrl(camera.url)}
          enabled={playing && !failed}
          refreshKey={refreshKey}
          label={label}
          compact={compact}
          sharp={sharp}
          onStateChange={(state) => {
            setHlsState(state);
            onHlsState?.(camera.id, state);
          }}
          onStatusChange={(status) => {
            if (status === 'offline') onOffline?.(camera.id);
          }}
          onLevels={(count) => onLevels?.(camera.id, count)}
        />
      ) : camera.streamType === 'snapshot' && snapshotUrl ? (
        // No `key`: remounting the <img> every tick threw away the decoded frame
        // and flashed the tile. Changing `src` keeps the old frame on screen
        // until the new one arrives.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={snapshotUrl}
          alt={label}
          className="h-full w-full object-contain"
          onError={goOffline}
        />
      ) : camera.streamType === 'mjpeg' && camera.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${camera.id}-${refreshKey}`}
          src={camera.url}
          alt={label}
          className="h-full w-full object-contain"
          onError={goOffline}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[var(--surface-grouped)]">
          <div className="flex flex-col items-center gap-2 text-[var(--ink-muted)]">
            <Camera size={compact ? 22 : 44} className="animate-pulse" aria-hidden="true" />
            <span className={`font-medium ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
              {tr('โหมดจำลอง {resolution}', 'Simulated {resolution}', {
                resolution: camera.resolution || '1080p',
              })}
            </span>
          </div>
        </div>
      )}

      {/* Name plate: grid tiles only — the focused tile names itself in the
          control bar below, so printing it twice would be noise. */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 bg-gradient-to-b from-black/70 to-transparent ${
          compact ? 'px-2 py-1.5' : 'justify-end px-3 py-2.5'
        }`}
      >
        {compact && (
          <p className="mr-auto truncate text-[11.5px] font-semibold text-white drop-shadow">
            {label}
          </p>
        )}
        <span
          className={`flex shrink-0 items-center gap-1 rounded-full px-1.5 py-[1px] text-[10px] font-bold ${
            badge.tone === 'live'
              ? 'bg-[var(--success)]/90 text-white'
              : badge.tone === 'busy'
                ? 'bg-white/25 text-white'
                : 'bg-white/20 text-white/80'
          }`}
        >
          {(badge.tone === 'live' || badge.tone === 'busy') && (
            <span
              className={`h-1 w-1 rounded-full bg-white ${badge.tone === 'live' ? 'animate-pulse' : 'animate-ping'}`}
              aria-hidden="true"
            />
          )}
          {badge.text}
        </span>
        {compact && onRemove && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            className="pointer-events-auto rounded-full bg-black/40 p-1 text-white/80 transition-colors hover:bg-black/70 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
            aria-label={tr('เอาถกล้องออกจากช่องนี้', 'Remove this camera from the wall')}
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Full controls only for the focused tile: a wall of four keeps one row. */}
      {!compact && !failed && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pb-3 pt-10">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-[15px] font-bold text-white">{label}</p>
              {onEdit && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEdit();
                  }}
                  className="pointer-events-auto rounded-full bg-white/15 p-1 text-white hover:bg-white/25"
                  aria-label={tr('แก้ไขข้อมูลกล้องนี้', 'Edit this camera')}
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="truncate text-[11.5px] text-white/70">{camera.location}</p>
          </div>
          <div className="pointer-events-auto flex items-center gap-1.5">
            {camera.streamType === 'hls' && onTogglePlay && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onTogglePlay();
                }}
                className="rounded-full bg-white/15 p-2 text-white transition-colors hover:bg-white/25 active:scale-[0.95]"
                aria-label={
                  playing
                    ? tr('หยุดสตรีมเพื่อประหยัดแบนด์วิดท์', 'Pause the stream')
                    : tr('เล่นสตรีมอีกครั้ง', 'Resume the stream')
                }
              >
                {playing ? (
                  <Pause size={15} aria-hidden="true" />
                ) : (
                  <Play size={15} aria-hidden="true" />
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
                className="rounded-full bg-white/15 p-2 text-white transition-colors hover:bg-white/25 active:scale-[0.95]"
                aria-label={tr('รีเฟรชกล้องนี้', 'Refresh this camera')}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            )}
            {onFullscreen && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onFullscreen();
                }}
                className="rounded-full bg-white/15 p-2 text-white transition-colors hover:bg-white/25 active:scale-[0.95]"
                aria-label={
                  isFullscreen ? tr('ย่อหน้าจอ', 'Exit full screen') : tr('ขยายเต็มจอ', 'Full screen')
                }
              >
                {isFullscreen ? (
                  <Minimize2 size={15} aria-hidden="true" />
                ) : (
                  <Maximize2 size={15} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
