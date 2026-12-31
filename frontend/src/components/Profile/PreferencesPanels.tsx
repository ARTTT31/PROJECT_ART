'use client';

import { useEffect, useState } from 'react';
import BrandingCard from './BrandingCard';
import CompanyHolidayCard from './CompanyHolidayCard';
import { useI18n } from '@/lib/i18n/I18nProvider';
import DateFormatCard from './DateFormatCard';
import ExternalNotificationCard from './ExternalNotificationCard';
import MainMenuCard from './MainMenuCard';
import QuickLinksCard from './QuickLinksCard';
import ThemeCard from './ThemeCard';
import type { MainMenuItemConfig } from '@/utils/mainMenu';
import type { QuickLink } from '@/utils/quickLinks';

export type PreferenceSection = 'appearance' | 'notifications' | 'alerts' | 'menu' | 'workspace';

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

  useEffect(() => {
    setVisited((prev) => (prev.includes(section) ? prev : [...prev, section]));
  }, [section]);

  const mounted = (...sections: PreferenceSection[]) =>
    sections.includes(section) || sections.some((id) => visited.includes(id));

  return (
    <>
      {/* ── Appearance & Navigation ── */}
      <div hidden={section !== 'appearance' && section !== 'menu'} className="space-y-4">
        {mounted('appearance', 'menu') && (
          <>
            <ThemeCard />
            <DateFormatCard />
            <MainMenuCard items={menuItems} onMove={onMoveMenuItem} />
            <QuickLinksCard
              links={quickLinks}
              loading={quickLinksLoading}
              onAdd={onAddQuickLink}
              onEdit={onEditQuickLink}
              onDelete={onDeleteQuickLink}
              onMove={onMoveQuickLink}
            />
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
            <BrandingCard isAdmin={isAdmin} />
            <div id="settings-holidays" className="scroll-mt-24 space-y-1.5">
              <div className="px-1 text-[11px] font-semibold text-[var(--ink-tertiary)]">
                {tr('ขอบเขต: ส่วนตัว (เฉพาะบัญชีนี้)', 'Scope: This account only')}
              </div>
              <CompanyHolidayCard />
            </div>
          </>
        )}
      </div>
    </>
  );
}
