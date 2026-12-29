import { useState, useRef, useCallback, useEffect } from 'react';
import { WidgetConfig } from '@/types';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useAuth } from '@/hooks/useAuth';
import { offlineScope } from '@/lib/offline/localStore';

const defaultWidgets: WidgetConfig[] = [
  { id: 'notes', w: 1 },
  { id: 'calc', w: 1 },
  { id: 'focustimer', w: 1 },
  { id: 'calendar', w: 2 },
  { id: 'market', w: 2 },
  { id: 'finance', w: 1 },
  { id: 'watchlist', w: 1 },
  { id: 'converter', w: 1 },
  { id: 'holidays', w: 1 },
  { id: 'weather', w: 1 },
  { id: 'oilprice', w: 1 },
  { id: 'fuelcalc', w: 1 },
  { id: 'epl', w: 1 },
  { id: 'qrcode', w: 1 },
];

export type DashboardView = 'all' | 'daily' | 'work' | 'finance';

export const DASHBOARD_VIEWS: Array<{ id: DashboardView; label: string; labelEn: string }> = [
  { id: 'all', label: 'ทั้งหมด', labelEn: 'All' },
  { id: 'daily', label: 'ประจำวัน', labelEn: 'Daily' },
  { id: 'work', label: 'การทำงาน', labelEn: 'Work' },
  { id: 'finance', label: 'การเงิน & ตลาด', labelEn: 'Finance & markets' },
];

export const VIEW_WIDGET_PRESETS: Record<DashboardView, string[] | null> = {
  all: null,
  daily: ['weather', 'holidays', 'oilprice', 'fuelcalc', 'calendar', 'notes'],
  work: ['notes', 'focustimer', 'calc', 'qrcode', 'calendar'],
  finance: ['finance', 'market', 'watchlist', 'converter', 'oilprice', 'fuelcalc', 'calc'],
};

export interface RolePreset {
  id: string;
  label: string;
  labelEn?: string;
  description: string;
  descriptionEn?: string;
  widgetIds: string[];
}

export const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'executive',
    label: 'ผู้บริหาร & การเงิน',
    labelEn: 'Executive & Finance',
    description: 'รายรับรายจ่าย, ตลาดหุ้น SET, อัตราแลกเปลี่ยน และรายการติดตาม',
    descriptionEn: 'Income & expenses, SET index, exchange rates, and watchlist',
    widgetIds: ['finance', 'market', 'watchlist', 'converter', 'calc'],
  },
  {
    id: 'productivity',
    label: 'การทำงาน & โฟกัส',
    labelEn: 'Work & Focus',
    description: 'โน้ตงานด่วน, โฟกัส Pomodoro, ปฏิทินนัดหมาย และวันหยุดนักขัตฤกษ์',
    descriptionEn: 'Quick notes, Pomodoro timer, calendar, and public holidays',
    widgetIds: ['notes', 'focustimer', 'calendar', 'holidays', 'qrcode'],
  },
  {
    id: 'fieldwork',
    label: 'เดินทาง & ภาคสนาม',
    labelEn: 'Travel & Field',
    description: 'สภาพอากาศ PM 2.5, ราคาน้ำมัน, โน้ตงานด่วน และสร้าง QR Code',
    descriptionEn: 'Weather & PM2.5, fuel prices, quick notes, and QR generator',
    widgetIds: ['weather', 'oilprice', 'fuelcalc', 'notes', 'holidays', 'qrcode'],
  },
  {
    id: 'minimal',
    label: 'มินิมอล (คลีน & รวดเร็ว)',
    labelEn: 'Minimal (Clean & Fast)',
    description: 'โน้ตด่วน, อุณหภูมิ และราคาน้ำมันล่าสุด',
    descriptionEn: 'Quick notes, temperature, and latest fuel prices',
    widgetIds: ['notes', 'weather', 'oilprice'],
  },
];

