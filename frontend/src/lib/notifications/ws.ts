'use client';

import { fetchWithAuth } from '@/lib/api/fetchWithAuth';

export const WS_PATH = '/api/v1/ws/notifications';
export const WS_TICKET_PATH = '/api/v1/ws/ticket';

/**
 * WebSocket endpoint for the notification feed.
 *
 * Priority: an explicit `NEXT_PUBLIC_WS_URL`, then the API origin derived from
 * `NEXT_PUBLIC_API_URL`, then this origin (the Next.js `/api` rewrite forwards
 * the upgrade).
 */
export function resolveNotificationsWsUrl(location: { protocol: string; host: string }) {
  const explicit = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (explicit) return `${explicit.replace(/\/+$/, '')}${WS_PATH}`;

  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (apiUrl) return `${apiUrl.replace(/\/+$/, '').replace(/^http/, 'ws')}${WS_PATH}`;

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${WS_PATH}`;
}

/** Whether the socket would leave this origin (requiring a one-time ticket). */
export function isCrossOriginSocket(url: string, location: { host: string }) {
  try {
    return new URL(url).host !== location.host;
  } catch {
    return true;
  }
}

/** Trade the session cookie for a one-time handshake ticket. */
export async function fetchWsTicket(): Promise<string | null> {
  try {
    const res = await fetchWithAuth(WS_TICKET_PATH, { method: 'POST' });
    if (!res.ok) return null;
    const body = (await res.json()) as { ticket?: unknown };
    return typeof body.ticket === 'string' && body.ticket ? body.ticket : null;
  } catch {
    return null;
  }
}
