import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// The hook talks to the auth context and to the API layer; both are mocked so
// these tests exercise the hook's own layout logic in isolation.
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser, updateUser: mockUpdateUser }),
}));

vi.mock('@/lib/api/fetchWithAuth', () => ({
  fetchWithAuth: vi.fn().mockResolvedValue({ ok: true }),
}));

import { useDashboardLayout, dashboardLayoutCacheKeys } from '@/hooks/useDashboardLayout';
import type { WidgetConfig } from '@/types';

let mockUser: { dashboard_layout?: string | null; profile_version?: number } | null = null;
const mockUpdateUser = vi.fn();

const DEFAULT_IDS = [
  'notes',
  'calc',
  'focustimer',
  'calendar',
  'market',
  'finance',
  'watchlist',
  'converter',
  'holidays',
  'weather',
  'oilprice',
  'fuelcalc',
  'epl',
  'qrcode',
];

beforeEach(() => {
  mockUser = null;
  mockUpdateUser.mockClear();
  localStorage.clear();
  vi.clearAllMocks();
});

/** Render the hook and wait for its initialization effect to settle. */
async function renderLayout() {
  const view = renderHook(() => useDashboardLayout());
  await waitFor(() => expect(view.result.current.isClient).toBe(true));
  return view;
}

describe('useDashboardLayout — initialization', () => {
  it('falls back to every default widget with no saved state', async () => {
    const { result } = await renderLayout();

    expect(result.current.widgets.map((w) => w.id)).toEqual(DEFAULT_IDS);
    expect(result.current.visibleWidgetIds).toEqual(DEFAULT_IDS);
  });

  it('restores a saved layout from localStorage when the profile has none', async () => {
    const saved: WidgetConfig[] = [
      { id: 'weather', w: 2 },
      { id: 'qrcode', w: 1 },
    ];
    localStorage.setItem(dashboardLayoutCacheKeys().layout, JSON.stringify(saved));

    const { result } = await renderLayout();

    expect(result.current.widgets).toEqual(expect.arrayContaining(saved));
    // Order is preserved from storage, then the missing defaults are prepended
    // as one group, in default order.
    const missingDefaults = DEFAULT_IDS.filter((id) => !saved.some((s) => s.id === id));
    expect(result.current.widgets.map((w) => w.id)).toEqual([
      ...missingDefaults,
      'weather',
      'qrcode',
    ]);
    expect(result.current.visibleWidgetIds).toContain('weather');
    expect(result.current.visibleWidgetIds).toContain('qrcode');
  });

  it('does not crash on a cached layout that is not a widget list', async () => {
    // A half-written or hand-edited cache used to reach `.filter()` as a plain
    // object and take the dashboard down; entries without a width produced a
    // widget with no grid span.
    localStorage.setItem(
      dashboardLayoutCacheKeys().layout,
      JSON.stringify([{ id: 'weather' }, null, 'qrcode', { w: 2 }]),
    );
    localStorage.setItem(dashboardLayoutCacheKeys().visible, JSON.stringify({ nope: true }));

    const { result } = await renderLayout();

    expect(result.current.widgets).toContainEqual({ id: 'weather', w: 1 });
    expect(result.current.widgets.every((widget) => typeof widget.id === 'string')).toBe(true);
    expect(result.current.visibleWidgetIds).toEqual(DEFAULT_IDS);
  });

  it('prefers the cloud profile layout over localStorage', async () => {
    localStorage.setItem(
      dashboardLayoutCacheKeys().layout,
      JSON.stringify([{ id: 'qrcode', w: 1 }]),
    );
    mockUser = { dashboard_layout: JSON.stringify([{ id: 'weather', w: 3 }]) };

    const { result } = await renderLayout();

    const weather = result.current.widgets.find((w) => w.id === 'weather');
    expect(weather?.w).toBe(3);
  });

  it('reads the object form ({ widgets, visibleWidgetIds })', async () => {
    mockUser = {
      dashboard_layout: JSON.stringify({
        widgets: [{ id: 'oilprice', w: 1 }],
        visibleWidgetIds: ['oilprice'],
      }),
    };

    const { result } = await renderLayout();

    expect(result.current.visibleWidgetIds).toContain('oilprice');
  });

  it('drops the retired digest widget from a previously saved layout', async () => {
    // A profile saved while the daily digest still existed: the id is gone from
    // the registry, but the stored layout and visible list still name it.
    mockUser = {
      dashboard_layout: JSON.stringify({
        widgets: [
          { id: 'digest', w: 2 },
          { id: 'notes', w: 1 },
          { id: 'weather', w: 1 },
        ],
        visibleWidgetIds: ['digest', 'notes', 'weather'],
      }),
    };

    const { result } = await renderLayout();

    // Not rendered at all, so the grid never reserves an empty card for it.
    expect(result.current.widgets.map((w) => w.id)).not.toContain('digest');
    expect(result.current.visibleWidgetIds).not.toContain('digest');

    // The widgets that are still supported keep their saved place and size, and
    // nothing unsupported is left in the list the renderer maps over.
    expect(result.current.widgets).toEqual(
      expect.arrayContaining([{ id: 'notes', w: 1 }, { id: 'weather', w: 1 }]),
    );
    expect(new Set(result.current.widgets.map((w) => w.id))).toEqual(new Set(DEFAULT_IDS));
  });

  it('survives malformed JSON in the profile without throwing', async () => {
    mockUser = { dashboard_layout: '{not valid json' };

    const { result } = await renderLayout();

    expect(result.current.widgets.map((w) => w.id)).toEqual(DEFAULT_IDS);
  });

  it('survives malformed JSON in localStorage without throwing', async () => {
    localStorage.setItem(dashboardLayoutCacheKeys().layout, '<<<broken');

    const { result } = await renderLayout();

    expect(result.current.widgets.map((w) => w.id)).toEqual(DEFAULT_IDS);
  });

  it('ignores the pre-scoping cache so a new account starts from the default order', async () => {
    // Older builds stored one device-wide key. A second account signing in on
    // the same browser used to inherit that arrangement.
    localStorage.setItem(
      'artWorkspaceLayoutV3',
      JSON.stringify([{ id: 'qrcode', w: 3 }]),
    );
    localStorage.setItem('artWorkspaceVisibleWidgets', JSON.stringify(['qrcode']));

    const { result } = await renderLayout();

    expect(result.current.widgets.map((w) => w.id)).toEqual(DEFAULT_IDS);
    expect(result.current.visibleWidgetIds).toEqual(DEFAULT_IDS);
    expect(localStorage.getItem('artWorkspaceLayoutV3')).toBeNull();
  });
});

