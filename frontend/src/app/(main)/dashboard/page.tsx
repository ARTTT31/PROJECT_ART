'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  Check,
  GripHorizontal,
  Minus,
  SlidersHorizontal,
} from 'lucide-react';
import { WidgetConfig } from '@/types';
import ErrorBoundary from '@/components/ErrorBoundary';
import PullToRefresh from '@/components/Layout/PullToRefresh';
import { getGreetingPair, type GreetingPair } from '@/utils/greeting';
import { usePageHeading } from '@/components/ui/PageHeader';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { useIosContextMenu, type IosContextMenuItem } from '@/components/ui/IosContextMenu';
import { hapticTap } from '@/utils/haptics';
import GettingStartedCard from '@/components/Onboarding/GettingStartedCard';
import WidgetManagerDialog from '@/components/Dashboard/WidgetManagerDialog';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import dynamic from 'next/dynamic';
import {
  WeatherSkeleton,
  HolidaySkeleton,
  OilPriceSkeleton,
  QRCodeSkeleton,
  QuickNotesSkeleton,
  PriceCalcSkeleton,
  MarketSkeleton,
  ListWidgetSkeleton,
} from '@/components/Widgets/Skeletons';

const OilPriceWidget = dynamic(() => import('@/components/Widgets/OilPriceWidget'), {
  ssr: false,
  loading: () => <OilPriceSkeleton />,
});
const FuelCalcWidget = dynamic(() => import('@/components/Widgets/FuelCalcWidget'), {
  ssr: false,
  loading: () => <PriceCalcSkeleton />,
});
const QRCodeWidget = dynamic(() => import('@/components/Widgets/QRCodeWidget'), {
  ssr: false,
  loading: () => <QRCodeSkeleton />,
});
const WeatherWidget = dynamic(() => import('@/components/Widgets/WeatherWidget'), {
  ssr: false,
  loading: () => <WeatherSkeleton />,
});
const HolidayWidget = dynamic(() => import('@/components/Widgets/HolidayWidget'), {
  ssr: false,
  loading: () => <HolidaySkeleton />,
});
const QuickNotesWidget = dynamic(() => import('@/components/Widgets/QuickNotesWidget'), {
  ssr: false,
  loading: () => <QuickNotesSkeleton />,
});
const PriceCalcWidget = dynamic(() => import('@/components/Widgets/PriceCalcWidget'), {
  ssr: false,
  loading: () => <PriceCalcSkeleton />,
});
const MarketWidget = dynamic(() => import('@/components/Widgets/MarketWidget'), {
  ssr: false,
  loading: () => <MarketSkeleton />,
});
const FinanceWidget = dynamic(() => import('@/components/Widgets/FinanceWidget'), {
  ssr: false,
  loading: () => <ListWidgetSkeleton />,
});
const WatchlistWidget = dynamic(() => import('@/components/Widgets/WatchlistWidget'), {
  ssr: false,
  loading: () => <ListWidgetSkeleton />,
});
const CurrencyConverterWidget = dynamic(() => import('@/components/Widgets/CurrencyConverterWidget'), {
  ssr: false,
  loading: () => <ListWidgetSkeleton />,
});
const FocusTimerWidget = dynamic(() => import('@/components/Widgets/FocusTimerWidget'), {
  ssr: false,
  loading: () => <PriceCalcSkeleton />,
});
const CalendarWidget = dynamic(() => import('@/components/Widgets/CalendarWidget'), {
  ssr: false,
  loading: () => <HolidaySkeleton />,
});
const PremierLeagueWidget = dynamic(() => import('@/components/Widgets/PremierLeagueWidget'), {
  ssr: false,
  loading: () => <ListWidgetSkeleton />,
});

import { useDashboardLayout, widgetNames, widgetDescriptions, DASHBOARD_VIEWS, VIEW_WIDGET_PRESETS } from '@/hooks/useDashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { WIDGET_DESCRIPTION_KEYS, WIDGET_NAME_KEYS } from '@/lib/i18n/messages';
import { widgetColSpan } from '@/utils/widgetGrid';
import { useNearViewport } from '@/hooks/useNearViewport';

// ── Col-span helper ──────────────────────────────────────────────────────────
// Lives in utils/widgetGrid so the breakpoints are pinned by a test.

// ── Inline error fallback ────────────────────────────────────────────────────

