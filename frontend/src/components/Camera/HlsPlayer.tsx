'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, WifiOff } from 'lucide-react';
import type Hls from 'hls.js';
import { useI18n } from '@/lib/i18n/I18nProvider';

export type HlsPlayerState = 'idle' | 'waking' | 'connecting' | 'playing' | 'error' | 'paused';

interface HlsPlayerProps {
  /** MediaMTX HLS manifest, e.g. https://host/camera/index.m3u8 */
  src: string;
  enabled: boolean;
  /** Bump to force a fresh manifest request for this camera. */
  refreshKey: number;
  label: string;
  poster?: string;
  /** Grid tile: cap the rendition to the tile's pixel size and buffer less. */
  compact?: boolean;
  /** Keep the full resolution even in a small tile — sharper, more bandwidth. */
  sharp?: boolean;
  onStateChange?: (state: HlsPlayerState) => void;
  onStatusChange?: (status: 'online' | 'offline') => void;
  /** How many renditions the manifest offers (1 = nothing left to trade for). */
  onLevels?: (count: number) => void;
}

const RETRY_DELAYS_MS = [400, 1_000, 2_500, 6_000] as const;

let hlsModulePromise: Promise<typeof import('hls.js')> | null = null;

/** Start downloading the hls.js chunk early so playback does not wait on it. */
export function preloadHlsJs(): Promise<typeof import('hls.js')> {
  if (!hlsModulePromise) {
    hlsModulePromise = import('hls.js').catch((err) => {
      hlsModulePromise = null;
      throw err;
    });
  }
  return hlsModulePromise;
}

/**
 * How long a stream may go without a first frame before the tile calls it
 * failed. A waking Render instance can legitimately take most of this, but
 * hls.js also sits in "connecting" forever when MediaMTX never publishes the
 * path (the camera is offline), and an endless spinner hides that.
 */
const FIRST_FRAME_TIMEOUT_MS = 45_000;

/**
 * Low-latency HLS viewer with a cold-start retry loop.
 *
 * Render free instances sleep, so the first manifest request can fail while the
 * service wakes. Each retry deliberately asks MediaMTX for the manifest again:
 * that request is what wakes the deployed service. hls.js handles normal
 * segment retries; this loop only covers fatal network failures.
 */
