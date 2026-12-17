/**
 * Shared TypeScript interfaces for Workspace
 * Centralized type definitions to replace `any` usage across the app
 */

/** User role type */
export type AuthRole = 'admin' | 'user' | string;

/** Canonical user data shape — used by Auth system, API, and all components */
export interface AuthUser {
  id: number;
  /** Null for an account that only ever had a username (the column is nullable). */
  email: string | null;
  name: string;
  role: AuthRole;
  /** Whether the account has a second factor; undefined until the profile loads. */
  two_factor_enabled?: boolean;
  avatar?: string | null;
  avatar_url?: string | null;
  display_name?: string | null;
  username?: string | null;
  quick_links?: string | null;
  /** Sidebar order and page visibility, as serialized JSON (synced per account). */
  main_menu?: string | null;
  dashboard_layout?: string | null;
  camera_config?: string | null;
  accessible_pages?: string | null;
  profile_version?: number;
}

/** @deprecated Use AuthUser instead */
export type DashboardUser = AuthUser;

/** Camera stream configuration */
export type CameraStreamType = 'snapshot' | 'mjpeg' | 'hls' | 'iframe' | 'simulated';

export interface CameraStreamConfig {
  id: string;
  name: string;
  location: string;
  url?: string;
  streamType: CameraStreamType;
  refreshInterval?: number; // in seconds, for snapshot mode
  status?: 'online' | 'offline';
  fps?: number;
  resolution?: string;
  managedId?: number;
  preset?: string;
  maskedHost?: string;
  codec?: string | null;
  /** Set when another account shared this camera: view only. */
  sharedBy?: string;
  /** The backend registered this camera's path on MediaMTX. */
  mediamtxReady?: boolean;
}

/** Widget configuration stored in localStorage and synced to backend */
export interface WidgetConfig {
  id: string;
  w: number;
}

/** Widget width values: 1 = half, 2 = two-thirds, 3 = full */
export type WidgetWidth = 1 | 2 | 3;

/** User session data returned from /profile/sessions API */
export interface UserSession {
  id: number;
  session_id: string;
  device_label: string;
  user_agent: string | null;
  ip_address: string;
  is_active: boolean;
  last_activity: string | null;
  created_at: string | null;
}

/** Parsed browser and OS info from a User-Agent string */
export interface ParsedUA {
  browser: string;
  os: string;
  isMobile: boolean;
}