function WidgetErrorFallback({
  name,
  error,
  reset,
}: {
  name: string;
  error: Error;
  reset: () => void;
}) {
  const { tr } = useI18n();
  const isChunkError =
    error?.name === 'ChunkLoadError' || error?.message?.includes('Failed to load chunk');
  return (
    <div className="flex h-full min-h-[300px] w-full flex-col items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-6">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--danger-soft)]">
        <AlertTriangle className="h-6 w-6 text-[var(--danger-ink)]" aria-hidden="true" />
      </div>
      <div className="text-center">
        <p className="text-[15px] font-semibold text-[var(--ink)]">
          {tr('วิดเจ็ต {name} ไม่พร้อมใช้งาน', 'Widget {name} is unavailable', { name })}
        </p>
        <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
          {isChunkError
            ? tr('มีการอัปเดตเวอร์ชันใหม่ กรุณารีเฟรชหน้าเว็บ', 'A new version is available. Please refresh.')
            : tr('ไม่สามารถโหลดข้อมูลวิดเจ็ตนี้ได้ในขณะนี้', 'Could not load this widget right now.')}
        </p>
        <button
          onClick={() => {
            if (isChunkError && typeof window !== 'undefined') {
              window.location.reload();
            } else {
              reset();
            }
          }}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped-2)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-all duration-200 hover:bg-[var(--surface-chip)] active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {isChunkError ? tr('รีเฟรชหน้าเว็บ', 'Refresh page') : tr('ลองใหม่อีกครั้ง', 'Try again')}
        </button>
      </div>
    </div>
  );
}

// ── Deferred content placeholder ─────────────────────────────────────────────
// Off-screen cards render the same skeleton their dynamic() import would show,
// so the card's height and the grid span stay stable while nothing mounts.

function WidgetSkeleton({ id }: { id: string }) {
  switch (id) {
    case 'weather':
      return <WeatherSkeleton />;
    case 'holidays':
    case 'calendar':
      return <HolidaySkeleton />;
    case 'oilprice':
      return <OilPriceSkeleton />;
    case 'qrcode':
      return <QRCodeSkeleton />;
    case 'notes':
      return <QuickNotesSkeleton />;
    case 'calc':
    case 'focustimer':
    case 'fuelcalc':
      return <PriceCalcSkeleton />;
    case 'market':
      return <MarketSkeleton />;
    default:
      return <ListWidgetSkeleton />;
  }
}

// ── Sortable widget wrapper ──────────────────────────────────────────────────