export default function HlsPlayer({
  src,
  enabled,
  refreshKey,
  label,
  poster,
  compact = false,
  sharp = false,
  onStateChange,
  onStatusChange,
  onLevels,
}: HlsPlayerProps) {
  const { tr } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onStateChange, onStatusChange, onLevels });
  const [state, setState] = useState<HlsPlayerState>('idle');
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    callbacks.current = { onStateChange, onStatusChange, onLevels };
  }, [onStateChange, onStatusChange, onLevels]);

  const emit = useCallback((next: HlsPlayerState) => {
    setState(next);
    callbacks.current.onStateChange?.(next);
  }, []);

  useEffect(() => {
    if (!enabled) {
      emit('paused');
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    const media: HTMLVideoElement = video;

    let disposed = false;
    let hls: Hls | null = null;
    let attempt = 0;
    let mediaRecoveryAttempts = 0;
    const MAX_MEDIA_RECOVERIES = 2;
    let failing = false;
    let retryTimer: number | undefined;
    let frameTimer: number | undefined;

    const destroyPlayer = () => {
      if (hls) {
        hls.destroy();
        hls = null;
      }
      media.removeAttribute('src');
      media.load();
    };

    const stopFrameTimer = () => {
      window.clearTimeout(frameTimer);
      frameTimer = undefined;
    };

    const startFrameTimer = () => {
      stopFrameTimer();
      frameTimer = window.setTimeout(() => {
        if (disposed) return;
        // No frame in the whole budget: stop pretending it is still connecting.
        destroyPlayer();
        emit('error');
        callbacks.current.onStatusChange?.('offline');
      }, FIRST_FRAME_TIMEOUT_MS);
    };

    function fail() {
      // A failed `media.load()` can emit another error while the retry timer is
      // being scheduled; one attempt must own the retry.
      if (disposed || failing) return;
      failing = true;
      destroyPlayer();
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay !== undefined) {
        attempt += 1;
        emit('waking');
        retryTimer = window.setTimeout(() => {
          failing = false;
          void start();
        }, delay);
        return;
      }
      emit('error');
      callbacks.current.onStatusChange?.('offline');
    }

    async function start() {
      if (disposed) return;
      emit('waking');
      startFrameTimer();

      // Safari/iOS play HLS natively; hls.js is only loaded when needed.
      if (media.canPlayType('application/vnd.apple.mpegurl') !== '') {
        // Native playback cannot switch renditions at all, so the wall has to
        // know there is nothing for the "sharpest" switch to trade.
        callbacks.current.onLevels?.(1);
        media.src = src;
        media.load();
        const playback = media.play();
        if (playback) void playback.catch(() => {});
        return;
      }

      try {
        const { default: HlsCtor } = await preloadHlsJs();
        if (disposed) return;
        if (!HlsCtor.isSupported()) {
          stopFrameTimer();
          emit('error');
          callbacks.current.onStatusChange?.('offline');
          return;
        }

        hls = new HlsCtor({
          lowLatencyMode: true,
          enableWorker: true,
          // Start playback sooner by prefetching the first fragment and skipping
          // an extra bandwidth probe request before choosing a level.
          startFragPrefetch: true,
          testBandwidth: false,
          liveSyncDurationCount: 2,
          maxLiveSyncPlaybackRate: 1.5,
          // A grid tile must not pull a rendition larger than the box it is
          // drawn in: hls.js picks the smallest rendition that still fills it,
          // and the "sharp" switch turns that cap off. One camera plays at full
          // resolution by default, so the cap never applies in 1-up.
          capLevelToPlayerSize: compact && !sharp,
          // Use a realistic initial estimate: 8 Mbps caused 4-up mobile grids
          // to stall fetching the heaviest rendition on the very first frame.
          startLevel: -1,
          abrEwmaDefaultEstimate: compact && !sharp ? 1_500_000 : 4_000_000,
          backBufferLength: compact ? 8 : 30,
          maxBufferLength: compact ? 4 : 8,
          manifestLoadingTimeOut: 30_000,
          manifestLoadingMaxRetry: 3,
          manifestLoadingRetryDelay: 500,
          levelLoadingTimeOut: 20_000,
          fragLoadingTimeOut: 20_000,
        });

        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          if (disposed) return;
          callbacks.current.onLevels?.(hls?.levels.length ?? 0);
          // In 1-up the picture is the thing being inspected, so *start* at the
          // sharpest rendition instead of crawling up from the worst one. This is
          // `startLevel`, not `currentLevel`: setting currentLevel pins that
          // rendition and disables ABR, so a weak link stalled instead of
          // dropping to a level it could keep up with. Grid tiles keep adapting
          // to the tile size.
          if (!compact && hls && hls.levels.length > 1) {
            hls.startLevel = hls.levels.length - 1;
          }
          emit('connecting');
          const playback = media.play();
          if (playback) void playback.catch(() => {});
        });

        hls.on(HlsCtor.Events.ERROR, (_event, data) => {
          if (!data.fatal || disposed) return;
          if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
            fail();
            return;
          }
          if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
            if (mediaRecoveryAttempts < MAX_MEDIA_RECOVERIES) {
              mediaRecoveryAttempts += 1;
              hls?.recoverMediaError();
              return;
            }
            fail();
            return;
          }
          stopFrameTimer();
          emit('error');
          callbacks.current.onStatusChange?.('offline');
        });

        hls.loadSource(src);
        hls.attachMedia(media);
      } catch {
        fail();
      }
    }

    const onLoadedMetadata = () => {
      if (!disposed) emit('connecting');
    };
    const onPlaying = () => {
      if (disposed) return;
      stopFrameTimer();
      emit('playing');
      callbacks.current.onStatusChange?.('online');
    };
    const onVideoError = () => fail();

    media.addEventListener('loadedmetadata', onLoadedMetadata);
    media.addEventListener('playing', onPlaying);
    media.addEventListener('error', onVideoError);

    void start();

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      stopFrameTimer();
      media.removeEventListener('loadedmetadata', onLoadedMetadata);
      media.removeEventListener('playing', onPlaying);
      media.removeEventListener('error', onVideoError);
      destroyPlayer();
    };
  }, [src, enabled, refreshKey, retryKey, compact, sharp, emit]);

  const waking = state === 'idle' || state === 'waking';
  const connecting = state === 'connecting';

  return (
    <div className="relative h-full w-full bg-black">
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        muted
        playsInline
        autoPlay
        preload="none"
        poster={poster}
        aria-label={label}
      />

      {(waking || connecting) && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 px-6 text-center backdrop-blur-sm"
        >
          <Loader2
            size={compact ? 22 : 30}
            className="animate-spin text-white/80"
            aria-hidden="true"
          />
          <div className={compact ? 'hidden' : undefined}>
            <p className="text-[14px] font-semibold text-white">
              {waking
                ? tr('กำลังปลุกเซิร์ฟเวอร์กล้อง...', 'Waking the camera server…')
                : tr('กำลังเชื่อมต่อสัญญาณภาพ...', 'Connecting to the video feed…')}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-white/60">
              {waking
                ? tr(
                    'Render กำลังตื่นจากโหมดประหยัดพลังงาน อาจใช้เวลาถึง 1 นาที',
                    'Render is waking from sleep; this can take up to a minute.',
                  )
                : tr('กำลังรอ MediaMTX ส่งภาพแรก', 'Waiting for MediaMTX to send the first frame.')}
            </p>
          </div>
          {!compact && (
            <div className="mt-1 flex items-center gap-1.5 opacity-40" aria-hidden="true">
              {[16, 24, 12].map((width, index) => (
                <span
                  key={width}
                  className="skeleton-shimmer h-1.5 rounded-full"
                  style={{ width, animationDelay: `${index * 120}ms` }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-6 text-center backdrop-blur-sm"
        >
          <WifiOff size={compact ? 20 : 30} className="text-white/70" aria-hidden="true" />
          {/* A grid tile has no room for a paragraph: icon and the two buttons
              are the whole message there. */}
          {!compact && (
            <>
              <p className="text-[14px] font-semibold text-white">
                {tr('ไม่สามารถเชื่อมต่อกล้องได้', 'Could not connect to the camera')}
              </p>
              <p className="max-w-[360px] text-[12px] leading-relaxed text-white/60">
                {tr(
                  'ตรวจสอบ URL สตรีม การตั้งค่า CORS ของ MediaMTX หรือสถานะเซิร์ฟเวอร์บน Render — ถ้าลิงก์เปิดได้แต่ยังไม่มีภาพ กล้องอาจไม่ได้ส่งสัญญาณเข้า MediaMTX',
                  'Check the stream URL, MediaMTX CORS settings, or the Render service status. If the link opens but there is still no picture, the camera is probably not publishing to MediaMTX.',
                )}
              </p>
            </>
          )}
          {!compact && (
            <p className="max-w-[420px] truncate text-[11px] text-white/40" title={src}>
              {src}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryKey((key) => key + 1)}
              className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white active:scale-[0.95] ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[12px]'}`}
            >
              <RefreshCw size={compact ? 11 : 13} aria-hidden="true" />
              {tr('ลองใหม่', 'Try again')}
            </button>
            {/* Opening the manifest directly is the fastest way to tell "the
                browser/os blocked it" (CSP, CORS, m3u8) from "the camera host is
                down": the browser shows its own answer. */}
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className={`rounded-full bg-white/15 font-semibold text-white transition-colors hover:bg-white/25 ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[12px]'}`}
            >
              {tr('เปิดลิงก์สตรีม', 'Open the stream URL')}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
