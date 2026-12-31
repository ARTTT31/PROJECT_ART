'use client';

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { scopedStorageKey } from '@/lib/offline/localStore';
import {
  applyCameraOrder,
  createDefaultStreams,
  mapManagedCamera,
  readCameraOrder,
  readViewPrefs,
  type BackendUserCamera,
} from '@/lib/camera/helpers';
import { sanitizeCameraStreams } from '@/utils/cameraUrl';
import { showToast } from '@/utils/sweetalert';
import { preloadHlsJs, type HlsPlayerState } from '@/components/Camera/HlsPlayer';
import type { CameraStreamConfig } from '@/types';

function preconnectStreamOrigins(list: CameraStreamConfig[]): void {
  if (typeof document === 'undefined') return;
  const seen = new Set<string>();
  for (const cam of list) {
    if (!cam.url || cam.streamType !== 'hls') continue;
    try {
      const origin = new URL(cam.url).origin;
      if (seen.has(origin)) continue;
      seen.add(origin);
      if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = origin;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    } catch {
      // Invalid URL: skip preconnect hint.
    }
  }
}

function parseStoredStreams(raw: string): CameraStreamConfig[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      // T16: migrate the removed iframe type and never resurrect stored credentials.
      return sanitizeCameraStreams(parsed) as CameraStreamConfig[];
    }
  } catch {
    // Corrupt storage falls back to the default seed cameras.
  }
  return [];
}

function readLocalStreams(): CameraStreamConfig[] {
  // Account-scoped: the old bare key survived logout, so the next person on
  // this browser inherited the previous account's cameras. Read the legacy
  // key once, move it under the account, then delete it.
  const legacyKey = 'artWorkspaceCameraConfig';
  const saved = localStorage.getItem(scopedStorageKey('camera-config'));
  const legacy = saved ? null : localStorage.getItem(legacyKey);
  if (!saved && legacy) {
    try {
      localStorage.setItem(scopedStorageKey('camera-config'), legacy);
      localStorage.removeItem(legacyKey);
    } catch {
      // Storage blocked: read the legacy key without migrating it.
    }
  }
  const stored = saved ?? legacy;
  return stored ? parseStoredStreams(stored) : [];
}

export interface UseCameraStreamsReturn {
  isClient: boolean;
  streams: CameraStreamConfig[];
  setStreams: Dispatch<SetStateAction<CameraStreamConfig[]>>;
  /** The last list loaded from the server, used to seed the wall once. */
  loadedSnapshot: CameraStreamConfig[] | null;
  activeCameraId: string;
  setActiveCameraId: Dispatch<SetStateAction<string>>;
  activeCamera: CameraStreamConfig | undefined;
  loadingCameras: boolean;
  mediamtxConfigured: boolean;
  hlsStates: Record<string, HlsPlayerState>;
  streamRefreshKeys: Record<string, number>;
  levelCounts: Record<string, number>;
  refreshing: boolean;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  persistStreams: (nextStreams: CameraStreamConfig[]) => Promise<void>;
  markOffline: (cameraId: string) => void;
  handleHlsState: (cameraId: string, next: HlsPlayerState) => void;
  handleLevels: (cameraId: string, count: number) => void;
  handleRefresh: () => void;
  retryCamera: (cameraId: string) => void;
  resetCameraPlayback: (cameraId: string) => void;
  forgetCameraState: (cameraId: string) => void;
  wakeManagedPath: (cameraId: string) => void;
}

/**
 * Owns the camera list: loads saved cameras from the account and local storage,
 * merges managed cameras from the backend, and persists local edits.
 */
