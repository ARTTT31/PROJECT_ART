'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { translateText } from '@/lib/i18n/translate';
import { showToast } from '@/utils/sweetalert';

export interface UseWebPushReturn {
  isSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  isSubscribed: boolean;
  isLoading: boolean;
  isTesting: boolean;
  subscribe: () => Promise<boolean>;
  unsubscribe: () => Promise<boolean>;
  sendTestNotification: () => Promise<boolean>;
}

function urlBase64ToUint8Array(base64String: string): BufferSource {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray as unknown as BufferSource;
}

/** Register the browser's current push subscription with the server. */
async function registerWithServer(reg: ServiceWorkerRegistration): Promise<boolean> {
  const vapidRes = await fetchWithAuth('/api/v1/profile/web-push/vapid-key');
  if (!vapidRes.ok) return false;
  const vapidData = (await vapidRes.json()) as { public_key?: string };
  if (!vapidData.public_key) return false;

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidData.public_key),
    });
  }

  const p256dh = sub.getKey('p256dh');
  const auth = sub.getKey('auth');
  const toBase64 = (key: ArrayBuffer | null) =>
    key ? btoa(String.fromCharCode.apply(null, Array.from(new Uint8Array(key)))) : '';

  const res = await fetchWithAuth('/api/v1/profile/web-push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: { p256dh: toBase64(p256dh), auth: toBase64(auth) },
    }),
  });
  return res.ok;
}

// Two cards on the notifications tab ask for this status at the same time, so
// the request is shared instead of fired twice. Only requests in flight are
// folded together; the next mount asks again.
let statusRequest: Promise<boolean | null> | null = null;

async function currentPushEndpoint(): Promise<string> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return '';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager?.getSubscription();
    return sub?.endpoint ?? '';
  } catch {
    return '';
  }
}

function fetchSubscriptionStatus(): Promise<boolean | null> {
  if (!statusRequest) {
    statusRequest = currentPushEndpoint()
      .then((endpoint) => {
        const query = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
        return fetchWithAuth(`/api/v1/profile/web-push${query}`);
      })
      .then(async (res) => {
        if (!res.ok) return null;
        const body = (await res.json()) as {
          device_subscribed?: boolean;
          has_subscription?: boolean;
        };
        return Boolean(body.device_subscribed ?? body.has_subscription);
      })
      .catch(() => null)
      .finally(() => {
        statusRequest = null;
      });
  }
  return statusRequest;
}

