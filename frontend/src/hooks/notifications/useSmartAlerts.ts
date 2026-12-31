'use client';

import { useEffect, useState } from 'react';
import { buildHolidayDiff, companyHolidayItems, type CompanyHolidayInput } from '@/utils/holidays';
import { readPreferences } from '@/hooks/usePreferences';
import { dashboardLayoutCacheKeys } from '@/hooks/useDashboardLayout';
import { readWorkspaceSnapshot } from '@/lib/widgetSnapshot';
import { translateText } from '@/lib/i18n/translate';
import { pushNotifications, type Notification } from '@/lib/notifications/store';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';

const DISMISSED_STORAGE_KEY = 'artNotificationDismissedV2';

interface UseSmartAlertsOptions {
  userId: number | undefined;
  role: string | undefined;
  twoFactorEnabled: boolean | undefined;
}

/**
 * Generates local smart alerts (holidays, weather, fuel prices, welcome) and
 * admin-only pending sign-up alerts, and pushes them into the notification store.
 */
export function useSmartAlerts({ userId, role, twoFactorEnabled }: UseSmartAlertsOptions) {
  // Personal holiday calendar imported by this account.
  // The bundled public list is not used here either, so the bell never warns
  // about a day this account did not save.
  const [companyHolidays, setCompanyHolidays] = useState<CompanyHolidayInput[]>([]);
  useEffect(() => {
    if (!userId) {
      setCompanyHolidays([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/planner/holidays');
        if (!res.ok) return;
        const body = await res.json();
        const years = (body?.years ?? {}) as Record<string, CompanyHolidayInput[]>;
        const flat = Object.values(years).flatMap((items) =>
          Array.isArray(items) ? items : [],
        );
        if (!cancelled) setCompanyHolidays(flat);
      } catch {
        // Offline: the bell simply has no holiday alerts this session.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // ── Smart Notifications Generator ──────────────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const smartAlerts: Notification[] = [];
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    let dismissedSet = new Set<string>();
    try {
      const dismissedRaw = localStorage.getItem(DISMISSED_STORAGE_KEY);
      if (dismissedRaw) dismissedSet = new Set(JSON.parse(dismissedRaw));
    } catch {
      // Corrupt storage: nothing is treated as dismissed.
    }

    // Respect widgets the user turned off on the dashboard.
    let enabledWidgets: Set<string> | null = null;
    try {
      const visibleRaw = localStorage.getItem(dashboardLayoutCacheKeys().visible);
      if (visibleRaw) {
        const parsed: unknown = JSON.parse(visibleRaw);
        if (Array.isArray(parsed)) {
          enabledWidgets = new Set(parsed.filter((id): id is string => typeof id === 'string'));
        }
      }
    } catch {
      // Ignore corrupt cache: fall back to generating alerts normally.
    }
    const isWidgetEnabled = (id: string) => enabledWidgets === null || enabledWidgets.has(id);

    // 1. Workspace holiday alert — skipped when the account muted holidays in
    // the notification settings card or disabled the holidays widget.
    const holidaysWithDiff =
      readPreferences().holidayAlerts && isWidgetEnabled('holidays')
        ? buildHolidayDiff(companyHolidayItems(today.getFullYear(), companyHolidays), today)
        : [];

    const nextHoliday = holidaysWithDiff.find((h) => h.daysLeft >= 0);
    if (nextHoliday) {
      if (nextHoliday.daysLeft === 0) {
        const id = `holiday-today-${nextHoliday.id}`;
        if (!dismissedSet.has(id)) {
          smartAlerts.push({
            id,
            type: 'holiday',
            level: 'info',
            title: translateText(
              'วันนี้เป็นวันหยุดนักขัตฤกษ์: {title} 🎉',
              'Public holiday today: {title} 🎉',
              { title: nextHoliday.title },
            ),
            body: translateText(
              'สุขสันต์วันหยุด ขอให้พักผ่อนอย่างมีความสุขครับ',
              'Happy holiday! Enjoy your day off.',
            ),
            at: now,
          });
        }
      } else if (nextHoliday.daysLeft <= 7) {
        const id = `holiday-upcoming-${nextHoliday.id}-${nextHoliday.daysLeft}`;
        if (!dismissedSet.has(id)) {
          smartAlerts.push({
            id,
            type: 'holiday',
            level: 'info',
            title: translateText(
              'ใกล้ถึงวันหยุด: {title} 🏖️',
              'Upcoming holiday: {title} 🏖️',
              { title: nextHoliday.title },
            ),
            body: translateText(
              'อีก {days} วัน จะถึงวันหยุด ({dayOfWeek} {day} {month})',
              'In {days} days ({dayOfWeek} {day} {month})',
              {
                days: nextHoliday.daysLeft,
                dayOfWeek: nextHoliday.dayOfWeek,
                day: nextHoliday.day,
                month: nextHoliday.monthName,
              },
            ),
            at: now,
          });
        }
      }
    }

    // 2. Check Weather & Air Quality Alert. Both halves come from the same
    // snapshot resolver the widgets write to, so the cache keys and their
    // parsing live in one place (finding U14).
    try {
      const weatherSnapshot = isWidgetEnabled('weather') ? readWorkspaceSnapshot().weather : null;
      if (weatherSnapshot) {
        const pm25 = weatherSnapshot.pm25;
        const rainProb = weatherSnapshot.rainProb;
        const cityName = weatherSnapshot.cityName;

        if (typeof pm25 === 'number') {
          if (pm25 >= 75) {
            const id = `weather-pm25-critical-${dayKey}`;
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'danger',
                title: translateText(
                  'วิกฤตฝุ่น PM 2.5 ใน{city} ระดับสีแดง 🔴',
                  'Critical PM2.5 in {city} 🔴',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 พุ่งสูงถึง {pm25} µg/m³ ส่งผลกระทบต่อสุขภาพอย่างยิ่ง ควรสวมหน้ากาก N95 และหลีกเลี่ยงกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³ (unhealthy). Wear an N95 mask and avoid outdoor activity.',
                  { pm25 },
                ),
                at: now,
              });
            }
          } else if (pm25 >= 37.6) {
            const id = `weather-pm25-high-${dayKey}`;
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'warning',
                title: translateText(
                  'แจ้งเตือนฝุ่น PM 2.5 ใน{city} ระดับสีส้ม 🟠',
                  'High PM2.5 alert in {city} 🟠',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 อยู่ที่ {pm25} µg/m³ เริ่มมีผลกระทบต่อสุขภาพ กลุ่มเสี่ยงควรลดระยะเวลาทำกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³. Sensitive groups should limit outdoor activity.',
                  { pm25 },
                ),
                at: now,
              });
            }
          } else if (pm25 <= 15) {
            const id = `weather-pm25-good-${dayKey}`;
            if (!dismissedSet.has(id)) {
              smartAlerts.push({
                id,
                type: 'weather',
                level: 'info',
                title: translateText(
                  'คุณภาพอากาศใน{city}อยู่ในเกณฑ์ดีมาก 🌿',
                  'Great air quality in {city} 🌿',
                  { city: cityName },
                ),
                body: translateText(
                  'ค่าฝุ่น PM 2.5 อยู่ที่ {pm25} µg/m³ อากาศบริสุทธิ์ เหมาะกับการทำกิจกรรมกลางแจ้ง',
                  'PM2.5 is {pm25} µg/m³ — clean air, great for outdoor activities.',
                  { pm25 },
                ),
                at: now,
              });
            }
          }
        }

        if (typeof rainProb === 'number' && rainProb >= 60) {
          const id = `weather-rain-high-${dayKey}`;
          if (!dismissedSet.has(id)) {
            smartAlerts.push({
              id,
              type: 'weather',
              level: 'warning',
              title: translateText(
                'โอกาสเกิดฝนตกสูง {prob}% 🌧️',
                'High rain chance ({prob}%) 🌧️',
                { prob: rainProb },
              ),
              body: translateText(
                'พยากรณ์อากาศระบุว่ามีโอกาสเกิดฝนตกสูง อย่าลืมพกร่มก่อนออกจากอาคาร',
                'Forecast shows high rain probability — remember an umbrella.',
              ),
              at: now,
            });
          }
        }
      }
    } catch {
      // Snapshot unavailable: no weather alerts this run.
    }

    // 3. Check Oil Price Adjustments Alert — same snapshot resolver as above.
    try {
      const oilSnapshot = isWidgetEnabled('oilprice') ? readWorkspaceSnapshot().oil : null;
      if (oilSnapshot) {
        const changed = oilSnapshot.changes;

        if (changed.length > 0) {
          const bangkokToday = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Bangkok',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(now);
          const id = `oil-change-${oilSnapshot.updateDate || bangkokToday}`;
          if (!dismissedSet.has(id)) {
            const hasUp = changed.some((c) => c.diff > 0);
            const unit = translateText('บาท', 'THB');
            const summary = changed
              .slice(0, 3)
              .map((c) => `${c.name} ${c.diff > 0 ? '+' : ''}${c.diff} ${unit}`)
              .join(', ');

            smartAlerts.push({
              id,
              type: 'oilprice',
              level: hasUp ? 'warning' : 'info',
              title: `${translateText('แจ้งเตือนการปรับราคาน้ำมัน', 'Fuel price update')} ${hasUp ? '📈' : '📉'}`,
              body: translateText(
                'ราคาน้ำมันมีการเปลี่ยนแปลง: {summary}',
                'Fuel prices updated: {summary}',
                {
                  summary: `${summary}${changed.length > 3 ? translateText(' และอื่นๆ', ' and more') : ''}`,
                },
              ),
              at: now,
            });
          }
        }
      }
    } catch {
      // Snapshot unavailable: no oil alerts this run.
    }

    // 4. System Welcome Notification — show only once (respect dismissed)
    const sysId = 'system-workspace-ready';
    if (!dismissedSet.has(sysId)) {
      // Also check if already shown this session via sessionStorage to avoid re-showing on soft navigations
      const shownThisSession =
        typeof sessionStorage !== 'undefined' && sessionStorage.getItem(sysId);
      if (!shownThisSession) {
        smartAlerts.push({
          id: sysId,
          type: 'system',
          level: 'info',
          title: translateText('ระบบพร้อมใช้งาน ✨', 'Workspace ready ✨'),
          body: translateText(
            'คุณสามารถปรับแต่ง จัดเรียงวิดเจ็ต และตั้งค่าลิงก์ด่วนได้ตามต้องการ',
            'Customize your widgets and quick links anytime.',
          ),
          at: now,
        });
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(sysId, '1');
        }
      }
    }

    if (smartAlerts.length > 0) {
      pushNotifications(smartAlerts);
    }
  }, [companyHolidays]);

  // Server-side events: an admin opening the app should see sign-up requests
  // waiting for a decision, even before the next WebSocket broadcast.
  useEffect(() => {
    // Admin endpoints require 2FA; asking before it is enabled would only
    // produce a 403 in the console.
    if (role !== 'admin' || twoFactorEnabled !== true) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/users/pending?skip=0&limit=100');
        if (!res.ok) return;
        const total = Number.parseInt(res.headers.get('X-Total-Count') ?? '', 10);
        const body = (await res.json()) as unknown;
        const count = Number.isFinite(total)
          ? total
          : Array.isArray(body)
            ? body.length
            : 0;
        if (cancelled || count <= 0) return;

        pushNotifications([
          {
            id: `admin-pending-${count}`,
            type: 'system',
            level: 'warning',
            title: translateText(
              'มีคำขอสมัครใหม่รออนุมัติ {count} รายการ',
              '{count} pending sign-up requests',
              { count },
            ),
            body: translateText(
              'เปิดหน้าจัดการผู้ใช้เพื่อตรวจสอบและอนุมัติสมาชิกใหม่',
              'Open Admin to review and approve new members',
            ),
            at: new Date(),
          },
        ]);
      } catch {
        // An offline bell is not worth surfacing as an error.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [role, twoFactorEnabled]);
}
