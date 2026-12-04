'use client';

import { useEffect, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  HardDriveDownload,
  Link2,
  Menu,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import BrandingCard from './BrandingCard';
import CompanyHolidayCard from './CompanyHolidayCard';
import DateFormatCard from './DateFormatCard';
import ExternalNotificationCard from './ExternalNotificationCard';
import MainMenuCard from './MainMenuCard';
import QuickLinksCard from './QuickLinksCard';
import ThemeCard from './ThemeCard';
import WorkspaceBackupCard from './WorkspaceBackupCard';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { MessageKey } from '@/lib/i18n/messages';
import type { MainMenuItemConfig } from '@/utils/mainMenu';
import type { QuickLink } from '@/utils/quickLinks';

export type PreferenceSection = 'appearance' | 'notifications' | 'alerts' | 'menu' | 'workspace';

type AppearanceSubTab = 'theme' | 'date' | 'menu' | 'links';
type WorkspaceSubTab = 'branding' | 'holidays' | 'backup';

interface SubTabItem<T extends string> {
  key: T;
  icon: LucideIcon;
  label: string | MessageKey;
  labelEn?: string;
}

/**
 * Pill sub-navigation matching the "บัญชีของฉัน" section switcher so every
 * multi-card tab on /profile behaves and looks identical.
 */
function SubTabBar<T extends string>({
  items,
  active,
  onChange,
  ariaLabel,
}: {
  items: SubTabItem<T>[];
  active: T;
  onChange: (key: T) => void;
  ariaLabel: string;
}) {
  const { t, tr } = useI18n();

  return (
    <div
      className="inline-flex w-fit flex-wrap items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1"
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map(({ key, icon: Icon, label, labelEn }) => {
        const isActive = active === key;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(key)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold whitespace-nowrap transition-all duration-150 active:scale-[0.98] ${
              isActive
                ? 'bg-[var(--surface)] text-[var(--ink)] ring-1 ring-[var(--hairline)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Icon size={13} aria-hidden="true" />
            {labelEn ? tr(label, labelEn) : t(label as MessageKey)}
          </button>
        );
      })}
    </div>
  );
}

const APPEARANCE_TABS: SubTabItem<AppearanceSubTab>[] = [
  { key: 'theme', icon: Palette, label: 'card.theme.title' },
  { key: 'date', icon: CalendarClock, label: 'card.dateTime.title' },
  { key: 'menu', icon: Menu, label: 'card.mainMenu.title' },
  { key: 'links', icon: Link2, label: 'card.quickLinks.title' },
];

const WORKSPACE_TABS: SubTabItem<WorkspaceSubTab>[] = [
  { key: 'branding', icon: Building2, label: 'แบรนด์องค์กร', labelEn: 'Organization branding' },
  { key: 'holidays', icon: CalendarDays, label: 'ปฏิทินวันหยุด', labelEn: 'Company holidays' },
  { key: 'backup', icon: HardDriveDownload, label: 'ข้อมูลสำรอง', labelEn: 'Backups' },
];

export default function PreferencesPanels({
  section,
  isAdmin,
  menuItems,
  onMoveMenuItem,
  quickLinks,
  quickLinksLoading = false,
  onAddQuickLink,
  onEditQuickLink,
  onDeleteQuickLink,
  onMoveQuickLink,
}: {
  section: PreferenceSection;
  isAdmin: boolean;
  menuItems: MainMenuItemConfig[];
  onMoveMenuItem: (id: string, direction: 'up' | 'down') => void;
  quickLinks: QuickLink[];
  quickLinksLoading?: boolean;
  onAddQuickLink: () => void;
  onEditQuickLink: (link: QuickLink) => void;
  onDeleteQuickLink: (id: string) => void;
  onMoveQuickLink: (id: string, direction: 'up' | 'down') => void;
}) {
  const { tr } = useI18n();
  const [visited, setVisited] = useState<PreferenceSection[]>([section]);
  const [appearanceTab, setAppearanceTab] = useState<AppearanceSubTab>(
    section === 'menu' ? 'menu' : 'theme',
  );
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceSubTab>('branding');

  useEffect(() => {
    setVisited((prev) => (prev.includes(section) ? prev : [...prev, section]));
    if (section === 'menu') setAppearanceTab('menu');
  }, [section]);

  const mounted = (...sections: PreferenceSection[]) =>
    sections.includes(section) || sections.some((id) => visited.includes(id));

  return (
    <>
      {/* ── Appearance & Navigation ── */}
      <div hidden={section !== 'appearance' && section !== 'menu'} className="space-y-4">
        {mounted('appearance', 'menu') && (
          <>
            <SubTabBar
              items={APPEARANCE_TABS}
              active={appearanceTab}
              onChange={setAppearanceTab}
              ariaLabel={tr('ตั้งค่ารูปลักษณ์และเมนู', 'Appearance and menu settings')}
            />
            <div hidden={appearanceTab !== 'theme'}>
              <ThemeCard />
            </div>
            <div hidden={appearanceTab !== 'date'}>
              <DateFormatCard />
            </div>
            <div hidden={appearanceTab !== 'menu'}>
              <MainMenuCard items={menuItems} onMove={onMoveMenuItem} />
            </div>
            <div hidden={appearanceTab !== 'links'}>
              <QuickLinksCard
                links={quickLinks}
                loading={quickLinksLoading}
                onAdd={onAddQuickLink}
                onEdit={onEditQuickLink}
                onDelete={onDeleteQuickLink}
                onMove={onMoveQuickLink}
              />
            </div>
          </>
        )}
      </div>

      {/* ── Notifications ── */}
      <div hidden={section !== 'notifications' && section !== 'alerts'} className="space-y-4">
        {mounted('notifications', 'alerts') && (
          <div id="settings-external" className="scroll-mt-24">
            <ExternalNotificationCard />
          </div>
        )}
      </div>

      {/* ── Workspace ── */}
      <div hidden={section !== 'workspace'} className="space-y-4">
        {mounted('workspace') && (
          <>
            <SubTabBar
              items={WORKSPACE_TABS}
              active={workspaceTab}
              onChange={setWorkspaceTab}
              ariaLabel={tr('ตั้งค่าพื้นที่ทำงาน', 'Workspace settings')}
            />
            <div hidden={workspaceTab !== 'branding'}>
              <BrandingCard isAdmin={isAdmin} />
            </div>
            <div hidden={workspaceTab !== 'holidays'}>
              <CompanyHolidayCard />
            </div>
            <div hidden={workspaceTab !== 'backup'}>
              <WorkspaceBackupCard />
            </div>
          </>
        )}
      </div>
    </>
  );
}