function SortableWidget({
  widget,
  index,
  onResize,
  editMode = false,
  hasEdited = false,
  onHide,
  canHide = true,
  onArrange,
}: {
  widget: WidgetConfig;
  index: number;
  onResize: (id: string, newWidth: number) => void;
  editMode?: boolean;
  hasEdited?: boolean;
  onHide?: (id: string) => void;
  canHide?: boolean;
  onArrange?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
  });
  // Only the children are deferred: the sortable node, the drag handle and the
  // grid span stay mounted, so reordering and keyboard sorting keep working.
  const { ref: contentRef, isNear } = useNearViewport<HTMLDivElement>();
  const { t, tr } = useI18n();
  const widgetLabel = (id: string) =>
    WIDGET_NAME_KEYS[id] ? t(WIDGET_NAME_KEYS[id]) : (widgetNames[id] ?? id);

  const menuItems: IosContextMenuItem[] = [];
  if (onHide && canHide) {
    menuItems.push({
      key: 'hide',
      label: t('menu.hideWidget'),
      icon: Minus,
      onSelect: () => onHide(widget.id),
    });
  }
  if (onArrange) {
    menuItems.push({
      key: 'arrange',
      label: t('menu.arrangeWidgets'),
      icon: GripHorizontal,
      onSelect: onArrange,
    });
  }

  const contextMenu = useIosContextMenu({
    items: menuItems,
    ariaLabel: t('menu.context.aria'),
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    // Only transform is animated (dnd-kit's own transition wins while sorting).
    // `all` used to animate width/height too, which made the card look like it
    // shifted whenever anything inside it changed size.
    transition: transition || (isDragging ? 'none' : 'transform 0.3s ease'),
    opacity: isDragging ? 0.9 : 1,
    zIndex: isDragging ? 50 : 1,
    scale: isDragging ? '1.015' : '1', // Subtle iOS lift when dragging
    filter: isDragging ? 'drop-shadow(0 18px 36px rgba(15, 23, 42, 0.16))' : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      data-widget-id={widget.id}
      style={style}
      className={`group relative min-w-0 self-stretch ${widgetColSpan(widget.w)}`}
    >
      <div
        ref={contentRef}
        onContextMenu={contextMenu.triggerProps.onContextMenu}
        className={`${hasEdited ? '' : 'widget-enter '}h-full ${editMode && !isDragging ? 'ios-jiggle' : ''}`}
        style={
          hasEdited && !editMode
            ? undefined
            : { animationDelay: editMode ? `${(index % 4) * -65}ms` : `${index * 70}ms` }
        }
      >
        {/* iOS Edit Mode remove badge (top-left) */}
        {editMode && onHide && canHide && (
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onHide(widget.id);
            }}
            aria-label={tr('ซ่อนวิดเจ็ต {name}', 'Hide widget {name}', {
              name: widgetLabel(widget.id),
            })}
            className="small-control absolute -left-2 -top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--surface-chip-2)] text-[var(--ink)] ring-1 ring-[var(--hairline-strong)] transition-transform active:scale-[0.9]"
          >
            <Minus size={14} aria-hidden="true" />
          </button>
        )}

        {/* Drag handle — positioned just above the card's top border on touch
            screens so it never collides with Thai ascenders/tone marks in the
            widget title; always visible in Edit Mode or on hover/focus on desktop. */}
        <div className="pointer-events-none absolute inset-x-0 -top-2 z-10 flex justify-center">
          <button
            {...attributes}
            {...listeners}
            type="button"
            aria-label={t('dashboard.moveWidget', { name: widgetLabel(widget.id) })}
            title={tr('ลากเพื่อจัดลำดับ', 'Drag to reorder')}
            className={`pointer-events-auto flex cursor-grab touch-none items-center justify-center rounded-full p-1.5 text-[var(--ink-tertiary)] transition-opacity duration-150 hover:opacity-100 active:cursor-grabbing active:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] ${
              editMode ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span className="liquid-glass-pill flex h-[14px] w-10 items-center justify-center gap-[3px] rounded-full transition-colors hover:text-[var(--ink)]">
              <span className="h-[3px] w-[3px] rounded-full bg-current" />
              <span className="h-[3px] w-[3px] rounded-full bg-current" />
              <span className="h-[3px] w-[3px] rounded-full bg-current" />
            </span>
          </button>
        </div>

        {/* Widget content — mounted when the card nears the viewport */}
        {!isNear && <WidgetSkeleton id={widget.id} />}
        {isNear && (
          <>
        {widget.id === 'notes' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('notes')} error={err} reset={reset} />
            )}
          >
            <QuickNotesWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'calc' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('calc')} error={err} reset={reset} />
            )}
          >
            <PriceCalcWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'focustimer' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('focustimer')} error={err} reset={reset} />
            )}
          >
            <FocusTimerWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'calendar' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('calendar')} error={err} reset={reset} />
            )}
          >
            <CalendarWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'market' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('market')} error={err} reset={reset} />
            )}
          >
            <MarketWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'holidays' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('holidays')} error={err} reset={reset} />
            )}
          >
            <HolidayWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'weather' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('weather')} error={err} reset={reset} />
            )}
          >
            <WeatherWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'oilprice' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('oilprice')} error={err} reset={reset} />
            )}
          >
            <OilPriceWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'fuelcalc' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('fuelcalc')} error={err} reset={reset} />
            )}
          >
            <FuelCalcWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'epl' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('epl')} error={err} reset={reset} />
            )}
          >
            <PremierLeagueWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'finance' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('finance')} error={err} reset={reset} />
            )}
          >
            <FinanceWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'watchlist' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('watchlist')} error={err} reset={reset} />
            )}
          >
            <WatchlistWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
        {widget.id === 'converter' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('converter')} error={err} reset={reset} />
            )}
          >
            <CurrencyConverterWidget
              width={widget.w}
              onResize={(newSize) => onResize(widget.id, newSize)}
            />
          </ErrorBoundary>
        )}
        {widget.id === 'qrcode' && (
          <ErrorBoundary
            fallback={(err, reset) => (
              <WidgetErrorFallback name={widgetLabel('qrcode')} error={err} reset={reset} />
            )}
          >
            <QRCodeWidget width={widget.w} onResize={(newSize) => onResize(widget.id, newSize)} />
          </ErrorBoundary>
        )}
          </>
        )}
      </div>
      {contextMenu.menu}
    </div>
  );
}

// ── Dashboard page ───────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { profileLoaded, updateUser } = useAuth();
  const {
    widgets,
    visibleWidgetIds,
    user,
    defaultWidgets,
    persistLayout,
    handleResize,
    toggleWidgetVisibility,
    resetToDefaultLayout,
    currentView,
    setCurrentView,
    applyRolePreset,
  } = useDashboardLayout();
  const { t, tr } = useI18n();

  // The greeting is this page's large title; the app header shows the compact
  // "แดชบอร์ด" once it scrolls away.
  const headingRef = usePageHeading(t('page.dashboard.title'));

  // Widget titles and descriptions are translated here so the saved layout keeps
  // its stable ids; the Thai maps stay as the fallback for unknown widgets.
  const widgetLabel = (id: string) =>
    WIDGET_NAME_KEYS[id] ? t(WIDGET_NAME_KEYS[id]) : (widgetNames[id] ?? id);
  const widgetDescription = (id: string) =>
    WIDGET_DESCRIPTION_KEYS[id] ? t(WIDGET_DESCRIPTION_KEYS[id]) : (widgetDescriptions[id] ?? '');

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [hasEdited, setHasEdited] = useState(false);
  const [greeting, setGreeting] = useState<GreetingPair>(getGreetingPair);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;

    const actionWidgetMap: Record<string, string> = {
      'quick-note': 'notes',
      'oil-prices': 'oilprice',
      'fuel-calc': 'fuelcalc',
    };
    const widgetId = actionWidgetMap[action] ?? action;
    const shouldFocusNote = widgetId === 'notes';

    let attempts = 0;
    const maxAttempts = 12;
    let timer: number | null = null;

    const tryScroll = () => {
      const safeId =
        typeof window.CSS?.escape === 'function'
          ? window.CSS.escape(widgetId)
          : widgetId.replace(/[^a-zA-Z0-9_-]/g, '');
      const target = safeId ? document.querySelector(`[data-widget-id="${safeId}"]`) : null;
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (shouldFocusNote) {
          window.dispatchEvent(new Event('workspace:focus-quick-note'));
        }
        return;
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        timer = window.setTimeout(tryScroll, 150);
      }
    };

    timer = window.setTimeout(tryScroll, 150);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    window.dispatchEvent(new CustomEvent('workspace:refresh'));
    try {
      const res = await fetchWithAuth('/api/v1/profile/me');
      if (res.ok) {
        const fresh = await res.json();
        if (fresh && typeof fresh === 'object') {
          updateUser?.(fresh);
        }
      }
    } catch {
      // Offline or transient error: widgets still refresh via the event above.
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }, [updateUser]);

  // Only the hour matters to the greeting, so the timer just refreshes the pair;
  // `tr()` picks the language at render time.
  useEffect(() => {
    setGreeting(getGreetingPair());
    const timer = setInterval(() => {
      setGreeting(getGreetingPair());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = widgets.findIndex((w) => w.id === active.id);
    const newIndex = widgets.findIndex((w) => w.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const newLayout = arrayMove(widgets, oldIndex, newIndex);
    persistLayout(newLayout, visibleWidgetIds);
  };

  const viewPreset = VIEW_WIDGET_PRESETS[currentView];
  const visibleWidgets = widgets.filter(
    (w) => visibleWidgetIds.includes(w.id) && (!viewPreset || viewPreset.includes(w.id)),
  );

  // ── Render ───────────────────────────────────────────────────────────────
  // This renders on the first paint instead of waiting for the session and the
  // saved layout: `useDashboardLayout` starts from the default layout (the same
  // array on the server and the client), so the shell and the cards are already
  // in the HTML and a reload never shows a page of loading placeholders. The
  // saved order and the user's name fill in once the profile resolves.

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      {/* ── Apple HIG Hero Welcome Banner ───────────────────────────────── */}
      <section
        aria-label={tr('การทักทายและสถานะประจำวัน', 'Greeting and daily overview')}
        className="liquid-glass-surface relative mb-6 overflow-hidden rounded-[22px] p-6 sm:p-7"
      >
        {/* Stacked on phones: side by side, the widget button squeezed the
            greeting into a narrow column and Thai broke mid-phrase
            ("สวัสดีตอน / เย็น,") on 360-390px screens. */}
        <div className="relative z-10 flex flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <h1
              ref={headingRef}
              // The greeting is derived from the viewer's clock, which the server
              // cannot know; the name arrives with the profile right after
              // hydration, so the server markup is the final shape minus the name.
              suppressHydrationWarning
              className="text-apple-title2 font-semibold text-[var(--ink)] sm:text-apple-title1"
            >
              {tr(greeting.th, greeting.en)}
              {user && (
                <>
                  ,{' '}
                  <span className="text-[var(--accent-text)]">
                    {/* `name` is what the profile card edits (and what the server
                        writes into display_name), so it leads the fallback chain:
                        reading display_name first showed a stale name after a
                        rename until the page was reloaded. */}
                    {user.name || user.display_name || user.username || user.email}
                  </span>
                </>
              )}{' '}
              👋
            </h1>
            <p className="text-[13px] font-medium text-[var(--ink-muted)]">
              {tr('ภาพรวมข้อมูลสำคัญของคุณสำหรับวันนี้', 'A glance at what matters today')}
            </p>
          </div>

          {/* Widget actions sit in the greeting card, above the grid they
              manage. */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setHasEdited(true);
                setEditMode((v) => !v);
              }}
              aria-pressed={editMode}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95] ${
                editMode
                  ? 'bg-[var(--accent)] text-white'
                  : 'liquid-glass-pill text-[var(--ink)] hover:text-[var(--accent-text)]'
              }`}
            >
              {editMode ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <GripHorizontal
                  className="h-3.5 w-3.5 text-[var(--ink-secondary)]"
                  aria-hidden="true"
                />
              )}
              {editMode ? tr('เสร็จสิ้น', 'Done') : tr('จัดเรียง', 'Edit')}
            </button>
            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              data-testid="manage-widgets-button"
              className="liquid-glass-pill inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] transition-all duration-150 hover:text-[var(--accent-text)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95]"
              aria-label={tr('จัดการวิดเจ็ต', 'Manage widgets')}
            >
              <SlidersHorizontal
                className="h-3.5 w-3.5 text-[var(--ink-secondary)]"
                aria-hidden="true"
              />
              {tr('จัดการวิดเจ็ต', 'Manage widgets')}
            </button>
          </div>
        </div>

        {/* Dashboard View Segmented Pills. No divider under the greeting: the
            header used to stack three bands (title, action, filters) and read
            as two cards in one. */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          {/* Horizontal scrollable pill strip on narrow phones; sliding SegmentedControl on sm+ */}
          <div className="liquid-glass-well flex w-full items-center gap-1 overflow-x-auto rounded-full p-1 pr-6 sm:hidden [mask-image:linear-gradient(to_right,black_0%,black_88%,transparent_100%)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {DASHBOARD_VIEWS.map((v) => {
              const active = currentView === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    if (!active) hapticTap();
                    setCurrentView(v.id);
                  }}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all duration-150 active:scale-[0.95] ${
                    active
                      ? 'liquid-glass-pill text-[var(--accent-text)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tr(v.label, v.labelEn)}
                </button>
              );
            })}
          </div>
          <div className="hidden sm:block">
            <SegmentedControl
              label={t('dashboard.view.aria')}
              value={currentView}
              onChange={setCurrentView}
              options={DASHBOARD_VIEWS.map((v) => ({
                value: v.id,
                label: tr(v.label, v.labelEn),
              }))}
            />
          </div>
          <span className="text-[12px] font-medium text-[var(--ink-muted)]">
            {tr('แสดง {count} วิดเจ็ต', 'Showing {count} widgets', { count: visibleWidgets.length })}
          </span>
        </div>
      </section>

      <GettingStartedCard user={user} profileLoaded={profileLoaded} />

      {editMode && (
        <p className="mb-3 rounded-apple-md border border-[var(--accent-border)] bg-[var(--accent-soft-weak)] px-3.5 py-2 text-[12px] font-medium text-[var(--accent-text)]">
          {tr(
            'ลากที่มุมการ์ดเพื่อจัดลำดับ หรือแตะปุ่มตาเพื่อซ่อน',
            'Drag the edge grip to reorder, or tap the eye icon to hide.',
          )}
        </p>
      )}

      {/* ── Widget grid ─────────────────────────────────────────────────── */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={visibleWidgets.map((w) => w.id)}
          strategy={rectSortingStrategy}
        >
          {/* No `auto-rows-fr`: that forced every row to match the tallest one
              (the market widget with its chart), stretching the short cards far
              past their content. `items-stretch` still keeps the cards inside a
              single row equal height. */}
          <div
            data-widget-grid
            className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-12"
          >
            {visibleWidgets.map((widget, index) => (
              <SortableWidget
                key={widget.id}
                widget={widget}
                index={index}
                onResize={handleResize}
                editMode={editMode}
                hasEdited={hasEdited}
                onHide={toggleWidgetVisibility}
                canHide={visibleWidgetIds.length > 1}
                onArrange={() => setEditMode(true)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {/* ── Widget manager modal ─────────────────────────────────────────── */}
      <WidgetManagerDialog
        open={showConfigModal}
        onOpenChange={setShowConfigModal}
        widgets={defaultWidgets}
        visibleWidgetIds={visibleWidgetIds}
        onToggle={toggleWidgetVisibility}
        onApplyPreset={applyRolePreset}
        onReset={resetToDefaultLayout}
        label={widgetLabel}
        description={widgetDescription}
      />    </PullToRefresh>
  );
}
