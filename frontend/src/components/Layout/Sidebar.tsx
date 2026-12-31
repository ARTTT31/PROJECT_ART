'use client';

import { useState, useEffect, useRef, type ReactElement } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { LogOut, ExternalLink, Sparkles, X } from 'lucide-react';
import {
  QUICK_LINK_ENVIRONMENT_LABELS,
  isExternalUrl,
  isQuickLinkVisible,
  newQuickLinkId,
  parseQuickLinks,
  quickLinkEnvironmentOptions,
  resolveQuickLinkUrl,
  type QuickLink,
} from '@/utils/quickLinks';
import { QuickLinkIcon } from '@/components/QuickLinkIcon';
import { useQuickLinkEnvironment } from '@/hooks/useQuickLinkEnvironment';
import {
  dismissQuickLinkSuggestion,
  findQuickLinkSuggestion,
  recordPageVisit,
  type PageVisits,
} from '@/utils/quickLinkSuggestions';
import { persistQuickLinks } from '@/lib/api/quickLinks';
import { useAuth } from '@/hooks/useAuth';
import {
  parseMainMenuConfig,
  MAIN_MENU_ICON_MAP,
  MAIN_MENU_STORAGE_KEY,
  MainMenuItemConfig,
} from '@/utils/mainMenu';
import { canAccessPage } from '@/utils/accessiblePages';
import { useEnabledPages, type PageSwitch } from '@/hooks/useEnabledPages';
import { AuthUser } from '@/types';
import { useBranding } from '@/context/BrandingContext';
import {
  DEFAULT_WORKSPACE_TAGLINE_EN,
  DEFAULT_WORKSPACE_TAGLINE_TH,
} from '@/lib/branding/defaults';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { MENU_LABEL_KEYS } from '@/lib/i18n/messages';

interface SidebarProps {
  isOpen: boolean;
  isCollapsed?: boolean;
  onClose: () => void;
  user: AuthUser | null;
  onLogout: () => void;
}