export const widgetNames: Record<string, string> = {
  notes: 'โน้ตด่วน / To-do วันนี้',
  calc: 'คิดราคา / กำไร',
  focustimer: 'โฟกัส & จับเวลา',
  calendar: 'ปฏิทิน & ตารางนัดหมาย',
  market: 'ค่าเงิน · ทอง · SET',
  holidays: 'วันหยุดนักขัตฤกษ์',
  weather: 'สภาพอากาศ & PM 2.5',
  oilprice: 'ราคาน้ำมัน',
  fuelcalc: 'คำนวณค่าน้ำมัน',
  epl: 'ผลพรีเมียร์ลีก',
  qrcode: 'สร้าง QR Code',
  finance: 'รายรับ – รายจ่ายวันนี้',
  watchlist: 'รายการติดตาม',
  converter: 'แปลงสกุลเงิน',
};

export const widgetDescriptions: Record<string, string> = {
  notes: 'จดรายการที่ต้องทำวันนี้ ติ๊กเสร็จแล้วบันทึกอัตโนมัติ',
  calc: 'คิดราคาขายหลังหักส่วนลด พร้อมกำไรต่อชิ้นและเปอร์เซ็นต์',
  focustimer: 'จับเวลาทำงานสไตล์ Pomodoro พร้อมรอบโฟกัสและช่วงพัก',
  calendar: 'ปฏิทินรายเดือนแสดงวันหยุดไทย พร้อมตารางนัดหมายและเตือนความจำ',
  market: 'อัตราแลกเปลี่ยน ราคาทองคำแท่ง และดัชนี SET',
  holidays: 'ปฏิทินวันหยุดนักขัตฤกษ์ พร้อมระบบนับถอยหลัง',
  weather: 'ตรวจสอบสภาพอากาศ อุณหภูมิ และดัชนีฝุ่น PM 2.5 รายวัน',
  oilprice: 'ติดตามราคาน้ำมันล่าสุดในหน้าแดชบอร์ด',
  fuelcalc: 'คำนวณอัตราสิ้นเปลือง กม./ลิตร บาท/กม. และประเมินค่าน้ำมันต่อทริป',
  epl: 'ผลการแข่งขันพรีเมียร์ลีกนัดล่าสุด พร้อมโปรแกรมนัดถัดไป',
  qrcode: 'เปิดเครื่องมือสร้าง QR Code อย่างรวดเร็ว',
  finance: 'บันทึกรายรับรายจ่ายของวันนี้ พร้อมยอดคงเหลือ',
  watchlist: 'ติดตามหุ้น คริปโต หรือค่าเงินที่สนใจ พร้อมราคาล่าสุด',
  converter: 'แปลงเงินบาทเป็นสกุลอื่นด้วยอัตราอ้างอิงรายวัน',
};

/**
 * Cache keys for the dashboard arrangement, scoped to the signed-in account.
 *
 * The arrangement belongs to an account, not to the browser. Storing it under
 * one device-wide key made every new account inherit the previous one's widget
 * order, hidden widgets and sizes — it looked as if the account had arrived
 * with a dashboard it had never seen. The backend profile stays authoritative;
 * this cache only makes the first paint correct on a slow connection.
 */
export function dashboardLayoutCacheKeys(): { layout: string; visible: string } {
  const scope = offlineScope();
  return {
    layout: `artWorkspaceLayoutV3:${scope}`,
    visible: `artWorkspaceVisibleWidgets:${scope}`,
  };
}

/**
 * Validate a stored/cloud layout before it reaches the grid.
 *
 * Both sources are `JSON.parse` output, which is only as good as what was
 * written: one hand-edited or half-written entry used to crash the dashboard
 * (`.filter`/`.map` on undefined) or render a widget with no width.
 */
function normaliseWidgets(raw: unknown): WidgetConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const { id, w } = item as { id?: unknown; w?: unknown };
    if (typeof id !== 'string' || id.length === 0) return [];
    const width =
      typeof w === 'number' && Number.isFinite(w) ? Math.min(Math.max(Math.round(w), 1), 3) : 1;
    return [{ id, w: width }];
  });
}

function normaliseVisibleIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** Drop the pre-scoping keys so they can never reach another account. */
function dropLegacyLayoutCache(): void {
  try {
    localStorage.removeItem('artWorkspaceLayoutV3');
    localStorage.removeItem('artWorkspaceVisibleWidgets');
  } catch {
    // Private mode: nothing was persisted to begin with.
  }
}

export function useDashboardLayout() {
  const { user, updateUser } = useAuth();
  // Start from the default layout, not an empty grid. `defaultWidgets` is a
  // module constant, so the server and the first client render agree — the page
  // can paint the real dashboard immediately instead of a loading shell, and
  // the saved order replaces it in the init effect below.
  const [widgets, setWidgets] = useState<WidgetConfig[]>(defaultWidgets);
  const [visibleWidgetIds, setVisibleWidgetIds] = useState<string[]>(() =>
    defaultWidgets.map((w) => w.id),
  );
  const [currentView, setCurrentView] = useState<DashboardView>('all');
  const [isClient, setIsClient] = useState(false);
  const hasInitializedRef = useRef(false);
  const initializedUserIdRef = useRef<number | string | null>(null);
  const saveLayoutDebouncedRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPayloadRef = useRef<string | null>(null);
  const profileVersionRef = useRef<number | undefined>(user?.profile_version);

  useEffect(() => {
    if (typeof user?.profile_version === 'number') {
      profileVersionRef.current = user.profile_version;
    }
  }, [user?.profile_version]);

  useEffect(() => {
    const onVersion = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        profileVersionRef.current = next;
      }
    };
    window.addEventListener('workspace:profile-version', onVersion);
    return () => {
      window.removeEventListener('workspace:profile-version', onVersion);
    };
  }, []);

  // Track the latest layout string the USER (not the cloud echo) wrote, so
  // the init effect below can tell "cloud was just updated by me" apart from
  // "cloud was updated on another device".
  const localLayoutRef = useRef<string | null>(null);

  const sendLayout = useCallback(
    async (payload: string) => {
      try {
        const body: { dashboard_layout: string; base_version?: number } = {
          dashboard_layout: payload,
        };
        if (typeof profileVersionRef.current === 'number') {
          body.base_version = profileVersionRef.current;
        }
        const res = await fetchWithAuth('/api/v1/profile/dashboard-layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          console.error('Failed to sync dashboard layout to backend: HTTP', res.status);
          return;
        }
        const savedVer = res.headers?.get?.('X-Profile-Version');
        const nextVersion =
          savedVer && Number.isFinite(Number(savedVer))
            ? Number(savedVer)
            : typeof profileVersionRef.current === 'number'
              ? profileVersionRef.current + 1
              : undefined;
        if (nextVersion !== undefined) {
          profileVersionRef.current = nextVersion;
          window.dispatchEvent(
            new CustomEvent('workspace:profile-version', { detail: nextVersion }),
          );
        }
        localLayoutRef.current = payload;
        updateUser(
          nextVersion !== undefined
            ? { dashboard_layout: payload, profile_version: nextVersion }
            : { dashboard_layout: payload },
        );
      } catch (err) {
        console.error('Failed to sync dashboard layout to backend:', err);
      }
    },
    [updateUser],
  );

  useEffect(() => {
    return () => {
      if (saveLayoutDebouncedRef.current) {
        clearTimeout(saveLayoutDebouncedRef.current);
        saveLayoutDebouncedRef.current = null;
        if (pendingPayloadRef.current) {
          const payload = pendingPayloadRef.current;
          pendingPayloadRef.current = null;
          void sendLayout(payload);
        }
      }
    };
  }, [sendLayout]);

  // Track the layout state in a ref so drag/resize handlers mutate the CURRENT
  // layout even when React has not re-rendered between rapid interactions.
  // Handlers now read from the ref (source of truth at call time) and write
  // back to both — eliminating the stale-state race during rapid drags/resizes.
  const widgetsRef = useRef<WidgetConfig[]>(defaultWidgets);
  const visibleIdsRef = useRef<string[]>(defaultWidgets.map((w) => w.id));

  const applyLayout = useCallback((nextWidgets: WidgetConfig[], nextVisible: string[]) => {
    widgetsRef.current = nextWidgets;
    visibleIdsRef.current = nextVisible;
    setWidgets(nextWidgets);
    setVisibleWidgetIds(nextVisible);
  }, []);

  // Cloud sync helper
  const persistLayout = useCallback(
    (newLayout: WidgetConfig[], newVisibleIds: string[]) => {
      applyLayout(newLayout, newVisibleIds);

      const payload = JSON.stringify({
        widgets: newLayout,
        visibleWidgetIds: newVisibleIds,
      });

      // 1. Fast local cache, keyed by account (see dashboardLayoutCacheKeys)
      const cacheKeys = dashboardLayoutCacheKeys();
      try {
        localStorage.setItem(cacheKeys.layout, JSON.stringify(newLayout));
        localStorage.setItem(cacheKeys.visible, JSON.stringify(newVisibleIds));
      } catch {}

      // 2. Debounced backend sync
      if (saveLayoutDebouncedRef.current) clearTimeout(saveLayoutDebouncedRef.current);
      pendingPayloadRef.current = payload;
      saveLayoutDebouncedRef.current = setTimeout(() => {
        saveLayoutDebouncedRef.current = null;
        pendingPayloadRef.current = null;
        void sendLayout(payload);
      }, 400);
    },
    [applyLayout, sendLayout],
  );

  // Initialize layout from user profile (cloud) or local storage
  useEffect(() => {
    setIsClient(true);
    const currentUserId = user?.id ?? null;
    if (initializedUserIdRef.current !== currentUserId) {
      initializedUserIdRef.current = currentUserId;
      hasInitializedRef.current = false;
      localLayoutRef.current = null;
    }
    if (hasInitializedRef.current) {
      // After the first init: only re-run when the cloud value is genuinely NEW
      // (i.e. another device changed the layout). The echo of our own save
      // (identical string) must NOT reset state — it used to wipe an in-flight
      // drag/resize that happened during the 400ms debounce window.
      if (!user?.dashboard_layout || user.dashboard_layout === localLayoutRef.current) {
        return;
      }
    }

    let loadedWidgets = defaultWidgets;
    let loadedVisible = defaultWidgets.map((w) => w.id);
    let foundCloud = false;

    if (user?.dashboard_layout) {
      try {
        const parsed: unknown = JSON.parse(user.dashboard_layout);
        // Two shapes exist: the current envelope and the older bare array.
        const cloudWidgets = Array.isArray(parsed)
          ? normaliseWidgets(parsed)
          : normaliseWidgets((parsed as { widgets?: unknown } | null)?.widgets);
        if (cloudWidgets.length > 0) {
          loadedWidgets = cloudWidgets;
          loadedVisible = cloudWidgets.map((widget) => widget.id);
          foundCloud = true;
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const cloudVisible = normaliseVisibleIds(
            (parsed as { visibleWidgetIds?: unknown }).visibleWidgetIds,
          );
          if (cloudVisible.length > 0) loadedVisible = cloudVisible;
        }
      } catch {}
    }

    if (!foundCloud) {
      dropLegacyLayoutCache();
      const cacheKeys = dashboardLayoutCacheKeys();
      const savedVisible = localStorage.getItem(cacheKeys.visible);
      if (savedVisible) {
        try {
          // Only a real array may replace the defaults: anything else is a
          // corrupt cache and treating it as "nothing visible" hid widgets.
          const parsedVisible: unknown = JSON.parse(savedVisible);
          if (Array.isArray(parsedVisible)) {
            loadedVisible = normaliseVisibleIds(parsedVisible);
          }
        } catch {}
      }

      const savedLayout = localStorage.getItem(cacheKeys.layout);
      if (savedLayout) {
        try {
          const cachedWidgets = normaliseWidgets(JSON.parse(savedLayout));
          if (cachedWidgets.length > 0) {
            loadedWidgets = cachedWidgets;
          }
        } catch {}
      }
    }

    // Remove widgets that are no longer supported before restoring the layout.
    // This also cleans up the retired personal-task widget from saved profiles.
    const supportedWidgetIds = new Set(defaultWidgets.map((widget) => widget.id));
    loadedWidgets = loadedWidgets.filter((widget) => supportedWidgetIds.has(widget.id));
    loadedVisible = loadedVisible.filter((widgetId) => supportedWidgetIds.has(widgetId));

    // Ensure newly added default widgets exist in loadedWidgets. They are
    // prepended as one group, in default order, so a release that adds several
    // widgets does not show them in reverse.
    const existingWidgetIds = new Set(loadedWidgets.map((w) => w.id));
    const missingDefaults = defaultWidgets.filter((dw) => !existingWidgetIds.has(dw.id));
    if (missingDefaults.length > 0) {
      loadedWidgets = [...missingDefaults, ...loadedWidgets];
      loadedVisible = [
        ...missingDefaults.map((dw) => dw.id).filter((id) => !loadedVisible.includes(id)),
        ...loadedVisible,
      ];
    }

    // A corrupt/empty visibility cache must not hide widgets that the layout
    // still contains: "nothing visible" reads as a broken dashboard.
    if (loadedVisible.length === 0) {
      loadedVisible = loadedWidgets.map((widget) => widget.id);
    }

    applyLayout(loadedWidgets, loadedVisible);
    hasInitializedRef.current = true;
  }, [user?.id, user?.dashboard_layout, applyLayout]);

  const handleResize = (id: string, newWidth: number) => {
    // Read the ref, not React state: rapid successive resizes within one render
    // batch would otherwise each start from the same stale array and lose the
    // earlier writes.
    const updated = widgetsRef.current.map((w) => (w.id === id ? { ...w, w: newWidth } : w));
    persistLayout(updated, visibleIdsRef.current);
  };

  const toggleWidgetVisibility = (id: string) => {
    let newVisible: string[];
    let newWidgets = [...widgetsRef.current];
    if (!newWidgets.some((w) => w.id === id)) {
      const defaultW = defaultWidgets.find((w) => w.id === id);
      newWidgets.push(defaultW || { id, w: 1 });
    }

    if (visibleIdsRef.current.includes(id)) {
      if (visibleIdsRef.current.length <= 1) return;
      newVisible = visibleIdsRef.current.filter((vId) => vId !== id);
    } else {
      newVisible = [...visibleIdsRef.current, id];
    }
    persistLayout(newWidgets, newVisible);
  };

  const applyRolePreset = useCallback(
    (presetId: string) => {
      const preset = ROLE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const currentWidgets = widgetsRef.current;
      const ordered = [
        ...currentWidgets.filter((w) => preset.widgetIds.includes(w.id)),
        ...currentWidgets.filter((w) => !preset.widgetIds.includes(w.id)),
      ];
      for (const id of preset.widgetIds) {
        if (!ordered.some((w) => w.id === id)) {
          const defaultW = defaultWidgets.find((w) => w.id === id);
          ordered.unshift(defaultW || { id, w: 1 });
        }
      }
      persistLayout(ordered, preset.widgetIds);
    },
    [persistLayout],
  );

  const resetToDefaultLayout = useCallback(() => {
    const resetLayout = [...defaultWidgets];
    const resetVisible = defaultWidgets.map((w) => w.id);
    persistLayout(resetLayout, resetVisible);
  }, [persistLayout]);

  return {
    widgets,
    visibleWidgetIds,
    isClient,
    user,
    defaultWidgets,
    persistLayout,
    handleResize,
    toggleWidgetVisibility,
    resetToDefaultLayout,
    applyRolePreset,
    currentView,
    setCurrentView,
  };
}