export function useWebPush(): UseWebPushReturn {
  const [isSupported, setIsSupported] = useState<boolean>(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  // The repair runs at most once per mount: a failed attempt must not turn into
  // a loop of subscribe/unsubscribe against the push service.
  const repairAttemptedRef = useRef(false);
  // Once the user explicitly subscribes/unsubscribes, an in-flight mount check
  // must not overwrite that newer state with an older server answer.
  const userMutatedRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const supported =
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;

    setIsSupported(supported);

    if (!supported) {
      setPermission('unsupported');
      setIsLoading(false);
      return;
    }

    setPermission(Notification.permission);

    let isMounted = true;

    /**
     * Re-register a device the server no longer knows about.
     *
     * A subscription is pruned when the push service rejects it (403 after a
     * VAPID key rotation, 404/410 when the browser dropped it). The browser copy
     * still exists, so nothing in the UI looked wrong — the switch read "พร้อมส่ง"
     * while every morning briefing failed silently. Recreating the subscription
     * with the key the server uses now is the only way an old-key subscription
     * can start delivering again, and it needs no user gesture once permission is
     * already granted.
     */
    async function repairMissingSubscription() {
      if (repairAttemptedRef.current) return;
      if (Notification.permission !== 'granted') return;
      repairAttemptedRef.current = true;

      try {
        const reg = await navigator.serviceWorker.ready;
        const local = await reg.pushManager.getSubscription();
        // No local subscription means the user turned it off here on purpose.
        if (!local) return;

        try {
          await local.unsubscribe();
        } catch {
          // A subscription that cannot be dropped is still worth re-registering.
        }

        if (await registerWithServer(reg)) {
          if (isMounted) setIsSubscribed(true);
        }
      } catch {
        // Offline or blocked: the next visit tries again.
      }
    }

    async function checkSubscription() {
      try {
        const serverKnowsThisDevice = await fetchSubscriptionStatus();
        if (serverKnowsThisDevice === null || !isMounted || userMutatedRef.current) return;
        setIsSubscribed(serverKnowsThisDevice);
        if (!serverKnowsThisDevice) await repairMissingSubscription();
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    checkSubscription();
    return () => {
      isMounted = false;
    };
  }, []);

  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!isSupported) {
      showToast(
        translateText(
          'เบราว์เซอร์นี้ไม่รองรับ Web Push Notification',
          'This browser does not support Web Push Notifications',
        ),
        'warning',
      );
      return false;
    }

    try {
      setIsLoading(true);
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== 'granted') {
        showToast(
          translateText(
            'คุณยังไม่ได้อนุญาตการแจ้งเตือนจากเบราว์เซอร์',
            'Browser notifications are not allowed yet',
          ),
          'warning',
        );
        return false;
      }

      const reg = await navigator.serviceWorker.ready;
      if (!reg.pushManager) {
        throw new Error(
          translateText(
            'เบราว์เซอร์นี้ไม่รองรับ Web Push Notification',
            'This browser does not support Web Push Notifications',
          ),
        );
      }

      // Start from a clean subscription: an existing one may be bound to an older
      // VAPID key, which the push service rejects.
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        try {
          await existing.unsubscribe();
        } catch (unsubErr) {
          console.warn('Could not reset stale push subscription:', unsubErr);
        }
      }

      if (!(await registerWithServer(reg))) {
        throw new Error(
          translateText(
            'ไม่สามารถบันทึกการสมัครรับแจ้งเตือนได้',
            'Could not save notification subscription',
          ),
        );
      }

      userMutatedRef.current = true;
      setIsSubscribed(true);
      showToast(
        translateText(
          'เปิดรับการแจ้งเตือนบนเบราว์เซอร์สำเร็จ',
          'Browser notifications enabled',
        ),
        'success',
      );
      return true;
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : translateText(
              'เกิดข้อผิดพลาดในการเปิดแจ้งเตือน',
              'Could not enable notifications',
            );
      showToast(msg, 'error');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [isSupported]);

  const unsubscribe = useCallback(async (): Promise<boolean> => {
    try {
      setIsLoading(true);
      let endpoint = '';
      if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager?.getSubscription();
          if (sub) {
            endpoint = sub.endpoint;
            await sub.unsubscribe();
          }
        } catch {
          // Ignore error on client unsub
        }
      }

      const res = await fetchWithAuth('/api/v1/profile/web-push', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: endpoint ? JSON.stringify({ endpoint }) : undefined,
      });

      if (!res.ok) {
        throw new Error(
          translateText(
            'ไม่สามารถยกเลิกการแจ้งเตือนได้',
            'Could not disable notifications',
          ),
        );
      }

      userMutatedRef.current = true;
      setIsSubscribed(false);
      showToast(
        translateText(
          'ยกเลิกการรับแจ้งเตือนบนเบราว์เซอร์แล้ว',
          'Browser notifications disabled',
        ),
        'info',
      );
      return true;
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : translateText('เกิดข้อผิดพลาดในการยกเลิก', 'Could not unsubscribe');
      showToast(msg, 'error');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const sendTestNotification = useCallback(async (): Promise<boolean> => {
    if (!isSupported) {
      showToast(
        translateText(
          'เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน',
          'This browser does not support notifications',
        ),
        'warning',
      );
      return false;
    }

    if (Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        showToast(
          translateText(
            'กรุณาอนุญาตการแจ้งเตือนจากเบราว์เซอร์ก่อนทดสอบ',
            'Please allow browser notifications before testing',
          ),
          'warning',
        );
        return false;
      }
    }

    try {
      setIsTesting(true);
      const res = await fetchWithAuth('/api/v1/profile/web-push/test', {
        method: 'POST',
      });

      if (!res.ok) {
        throw new Error(
          translateText(
            'ส่งการแจ้งเตือนทดสอบไม่สำเร็จ',
            'Failed to send test notification',
          ),
        );
      }

      const resData = await res.json();
      const notif = resData.notification || {
        title: 'Workspace',
        body: translateText('ทดสอบการแจ้งเตือนสำเร็จ!', 'Test notification succeeded!'),
        url: '/dashboard',
      };

      // If the backend sent real push via FCM/APNs, the SW will handle it.
      // If not sent via push service (e.g. simulated or offline), trigger local fallback:
      if (!resData.sent_via_push_service) {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(notif.title, {
            body: notif.body,
            icon: '/icons/icon-192x192.png',
            badge: '/icons/icon-192x192.png',
            data: { url: notif.url },
          });
        } else {
          new Notification(notif.title, {
            body: notif.body,
            icon: '/icons/icon-192x192.png',
          });
        }
      }

      showToast(
        translateText(
          'ส่งการแจ้งเตือนทดสอบเรียบร้อยแล้ว',
          'Test notification sent',
        ),
        'success',
      );
      return true;
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : translateText(
              'ไม่สามารถแสดงการแจ้งเตือนได้',
              'Could not display notification',
            );
      showToast(msg, 'error');
      return false;
    } finally {
      setIsTesting(false);
    }
  }, [isSupported]);

  return {
    isSupported,
    permission,
    isSubscribed,
    isLoading,
    isTesting,
    subscribe,
    unsubscribe,
    sendTestNotification,
  };
}