interface MenuItem {
  id?: string;
  name: string;
  href: string;
  icon: ReactElement;
  external?: boolean;
  isWip?: boolean;
  wipLabel?: string;
  /** Environment chip + switcher for links that offer more than one target. */
  environments?: { label: string; onCycle: () => void };
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

export default function Sidebar({
  isOpen,
  isCollapsed = false,
  onClose,
  user,
  onLogout,
}: SidebarProps) {
  const pathname = usePathname();
  const { companyName, companyTagline, brandLogoUrl } = useBranding();
  const { updateUser } = useAuth();
  const { t, tr } = useI18n();
  // The untouched default tagline is product copy, not a name the workspace
  // chose, so English has to see it in English.
  const tagline =
    !companyTagline || companyTagline === DEFAULT_WORKSPACE_TAGLINE_TH
      ? tr(DEFAULT_WORKSPACE_TAGLINE_TH, DEFAULT_WORKSPACE_TAGLINE_EN)
      : companyTagline;
  const enabledPages = useEnabledPages();

  // The account's config wins: it is the value that travels between devices.
  // localStorage is only a fast first paint / offline fallback.
  const resolveMenu = () => {
    if (user?.main_menu) return parseMainMenuConfig(user.main_menu);
    if (typeof window === 'undefined') return parseMainMenuConfig(null);
    return parseMainMenuConfig(localStorage.getItem(MAIN_MENU_STORAGE_KEY));
  };

  // Start from the default menu and let the effect below apply the saved one.
  // Reading localStorage in this initializer made the server render the default
  // order and the client render the saved one, which is a hydration mismatch
  // (React #418) on every signed-in page.
  const [mainMenuConfig, setMainMenuConfig] = useState<MainMenuItemConfig[]>(() =>
    parseMainMenuConfig(null),
  );

  useEffect(() => {
    setMainMenuConfig(resolveMenu());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.main_menu]);

  // Pages this browser opened, used to offer "save this page as a shortcut".
  const [visits, setVisits] = useState<PageVisits>({});
  const [hiddenSuggestions, setHiddenSuggestions] = useState<string[]>([]);

  useEffect(() => {
    if (!pathname) return;
    setVisits(recordPageVisit(pathname));
  }, [pathname]);

  // Listen for changes from Profile Page
  useEffect(() => {
    const handleMenuUpdate = () => {
      const saved = localStorage.getItem(MAIN_MENU_STORAGE_KEY);
      setMainMenuConfig(parseMainMenuConfig(saved));
    };
    window.addEventListener('art-main-menu-updated', handleMenuUpdate);
    window.addEventListener('storage', handleMenuUpdate);
    return () => {
      window.removeEventListener('art-main-menu-updated', handleMenuUpdate);
      window.removeEventListener('storage', handleMenuUpdate);
    };
  }, []);

  const quickLinks = parseQuickLinks(user?.quick_links);

  // An in-app quick link obeys the same page gate as the main menu. A bookmark
  // in the browser cannot know this account may not open /camera — a shortcut
  // that lives inside the workspace has no excuse.
  const visibleQuickLinks = quickLinks.filter((ql) => isQuickLinkVisible(ql, user));
  const { get: getEnvironment, select: selectEnvironment } = useQuickLinkEnvironment();

  const quickLinkSection: MenuSection | null =
    visibleQuickLinks.length > 0
      ? {
          title: t('nav.section.quickLinks'),
          items: visibleQuickLinks.map((ql) => {
            const options = quickLinkEnvironmentOptions(ql);
            const selected = getEnvironment(ql.id);
            const target = resolveQuickLinkUrl(ql, selected);
            return {
              id: ql.id,
              name: ql.label,
              href: target,
              external: isExternalUrl(target),
              environments:
                options.length > 1
                  ? {
                      label: QUICK_LINK_ENVIRONMENT_LABELS[selected],
                      onCycle: () => {
                        const index = options.findIndex((option) => option.key === selected);
                        selectEnvironment(ql.id, options[(index + 1) % options.length].key);
                      },
                    }
                  : undefined,
              icon: (
                <QuickLinkIcon
                  icon={ql.icon}
                  url={target}
                  size={20}
                  color={ql.color || undefined}
                />
              ),
            };
          }),
        }
      : null;

  // "You keep opening this page" — offered only for pages that are not already
  // one click away in the enabled menu.
  const suggestion = findQuickLinkSuggestion({
    visits,
    links: quickLinks,
    mainMenu: mainMenuConfig,
    dismissed: hiddenSuggestions,
  });

  const closeSuggestion = (path: string) =>
    setHiddenSuggestions((previous) => [...previous, path]);

  const handleAcceptSuggestion = async () => {
    if (!suggestion) return;
    const next: QuickLink = {
      id: newQuickLinkId(),
      label: suggestion.label,
      url: suggestion.path,
      icon: suggestion.icon,
    };
    const raw = await persistQuickLinks([...quickLinks, next]);
    if (!raw) return;
    updateUser({ quick_links: raw });
    closeSuggestion(suggestion.path);
  };

  const handleDismissSuggestion = () => {
    if (!suggestion) return;
    dismissQuickLinkSuggestion(suggestion.path);
    closeSuggestion(suggestion.path);
  };

  // Active Main Menu Items based on user configuration. The same rule (and the
  // same parser) as the server-side gate in app/api/dependencies.py.
  // The saved config only orders the menu now; whether an item shows at all is
  // decided by the account's grant and the workspace page switches in /admin,
  // so a stale `enabled: false` from the old per-user toggle cannot hide a page.
  const enabledMainItems = mainMenuConfig.filter((item) => {
    // Admin-only pages (e.g. the activity log) never appear for regular accounts.
    if (item.adminOnly && user?.role !== 'admin') return false;
    // Two gates: the account's own grant, and whether the workspace has the
    // page open at all (the admin page-switch card).
    // Unknown ids stay open, the same rule the backend applies. Never read the
    // browser copy here: this runs on the server too, and a client-only read is
    // a hydration mismatch.
    const pageSwitch = enabledPages.find((p: PageSwitch) => p.id === item.id);
    const enabled = pageSwitch ? pageSwitch.enabled : true;
    return canAccessPage(user, item.id) && enabled;
  });

  // Track desktop breakpoint so hidden drawer/rail gets `inert` + `aria-hidden`
  // and Tab focus can never jump into off-screen navigation links.
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const isSidebarHidden = isDesktop ? isCollapsed : !isOpen;

  // Mobile drawer swipe-left-to-dismiss gesture & sliding active pill
  const asideRef = useRef<HTMLElement>(null);
  const navListRef = useRef<HTMLUListElement>(null);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    deltaX: number;
    active: boolean;
    dragging: boolean;
  }>({
    startX: 0,
    startY: 0,
    deltaX: 0,
    active: false,
    dragging: false,
  });
  const [activePill, setActivePill] = useState<{ top: number; height: number } | null>(null);

