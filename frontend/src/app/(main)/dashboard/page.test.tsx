import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import DashboardPage from './page';

// The widgets themselves are not what this file is about. Keeping the cards
// off-screen (isNear=false) means the page renders its sortable shells and the
// summary line without importing a single widget module or fetching data.
vi.mock('@/hooks/useNearViewport', () => ({
  useNearViewport: () => ({ ref: { current: null }, isNear: false }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ profileLoaded: true }),
}));

vi.mock('@/lib/i18n/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string) => key,
    // Thai is this suite's language; `{count}` still has to interpolate, or the
    // summary line reads as the raw template.
    tr: (th: string, _en: string, vars?: Record<string, string | number>) =>
      vars
        ? Object.entries(vars).reduce(
            (text, [name, value]) => text.split(`{${name}}`).join(String(value)),
            th,
          )
        : th,
  }),
}));

vi.mock('@/components/ui/PageHeader', () => ({
  usePageHeading: () => ({ current: null }),
}));

const layout = vi.hoisted(() => ({
  widgets: [
    { id: 'notes', w: 1 },
    { id: 'calc', w: 1 },
  ],
  visibleWidgetIds: ['notes', 'calc'],
}));

vi.mock('@/hooks/useDashboardLayout', () => ({
  widgetNames: { notes: 'โน้ตด่วน', calc: 'คิดราคา' },
  widgetDescriptions: { notes: 'รายการงาน', calc: 'คำนวณราคา' },
  DASHBOARD_VIEWS: [{ id: 'all', label: 'ทั้งหมด' }],
  VIEW_WIDGET_PRESETS: { all: null },
  useDashboardLayout: () => ({
    widgets: layout.widgets,
    visibleWidgetIds: layout.visibleWidgetIds,
    user: { name: 'สมชาย' },
    defaultWidgets: layout.widgets,
    persistLayout: vi.fn(),
    handleResize: vi.fn(),
    toggleWidgetVisibility: vi.fn(),
    resetToDefaultLayout: vi.fn(),
    currentView: 'all',
    setCurrentView: vi.fn(),
    applyRolePreset: vi.fn(),
  }),
}));

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: ReactNode }) => <>{children}</>,
  KeyboardSensor: class {},
  PointerSensor: class {},
  closestCenter: () => null,
  useSensor: () => ({}),
  useSensors: () => [],
}));

vi.mock('@dnd-kit/sortable', () => ({
  arrayMove: <T,>(items: T[]) => items,
  SortableContext: ({ children }: { children: ReactNode }) => <>{children}</>,
  sortableKeyboardCoordinates: () => ({}),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => undefined,
    transform: null,
    transition: null,
    isDragging: false,
  }),
  rectSortingStrategy: {},
  verticalListSortingStrategy: {},
}));

vi.mock('@dnd-kit/utilities', () => ({
  CSS: { Translate: { toString: () => undefined } },
}));

vi.mock('@/components/Layout/PullToRefresh', () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/Onboarding/GettingStartedCard', () => ({ default: () => null }));
vi.mock('@/components/Dashboard/WidgetManagerDialog', () => ({ default: () => null }));

describe('/dashboard', () => {
  it('renders the enabled widgets in the saved order', () => {
    render(<DashboardPage />);

    expect(screen.getByText('แสดง 2 วิดเจ็ต')).toBeDefined();
    const notes = document.querySelector('[data-widget-id="notes"]');
    const calc = document.querySelector('[data-widget-id="calc"]');
    expect(notes).not.toBeNull();
    expect(calc).not.toBeNull();
    // Saved order, not the default: notes is rendered before calc.
    expect(notes!.compareDocumentPosition(calc!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('counts only the visible widgets', () => {
    layout.visibleWidgetIds = ['calc'];

    render(<DashboardPage />);

    expect(screen.getByText('แสดง 1 วิดเจ็ต')).toBeDefined();
    expect(document.querySelector('[data-widget-id="notes"]')).toBeNull();
  });
});
