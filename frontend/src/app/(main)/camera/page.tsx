'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import PageAccessGuard from '@/components/Auth/PageAccessGuard';
import {
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Pencil,
  Check,
  Sparkles,
  Wifi,
  AlertTriangle,
  Loader2,
  Share2,
  History,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import Select from '@/components/ui/Select';
import SegmentedControl from '@/components/ui/SegmentedControl';
import HlsPlayer, { type HlsPlayerState } from '@/components/Camera/HlsPlayer';
import CameraTile from '@/components/Camera/CameraTile';
import CameraPicker, { type CameraPickerItem } from '@/components/Camera/CameraPicker';
import CameraShareDialog, {
  type CameraShareRecipient,
} from '@/components/Camera/CameraShareDialog';
import CameraPlaybackDialog from '@/components/Camera/CameraPlaybackDialog';
import BandwidthCard from '@/components/Camera/BandwidthCard';
import { isSingleRenditionWall } from '@/utils/cameraQuality';
import { configuredCctvStreams } from '@/config/cctvStreams';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { CameraStreamConfig, CameraStreamType } from '@/types';
import { sanitizeCameraStreams, stripCameraCredentials } from '@/utils/cameraUrl';
import { scopedStorageKey } from '@/lib/offline/localStore';
import { showToast, showDeleteConfirm } from '@/utils/sweetalert';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';

/**
 * Seed cameras for a workspace that has not saved a layout yet.
 *
 * Built at call time rather than kept as a module constant so the seeded names
 * follow the interface language; once the user edits a camera the names become
 * their own data and are stored as typed.
 */
function createDefaultStreams(): CameraStreamConfig[] {
  // Return deployment-managed streams if configured; otherwise start empty
  // instead of seeding simulated demo cameras.
  return configuredCctvStreams();
}

type DialogStreamMode = CameraStreamType | 'rtsp';
type RtspPreset = 'tapo' | 'hikvision' | 'dahua' | 'reolink' | 'custom';

interface BackendUserCamera {
  id: number;
  stream_key: string;
  name: string;
  location: string;
  preset: string;
  masked_host: string;
  hls_url: string;
  codec?: string | null;
  resolution?: string | null;
  fps?: number | null;
  shared_by?: string | null;
  mediamtx_ready?: boolean;
}

interface CameraShareInvite {
  id: number;
  name: string;
  location: string;
  shared_by: string;
  created_at: string | null;
}

interface ProbeResult {
  reachable: boolean;
  authenticated: boolean;
  codec?: string | null;
  resolution?: string | null;
  warning?: string | null;
  error?: string | null;
}

const RTSP_PRESET_PATHS: Record<RtspPreset, string> = {
  tapo: '/stream2',
  hikvision: '/Streaming/Channels/102',
  dahua: '/cam/realmonitor?channel=1&subtype=1',
  reolink: '/h264Preview_01_sub',
  custom: '/stream2',
};

function parseMaskedHost(maskedHost?: string): { host: string; port: number; path: string } {
  const fallback = { host: '', port: 554, path: '/stream2' };
  const raw = (maskedHost || '').trim();
  if (!raw) return fallback;
  try {
    const parsed = new URL(`rtsp://${raw}`);
    return {
      host: parsed.hostname || '',
      port: parsed.port ? Number(parsed.port) || 554 : 554,
      path: `${parsed.pathname || '/stream2'}${parsed.search || ''}`,
    };
  } catch {
    return fallback;
  }
}

function mapManagedCamera(cam: BackendUserCamera): CameraStreamConfig {
  return {
    id: `rtsp:${cam.id}`,
    managedId: cam.id,
    preset: cam.preset,
    name: cam.name,
    location: cam.location || cam.masked_host,
    url: cam.hls_url,
    streamType: 'hls',
    status: 'online',
    fps: cam.fps ?? 25,
    resolution: cam.resolution ?? '1280x720',
    maskedHost: cam.masked_host,
    codec: cam.codec ?? null,
    sharedBy: cam.shared_by ?? undefined,
    mediamtxReady: cam.mediamtx_ready ?? undefined,
  };
}

/**
 * Keep `count` camera ids in `ids`, topping the list up from `list` in its
 * saved order. Used when the wall grows and when a camera is added.
 */
const VIEW_PREFS_KEY = 'camera-view';
/**
 * Saved order of every camera id. Managed cameras come back from
 * `/api/v1/cameras` sorted by id, so without this a reorder survived only until
 * the list was fetched again.
 */
const CAMERA_ORDER_KEY = 'camera-order';

function readCameraOrder(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(scopedStorageKey(CAMERA_ORDER_KEY));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Cameras missing from `order` keep their relative place at the end. */
function applyCameraOrder(list: CameraStreamConfig[], order: string[]): CameraStreamConfig[] {
  if (order.length === 0) return list;
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...list].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * Remembered wall shape: how many tiles, and whether quality is uncapped.
 * Kept per account through `scopedStorageKey` so two accounts on one browser do
 * not inherit each other's layout.
 */
function readViewPrefs(): { count: 1 | 2 | 4; sharp: boolean } {
  const fallback = { count: 1 as const, sharp: false };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(scopedStorageKey(VIEW_PREFS_KEY));
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as { count?: unknown; sharp?: unknown };
    return {
      count: saved.count === 2 || saved.count === 4 ? saved.count : 1,
      sharp: saved.sharp === true,
    };
  } catch {
    return fallback;
  }
}

function fillWall(ids: string[], list: CameraStreamConfig[], count: number): string[] {
  const kept = ids.filter((id) => list.some((cam) => cam.id === id));
  for (const cam of list) {
    if (kept.length >= count) break;
    if (!kept.includes(cam.id)) kept.push(cam.id);
  }
  return kept.slice(0, count);
}

export default function CameraPage() {
  const { user, updateUser } = useAuth();
  const { t, tr } = useI18n();
  const [streams, setStreams] = useState<CameraStreamConfig[]>(() => createDefaultStreams());
  const [activeCameraId, setActiveCameraId] = useState<string>('1');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingCameras, setLoadingCameras] = useState(true);
  // False when the backend has no MediaMTX origin: saved cameras then carry no
  // stream URL at all, which used to look like the simulated demo tile.
  const [mediamtxConfigured, setMediamtxConfigured] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isClient, setIsClient] = useState(false);
  // HLS has no server-side status endpoint; the player reports what it sees.
  const [streamRefreshKeys, setStreamRefreshKeys] = useState<Record<string, number>>({});
  const [hlsStates, setHlsStates] = useState<Record<string, HlsPlayerState>>({});
  // 1 / 2 / 4 pictures at once. The wall is explicit (`wallIds`) so a grid of
  // four shows the four the user picked, not whatever happens to be first.
  const [viewCount, setViewCount] = useState<1 | 2 | 4>(() => readViewPrefs().count);
  const [wallIds, setWallIds] = useState<string[]>([]);
  // Manual pauses; a stream plays unless its camera is listed here.
  const [pausedIds, setPausedIds] = useState<string[]>([]);
  const [sharp, setSharp] = useState(() => readViewPrefs().sharp);
  // Renditions per camera, reported by the player once its manifest is parsed.
  const [levelCounts, setLevelCounts] = useState<Record<string, number>>({});
  const activatedPaths = useRef<Set<string>>(new Set());
  // Set when this page writes `camera_config` itself. That write changes `user`,
  // which re-runs the load effect: without this the page refetched every camera
  // and refilled the wall, so an edit or a reorder looked undone.
  const skipReloadRef = useRef(false);

  // Modal State
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCameraId, setEditingCameraId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formStreamType, setFormStreamType] = useState<DialogStreamMode>('rtsp');
  const [formPreset, setFormPreset] = useState<RtspPreset>('tapo');
  const [formHost, setFormHost] = useState('');
  const [formPort, setFormPort] = useState<number>(554);
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRtspPath, setFormRtspPath] = useState('/stream2');
  const [formUseRawRtsp, setFormUseRawRtsp] = useState(false);
  const [probeState, setProbeState] = useState<ProbeResult | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [formRefreshInterval, setFormRefreshInterval] = useState<number>(3);
  const [formFps, setFormFps] = useState<number>(25);
  const [formResolution, setFormResolution] = useState<string>('1280x720');
  const [isSaving, setIsSaving] = useState(false);

  // Share the camera's saved connection with another account. The picker lists
  // accounts by username/name, so an account registered without an email is just
  // as selectable as one with an email.
  const [shareCamera, setShareCamera] = useState<CameraStreamConfig | null>(null);
  const [shareQuery, setShareQuery] = useState('');
  const [shareOptions, setShareOptions] = useState<
    { id: number; username: string; name: string }[]
  >([]);
  const [shareTarget, setShareTarget] = useState<{
    id: number;
    username: string;
    name: string;
  } | null>(null);
  const [isSearchingTargets, setIsSearchingTargets] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  // Accounts that already hold a copy of the camera open in the share dialog.
  const [shareRecipients, setShareRecipients] = useState<CameraShareRecipient[]>([]);
  const [revokingShareId, setRevokingShareId] = useState<number | null>(null);
  // Which camera's recordings the dialog is open for (null = closed).
  const [playbackCamera, setPlaybackCamera] = useState<CameraStreamConfig | null>(null);

  // Camera shares offered to this account. They stay out of `streams` until the
  // recipient accepts, so an unwanted camera never reaches the wall.
  const [shareInvites, setShareInvites] = useState<CameraShareInvite[]>([]);
  const [respondingShareId, setRespondingShareId] = useState<number | null>(null);

  const loadShareInvites = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/v1/cameras/shares');
      if (!res.ok) return;
      const body = await res.json();
      const list = body?.data?.shares;
      if (Array.isArray(list)) setShareInvites(list);
    } catch {
      // Offline: the invitation reappears on the next visit.
    }
  }, []);

  useEffect(() => {
    void loadShareInvites();
    // A share can arrive while this page is open — an installed app is resumed,
    // not reloaded — so the list is re-read when the app comes back to the front.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadShareInvites();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadShareInvites]);

  // Who holds a copy of the camera being shared (the sender's own view).
  useEffect(() => {
    const managedId = shareCamera?.managedId;
    if (!managedId) {
      setShareRecipients([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchWithAuth(`/api/v1/cameras/${managedId}/shares`);
        if (!res.ok) return;
        const body = await res.json();
        const list = body?.data?.recipients;
        if (!cancelled && Array.isArray(list)) setShareRecipients(list);
      } catch {
        // Offline: the dialog still shares, it just cannot list recipients.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shareCamera]);

  useEffect(() => {
    if (!shareCamera || shareTarget) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsSearchingTargets(true);
      try {
        const q = shareQuery.trim();
        const res = await fetchWithAuth(
          `/api/v1/cameras/share-targets${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        );
        if (!res.ok) return;
        const body = await res.json();
        const users = body?.data?.users;
        if (!cancelled && Array.isArray(users)) setShareOptions(users);
      } catch {
        // Offline: the manual email field still works.
      } finally {
        if (!cancelled) setIsSearchingTargets(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [shareCamera, shareQuery, shareTarget]);

  const videoContainerRef = useRef<HTMLDivElement>(null);

  // ── Load streams from user.camera_config or localStorage ──
  useEffect(() => {
    if (skipReloadRef.current) {
      skipReloadRef.current = false;
      return;
    }
    setIsClient(true);
    let loaded: CameraStreamConfig[] = createDefaultStreams();

    if (user?.camera_config) {
      try {
        const parsed = JSON.parse(user.camera_config);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // T16: migrate the removed iframe type and never resurrect stored credentials.
          loaded = sanitizeCameraStreams(parsed) as CameraStreamConfig[];
        }
      } catch (e) {
        console.error('Failed to parse camera_config:', e);
      }
    } else {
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
        } catch {}
      }
      const stored = saved ?? legacy;
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            loaded = sanitizeCameraStreams(parsed) as CameraStreamConfig[];
          }
        } catch {}
      }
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
      setStreams(combined);
      if (combined.length > 0) {
        setActiveCameraId((prev) => (combined.some((c) => c.id === prev) ? prev : combined[0].id));
        // The wall fills itself and starts playing, so a picture is on screen
        // before the visitor touches anything.
        setWallIds((prev) => fillWall(prev, combined, readViewPrefs().count));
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
      } catch {}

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

  // ── Active camera object ──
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

  // ── Refresh Camera Status ──
  const handleRefresh = () => {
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
  };

  const refreshCamera = useCallback((cameraId: string) => {
    setRefreshing(true);
    setStreamRefreshKeys((prev) => ({ ...prev, [cameraId]: (prev[cameraId] ?? 0) + 1 }));
    setPausedIds((prev) => prev.filter((id) => id !== cameraId));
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
    window.setTimeout(() => setRefreshing(false), 800);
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
    [wallIds, streams],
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
    [viewCount],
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
          tr('ช่องเต็มแล้ว — กด ✕ ที่ช่องก่อนเพื่อเอาถกล้องออก', 'The wall is full — remove a tile first'),
          'info',
        );
        return;
      }
      setWallIds((prev) => (prev.includes(cameraId) ? prev : [...prev, cameraId]));
      setActiveCameraId(cameraId);
    },
    [viewCount, wallIds, removeFromWall, selectCamera, tr],
  );

  const applyViewCount = useCallback(
    (next: 1 | 2 | 4) => {
      setViewCount(next);
      setWallIds((prev) => fillWall(prev, streams, next));
    },
    [streams],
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

  const handleLevels = useCallback((cameraId: string, count: number) => {
    setLevelCounts((prev) => (prev[cameraId] === count ? prev : { ...prev, [cameraId]: count }));
  }, []);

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

  const markOffline = useCallback((cameraId: string) => {
    setStreams((prev) =>
      prev.map((cam) => (cam.id === cameraId ? { ...cam, status: 'offline' } : cam)),
    );
  }, []);

  // ── Fullscreen toggle ──
  const toggleFullscreen = () => {
    if (!videoContainerRef.current) return;

    if (!document.fullscreenElement) {
      videoContainerRef.current
        .requestFullscreen()
        .then(() => {
          setIsFullscreen(true);
        })
        .catch((err) => {
          console.error('Error entering fullscreen:', err);
        });
    } else {
      document
        .exitFullscreen()
        .then(() => {
          setIsFullscreen(false);
        })
        .catch((err) => {
          console.error('Error exiting fullscreen:', err);
        });
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // ── Dialog Handlers ──
  const openAddDialog = () => {
    setEditingCameraId(null);
    setFormName('');
    setFormLocation('');
    setFormUrl('');
    setFormStreamType('rtsp');
    setFormPreset('tapo');
    setFormHost('');
    setFormPort(554);
    setFormUsername('');
    setFormPassword('');
    setFormRtspPath('/stream2');
    setFormUseRawRtsp(false);
    setProbeState(null);
    setFormRefreshInterval(3);
    setFormFps(25);
    setFormResolution('1280x720');
    setIsDialogOpen(true);
  };

  const openEditDialog = (cam: CameraStreamConfig) => {
    if (cam.sharedBy) {
      showToast(
        tr('กล้องที่ถูกแชร์แก้ไขไม่ได้ แสดงข้อมูลทั่วไปเท่านั้น', 'Shared cameras are view only'),
        'info',
      );
      return;
    }
    setEditingCameraId(cam.id);
    setFormName(cam.name);
    setFormLocation(cam.location);
    setProbeState(null);
    setFormRefreshInterval(cam.refreshInterval || 3);
    setFormFps(cam.fps || 25);
    setFormResolution(cam.resolution || '1920x1080');
    if (cam.managedId) {
      const parsed = parseMaskedHost(cam.maskedHost);
      const preset = (cam.preset as RtspPreset | undefined) || 'custom';
      setFormStreamType('rtsp');
      setFormPreset(preset);
      setFormHost(parsed.host);
      setFormPort(parsed.port);
      setFormRtspPath(parsed.path);
      setFormUsername('');
      setFormPassword('');
      setFormUrl('');
      setFormUseRawRtsp(false);
    } else {
      setFormStreamType(cam.streamType);
      setFormUrl(cam.url || '');
      setFormUseRawRtsp(false);
    }
    setIsDialogOpen(true);
  };

  const editingTarget = editingCameraId
    ? streams.find((s) => s.id === editingCameraId)
    : undefined;
  const editingManagedCamera = Boolean(editingTarget?.managedId);

  const handleProbeRtsp = async () => {
    if (!formHost.trim() && !formUrl.trim()) {
      showToast(tr('กรุณากรอก Host / DDNS ก่อนทดสอบ', 'Enter Host / DDNS first'), 'warning');
      return;
    }
    setIsProbing(true);
    setProbeState(null);
    try {
      const payload =
        formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')
          ? {
              rtsp_url: formUrl.trim(),
              ...(editingTarget?.managedId ? { camera_id: editingTarget.managedId } : {}),
            }
          : {
              host: formHost.trim(),
              port: formPort || 554,
              username: formUsername,
              password: formPassword,
              path: formRtspPath.trim() || '/stream2',
              ...(editingTarget?.managedId ? { camera_id: editingTarget.managedId } : {}),
            };
      const res = await fetchWithAuth('/api/v1/cameras/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) {
        setProbeState({
          reachable: false,
          authenticated: false,
          error: body?.detail || tr('ทดสอบไม่สำเร็จ', 'Probe failed'),
        });
        return;
      }
      const probe = body?.data as ProbeResult;
      setProbeState(probe);
      if (probe.resolution) setFormResolution(probe.resolution);
      if (probe.error) {
        showToast(probe.error, 'error');
      } else if (probe.warning) {
        showToast(probe.warning, 'warning');
      } else {
        showToast(tr('เชื่อมต่อกล้องสำเร็จ พร้อมใช้งาน!', 'Camera reachable and ready!'), 'success');
      }
    } catch {
      setProbeState({
        reachable: false,
        authenticated: false,
        error: tr('ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อทดสอบได้', 'Could not reach server for probe'),
      });
    } finally {
      setIsProbing(false);
    }
  };

  const handleSaveCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      showToast(tr('กรุณาระบุชื่อกล้อง', 'Enter a camera name'), 'warning');
      return;
    }

    setIsSaving(true);
    try {
      if (!editingCameraId && formStreamType === 'rtsp') {
        const payload =
          formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')
            ? {
                name: formName.trim(),
                location: formLocation.trim(),
                preset: formPreset,
                rtsp_url: formUrl.trim(),
                fps: formFps,
              }
            : {
                name: formName.trim(),
                location: formLocation.trim(),
                preset: formPreset,
                host: formHost.trim(),
                port: formPort || 554,
                username: formUsername,
                password: formPassword,
                path: formRtspPath.trim() || '/stream2',
                fps: formFps,
              };
        const res = await fetchWithAuth('/api/v1/cameras', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await res.json();
        if (!res.ok) {
          showToast(body?.detail || tr('เพิ่มกล้องไม่สำเร็จ', 'Failed to add camera'), 'error');
          return;
        }
        const created = mapManagedCamera(body.data.camera as BackendUserCamera);
        const probe = body.data.probe as ProbeResult | undefined;
        setStreams((prev) => [created, ...prev]);
        setActiveCameraId(created.id);
        setIsDialogOpen(false);
        if (probe?.warning) {
          showToast(probe.warning, 'warning');
        } else {
          showToast(tr('เพิ่มกล้อง RTSP สำเร็จ', 'RTSP camera added'), 'success');
        }
        return;
      }

      const safeStreamType: CameraStreamType = formStreamType === 'rtsp' ? 'hls' : formStreamType;
      let updated: CameraStreamConfig[];

      if (editingCameraId) {
        const target = streams.find((s) => s.id === editingCameraId);
        if (target?.managedId) {
          const patchPayload: Record<string, unknown> = {
            name: formName.trim(),
            location: formLocation.trim(),
            preset: formPreset,
            fps: formFps,
          };
          if (formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')) {
            patchPayload.rtsp_url = formUrl.trim();
          } else if (formHost.trim()) {
            patchPayload.host = formHost.trim();
            patchPayload.port = formPort || 554;
            patchPayload.path = formRtspPath.trim() || '/stream2';
            if (formUsername !== '') patchPayload.username = formUsername;
            if (formPassword !== '') patchPayload.password = formPassword;
          }

          const res = await fetchWithAuth(`/api/v1/cameras/${target.managedId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            showToast(
              body?.detail || tr('อัปเดตข้อมูลกล้องไม่สำเร็จ', 'Could not update the camera'),
              'error',
            );
            return;
          }
          const saved = mapManagedCamera(body.data.camera as BackendUserCamera);
          const probe = body.data?.probe as ProbeResult | undefined;
          setStreams((prev) => prev.map((cam) => (cam.id === target.id ? saved : cam)));
          activatedPaths.current.delete(target.id);
          setStreamRefreshKeys((prev) => ({
            ...prev,
            [target.id]: (prev[target.id] ?? 0) + 1,
          }));
          setHlsStates((prev) => {
            const next = { ...prev };
            delete next[target.id];
            return next;
          });
          setIsDialogOpen(false);
          if (probe?.warning) {
            showToast(probe.warning, 'warning');
          } else {
            showToast(tr('อัปเดตข้อมูลกล้องเรียบร้อย', 'Camera updated'), 'success');
          }
          return;
        }

        // Edit a camera that only exists in this browser.
        updated = streams.map((s) =>
          s.id === editingCameraId
            ? {
                ...s,
                name: formName.trim(),
                location: formLocation.trim() || tr('ไม่ระบุตำแหน่ง', 'Location not specified'),
                url: formUrl.trim(),
                streamType: safeStreamType,
                refreshInterval: formRefreshInterval,
                fps: formFps,
                resolution: formResolution,
                status: 'online',
              }
            : s,
        );
        showToast(tr('อัปเดตข้อมูลกล้องสำเร็จ', 'Camera updated'), 'success');
      } else {
        // Add new
        const newCam: CameraStreamConfig = {
          id: `cam-${Date.now()}`,
          name: formName.trim(),
          location: formLocation.trim() || tr('ไม่ระบุตำแหน่ง', 'Location not specified'),
          url: formUrl.trim(),
          streamType: safeStreamType,
          refreshInterval: formRefreshInterval,
          fps: formFps,
          resolution: formResolution,
          status: 'online',
        };
        updated = [...streams, newCam];
        setActiveCameraId(newCam.id);
        showToast(tr('เพิ่มกล้องวงจรปิดใหม่สำเร็จ', 'Camera added'), 'success');
      }

      await persistStreams(updated);
      setIsDialogOpen(false);
    } catch {
      showToast(tr('เกิดข้อผิดพลาดในการบันทึก', 'Could not save the camera'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const closeShareDialog = () => {
    setShareCamera(null);
    setShareQuery('');
    setShareTarget(null);
    setShareOptions([]);
    setShareRecipients([]);
  };

  /** Withdraw a share: the recipient's copy stops working. */
  const handleRevokeShare = async (recipient: CameraShareRecipient) => {
    const camera = shareCamera;
    if (!camera?.managedId) return;

    setRevokingShareId(recipient.share_id);
    try {
      const res = await fetchWithAuth(
        `/api/v1/cameras/${camera.managedId}/shares/${recipient.share_id}`,
        { method: 'DELETE' },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(
          body?.detail || tr('ยกเลิกการแชร์ไม่สำเร็จ', 'Could not revoke the share'),
          'error',
        );
        return;
      }
      setShareRecipients((prev) => prev.filter((item) => item.share_id !== recipient.share_id));
      showToast(tr('ยกเลิกการแชร์แล้ว', 'Share revoked'), 'success');
    } catch {
      showToast(tr('ยกเลิกการแชร์ไม่สำเร็จ', 'Could not revoke the share'), 'error');
    } finally {
      setRevokingShareId(null);
    }
  };

  const handleShareCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    const camera = shareCamera;
    if (!camera?.managedId) return;
    if (!shareTarget) {
      showToast(tr('เลือกผู้ใช้จากรายการ', 'Pick a user from the list'), 'warning');
      return;
    }

    setIsSharing(true);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/${camera.managedId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: shareTarget.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body?.detail || tr('แชร์กล้องไม่สำเร็จ', 'Could not share the camera'), 'error');
        return;
      }
      showToast(body?.message || tr('แชร์กล้องสำเร็จ', 'Camera shared'), 'success');
      closeShareDialog();
    } catch {
      showToast(tr('แชร์กล้องไม่สำเร็จ', 'Could not share the camera'), 'error');
    } finally {
      setIsSharing(false);
    }
  };

  const handleAcceptShare = async (invite: CameraShareInvite) => {
    setRespondingShareId(invite.id);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/shares/${invite.id}/accept`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body?.detail || tr('รับกล้องไม่สำเร็จ', 'Could not accept the camera'), 'error');
        return;
      }
      const cam = mapManagedCamera(body.data.camera as BackendUserCamera);
      setStreams((prev) => (prev.some((item) => item.id === cam.id) ? prev : [cam, ...prev]));
      setActiveCameraId(cam.id);
      // Merge, never refill: `fillWall(prev, [cam], n)` keeps only ids present in
      // that one-item list, so accepting a share used to wipe the whole wall.
      setWallIds((prev) => {
        const next = prev.includes(cam.id) ? prev : [...prev, cam.id];
        return next.slice(0, readViewPrefs().count);
      });
      setShareInvites((prev) => prev.filter((item) => item.id !== invite.id));
      window.dispatchEvent(
        new CustomEvent('art-notification-read', { detail: { id: `camera-share-${invite.id}` } }),
      );
      showToast(body?.message || tr('รับกล้องแล้ว', 'Camera added'), 'success');
    } catch {
      showToast(tr('รับกล้องไม่สำเร็จ', 'Could not accept the camera'), 'error');
    } finally {
      setRespondingShareId(null);
    }
  };

  const handleDeclineShare = async (invite: CameraShareInvite) => {
    setRespondingShareId(invite.id);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/shares/${invite.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        showToast(tr('ปฏิเสธคำขอไม่สำเร็จ', 'Could not decline the share'), 'error');
        return;
      }
      setShareInvites((prev) => prev.filter((item) => item.id !== invite.id));
      window.dispatchEvent(
        new CustomEvent('art-notification-read', { detail: { id: `camera-share-${invite.id}` } }),
      );
      showToast(tr('ปฏิเสธคำขอแชร์แล้ว', 'Share declined'), 'success');
    } catch {
      showToast(tr('ปฏิเสธคำขอไม่สำเร็จ', 'Could not decline the share'), 'error');
    } finally {
      setRespondingShareId(null);
    }
  };

  const handleDeleteCamera = async (camId: string, camName: string) => {
    const confirm = await showDeleteConfirm(
      tr('ต้องการลบกล้องนี้หรือไม่?', 'Delete this camera?'),
      tr('ลบกล้อง "{name}" ออกจากระบบ', 'Remove camera "{name}" from the workspace', {
        name: camName,
      }),
    );
    if (!confirm.isConfirmed) return;

    const target = streams.find((s) => s.id === camId);
    if (target?.managedId) {
      try {
        const res = await fetchWithAuth(`/api/v1/cameras/${target.managedId}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          showToast(tr('ลบกล้องไม่สำเร็จ', 'Could not delete camera'), 'error');
          return;
        }
      } catch {
        showToast(tr('ลบกล้องไม่สำเร็จ', 'Could not delete camera'), 'error');
        return;
      }
    }

    const updated = streams.filter((s) => s.id !== camId);
    if (target?.managedId) {
      setStreams(updated);
    } else {
      await persistStreams(updated);
    }

    // Everything keyed by the deleted id goes with it, or the wall keeps a hole
    // and the list keeps showing the camera's last state.
    setWallIds((prev) => fillWall(prev.filter((id) => id !== camId), updated, viewCount));
    setPausedIds((prev) => prev.filter((id) => id !== camId));
    setStreamRefreshKeys((prev) => {
      const next = { ...prev };
      delete next[camId];
      return next;
    });
    setHlsStates((prev) => {
      const next = { ...prev };
      delete next[camId];
      return next;
    });
    setLevelCounts((prev) => {
      const next = { ...prev };
      delete next[camId];
      return next;
    });
    if (activeCameraId === camId) {
      setActiveCameraId(updated[0]?.id || '');
    }
    showToast(tr('ลบกล้องสำเร็จ', 'Camera deleted'), 'success');
  };

  // ── Render Helpers ──
  const isPlaying = (cameraId: string) => !pausedIds.includes(cameraId);
  const wallCameras = streams.filter((cam) => wallIds.includes(cam.id)).slice(0, viewCount);
  const slots: (CameraStreamConfig | null)[] = Array.from(
    { length: viewCount },
    (_, index) => wallCameras[index] ?? null,
  );
  const pickerItems: CameraPickerItem[] = streams.map((cam) => {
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
  });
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

  if (!isClient) {
    return (
      <>
        <div className="flex min-h-[400px] items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-[var(--surface-grouped)] border-t-[var(--accent)]" />
        </div>
      </>
    );
  }

  return (
    <PageAccessGuard page="camera">
      <div className="flex flex-col gap-5">
        {shareInvites.length > 0 && (
          <section
            aria-label={t('camera.shareRequests')}
            className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5"
          >
            <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-[var(--ink)]">
              <span className="flex h-8 w-8 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Share2 size={15} aria-hidden="true" />
              </span>
              {t('camera.shareRequestsCount', {
                count: shareInvites.length,
              })}
            </h2>
            <ul className="mt-3 flex flex-col gap-2">
              {shareInvites.map((invite) => (
                <li
                  key={invite.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-apple-widget border border-[var(--hairline-soft)] bg-[var(--surface-grouped)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                      {invite.name}
                    </p>
                    <p className="truncate text-[11.5px] text-[var(--ink-muted)]">
                      {tr('แชร์โดย {name}', 'Shared by {name}', { name: invite.shared_by })}
                      {invite.location ? ` · ${invite.location}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAcceptShare(invite)}
                      disabled={respondingShareId === invite.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <Check size={13} aria-hidden="true" />
                      {t('camera.acceptShare')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeclineShare(invite)}
                      disabled={respondingShareId === invite.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-chip)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] disabled:opacity-50"
                    >
                      <X size={13} aria-hidden="true" />
                      {t('camera.declineShare')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ── Main layout ─────────────────────────────────────────────── */}
        {!mediamtxConfigured && streams.some((cam) => cam.managedId) && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-apple-lg bg-[var(--warning-soft)] px-4 py-3 text-[12.5px] leading-relaxed text-[var(--warning-ink)]"
          >
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {tr(
                'เซิร์ฟเวอร์กล้อง (MediaMTX) ยังไม่ได้ตั้งค่า — กล้องที่ผูกบัญชีไว้เล่นภาพไม่ได้ ผู้ดูแลระบบต้องตั้งค่า CCTV_MEDIAMTX_URL และ CCTV_CONTROL_SECRET',
                'The camera server (MediaMTX) is not configured — saved cameras cannot play. An admin has to set CCTV_MEDIAMTX_URL and CCTV_CONTROL_SECRET.',
              )}
            </span>
          </div>
        )}

        {loadingCameras && streams.length === 0 ? (
          <div className="flex flex-col gap-5" role="status" aria-label={tr('กำลังโหลดกล้อง', 'Loading cameras')}>
            <section className="w-full">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="h-8 w-44 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
                <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
              </div>
              <div
                className={`grid gap-2 ${viewCount === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}
              >
                {Array.from({ length: viewCount }, (_, index) => (
                  <div
                    key={`loading-slot-${index}`}
                    className="flex aspect-video w-full items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]"
                  >
                    <Loader2
                      size={22}
                      className="animate-spin text-[var(--ink-tertiary)]"
                      aria-hidden="true"
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : streams.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] text-[var(--ink-muted)]">
              <Camera size={26} aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--ink)]">
              {tr('ยังไม่มีกล้องในบัญชีนี้', 'No cameras yet')}
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'เพิ่มกล้องวงจรปิดของคุณเองด้วย RTSP หรือลิงก์ HLS (.m3u8) กล้องที่เพิ่มจะเห็นเฉพาะในบัญชีนี้เท่านั้น',
                'Add your own CCTV camera via RTSP or HLS (.m3u8). Cameras are private to your account.',
              )}
            </p>
            <button
              type="button"
              onClick={openAddDialog}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13px] font-semibold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95]"
            >
              <Plus size={15} aria-hidden="true" />
              {tr('เพิ่มกล้องตัวแรก', 'Add your first camera')}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* ── Camera wall ──────────────────────────────────────────────
              The first picture starts on its own: no "play stream" step. */}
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
                    onClick={() => setPlaybackCamera(activeCamera ?? null)}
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
                    onClick={openAddDialog}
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
                        onEdit={() => openEditDialog(cam)}
                        onFocus={() =>
                          viewCount === 1 ? selectCamera(cam.id) : setActiveCameraId(cam.id)
                        }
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

            {/* Camera List Sidebar */}
            <div className="w-full">
              <div className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-[var(--ink)]">
                    <div className="flex h-8 w-8 items-center justify-center rounded-apple-md bg-[var(--surface-grouped)]">
                      <Shield size={15} className="text-[var(--ink)]" aria-hidden="true" />
                    </div>
                    {tr('กล้องของคุณ ({count})', 'Your cameras ({count})', {
                      count: streams.length,
                    })}
                  </h2>
                </div>

                <p className="mb-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  {viewCount > 1
                    ? tr(
                        'แตะกล้องเพื่อเพิ่มหรือเอาออกจากช่อง · ลากการ์ดเพื่อสลับตำแหน่ง',
                        'Tap a camera to add it to or remove it from the wall · drag a card to reorder',
                      )
                    : tr(
                        'แตะกล้องเพื่อสลับภาพที่กำลังดู · ลากการ์ดเพื่อสลับตำแหน่ง',
                        'Tap a camera to switch the picture · drag a card to reorder',
                      )}
                </p>
                <CameraPicker
                  items={pickerItems}
                  onPick={pickCamera}
                  onEdit={(cameraId) => {
                    const cam = streams.find((c) => c.id === cameraId);
                    if (cam) openEditDialog(cam);
                  }}
                  onDelete={(cameraId) => {
                    const cam = streams.find((c) => c.id === cameraId);
                    if (cam) handleDeleteCamera(cam.id, cam.name);
                  }}
                  onShare={(cameraId) => {
                    const cam = streams.find((c) => c.id === cameraId);
                    if (cam?.managedId) {
                      setShareCamera(cam);
                      setShareQuery('');
                      setShareTarget(null);
                      setShareOptions([]);
                    }
                  }}
                  onReorder={reorderCameras}
                />
              </div>
            </div>

            {/* Outbound bandwidth of the host serving these streams. Admin only,
                and absent entirely when no provider is configured. */}
            {user?.role === 'admin' && <BandwidthCard />}
          </div>
        )}

        {/* ── Add / Edit Camera Dialog ─────────────────────────────────── */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          {/* A column, not a second scroller: the old `overflow-y-auto` here
              wrapped a body that already scrolled itself, so on a 375px phone
              the height ran past the dialog and the Cancel/Add buttons sat
              below its edge. */}
          <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-[540px]">
            <DialogHeader>
              <DialogTitle>
                {editingCameraId
                  ? tr('แก้ไขข้อมูลกล้องวงจรปิด', 'Edit camera')
                  : tr('เพิ่มกล้องวงจรปิดใหม่', 'Add a camera')}
              </DialogTitle>
              <DialogDescription>
                {tr(
                  'ข้อมูลกล้องจะถูกเข้ารหัสและเก็บเฉพาะในบัญชีของคุณ',
                  'Camera details are encrypted and private to your account.',
                )}
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={handleSaveCamera}
              autoComplete="off"
              className="flex min-h-0 flex-1 flex-col"
            >
              <DialogBody className="min-h-0 flex-1 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="camera-name"
                      className="block text-xs font-semibold text-[var(--ink)]"
                    >
                      {tr('ชื่อกล้อง', 'Camera name')} <span className="text-[var(--danger)]">*</span>
                    </label>
                    <input
                      id="camera-name"
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder={tr('เช่น หน้าร้าน', 'e.g. Front entrance')}
                      className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="camera-location"
                      className="block text-xs font-semibold text-[var(--ink)]"
                    >
                      {tr('ตำแหน่ง (ไม่บังคับ)', 'Location (optional)')}
                    </label>
                    <input
                      id="camera-location"
                      type="text"
                      value={formLocation}
                      onChange={(e) => setFormLocation(e.target.value)}
                      placeholder={tr('เช่น ประตูหน้า', 'e.g. Main door')}
                      className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                  </div>
                </div>

                {!editingManagedCamera && (
                  <div>
                    <span className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {tr('ประเภทการเชื่อมต่อ (Stream Type)', 'Connection type (stream type)')}
                    </span>
                    <SegmentedControl
                      label={tr('ประเภทการเชื่อมต่อ (Stream Type)', 'Connection type (stream type)')}
                      className="mt-1.5"
                      fullWidth
                      value={formStreamType}
                      onChange={(next) => {
                        setFormStreamType(next);
                        setProbeState(null);
                      }}
                      options={[
                        ...(!editingCameraId
                          // Short labels on purpose: four segments in a 343px
                          // dialog truncated the long RTSP/HLS names, which
                          // named nothing. The field below explains the URL.
                          ? [{ value: 'rtsp' as const, label: 'RTSP' }]
                          : []),
                        { value: 'hls' as const, label: 'HLS' },
                        { value: 'snapshot' as const, label: tr('ภาพนิ่ง', 'Snapshot') },
                        { value: 'mjpeg' as const, label: 'MJPEG' },
                      ]}
                    />
                  </div>
                )}

                {formStreamType === 'rtsp' && (!editingCameraId || editingManagedCamera) && (
                  <div className="space-y-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--ink)]">
                        {tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
                      </label>
                      <Select
                        ariaLabel={tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
                        value={formPreset}
                        onChange={(next) => {
                          const preset = next as RtspPreset;
                          setFormPreset(preset);
                          setFormRtspPath(RTSP_PRESET_PATHS[preset]);
                          if (preset !== 'custom') setFormUseRawRtsp(false);
                          setProbeState(null);
                        }}
                        size="md"
                        options={[
                          { value: 'tapo', label: 'TP-Link Tapo (/stream2)' },
                          { value: 'hikvision', label: 'Hikvision (/Streaming/Channels/102)' },
                          { value: 'dahua', label: 'Dahua (subtype=1)' },
                          { value: 'reolink', label: 'Reolink (h264Preview_01_sub)' },
                          { value: 'custom', label: tr('กำหนดเอง (Custom RTSP)', 'Custom RTSP') },
                        ]}
                        className="mt-1 w-full"
                      />
                    </div>

                    {formPreset === 'custom' && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                          {tr('รูปแบบการกรอก', 'Input mode')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setFormUseRawRtsp((prev) => !prev);
                            setProbeState(null);
                          }}
                          className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                        >
                          {formUseRawRtsp
                            ? tr('สลับเป็นกรอก Host / Port แยก', 'Switch to Host / Port fields')
                            : tr('กรอก RTSP URL เต็ม', 'Enter full RTSP URL')}
                        </button>
                      </div>
                    )}

                    {formPreset === 'custom' && formUseRawRtsp ? (
                      <div>
                        <label
                          htmlFor="camera-rtsp-raw"
                          className="block text-xs font-semibold text-[var(--ink)]"
                        >
                          RTSP URL
                        </label>
                        <input
                          id="camera-rtsp-raw"
                          type="text"
                          value={formUrl}
                          onChange={(e) => setFormUrl(e.target.value)}
                          placeholder="rtsp://user:pass@ddns-host:49110/stream2"
                          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="col-span-2">
                            <label
                              htmlFor="camera-host"
                              className="block text-xs font-semibold text-[var(--ink)]"
                            >
                              Host / DDNS <span className="text-[var(--danger)]">*</span>
                            </label>
                            <input
                              id="camera-host"
                              type="text"
                              required
                              value={formHost}
                              onChange={(e) => setFormHost(e.target.value)}
                              placeholder="tthanyapong.trueddns.com"
                              className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="camera-port"
                              className="block text-xs font-semibold text-[var(--ink)]"
                            >
                              {tr('พอร์ต (ภายนอก)', 'External Port')}
                            </label>
                            <input
                              id="camera-port"
                              type="number"
                              min={1}
                              max={65535}
                              value={formPort}
                              onChange={(e) => setFormPort(Number(e.target.value))}
                              placeholder="49110"
                              className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          {tr(
                            'ใช้พอร์ตภายนอกที่เปิด Port Forward / TrueDDNS ไว้ (เช่น 49110, 49111) ไม่ใช่ 554 ภายในวง LAN',
                            'Use the forwarded external port (e.g. 49110, 49111), not the internal LAN port 554.',
                          )}
                        </p>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor="camera-rtsp-user"
                              className="block text-xs font-semibold text-[var(--ink)]"
                            >
                              Username
                            </label>
                            <input
                              id="camera-rtsp-user"
                              name="camera-rtsp-user"
                              type="text"
                              autoComplete="off"
                              value={formUsername}
                              onChange={(e) => setFormUsername(e.target.value)}
                              placeholder={
                                editingManagedCamera
                                  ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                                  : 'ART@IOT31'
                              }
                              className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="camera-rtsp-pass"
                              className="block text-xs font-semibold text-[var(--ink)]"
                            >
                              Password
                            </label>
                            <input
                              id="camera-rtsp-pass"
                              name="camera-rtsp-pass"
                              type="password"
                              autoComplete="new-password"
                              value={formPassword}
                              onChange={(e) => setFormPassword(e.target.value)}
                              placeholder={
                                editingManagedCamera
                                  ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                                  : '••••••••'
                              }
                              className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="camera-rtsp-path"
                            className="block text-xs font-semibold text-[var(--ink)]"
                          >
                            Stream Path
                          </label>
                          <input
                            id="camera-rtsp-path"
                            type="text"
                            value={formRtspPath}
                            onChange={(e) => setFormRtspPath(e.target.value)}
                            placeholder="/stream2"
                            className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                          />
                          <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                            {tr(
                              'ระบบจะเข้ารหัส @ และอักขระพิเศษให้อัตโนมัติ (แนะนำ H.264: /stream2 หรือ /stream1 ถ้ากล้องตั้งเป็น H.264 จะคมชัดกว่าโดยไม่กินสเปค)',
                              'Special characters are auto-encoded. H.264 (/stream2 or H.264 /stream1) is recommended.',
                            )}
                          </p>
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleProbeRtsp}
                        disabled={isProbing}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-50"
                      >
                        {isProbing ? (
                          <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Wifi size={12} aria-hidden="true" />
                        )}
                        {tr('ทดสอบการเชื่อมต่อ', 'Test connection')}
                      </button>
                      {probeState?.codec && (
                        <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)]">
                          {probeState.codec}
                          {probeState.resolution ? ` · ${probeState.resolution}` : ''}
                        </span>
                      )}
                    </div>

                    {probeState && (
                      <div
                        className={[
                          'rounded-apple-md px-3 py-2 text-[11px] leading-relaxed',
                          probeState.error
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
                            : probeState.warning
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)]'
                              : 'bg-[var(--success-soft)] text-[var(--success-ink)]',
                        ].join(' ')}
                      >
                        {probeState.error ? (
                          probeState.error
                        ) : probeState.warning ? (
                          <span className="flex items-start gap-1.5">
                            <AlertTriangle
                              size={13}
                              className="mt-0.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{probeState.warning}</span>
                          </span>
                        ) : (
                          tr('เชื่อมต่อกล้องสำเร็จ พร้อมใช้งาน!', 'Camera reachable and ready!')
                        )}
                      </div>
                    )}
                  </div>
                )}

                {formStreamType !== 'simulated' && formStreamType !== 'rtsp' && (
                  <div>
                    <label
                      htmlFor="camera-url"
                      className="block text-xs font-semibold text-[var(--ink)]"
                    >
                      {tr('URL สตรีม / Snapshot URL', 'Stream URL / snapshot URL')}{' '}
                      <span className="text-[var(--danger)]">*</span>
                    </label>
                    <input
                      id="camera-url"
                      type="url"
                      required
                      value={formUrl}
                      onChange={(e) => setFormUrl(e.target.value)}
                      placeholder={
                        formStreamType === 'snapshot'
                          ? 'http://192.168.1.50/snapshot.jpg'
                          : formStreamType === 'mjpeg'
                            ? 'http://192.168.1.50:8080/video.mjpg'
                            : 'https://mediamtx.onrender.com/front-door/index.m3u8'
                      }
                      className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 font-mono text-xs text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                    {formStreamType === 'hls' && (
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {tr(
                          'ใช้ URL Manifest .m3u8 ของ MediaMTX และเปิด CORS ให้โดเมนนี้',
                          'Use the MediaMTX .m3u8 manifest URL and allow this origin in CORS.',
                        )}
                      </p>
                    )}
                  </div>
                )}

                {formStreamType === 'snapshot' && (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--ink)]">
                      {tr('รอบการรีเฟรชภาพนิ่ง (วินาที)', 'Snapshot refresh interval (seconds)')}
                    </label>
                    <Select
                      ariaLabel={tr(
                        'รอบการรีเฟรชภาพนิ่ง (วินาที)',
                        'Snapshot refresh interval (seconds)',
                      )}
                      value={String(formRefreshInterval)}
                      onChange={(next) => setFormRefreshInterval(Number(next))}
                      size="md"
                      options={[
                        { value: '1', label: tr('ทุก 1 วินาที (เร็ว)', 'Every 1 second (fast)') },
                        { value: '2', label: tr('ทุก 2 วินาที', 'Every 2 seconds') },
                        {
                          value: '3',
                          label: tr('ทุก 3 วินาที (แนะนำ)', 'Every 3 seconds (recommended)'),
                        },
                        { value: '5', label: tr('ทุก 5 วินาที', 'Every 5 seconds') },
                        { value: '10', label: tr('ทุก 10 วินาที', 'Every 10 seconds') },
                      ]}
                      className="mt-1 w-full"
                    />
                  </div>
                )}
              </DialogBody>

              <DialogFooter>
                <button
                  type="button"
                  onClick={() => setIsDialogOpen(false)}
                  className="rounded-full px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)]"
                >
                  {tr('ยกเลิก', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {isSaving ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  {editingCameraId
                    ? tr('บันทึกการแก้ไข', 'Save changes')
                    : tr('เพิ่มกล้อง', 'Add camera')}
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <CameraShareDialog
          open={Boolean(shareCamera)}
          cameraName={shareCamera?.name ?? ''}
          query={shareQuery}
          options={shareOptions}
          target={shareTarget}
          isSearching={isSearchingTargets}
          isSharing={isSharing}
          recipients={shareRecipients}
          revokingShareId={revokingShareId}
          onRevoke={handleRevokeShare}
          onQueryChange={(value) => {
            setShareQuery(value);
            setShareTarget(null);
          }}
          onSelect={(user) => {
            setShareTarget(user);
            setShareQuery(user.username || user.name);
          }}
          onClearTarget={() => {
            setShareTarget(null);
            setShareQuery('');
          }}
          onCancel={closeShareDialog}
          onSubmit={handleShareCamera}
        />

        <CameraPlaybackDialog
          open={Boolean(playbackCamera)}
          onOpenChange={(next) => {
            if (!next) setPlaybackCamera(null);
          }}
          cameraId={playbackCamera?.managedId}
          cameraName={playbackCamera?.name ?? ''}
        />
      </div>
    </PageAccessGuard>
  );
}