  const handleTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    if (!isOpen || window.innerWidth >= 1024) return;
    const touch = event.touches[0];
    swipeRef.current = {
      startX: touch?.clientX ?? 0,
      startY: touch?.clientY ?? 0,
      deltaX: 0,
      active: true,
      dragging: false,
    };
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLElement>) => {
    if (!swipeRef.current.active || !asideRef.current) return;
    const touch = event.touches[0];
    const rawDeltaX = (touch?.clientX ?? 0) - swipeRef.current.startX;
    const rawDeltaY = (touch?.clientY ?? 0) - swipeRef.current.startY;
    if (!swipeRef.current.dragging) {
      if (Math.abs(rawDeltaX) <= Math.abs(rawDeltaY)) return;
      swipeRef.current.dragging = true;
    }
    const delta = Math.min(0, rawDeltaX);
    swipeRef.current.deltaX = delta;
    asideRef.current.style.transition = 'none';
    asideRef.current.style.transform = `translateX(${delta}px)`;
  };

  const handleTouchEnd = () => {
    if (!swipeRef.current.active || !asideRef.current) return;
    const shouldClose = swipeRef.current.dragging && swipeRef.current.deltaX < -65;
    asideRef.current.style.transition = '';
    asideRef.current.style.transform = '';
    swipeRef.current.active = false;
    swipeRef.current.dragging = false;
    swipeRef.current.deltaX = 0;
    if (shouldClose) onClose();
  };

  const mainMenuItemsSection: MenuSection = {
    title: t('nav.section.main'),
    items: enabledMainItems.map((item) => {
      const Icon = MAIN_MENU_ICON_MAP[item.icon] || Sparkles;
      const labelKey = MENU_LABEL_KEYS[item.id];
      return {
        id: item.id,
        name: labelKey ? t(labelKey) : item.name,
        href: item.href,
        icon: <Icon size={20} aria-hidden="true" />,
        isWip: item.isWip,
        wipLabel: item.wipLabel,
      };
    }),
  };

  const menuSections: MenuSection[] = [
    mainMenuItemsSection,
    ...(quickLinkSection ? [quickLinkSection] : []),
  ];

  // Track active main-menu <li> (not <a>, whose offsetTop is 0 inside a
  // `relative` <li>) so the sliding glass pill lands on the active row.
  const itemRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const mainItemKey = enabledMainItems.map((i) => i.id).join(',');
  useEffect(() => {
    const updateActivePill = () => {
      const list = navListRef.current;
      const activeItem = mainMenuItemsSection.items.find(
        (item) => !item.external && (pathname === item.href || pathname.startsWith(`${item.href}/`)),
      );
      const activeEl = activeItem ? itemRefs.current[activeItem.href] : null;
      if (!list || !activeEl) {
        setActivePill(null);
        return;
      }
      setActivePill({ top: activeEl.offsetTop, height: activeEl.offsetHeight });
    };
    updateActivePill();
    const rafId = window.requestAnimationFrame(updateActivePill);
    if (typeof ResizeObserver === 'undefined' || !navListRef.current) {
      return () => window.cancelAnimationFrame(rafId);
    }
    const observer = new ResizeObserver(updateActivePill);
    observer.observe(navListRef.current);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, mainItemKey]);

  return (
    <aside
      ref={asideRef}
      id="app-sidebar"
      role={isOpen ? 'dialog' : undefined}
      aria-modal={isOpen ? true : undefined}
      aria-hidden={isSidebarHidden || undefined}
      inert={isSidebarHidden || undefined}
      aria-label={t('nav.section.main')}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={`fixed left-[max(0.625rem,env(safe-area-inset-left))] top-[max(0.625rem,env(safe-area-inset-top))] bottom-[max(0.625rem,env(safe-area-inset-bottom))] z-40 w-[80vw] max-w-64 overflow-hidden rounded-[24px] liquid-glass-floating liquid-glass-refract text-[var(--ink)] transition-transform duration-300 ease-[cubic-bezier(0.32,1.12,0.48,1)] ${
        isOpen ? 'translate-x-0' : '-translate-x-[calc(100%+1rem+env(safe-area-inset-left))]'
      } ${isCollapsed ? 'lg:-translate-x-[calc(100%+1rem)]' : 'lg:translate-x-0'}`}
    >
      <div className="flex h-full flex-col">
        {/* Brand Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--hairline)] bg-transparent">
          <Image
            src={brandLogoUrl || '/workspace-mark.svg'}
            alt={companyName}
            width={34}
            height={34}
            className="rounded-apple-md shrink-0 object-contain shadow-2xs"
            priority
            // The logo is a data URL (or a URL the admin pasted) that changes
            // when it is replaced. Routing it through /_next/image gave it a
            // stable URL, which the service worker then served from its 24h
            // image cache — so an installed app kept the old logo.
            unoptimized
          />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[13px] font-bold text-[var(--ink)] tracking-tight">
              {companyName}
            </h2>
            <p className="truncate text-[11px] text-[var(--ink-tertiary)]">{tagline}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] lg:hidden transition-colors"
            aria-label={tr('ปิดเมนู', 'Close menu')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Menu */}
        <nav className="flex-1 overflow-y-auto p-3.5 pt-4">
          <div className="space-y-6">
            {menuSections.map((section, sectionIdx) => (
              <div key={section.title}>
                <div className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
                  {section.title}
                </div>
                <ul ref={sectionIdx === 0 ? navListRef : undefined} className="relative space-y-1">
                  {sectionIdx === 0 && activePill && activePill.height > 0 && (
                    <span
                      aria-hidden="true"
                      className="liquid-glass-pill pointer-events-none absolute inset-x-0 top-0 rounded-full transition-[transform,height] duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)]"
                      style={{
                        height: activePill.height,
                        transform: `translateY(${activePill.top}px)`,
                      }}
                    />
                  )}
                  {section.items.map((item) => {
                    const isActive =
                      !item.external && (pathname === item.href || pathname.startsWith(`${item.href}/`));
                    const ItemComponent = item.external ? 'a' : Link;

                    return (
                      <li
                        key={item.id || item.href || item.name}
                        ref={
                          sectionIdx === 0 && !item.external
                            ? (node: HTMLLIElement | null) => {
                                itemRefs.current[item.href] = node;
                              }
                            : undefined
                        }
                        className="relative z-10 flex items-center gap-1"
                      >
                        <ItemComponent
                          href={item.href}
                          target={item.external ? '_blank' : undefined}
                          rel={item.external ? 'noopener noreferrer' : undefined}
                          className={`group flex min-h-[48px] min-w-0 flex-1 items-center gap-2.5 rounded-full px-3 py-2 text-[14px] font-semibold transition-all duration-150 ease-[cubic-bezier(0.34,1.4,0.64,1)] active:scale-[0.95] ${
                            isActive
                              ? sectionIdx === 0
                                ? 'text-[var(--accent-text)]'
                                : 'liquid-glass-pill text-[var(--accent-text)]'
                              : 'text-[var(--ink)] hover:bg-[var(--surface-chip)]/60 hover:text-[var(--ink)]'
                          }`}
                          onPointerEnter={
                            item.href === '/camera'
                              ? () => {
                                  void import('@/components/Camera/HlsPlayer').then((m) =>
                                    m.preloadHlsJs(),
                                  );
                                }
                              : undefined
                          }
                          onClick={() => !item.external && onClose()}
                        >
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-apple-md transition-colors ${
                              isActive
                                ? 'text-[var(--accent-text)]'
                                : 'text-[var(--ink-muted)] group-hover:text-[var(--ink)]'
                            }`}
                          >
                            {item.icon}
                          </span>
                          <span className="flex-1 truncate">{item.name}</span>

                          {/* WIP Indicator Badge */}
                          {item.isWip && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                isActive
                                  ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)]'
                                  : 'bg-[var(--warning-soft)] text-[var(--warning)]'
                              }`}
                            >
                              {item.wipLabel || 'WIP'}
                            </span>
                          )}

                          {item.external && (
                            <ExternalLink
                              size={12}
                              aria-hidden="true"
                              className={isActive ? 'text-[var(--accent-text)]' : 'text-[var(--ink-tertiary)]'}
                            />
                          )}
                        </ItemComponent>

                        {/* Environment switcher: same shortcut, different target. */}
                        {item.environments && (
                          <button
                            type="button"
                            onClick={item.environments.onCycle}
                            aria-label={t('nav.environment.aria', {
                              name: item.name,
                              label: item.environments.label,
                            })}
                            title={t('nav.environment.title')}
                            className="shrink-0 rounded-full bg-[var(--surface-grouped-2)] px-1.5 py-1 text-[11px] font-bold text-[var(--ink-muted)] ring-1 ring-[var(--hairline)] transition-colors hover:text-[var(--ink)]"
                          >
                            {item.environments.label}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          {suggestion && (
            <div className="mt-4 rounded-apple-md border border-dashed border-[var(--hairline-strong)] bg-[var(--surface-subtle)] p-3">
              <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {t('nav.suggestion', { path: suggestion.path, count: suggestion.count })}
              </p>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAcceptSuggestion}
                  className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95"
                >
                  {t('nav.keep')}
                </button>
                <button
                  type="button"
                  onClick={handleDismissSuggestion}
                  className="rounded-full bg-[var(--surface-grouped-2)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink-muted)] transition-all hover:bg-[var(--surface-chip)]"
                >
                  {t('nav.dismiss')}
                </button>
              </div>
            </div>
          )}
        </nav>

        {/* Logout Button */}
        <div className="border-t border-[var(--hairline)] p-3.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="flex min-h-[48px] w-full items-center gap-2.5 rounded-full px-3 py-2 text-[14px] font-semibold text-[var(--danger-ink)] transition-all duration-150 hover:bg-[var(--danger-soft)] active:scale-[0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
            aria-label={t('nav.logout')}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-apple-md bg-[var(--danger-soft)] text-[var(--danger-ink)]">
              <LogOut size={16} aria-hidden="true" />
            </span>
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
