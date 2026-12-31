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
  /** Fill the whole tile edge-to-edge without black letterbox bars. */
  fill?: boolean;
  onStateChange?: (state: HlsPlayerState) => void;
  onStatusChange?: (status: 'online' | 'offline') => void;
  /** How many renditions the manifest offers (1 = nothing left to trade for). */
  onLevels?: (count: number) => void;
}

const RETRY_DELAYS_MS = [500, 1_500, 3_000, 6_000, 10_000] as const;

/** When a tile hits offline while the tab is visible, retry automatically. */
const AUTO_RECONNECT_MS = 15_000;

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
const FIRST_FRAME_TIMEOUT_MS = 30_000;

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
  fill = false,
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
    let hasPlayed = false;
    let softRecoveries = 0;
    const MAX_SOFT_RECOVERIES = 2;
    let mediaRecoveryAttempts = 0;
    const MAX_MEDIA_RECOVERIES = 2;
    let failing = false;
    let retryTimer: number | undefined;
    let autoReconnectTimer: number | undefined;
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

    const scheduleAutoReconnect = () => {
      window.clearTimeout(autoReconnectTimer);
      autoReconnectTimer = window.setTimeout(() => {
        if (disposed || document.visibilityState !== 'visible') return;
        attempt = 0;
        softRecoveries = 0;
        mediaRecoveryAttempts = 0;
        failing = false;
        void start();
      }, AUTO_RECONNECT_MS);
    };

    const startFrameTimer = () => {
      stopFrameTimer();
      frameTimer = window.setTimeout(() => {
        if (disposed) return;
        // No frame in the whole budget: stop pretending it is still connecting.
        destroyPlayer();
        emit('error');
        callbacks.current.onStatusChange?.('offline');
        scheduleAutoReconnect();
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
        emit(hasPlayed ? 'connecting' : 'waking');
        retryTimer = window.setTimeout(() => {
          failing = false;
          void start();
        }, delay);
        return;
      }
      emit('error');
      callbacks.current.onStatusChange?.('offline');
      scheduleAutoReconnect();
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
          // Standard HLS is noticeably steadier than LL-HLS when many tiles
          // share a jittery WAN link; 1-up keeps low latency for live review.
          lowLatencyMode: !compact,
          enableWorker: true,
          // Start playback sooner by prefetching the first fragment and skipping
          // an extra bandwidth probe request before choosing a level.
          startFragPrefetch: true,
          testBandwidth: false,
          liveSyncDurationCount: compact ? 3 : 2,
          maxLiveSyncPlaybackRate: compact ? 1.25 : 1.35,
          // A grid tile must not pull a rendition larger than the box it is
          // drawn in: hls.js picks the smallest rendition that still fills it,
          // and the "sharp" switch turns that cap off. One camera plays at full
          // resolution by default, so the cap never applies in 1-up.
          capLevelToPlayerSize: compact && !sharp,
          // Use a realistic initial estimate: 8 Mbps caused 4-up mobile grids
          // to stall fetching the heaviest rendition on the very first frame.
          startLevel: -1,
          abrEwmaDefaultEstimate: compact && !sharp ? 1_200_000 : 3_500_000,
          backBufferLength: compact ? 4 : 20,
          maxBufferLength: compact ? 6 : 10,
          maxMaxBufferLength: compact ? 12 : 24,
          manifestLoadingTimeOut: 30_000,
          manifestLoadingMaxRetry: 4,
          manifestLoadingRetryDelay: 500,
          levelLoadingTimeOut: 20_000,
          levelLoadingMaxRetry: 4,
          fragLoadingTimeOut: 20_000,
          fragLoadingMaxRetry: 4,
        });

        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          if (disposed) return;
          callbacks.current.onLevels?.(hls?.levels.length ?? 0);
          // Manifest arrived — give segments a fresh window to deliver frame 1.
          startFrameTimer();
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
            // Try a non-destructive live reload first so a brief network blip
            // does not tear down the video element and flash a spinner.
            if (hls && softRecoveries < MAX_SOFT_RECOVERIES) {
              softRecoveries += 1;
              hls.startLoad();
              return;
            }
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
          scheduleAutoReconnect();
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
      hasPlayed = true;
      attempt = 0;
      softRecoveries = 0;
      mediaRecoveryAttempts = 0;
      failing = false;
      window.clearTimeout(autoReconnectTimer);
      stopFrameTimer();
      emit('playing');
      callbacks.current.onStatusChange?.('online');
    };
    const onVideoError = () => fail();
    const onVisibilityChange = () => {
      if (disposed || document.visibilityState !== 'visible') return;
      if (failing || autoReconnectTimer !== undefined) {
        window.clearTimeout(autoReconnectTimer);
        autoReconnectTimer = undefined;
        attempt = 0;
        softRecoveries = 0;
        mediaRecoveryAttempts = 0;
        failing = false;
        void start();
      }
    };

    media.addEventListener('loadedmetadata', onLoadedMetadata);
    media.addEventListener('playing', onPlaying);
    media.addEventListener('error', onVideoError);
    document.addEventListener('visibilitychange', onVisibilityChange);

    void start();

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      window.clearTimeout(autoReconnectTimer);
      stopFrameTimer();
      media.removeEventListener('loadedmetadata', onLoadedMetadata);
      media.removeEventListener('playing', onPlaying);
      media.removeEventListener('error', onVideoError);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      destroyPlayer();
    };
  }, [src, enabled, refreshKey, retryKey, compact, sharp, emit]);

  const waking = state === 'idle' || state === 'waking';
  const connecting = state === 'connecting';

  return (
    <div className="relative h-full w-full bg-black">
      <video
        ref={videoRef}
        className={`h-full w-full ${fill ? 'object-cover' : 'object-contain'}`}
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
            <p className="text-[13px] font-medium text-white/85">
              {waking
                ? tr('กำลังโหลด...', 'Loading…')
                : tr('กำลังเชื่อมต่อ...', 'Connecting…')}
            </p>
          </div>
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-6 text-center backdrop-blur-sm"
        >
          <WifiOff size={compact ? 20 : 28} className="text-white/60" aria-hidden="true" />
          <p className="text-[13px] font-medium text-white/85">
            {tr('ออฟไลน์', 'Offline')}
          </p>
          <div className="mt-1 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setRetryKey((key) => key + 1)}
              className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white active:scale-[0.95] ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[12px]'}`}
            >
              <RefreshCw size={compact ? 11 : 13} aria-hidden="true" />
              {tr('ลองใหม่', 'Try again')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