describe('useDashboardLayout — unsupported widgets', () => {
  it('applies a layout saved on another device while this one is open', async () => {
    mockUser = {
      dashboard_layout: JSON.stringify({
        widgets: [{ id: 'weather', w: 1 }],
        visibleWidgetIds: ['weather'],
      }),
    };
    const { result, rerender } = await renderLayout();
    expect(result.current.visibleWidgetIds).toContain('weather');

    // The second device hid everything except the QR widget and saved that to
    // the profile; this tab has to follow without a reload.
    mockUser = {
      dashboard_layout: JSON.stringify({
        widgets: DEFAULT_IDS.map((id) => ({ id, w: 1 })),
        visibleWidgetIds: ['qrcode'],
      }),
    };
    rerender();

    await waitFor(() => expect(result.current.visibleWidgetIds).toEqual(['qrcode']));
  });

  it('sends the visible list to the profile so the next device sees it', async () => {
    const { result } = await renderLayout();
    const { fetchWithAuth } = await import('@/lib/api/fetchWithAuth');

    vi.useFakeTimers();
    try {
      act(() => result.current.toggleWidgetVisibility('weather'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });

      const calls = vi.mocked(fetchWithAuth).mock.calls;
      const [, init] = calls[calls.length - 1];
      const payload = JSON.parse(String(init?.body));
      const saved = JSON.parse(payload.dashboard_layout);

      expect(saved.visibleWidgetIds).not.toContain('weather');
      // Hidden widgets stay in the ordered list, so a later device can show
      // them again in the same place.
      expect(saved.widgets.map((w: WidgetConfig) => w.id)).toContain('weather');
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a retired widget id from a cloud layout', async () => {
    mockUser = {
      dashboard_layout: JSON.stringify([
        { id: 'weather', w: 1 },
        { id: 'tasks', w: 1 },
      ]),
    };

    const { result } = await renderLayout();

    expect(result.current.widgets.map((w) => w.id)).not.toContain('tasks');
    expect(result.current.visibleWidgetIds).not.toContain('tasks');
  });

  it('re-adds a default widget that is missing from a partial cloud layout', async () => {
    mockUser = { dashboard_layout: JSON.stringify([{ id: 'weather', w: 1 }]) };

    const { result } = await renderLayout();

    // A user who only saved `weather` should still get the other defaults back.
    expect(result.current.widgets.map((w) => w.id).sort()).toEqual([...DEFAULT_IDS].sort());
  });
});

describe('useDashboardLayout — mutations', () => {
  it('handleResize updates only the targeted widget width', async () => {
    const { result } = await renderLayout();

    act(() => result.current.handleResize('weather', 3));

    expect(result.current.widgets.find((w) => w.id === 'weather')?.w).toBe(3);
    expect(result.current.widgets.find((w) => w.id === 'oilprice')?.w).toBe(1);
  });

  it('toggleWidgetVisibility hides a visible widget', async () => {
    const { result } = await renderLayout();
    expect(result.current.visibleWidgetIds).toContain('weather');

    act(() => result.current.toggleWidgetVisibility('weather'));

    expect(result.current.visibleWidgetIds).not.toContain('weather');
  });

  it('toggleWidgetVisibility re-shows a hidden widget', async () => {
    const { result } = await renderLayout();

    act(() => result.current.toggleWidgetVisibility('weather'));
    expect(result.current.visibleWidgetIds).not.toContain('weather');

    act(() => result.current.toggleWidgetVisibility('weather'));
    expect(result.current.visibleWidgetIds).toContain('weather');
  });

  it('refuses to hide the last remaining visible widget', async () => {
    const { result } = await renderLayout();

    // Hide everything except `holidays`. Each toggle must run in its own act()
    // because the hook closes over `visibleWidgetIds` from the current render —
    // batching them into a single act() would reuse stale state.
    for (const id of DEFAULT_IDS.filter((widgetId) => widgetId !== 'holidays')) {
      act(() => result.current.toggleWidgetVisibility(id));
    }
    expect(result.current.visibleWidgetIds).toEqual(['holidays']);

    act(() => result.current.toggleWidgetVisibility('holidays'));

    // The guard must keep at least one widget on the dashboard.
    expect(result.current.visibleWidgetIds).toEqual(['holidays']);
  });

  it('re-adds a widget to the layout when it was toggled back on', async () => {
    const { result } = await renderLayout();

    act(() => result.current.toggleWidgetVisibility('holidays'));
    expect(result.current.visibleWidgetIds).toEqual(
      expect.arrayContaining(['weather', 'oilprice', 'qrcode']),
    );
    expect(result.current.visibleWidgetIds).not.toContain('holidays');
  });
});

describe('useDashboardLayout — persistence', () => {
  it('writes the new layout to localStorage immediately', async () => {
    const { result } = await renderLayout();

    act(() => result.current.handleResize('weather', 2));

    const cached = JSON.parse(
      localStorage.getItem(dashboardLayoutCacheKeys().layout) || '[]',
    );
    expect(cached.find((w: WidgetConfig) => w.id === 'weather')?.w).toBe(2);
  });

  it('debounces the backend sync instead of firing on every keystroke', async () => {
    // Initialize with real timers first — waitFor() would otherwise deadlock
    // against fake ones.
    const { result } = await renderLayout();
    const { fetchWithAuth } = await import('@/lib/api/fetchWithAuth');

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.handleResize('weather', 2);
        result.current.handleResize('weather', 3);
        result.current.handleResize('weather', 4);
      });

      expect(fetchWithAuth).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });

      expect(fetchWithAuth).toHaveBeenCalledTimes(1);
      expect(fetchWithAuth).toHaveBeenCalledWith(
        '/api/v1/profile/dashboard-layout',
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets layout and visibility to defaults when resetToDefaultLayout is called', async () => {
    const { result } = await renderLayout();

    // Change layout and visibility
    act(() => {
      result.current.handleResize('notes', 3);
      result.current.toggleWidgetVisibility('notes');
    });

    expect(result.current.visibleWidgetIds).not.toContain('notes');

    // Reset to defaults
    act(() => {
      result.current.resetToDefaultLayout();
    });

    expect(result.current.widgets.map((w) => w.id)).toEqual(DEFAULT_IDS);
    expect(result.current.visibleWidgetIds).toEqual(DEFAULT_IDS);
  });

  it('supports dashboard views and switching views', async () => {
    const { result } = await renderLayout();

    expect(result.current.currentView).toBe('all');

    act(() => {
      result.current.setCurrentView('finance');
    });

    expect(result.current.currentView).toBe('finance');
  });
  it('applies a role preset layout and filters widgets', async () => {
    const { result } = await renderLayout();

    act(() => {
      result.current.applyRolePreset('minimal');
    });

    expect(result.current.visibleWidgetIds).toEqual(['notes', 'weather', 'oilprice']);
  });

  it('advances base_version from X-Profile-Version and flushes pending save on unmount', async () => {
    mockUser = { profile_version: 3 };
    const { fetchWithAuth } = await import('@/lib/api/fetchWithAuth');
    vi.mocked(fetchWithAuth)
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'X-Profile-Version': '4' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'X-Profile-Version': '5' }),
      } as Response);

    const { result, unmount } = await renderLayout();
    vi.useFakeTimers();
    try {
      act(() => result.current.handleResize('weather', 2));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      const firstBody = JSON.parse(String(vi.mocked(fetchWithAuth).mock.calls[0][1]?.body));
      expect(firstBody.base_version).toBe(3);

      // Queue a second save and unmount before the debounce expires
      act(() => result.current.handleResize('weather', 3));
      unmount();
      await Promise.resolve();

      expect(vi.mocked(fetchWithAuth)).toHaveBeenCalledTimes(2);
      const secondBody = JSON.parse(String(vi.mocked(fetchWithAuth).mock.calls[1][1]?.body));
      expect(secondBody.base_version).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
