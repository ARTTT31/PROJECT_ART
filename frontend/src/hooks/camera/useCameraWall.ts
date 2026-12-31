'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';
import {
  CAMERA_ORDER_KEY,
  fillWall,
  readViewPrefs,
  VIEW_PREFS_KEY,
  type CameraViewCount,
} from '@/lib/camera/helpers';
import { isSingleRenditionWall } from '@/utils/cameraQuality';
import { showToast } from '@/utils/sweetalert';
import type { CameraPickerItem } from '@/components/Camera/CameraPicker';
import type { HlsPlayerState } from '@/components/Camera/HlsPlayer';
import type { CameraStreamConfig } from '@/types';

interface UseCameraWallOptions {
  streams: CameraStreamConfig[];
  loadedSnapshot: CameraStreamConfig[] | null;
  activeCameraId: string;
  setActiveCameraId: Dispatch<SetStateAction<string>>;
  activeCamera: CameraStreamConfig | undefined;
  wakeManagedPath: (cameraId: string) => void;
  retryCamera: (cameraId: string) => void;
  persistStreams: (nextStreams: CameraStreamConfig[]) => Promise<void>;
  hlsStates: Record<string, HlsPlayerState>;
  levelCounts: Record<string, number>;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  isDialogOpen: boolean;
}

export interface UseCameraWallReturn {
  viewCount: CameraViewCount;
  wallIds: string[];
  pausedIds: string[];
  sharp: boolean;
  setSharp: Dispatch<SetStateAction<boolean>>;
  isFullscreen: boolean;
  /** Non-null when the user zoomed one tile from a multi-camera grid. */
  maximizedCameraId: string | null;
  videoContainerRef: RefObject<HTMLDivElement | null>;
  wallCameras: CameraStreamConfig[];
  slots: (CameraStreamConfig | null)[];
  pickerItems: CameraPickerItem[];
  singleRendition: boolean;
  isPlaying: (cameraId: string) => boolean;
  applyViewCount: (next: CameraViewCount) => void;
  selectCamera: (camId: string) => void;
  stepCamera: (delta: -1 | 1) => void;
  pickCamera: (cameraId: string) => void;
  focusCamera: (cameraId: string) => void;
  toggleStream: (cameraId: string) => void;
  removeFromWall: (cameraId: string) => void;
  refreshCamera: (cameraId: string) => void;
  reorderCameras: (ids: string[]) => void;
  toggleFullscreen: () => void;
  toggleMaximizeCamera: (cameraId: string) => void;
  addCameraToWall: (cameraId: string) => void;
  removeDeletedCamera: (cameraId: string, remaining: CameraStreamConfig[]) => void;
}

/**
 * Owns the camera wall: which cameras are shown, pause state, quality mode,
 * keyboard/arrow navigation, fullscreen and the persisted layout preferences.
 */
