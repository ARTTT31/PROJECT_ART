/**
 * Which profile tab a `?tab=`/`#hash` link asks for.
 */

export type ProfileTabKey =
  | 'profile'
  | 'security'
  | 'appearance'
  | 'notifications'
  | 'workspace';

const TAB_ALIASES: Record<string, ProfileTabKey> = {
  profile: 'profile',
  account: 'profile',
  security: 'security',
  password: 'security',
  appearance: 'appearance',
  preferences: 'appearance',
  menu: 'appearance',
  notifications: 'notifications',
  alerts: 'notifications',
  workspace: 'workspace',
  admin: 'workspace',
};

/** Null when the link names nothing this page knows (keep the current tab). */
export function resolveProfileLocation(
  search: string,
  hash: string,
): ProfileTabKey | null {
  const requested = new URLSearchParams(search).get('tab') || hash.replace('#', '');
  const key = requested.trim().toLowerCase();
  if (!key) return null;

  return TAB_ALIASES[key] ?? null;
}
