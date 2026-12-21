'use client';

import { playBellSound } from '@/utils/sound';

export interface Notification {
  id: string;
  type: 'holiday' | 'weather' | 'oilprice' | 'system';
  level: 'info' | 'warning' | 'danger';
  title: string;
  body: string;
  at: Date;
}

type Listener = (notifications: Notification[]) => void;
const listeners = new Set<Listener>();
let store: Notification[] = [];

export function getNotificationsSnapshot(): Notification[] {
  return [...store];
}

export function pushNotifications(items: Notification[], options?: { silent?: boolean }) {
  const known = new Set(store.map((n) => n.id));
  const map = new Map(store.map((n) => [n.id, n]));
  items.forEach((n) => map.set(n.id, n));
  store = Array.from(map.values())
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 30);
  // Only a genuinely new entry rings, not a re-push of the same holiday alert.
  if (!options?.silent && items.some((item) => !known.has(item.id))) playBellSound();
  listeners.forEach((fn) => fn([...store]));
}

export function clearNotificationStore() {
  store = [];
  listeners.forEach((fn) => fn([]));
}

export function dismissNotificationFromStore(id: string) {
  store = store.filter((n) => n.id !== id);
  listeners.forEach((fn) => fn([...store]));
}

if (typeof window !== 'undefined') {
  window.addEventListener('auth-logout', () => {
    clearNotificationStore();
  });
}

/*
 * Late-subscriber guarantee: replay the current store so a remounted bell
 * renders existing events immediately instead of flashing empty.
 */
export function subscribeNotifications(listener: Listener): () => void {
  listeners.add(listener);
  listener([...store]);
  return () => listeners.delete(listener);
}
