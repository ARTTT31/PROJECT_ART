import { configuredCctvStreams } from '@/config/cctvStreams';
import { scopedStorageKey } from '@/lib/offline/localStore';
import type { CameraStreamConfig, CameraStreamType } from '@/types';

export type DialogStreamMode = CameraStreamType | 'rtsp';
export type RtspPreset = 'tapo' | 'hikvision' | 'dahua' | 'reolink' | 'custom';

export interface BackendUserCamera {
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

export interface CameraShareInvite {
  id: number;
  name: string;
  location: string;
  shared_by: string;
  created_at: string | null;
}

export interface ProbeResult {
  reachable: boolean;
  authenticated: boolean;
  codec?: string | null;
  resolution?: string | null;
  warning?: string | null;
  error?: string | null;
}

export const RTSP_PRESET_PATHS: Record<RtspPreset, string> = {
  tapo: '/stream2',
  hikvision: '/Streaming/Channels/102',
  dahua: '/cam/realmonitor?channel=1&subtype=1',
  reolink: '/h264Preview_01_sub',
  custom: '/stream2',
};

export const VIEW_PREFS_KEY = 'camera-view';
export const CAMERA_ORDER_KEY = 'camera-order';

export const CAMERA_VIEW_COUNTS = [1, 2, 4, 6, 9, 12] as const;
export type CameraViewCount = (typeof CAMERA_VIEW_COUNTS)[number];

export function isCameraViewCount(value: unknown): value is CameraViewCount {
  return typeof value === 'number' && (CAMERA_VIEW_COUNTS as readonly number[]).includes(value);
}

/** Shared CSS grid classes for both the live wall and its loading skeleton. */
export function getCameraGridClasses(viewCount: CameraViewCount, isFullscreen: boolean): string {
  if (isFullscreen) {
    switch (viewCount) {
      case 1:
        return 'grid h-full w-full grid-cols-1 grid-rows-1 gap-0 bg-black';
      case 2:
        return 'grid h-full w-full grid-cols-1 grid-rows-2 gap-1 bg-black sm:grid-cols-2 sm:grid-rows-1';
      case 4:
        return 'grid h-full w-full grid-cols-2 grid-rows-2 gap-1 bg-black';
      case 6:
        return 'grid h-full w-full grid-cols-2 grid-rows-3 gap-1 bg-black sm:grid-cols-3 sm:grid-rows-2';
      case 9:
        return 'grid h-full w-full grid-cols-2 grid-rows-5 gap-1 bg-black sm:grid-cols-3 sm:grid-rows-3';
      case 12:
        return 'grid h-full w-full grid-cols-2 grid-rows-6 gap-1 bg-black sm:grid-cols-3 sm:grid-rows-4 lg:grid-cols-4 lg:grid-rows-3';
    }
  }
  switch (viewCount) {
    case 1:
      return 'grid grid-cols-1 gap-2';
    case 2:
      return 'grid grid-cols-1 gap-2 sm:grid-cols-2';
    case 4:
      return 'grid grid-cols-1 gap-2 sm:grid-cols-2';
    case 6:
      return 'grid grid-cols-2 gap-2 sm:grid-cols-3';
    case 9:
      return 'grid grid-cols-2 gap-2 sm:grid-cols-3';
    case 12:
      return 'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4';
  }
}

/** Seed cameras for a workspace that has not saved a layout yet. */
export function createDefaultStreams(): CameraStreamConfig[] {
  return configuredCctvStreams();
}

export function parseMaskedHost(maskedHost?: string): { host: string; port: number; path: string } {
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

export function mapManagedCamera(cam: BackendUserCamera): CameraStreamConfig {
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

export function readCameraOrder(): string[] {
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
export function applyCameraOrder(list: CameraStreamConfig[], order: string[]): CameraStreamConfig[] {
  if (order.length === 0) return list;
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...list].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

/** Remembered wall shape: how many tiles, and whether quality is uncapped. */
export function readViewPrefs(): { count: CameraViewCount; sharp: boolean } {
  const fallback: { count: CameraViewCount; sharp: boolean } = { count: 1, sharp: false };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(scopedStorageKey(VIEW_PREFS_KEY));
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as { count?: unknown; sharp?: unknown };
    return {
      count: isCameraViewCount(saved.count) ? saved.count : 1,
      sharp: saved.sharp === true,
    };
  } catch {
    return fallback;
  }
}

export function fillWall(ids: string[], list: CameraStreamConfig[], count: number): string[] {
  const kept = ids.filter((id) => list.some((cam) => cam.id === id));
  for (const cam of list) {
    if (kept.length >= count) break;
    if (!kept.includes(cam.id)) kept.push(cam.id);
  }
  return kept.slice(0, count);
}