export function useCameraWall({
  streams,
  loadedSnapshot,
  activeCameraId,
  setActiveCameraId,
  activeCamera,
  wakeManagedPath,
  retryCamera,
  persistStreams,
  hlsStates,
  levelCounts,
  setRefreshing,
  isDialogOpen,
}: UseCameraWallOptions): UseCameraWallReturn {
  const { tr } = useI18n();
  // 1 / 2 / 4 / 6 / 9 / 12 pictures at once. The wall is explicit (`wallIds`)
  // so a multi-camera grid shows the cameras the user picked, not whatever
  // happens to be first.
  const [viewCount, setViewCount] = useState<CameraViewCount>(() => readViewPrefs().count);
  const [wallIds, setWallIds] = useState<string[]>([]);
  // Manual pauses; a stream plays unless its camera is listed here.
  const [pausedIds, setPausedIds] = useState<string[]>([]);
  const [sharp, setSharp] = useState(() => readViewPrefs().sharp);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [maximizedCameraId, setMaximizedCameraId] = useState<string | null>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);

  // The wall fills itself on load and starts playing, so a picture is on screen
  // before the visitor touches anything.
  useEffect(() => {
    if (!loadedSnapshot || loadedSnapshot.length === 0) return;
    setWallIds((prev) => fillWall(prev, loadedSnapshot, readViewPrefs().count));
  }, [loadedSnapshot]);

  /** Pause/resume one camera without leaving the wall. */
  const toggleStream = useCallback(
    (cameraId: string) => {
      if (pausedIds.includes(cameraId)) wakeManagedPath(cameraId);
      setPausedIds((prev) =>
        prev.includes(cameraId) ? prev.filter((id) => id !== cameraId) : [...prev, cameraId],
      );
    },
    [pausedIds, wakeManagedPath],
  );

  /** Free a grid slot without putting another camera in it. */
  const removeFromWall = useCallback(
    (cameraId: string) => {
      setWallIds((prev) => prev.filter((id) => id !== cameraId));
      setActiveCameraId((current) => {
        if (current !== cameraId) return current;
        // An emptied string made `activeCamera` fall back to `streams[0]`, so the
        // highlight jumped to an unrelated camera; prefer one still on the wall.
        const stillOnWall = wallIds.find((id) => id !== cameraId);
        return stillOnWall ?? streams[0]?.id ?? '';
      });
    },
    [wallIds, streams, setActiveCameraId],
  );

  const selectCamera = useCallback(
    (camId: string) => {
      setActiveCameraId(camId);
      setPausedIds((prev) => prev.filter((id) => id !== camId));
      setWallIds((prev) => {
        if (viewCount === 1) return [camId];
        if (prev.includes(camId)) return prev;
        const kept = prev.length >= viewCount ? prev.slice(0, viewCount - 1) : prev;
        return [...kept, camId];
      });
    },
    [viewCount, setActiveCameraId],
  );

  const stepCamera = useCallback(
    (delta: -1 | 1) => {
      if (streams.length < 2) return;
      const currentIndex = streams.findIndex((c) => c.id === activeCameraId);
      const baseIndex = currentIndex === -1 ? 0 : currentIndex;
      const nextIndex = (baseIndex + delta + streams.length) % streams.length;
      selectCamera(streams[nextIndex].id);
    },
    [streams, activeCameraId, selectCamera],
  );

  useEffect(() => {
    if (viewCount !== 1 || streams.length < 2 || isDialogOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepCamera(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepCamera(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewCount, streams.length, isDialogOpen, stepCamera]);

  /**
   * What a tap on a camera card means: swap the picture in 1-up, and in 2-up or
   * 4-up put that camera on the wall or take it off — never silently replace a
   * neighbour.
   */
  const pickCamera = useCallback(
    (cameraId: string) => {
      if (viewCount === 1) {
        selectCamera(cameraId);
        return;
      }
      if (wallIds.includes(cameraId)) {
        removeFromWall(cameraId);
        return;
      }
      if (wallIds.length >= viewCount) {
        showToast(
          tr('ช่องเต็มแล้ว — กด ✕ ที่ช่องก่อนเพื่อเอากล้องออก', 'The wall is full — remove a tile first'),
          'info',
        );
        return;
      }
      setWallIds((prev) => (prev.includes(cameraId) ? prev : [...prev, cameraId]));
      setActiveCameraId(cameraId);
    },
    [viewCount, wallIds, removeFromWall, selectCamera, setActiveCameraId, tr],
  );

  const applyViewCount = useCallback(
    (next: CameraViewCount) => {
      setMaximizedCameraId(null);
      setViewCount(next);
      setWallIds((prev) => fillWall(prev, streams, next));
    },
    [streams],
  );

  /** Clicking a picture: swap it in 1-up, or mark it active on the wall. */
  const focusCamera = useCallback(
    (cameraId: string) => {
      if (viewCount === 1) selectCamera(cameraId);
      else setActiveCameraId(cameraId);
    },
    [viewCount, selectCamera, setActiveCameraId],
  );

  /** Add an accepted shared camera to the wall without wiping the other tiles. */
  const addCameraToWall = useCallback((cameraId: string) => {
    setWallIds((prev) => {
      const next = prev.includes(cameraId) ? prev : [...prev, cameraId];
      return next.slice(0, readViewPrefs().count);
    });
  }, []);

  /** Clear wall slots and pause state that pointed at a deleted camera. */
  const removeDeletedCamera = useCallback(
    (cameraId: string, remaining: CameraStreamConfig[]) => {
      setWallIds((prev) => fillWall(prev.filter((id) => id !== cameraId), remaining, viewCount));
      setPausedIds((prev) => prev.filter((id) => id !== cameraId));
    },
    [viewCount],
  );

  // The wall shape is a preference, not session state: reloading must not throw
  // a four-tile layout back to one.
  useEffect(() => {
    try {
      localStorage.setItem(
        scopedStorageKey(VIEW_PREFS_KEY),
        JSON.stringify({ count: viewCount, sharp }),
      );
    } catch {
      // Storage full or blocked: the page still works, it just forgets.
    }
  }, [viewCount, sharp]);

  /** A drop in the picker becomes the saved camera order; the wall follows it. */
  const reorderCameras = useCallback(
    (ids: string[]) => {
      const byId = new Map(streams.map((cam) => [cam.id, cam]));
      const ordered = ids.flatMap((id) => {
        const cam = byId.get(id);
        return cam ? [cam] : [];
      });
      // Cameras the picker did not list (it lists them all today) keep their place.
      const rest = streams.filter((cam) => !ids.includes(cam.id));
      // Remember the order for the next fetch, which sorts managed cameras by id.
      try {
        localStorage.setItem(
          scopedStorageKey(CAMERA_ORDER_KEY),
          JSON.stringify([...ids, ...rest.map((cam) => cam.id)]),
        );
      } catch {
        // Storage blocked: the drop still applies to the current view.
      }
      void persistStreams([...ordered, ...rest]);
    },
    [streams, persistStreams],
  );

  const refreshCamera = useCallback(
    (cameraId: string) => {
      setRefreshing(true);
      retryCamera(cameraId);
      setPausedIds((prev) => prev.filter((id) => id !== cameraId));
      window.setTimeout(() => setRefreshing(false), 800);
    },
    [retryCamera, setRefreshing],
  );

  // ── Full-page / Fullscreen toggle ──
  // Always enters CSS fixed full-page mode so it works reliably on iOS Safari
  // and PWAs where `div.requestFullscreen()` is unsupported. On browsers that
  // do support the Fullscreen API, request it too so browser chrome hides.
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const el = videoContainerRef.current;
        if (el && !document.fullscreenElement && typeof el.requestFullscreen === 'function') {
          void el.requestFullscreen().catch(() => {
            // Native fullscreen rejected or unsupported; CSS full-page mode still covers viewport.
          });
        }
      } else {
        setMaximizedCameraId(null);
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          void document.exitFullscreen().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  /** Expand one tile from a multi-view grid to fill the wall, or restore the grid. */
  const toggleMaximizeCamera = useCallback(
    (cameraId: string) => {
      setActiveCameraId(cameraId);
      setMaximizedCameraId((prev) => (prev === cameraId ? null : cameraId));
    },
    [setActiveCameraId],
  );

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
        setMaximizedCameraId(null);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const root = document.documentElement;
    root.setAttribute('data-camera-fullscreen', 'true');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (maximizedCameraId) {
          setMaximizedCameraId(null);
        } else {
          setIsFullscreen(false);
          if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
            void document.exitFullscreen().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      root.removeAttribute('data-camera-fullscreen');
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, maximizedCameraId]);

  // ── Render helpers ──
  const isPlaying = (cameraId: string) => !pausedIds.includes(cameraId);
  const wallCameras = useMemo(
    () => streams.filter((cam) => wallIds.includes(cam.id)).slice(0, viewCount),
    [streams, wallIds, viewCount],
  );
  const slots: (CameraStreamConfig | null)[] = Array.from(
    { length: viewCount },
    (_, index) => wallCameras[index] ?? null,
  );
  const pickerItems: CameraPickerItem[] = useMemo(
    () =>
      streams.map((cam) => {
        const onWall = wallIds.includes(cam.id);
        const paused = pausedIds.includes(cam.id);
        const hlsState = cam.streamType === 'hls' ? hlsStates[cam.id] : undefined;
        // Only a camera on the wall has a player, so only it can report a state.
        // Everything else reads "not shown": falling back to the stored
        // `status: 'online'` painted every off-wall camera green.
        const loading =
          onWall && (hlsState === 'idle' || hlsState === 'waking' || hlsState === 'connecting');
        const live =
          onWall && !paused
            ? cam.streamType === 'hls'
              ? hlsState === 'playing'
              : cam.status === 'online'
            : false;
        return {
          id: cam.id,
          name: cam.name,
          location: cam.location,
          onWall,
          selected: activeCamera?.id === cam.id,
          statusText: !onWall
            ? tr('ไม่แสดงอยู่', 'Not shown')
            : paused
              ? tr('หยุดชั่วคราว', 'Paused')
              : loading
                ? tr('กำลังโหลด', 'Loading')
                : live
                  ? tr('ออนไลน์', 'Online')
                  : tr('ออฟไลน์', 'Offline'),
          canShare: Boolean(cam.managedId) && !cam.sharedBy,
          sharedBy: cam.sharedBy,
          dotClass: !onWall || paused
            ? 'bg-[var(--ink-faint)]'
            : loading
              ? 'bg-[var(--warning)]'
              : live
                ? 'bg-[var(--success)]'
                : 'bg-[var(--danger)]',
        };
      }),
    [streams, wallIds, pausedIds, hlsStates, activeCamera?.id, tr],
  );
  // A MediaMTX camera usually publishes a single rendition, so there is no
  // higher level to switch to — the toggle would be a button that does nothing.
  const singleRendition = isSingleRenditionWall(
    wallCameras.filter((cam) => cam.streamType === 'hls').map((cam) => levelCounts[cam.id]),
  );
  // Key for the effect below: only re-wake paths when the playing set changes.
  const playingKey = wallCameras
    .filter((cam) => isPlaying(cam.id))
    .map((cam) => cam.id)
    .join(',');

  // Anything on the wall must be published by MediaMTX before hls.js can pull
  // it, so waking happens with the view change instead of behind a Play button.
  useEffect(() => {
    for (const cameraId of playingKey.split(',').filter(Boolean)) {
      wakeManagedPath(cameraId);
    }
  }, [playingKey, wakeManagedPath]);

  return {
    viewCount,
    wallIds,
    pausedIds,
    sharp,
    setSharp,
    isFullscreen,
    maximizedCameraId,
    videoContainerRef,
    wallCameras,
    slots,
    pickerItems,
    singleRendition,
    isPlaying,
    applyViewCount,
    selectCamera,
    stepCamera,
    pickCamera,
    focusCamera,
    toggleStream,
    removeFromWall,
    refreshCamera,
    reorderCameras,
    toggleFullscreen,
    toggleMaximizeCamera,
    addCameraToWall,
    removeDeletedCamera,
  };
}