export function useCameraStreams(): UseCameraStreamsReturn {
  const { user, updateUser } = useAuth();
  const { tr } = useI18n();
  const [streams, setStreams] = useState<CameraStreamConfig[]>(() => createDefaultStreams());
  const [activeCameraId, setActiveCameraId] = useState<string>('1');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingCameras, setLoadingCameras] = useState(true);
  // False when the backend has no MediaMTX origin: saved cameras then carry no
  // stream URL at all, which used to look like the simulated demo tile.
  const [mediamtxConfigured, setMediamtxConfigured] = useState(true);
  const [isClient, setIsClient] = useState(false);
  // HLS has no server-side status endpoint; the player reports what it sees.
  const [streamRefreshKeys, setStreamRefreshKeys] = useState<Record<string, number>>({});
  const [hlsStates, setHlsStates] = useState<Record<string, HlsPlayerState>>({});
  // Renditions per camera, reported by the player once its manifest is parsed.
  const [levelCounts, setLevelCounts] = useState<Record<string, number>>({});
  const [loadedSnapshot, setLoadedSnapshot] = useState<CameraStreamConfig[] | null>(null);
  const activatedPaths = useRef<Set<string>>(new Set());
  // Set when this page writes `camera_config` itself. That write changes `user`,
  // which re-runs the load effect: without this the page refetched every camera
  // and refilled the wall, so an edit or a reorder looked undone.
  const skipReloadRef = useRef(false);

  // ── Load streams from user.camera_config or localStorage ──
  useEffect(() => {
    if (skipReloadRef.current) {
      skipReloadRef.current = false;
      return;
    }
    setIsClient(true);
    // Warm the hls.js chunk in parallel with GET /api/v1/cameras on browsers
    // that do not play HLS natively.
    if (
      typeof document !== 'undefined' &&
      document.createElement('video').canPlayType('application/vnd.apple.mpegurl') === ''
    ) {
      void preloadHlsJs();
    }
    let loaded: CameraStreamConfig[] = createDefaultStreams();

    if (user?.camera_config) {
      const fromAccount = parseStoredStreams(user.camera_config);
      if (fromAccount.length > 0) loaded = fromAccount;
    } else {
      const fromStorage = readLocalStreams();
      if (fromStorage.length > 0) loaded = fromStorage;
    }

    let cancelled = false;

    const loadAll = async () => {
      let managed: CameraStreamConfig[] = [];
      try {
        const res = await fetchWithAuth('/api/v1/cameras');
        if (res.ok) {
          const body = await res.json();
          const list = body?.data?.cameras;
          if (Array.isArray(list)) {
            managed = list.map(mapManagedCamera);
          }
          setMediamtxConfigured(body?.data?.mediamtx_configured !== false);
        }
      } catch (err) {
        console.error('Failed to fetch managed cameras:', err);
      } finally {
        if (!cancelled) setLoadingCameras(false);
      }
      if (cancelled) return;

      const combined = applyCameraOrder([...managed, ...loaded], readCameraOrder());
      preconnectStreamOrigins(combined);
      // Wake all managed cameras that will occupy the initial wall in parallel
      // instead of waking only #1 and waiting for React to mount the rest.
      const initialCount = readViewPrefs().count;
      const initialWall = combined.slice(0, initialCount);
      for (const cam of initialWall) {
        if (!cam.managedId || activatedPaths.current.has(cam.id)) continue;
        activatedPaths.current.add(cam.id);
        void fetchWithAuth(`/api/v1/cameras/${cam.managedId}/activate`, {
          method: 'POST',
        })
          .then((res) => {
            if (!res.ok) activatedPaths.current.delete(cam.id);
          })
          .catch(() => {
            activatedPaths.current.delete(cam.id);
          });
      }
      setStreams(combined);
      if (combined.length > 0) {
        setActiveCameraId((prev) => (combined.some((c) => c.id === prev) ? prev : combined[0].id));
        // The wall fills itself and starts playing, so a picture is on screen
        // before the visitor touches anything.
        setLoadedSnapshot(combined);
      }
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [user?.camera_config]);

  // ── Persist local/legacy streams helper (managed RTSP cameras stay in /api/v1/cameras) ──
  const persistStreams = useCallback(
    async (nextStreams: CameraStreamConfig[]) => {
      setStreams(nextStreams);
      const localOnly = nextStreams.filter((s) => !s.managedId);
      // T16: credentials typed into a camera URL are stripped before they are
      // ever written to localStorage or the users table.
      const payload = JSON.stringify(sanitizeCameraStreams(localOnly));

      try {
        localStorage.setItem(scopedStorageKey('camera-config'), payload);
      } catch {
        // Storage blocked: the server copy is still saved below.
      }

      try {
        await fetchWithAuth('/api/v1/profile/camera-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ camera_config: payload }),
        });
        skipReloadRef.current = true;
        updateUser({ camera_config: payload });
      } catch (err) {
        console.error('Failed to sync camera config to backend:', err);
      }
    },
    [updateUser],
  );

  const activeCamera = streams.find((s) => s.id === activeCameraId) || streams[0];

  const handleHlsState = useCallback((cameraId: string, next: HlsPlayerState) => {
    setHlsStates((prev) => (prev[cameraId] === next ? prev : { ...prev, [cameraId]: next }));
    // Coming back online has to clear the offline flag the list reads, or a
    // recovered camera stayed red until the page was reloaded.
    if (next === 'playing') {
      setStreams((prev) =>
        prev.map((cam) =>
          cam.id === cameraId && cam.status !== 'online' ? { ...cam, status: 'online' } : cam,
        ),
      );
    }
  }, []);

  const handleLevels = useCallback((cameraId: string, count: number) => {
    setLevelCounts((prev) => (prev[cameraId] === count ? prev : { ...prev, [cameraId]: count }));
  }, []);

  // ── Refresh Camera Status ──
  const handleRefresh = useCallback(() => {
    if (!activeCamera) return;
    setRefreshing(true);
    setStreamRefreshKeys((prev) => {
      const next = { ...prev };
      for (const camera of streams) next[camera.id] = (next[camera.id] ?? 0) + 1;
      return next;
    });
    // HLS status comes from the player, not a synthetic online flag.
    setStreams((prev) =>
      prev.map((camera) =>
        camera.streamType === 'hls'
          ? camera
          : { ...camera, status: 'online', fps: camera.fps || 30 },
      ),
    );

    setTimeout(() => {
      setRefreshing(false);
      showToast(tr('กำลังเชื่อมต่อกล้องใหม่...', 'Reconnecting the cameras…'), 'success');
    }, 800);
  }, [activeCamera, streams, tr]);

  const retryCamera = useCallback((cameraId: string) => {
    setStreamRefreshKeys((prev) => ({ ...prev, [cameraId]: (prev[cameraId] ?? 0) + 1 }));
    // A retry is a fresh attempt: the previous "offline" verdict must not stick.
    setStreams((prev) =>
      prev.map((cam) =>
        cam.id === cameraId && cam.status !== 'online' ? { ...cam, status: 'online' } : cam,
      ),
    );
    setHlsStates((prev) => {
      const next = { ...prev };
      delete next[cameraId];
      return next;
    });
  }, []);

  /** After a managed camera is edited: re-wake the path and reload the player. */
  const resetCameraPlayback = useCallback(
    (cameraId: string) => {
      activatedPaths.current.delete(cameraId);
      retryCamera(cameraId);
    },
    [retryCamera],
  );

  /** Drop per-camera playback state once the camera is deleted. */
  const forgetCameraState = useCallback((cameraId: string) => {
    setStreamRefreshKeys((prev) => {
      const next = { ...prev };
      delete next[cameraId];
      return next;
    });
    setHlsStates((prev) => {
      const next = { ...prev };
      delete next[cameraId];
      return next;
    });
    setLevelCounts((prev) => {
      const next = { ...prev };
      delete next[cameraId];
      return next;
    });
    activatedPaths.current.delete(cameraId);
  }, []);

  /** Wake the MediaMTX path behind a managed camera, once per session. */
  const wakeManagedPath = useCallback(
    (cameraId: string) => {
      const target = streams.find((s) => s.id === cameraId);
      if (!target?.managedId || activatedPaths.current.has(cameraId)) return;
      activatedPaths.current.add(cameraId);
      // Remembered only on success: a failed wake used to be marked done too,
      // which left the tile loading forever with no second attempt that session.
      void fetchWithAuth(`/api/v1/cameras/${target.managedId}/activate`, {
        method: 'POST',
      })
        .then((res) => {
          if (!res.ok) activatedPaths.current.delete(cameraId);
        })
        .catch((err) => {
          activatedPaths.current.delete(cameraId);
          console.error('Failed to activate MediaMTX path:', err);
        });
    },
    [streams],
  );

  const markOffline = useCallback((cameraId: string) => {
    setStreams((prev) =>
      prev.map((cam) => (cam.id === cameraId ? { ...cam, status: 'offline' } : cam)),
    );
  }, []);

  // Auto-reconnect errored/offline cameras when the tab wakes or network returns.
  useEffect(() => {
    const reconnectFailed = () => {
      if (document.visibilityState !== 'visible') return;
      const failedIds = Object.entries(hlsStates)
        .filter(([, state]) => state === 'error')
        .map(([id]) => id);
      if (failedIds.length === 0) return;
      setStreamRefreshKeys((prev) => {
        const next = { ...prev };
        for (const id of failedIds) next[id] = (next[id] ?? 0) + 1;
        return next;
      });
      setHlsStates((prev) => {
        const next = { ...prev };
        for (const id of failedIds) delete next[id];
        return next;
      });
    };

    window.addEventListener('online', reconnectFailed);
    document.addEventListener('visibilitychange', reconnectFailed);
    return () => {
      window.removeEventListener('online', reconnectFailed);
      document.removeEventListener('visibilitychange', reconnectFailed);
    };
  }, [hlsStates]);

  return {
    isClient,
    streams,
    setStreams,
    loadedSnapshot,
    activeCameraId,
    setActiveCameraId,
    activeCamera,
    loadingCameras,
    mediamtxConfigured,
    hlsStates,
    streamRefreshKeys,
    levelCounts,
    refreshing,
    setRefreshing,
    persistStreams,
    markOffline,
    handleHlsState,
    handleLevels,
    handleRefresh,
    retryCamera,
    resetCameraPlayback,
    forgetCameraState,
    wakeManagedPath,
  };
}
