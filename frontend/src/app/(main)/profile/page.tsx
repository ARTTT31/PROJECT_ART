'use client';

import { useState, useEffect, useRef, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  User,
  Lock,
  Palette,
  Building2,
  BellRing,
  type LucideIcon,
} from 'lucide-react';
import { showDeleteConfirm, showToast, showSuccess, showError } from '@/utils/sweetalert';
import { canAccessPage } from '@/utils/accessiblePages';
import {
  resolveProfileLocation,
  type ProfileAccountSection,
  type ProfileTabKey,
} from '@/utils/profileTab';
import { usePageHeading } from '@/components/ui/PageHeader';
import { useEnabledPages, isPageEnabled } from '@/hooks/useEnabledPages';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { MessageKey } from '@/lib/i18n/messages';

import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import AccountDetailsCard from '@/components/Profile/AccountDetailsCard';
import PasswordCard from '@/components/Profile/PasswordCard';
import { QuickLinkDialog, type QuickLinkFormValues } from '@/components/Profile/QuickLinkDialog';
import SecurityCard from '@/components/Profile/SecurityCard';
import TrustedDevicesCard from '@/components/Profile/TrustedDevicesCard';
import { MyDevicesCard } from '@/components/Profile/MyDevicesCard';
import ProfileHero from '@/components/Profile/ProfileHero';
import PreferencesPanels, {
  type PreferenceSection,
} from '@/components/Profile/PreferencesPanels';
import { type QuickLink, parseQuickLinks, serializeQuickLinks } from '@/utils/quickLinks';
import {
  parseMainMenuConfig,
  serializeMainMenuConfig,
  MAIN_MENU_STORAGE_KEY,
  type MainMenuItemConfig,
} from '@/utils/mainMenu';
import type { AuthUser } from '@/types';

// ─────────────────────────────────────────────────────────────
// Main Profile Page Component
// ─────────────────────────────────────────────────────────────

type TabKey = ProfileTabKey;
type AccountSection = ProfileAccountSection;

/** One tab per settings area; the description tells the user what lives inside. */
const PROFILE_TABS: {
  key: TabKey;
  icon: LucideIcon;
  label: MessageKey;
  desc: MessageKey;
  adminOnly?: boolean;
}[] = [
  { key: 'profile', icon: User, label: 'profile.tab.profile', desc: 'profile.tab.profile.desc' },
  {
    key: 'appearance',
    icon: Palette,
    label: 'profile.tab.appearance',
    desc: 'profile.tab.appearance.desc',
  },
  {
    key: 'notifications',
    icon: BellRing,
    label: 'profile.tab.notifications',
    desc: 'profile.tab.notifications.desc',
  },
  {
    key: 'workspace',
    icon: Building2,
    label: 'profile.tab.workspace',
    desc: 'profile.tab.workspace.desc',
  },
];

export default function ProfilePage() {
  const router = useRouter();
  const { user: authUser, profileLoaded, updateUser, logout } = useAuth();
  const { t } = useI18n();
  const [user, setUser] = useState<AuthUser | null>(authUser);
  const currentUser = user || authUser;
  const [activeTab, setActiveTab] = useState<TabKey>('profile');
  const [accountSection, setAccountSection] = useState<AccountSection>('account');

  // Avatar Upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  // Quick Links
  const [quickLinks, setQuickLinks] = useState<QuickLink[]>(() =>
    parseQuickLinks(authUser?.quick_links)
  );
  const [quickLinkDialogOpen, setQuickLinkDialogOpen] = useState(false);
  const [editingQuickLink, setEditingQuickLink] = useState<QuickLink | null>(null);

  // Main Menu Config. The initial value is the default menu: reading the saved
  // copy during render gave the client a different tree than the server (React
  // #418). The effect below applies this browser's copy after mount, and the
  // account's copy still wins when it has one.
  const [mainMenuConfig, setMainMenuConfig] = useState<MainMenuItemConfig[]>(() =>
    parseMainMenuConfig(null),
  );

  const enabledPages = useEnabledPages();
  const isAdmin = currentUser?.role === 'admin';
  // The profile card's name is this page's large title (see the h1 below).
  const headingRef = usePageHeading(currentUser?.name || 'โปรไฟล์');
  const filteredMenuItems = mainMenuConfig.filter((item) => {
    if (item.adminOnly && currentUser?.role !== 'admin') return false;
    const pageSwitch = enabledPages.find((p) => p.id === item.id);
    const enabled = pageSwitch ? pageSwitch.enabled : isPageEnabled(item.id);
    return canAccessPage(currentUser, item.id) && enabled;
  });

  // Sync the tab with the URL so shared links open the right section.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const applyTabFromUrl = () => {
      // One parser for both levels: `?tab=security` is a section of the account
      // tab, and a link to it must land there instead of on "ข้อมูลส่วนตัว".
      const requested = resolveProfileLocation(window.location.search, window.location.hash);
      if (!requested) return;

      setActiveTab(requested.tab);
      setAccountSection(requested.section);
    };

    applyTabFromUrl();
    window.addEventListener('popstate', applyTabFromUrl);
    window.addEventListener('hashchange', applyTabFromUrl);
    return () => {
      window.removeEventListener('popstate', applyTabFromUrl);
      window.removeEventListener('hashchange', applyTabFromUrl);
    };
  }, []);

  // This browser's copy, applied after hydration so the first render matches the
  // server's. Skipped when the account has one, because that wins.
  useEffect(() => {
    if (authUser?.main_menu) return;
    const saved = localStorage.getItem(MAIN_MENU_STORAGE_KEY);
    if (saved) setMainMenuConfig(parseMainMenuConfig(saved));
  }, [authUser?.main_menu]);

  // The account's saved menu outranks this browser's cache, so a layout arranged
  // on another device shows up here. Accounts that still only have a local
  // config (everything saved before this column existed) push it up once.
  useEffect(() => {
    if (!authUser) return;

    if (authUser.main_menu) {
      const fromAccount = parseMainMenuConfig(authUser.main_menu);
      setMainMenuConfig(fromAccount);
      localStorage.setItem(MAIN_MENU_STORAGE_KEY, serializeMainMenuConfig(fromAccount));
      window.dispatchEvent(new Event('art-main-menu-updated'));
      return;
    }

    const localOnly = localStorage.getItem(MAIN_MENU_STORAGE_KEY);
    if (!localOnly) return;
    void fetchWithAuth('/api/v1/profile/main-menu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_menu: localOnly }),
    })
      .then(() => updateUser({ main_menu: localOnly }))
      .catch(() => {
        /* the next visit retries; nothing to show the user for a silent sync */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.main_menu, authUser?.id]);

  /** Mirror the visible screen into the URL so the address can be shared. */
  const writeTabToUrl = (tab: TabKey, section: AccountSection) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const target = section === 'security' ? 'security' : tab === 'profile' ? null : tab;
    if (target) {
      url.searchParams.set('tab', target);
    } else {
      url.searchParams.delete('tab');
    }
    url.hash = '';
    window.history.replaceState(null, '', url.toString());
  };

  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
    writeTabToUrl(tab, accountSection);
  };

  const handleSectionChange = (section: AccountSection) => {
    setAccountSection(section);
    writeTabToUrl(activeTab, section);
  };

  // Only tabs this user can open belong in the tablist.
  const visibleTabs = PROFILE_TABS.filter((tab) => !tab.adminOnly || isAdmin);

  /** Roving tabindex: arrow keys move between tabs, as the tablist pattern expects. */
  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = visibleTabs.map((tab) => tab.key);
    const current = keys.indexOf(activeTab);
    if (current === -1) return;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (current + 1) % keys.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (current - 1 + keys.length) % keys.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = keys.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    handleTabChange(keys[next]);
    document.getElementById(`profile-tab-${keys[next]}`)?.focus();
  };

  // ── Main Menu Handlers ────────────────────────────────────────

  const saveMainMenu = (items: MainMenuItemConfig[]) => {
    const serialized = serializeMainMenuConfig(items);
    // localStorage stays as an instant local cache (the sidebar reads it before
    // any network round-trip); the account row is what makes the choice follow
    // the user to another browser or device.
    localStorage.setItem(MAIN_MENU_STORAGE_KEY, serialized);
    window.dispatchEvent(new Event('art-main-menu-updated'));
    setMainMenuConfig(items);
    updateUser({ main_menu: serialized });

    void fetchWithAuth('/api/v1/profile/main-menu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_menu: serialized }),
    }).catch(() => {
      showError('บันทึกเมนูไม่สำเร็จ', 'การเปลี่ยนแปลงถูกเก็บไว้ในเครื่องนี้ แต่ยังไม่ซิงก์ขึ้นเซิร์ฟเวอร์');
    });
  };

  const moveMainMenuItem = (id: string, dir: 'up' | 'down') => {
    const visibleIdx = filteredMenuItems.findIndex((item) => item.id === id);
    if (visibleIdx === -1) return;
    const targetVisibleIdx = dir === 'up' ? visibleIdx - 1 : visibleIdx + 1;
    if (targetVisibleIdx < 0 || targetVisibleIdx >= filteredMenuItems.length) return;
    const targetId = filteredMenuItems[targetVisibleIdx].id;

    const idx = mainMenuConfig.findIndex((item) => item.id === id);
    const target = mainMenuConfig.findIndex((item) => item.id === targetId);
    if (idx === -1 || target === -1) return;
    const newList = [...mainMenuConfig];
    [newList[idx], newList[target]] = [newList[target], newList[idx]];
    saveMainMenu(newList);
  };

  // ── Init ──────────────────────────────────────────────────────

  useEffect(() => {
    if (authUser) {
      setUser(authUser);
      setQuickLinks(parseQuickLinks(authUser.quick_links));
    }
  }, [authUser]);

  // ── Handlers: Avatar Upload ───────────────────────────────────

  const handleAvatarFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    // Validate size (max 1MB)
    if (file.size > 1 * 1024 * 1024) {
      showToast('ขนาดไฟล์รูปภาพห้ามเกิน 1MB', 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Validate mime type
    const validTypes = ['image/jpeg', 'image/png', 'image/gif'];
    if (!validTypes.includes(file.type)) {
      showToast('รองรับเฉพาะไฟล์รูปภาพ JPG, PNG, GIF เท่านั้น', 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setIsUploadingAvatar(true);
    try {
      const response = await fetchWithAuth('/api/v1/profile/upload-avatar', {
        method: 'POST',
        body: formData,
      });
      const data = await response.json();
      if (response.ok) {
        // Re-fetch profile to get updated base64 avatar
        const profRes = await fetchWithAuth('/api/v1/profile/me');
        if (profRes.ok) {
          const fresh = await profRes.json();
          updateUser({ avatar: fresh.avatar });
          setUser((prev) => (prev ? { ...prev, avatar: fresh.avatar } : null));
          window.dispatchEvent(new Event('user-profile-updated'));
        }
        showSuccess('สำเร็จ', data.message || 'อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว!');
      } else {
        showError('เกิดข้อผิดพลาด', apiMessage(data, 'ไม่สามารถอัปโหลดรูปภาพได้'));
      }
    } catch (err) {
      console.error('Avatar upload error:', err);
      showError('ไม่สามารถเชื่อมต่อได้', 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ── Handlers: Quick Links ─────────────────────────────────────

  const openCreateQuickLink = () => {
    setEditingQuickLink(null);
    setQuickLinkDialogOpen(true);
  };

  const openEditQuickLink = (link: QuickLink) => {
    setEditingQuickLink(link);
    setQuickLinkDialogOpen(true);
  };

  const persistQuickLinks = async (nextLinks: QuickLink[]) => {
    if (!user) return false;
    try {
      const raw = serializeQuickLinks(nextLinks);
      const response = await fetchWithAuth('/api/v1/profile/quick-links', {
        method: 'POST',
        body: JSON.stringify({ quick_links: raw }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({ detail: '' }));
        showError('เกิดข้อผิดพลาด', apiMessage(data, 'ไม่สามารถบันทึก Quick Links ได้'));
        return false;
      }
      const updatedUser: AuthUser = { ...user, quick_links: raw };
      localStorage.setItem('user', JSON.stringify(updatedUser));
      setUser(updatedUser);
      updateUser({ quick_links: raw });
      window.dispatchEvent(new Event('user-profile-updated'));
      setQuickLinks(nextLinks);
      return true;
    } catch (error) {
      console.error('Quick links update error:', error);
      showError('ไม่สามารถเชื่อมต่อได้', 'ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้');
      return false;
    }
  };

  const handleSubmitQuickLink = async (values: QuickLinkFormValues) => {
    const next: QuickLink = {
      id:
        editingQuickLink?.id ??
        (typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `ql_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`),
      label: values.label,
      url: values.url,
      icon: values.icon,
      color: values.color || undefined,
      envs: values.envs,
    };
    const nextLinks = editingQuickLink
      ? quickLinks.map((l) => (l.id === editingQuickLink.id ? next : l))
      : [...quickLinks, next];
    const ok = await persistQuickLinks(nextLinks);
    if (ok) showSuccess('สำเร็จ', 'บันทึก Quick Links สำเร็จแล้ว');
    return ok;
  };

  const handleMoveQuickLink = async (id: string, direction: 'up' | 'down') => {
    const idx = quickLinks.findIndex((l) => l.id === id);
    if (idx === -1) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === quickLinks.length - 1) return;
    const next = [...quickLinks];
    const swap = direction === 'up' ? idx - 1 : idx + 1;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    await persistQuickLinks(next);
  };

  const handleDeleteQuickLink = async (id: string) => {
    const result = await showDeleteConfirm('ลบควิกลิ้งค์?', 'ต้องการลบควิกลิ้งค์นี้ใช่หรือไม่');
    if (!result.isConfirmed) return;
    const nextLinks = quickLinks.filter((l) => l.id !== id);
    const ok = await persistQuickLinks(nextLinks);
    if (ok) showSuccess('สำเร็จ', 'ลบควิกลิ้งค์เรียบร้อยแล้ว');
  };

  // ── Loading State ─────────────────────────────────────────────

  if (!currentUser) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-[var(--surface-grouped)] border-t-[var(--accent)]" />
          <span className="text-[13px] font-medium text-[var(--ink-muted)]">กำลังโหลดข้อมูลโปรไฟล์…</span>
        </div>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      {/* ══════════════════════════════════════════════════
          HERO IDENTITY CARD
          ══════════════════════════════════════════════════ */}
      <ProfileHero
        name={currentUser.name}
        email={currentUser.email}
        username={currentUser.username}
        avatar={currentUser.avatar}
        isAdmin={isAdmin}
        avatarInputRef={fileInputRef}
        isUploadingAvatar={isUploadingAvatar}
        onAvatarFileSelect={handleAvatarFileSelect}
        onPickAvatar={() => fileInputRef.current?.click()}
        headingRef={headingRef}
      />

      {/* ══════════════════════════════════════════════════
          SETTINGS WORKSPACE (Sidebar on Desktop, Pill Bar on Mobile)
          ══════════════════════════════════════════════════ */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-6">
        <aside className="w-full shrink-0 lg:sticky lg:top-6 lg:w-64">
          <nav
            aria-label="แท็บตั้งค่าโปรไฟล์"
            role="tablist"
            onKeyDown={handleTabKeyDown}
            className="grid grid-cols-2 gap-1.5 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-1.5 sm:grid-cols-4 lg:grid-cols-1 lg:gap-1 lg:p-2"
          >
            {visibleTabs.map(({ key, icon: Icon, label, desc }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`profile-tab-${key}`}
                  aria-selected={active}
                  aria-controls={`profile-panel-${key}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => handleTabChange(key)}
                  className={`group flex items-center gap-2.5 rounded-apple-md px-3 py-2.5 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)] group-hover:text-[var(--ink)]'
                    }`}
                  >
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold leading-tight">
                      {t(label)}
                    </span>
                    <span
                      aria-hidden="true"
                      className="mt-0.5 hidden truncate text-[11px] font-normal text-[var(--ink-muted)] lg:block"
                    >
                      {t(desc)}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* ══════════════════════════════════════════════════
            TAB PANELS
            ══════════════════════════════════════════════════ */}
        <div
          role="tabpanel"
          id={`profile-panel-${activeTab}`}
          aria-labelledby={`profile-tab-${activeTab}`}
          tabIndex={0}
          className="min-w-0 flex-1 focus-visible:outline-hidden"
        >
          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="space-y-4"
            >
              <div
                className="inline-flex w-fit items-center gap-1 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-1"
                role="tablist"
                aria-label={t('profile.sub.label.account')}
              >
                <button
                  type="button"
                  role="tab"
                  id="profile-section-tab-account"
                  aria-selected={accountSection === 'account'}
                  aria-controls="profile-section-panel-account"
                  onClick={() => handleSectionChange('account')}
                  className={`inline-flex items-center gap-1.5 rounded-apple-md px-3.5 py-1.5 text-[12.5px] font-semibold whitespace-nowrap transition-all duration-150 active:scale-[0.98] ${
                    accountSection === 'account'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]'
                  }`}
                >
                  <User size={13} aria-hidden="true" />
                  {t('profile.sub.account')}
                </button>
                <button
                  type="button"
                  role="tab"
                  id="profile-section-tab-security"
                  aria-selected={accountSection === 'security'}
                  aria-controls="profile-section-panel-security"
                  onClick={() => handleSectionChange('security')}
                  className={`inline-flex items-center gap-1.5 rounded-apple-md px-3.5 py-1.5 text-[12.5px] font-semibold whitespace-nowrap transition-all duration-150 active:scale-[0.98] ${
                    accountSection === 'security'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Lock size={13} aria-hidden="true" />
                  {t('profile.sub.security')}
                </button>
              </div>

              <div
                role="tabpanel"
                id="profile-section-panel-account"
                aria-labelledby="profile-section-tab-account"
                tabIndex={0}
                hidden={accountSection !== 'account'}
              >
                <AccountDetailsCard
                  user={currentUser}
                  onUpdated={(patch) => setUser((prev) => (prev ? { ...prev, ...patch } : prev))}
                />
              </div>

              <div
                role="tabpanel"
                id="profile-section-panel-security"
                aria-labelledby="profile-section-tab-security"
                tabIndex={0}
                hidden={accountSection !== 'security'}
                className="space-y-4 focus-visible:outline-hidden"
              >
                <PasswordCard user={currentUser} />
                <SecurityCard />
                <TrustedDevicesCard />
                <MyDevicesCard />
              </div>
            </motion.div>
          )}

          {activeTab !== 'profile' && (
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="grid grid-cols-1 items-start gap-5"
            >
              <PreferencesPanels
                section={activeTab}
                isAdmin={isAdmin}
                menuItems={filteredMenuItems}
                onMoveMenuItem={moveMainMenuItem}
                quickLinks={quickLinks}
                quickLinksLoading={!profileLoaded}
                onAddQuickLink={openCreateQuickLink}
                onEditQuickLink={openEditQuickLink}
                onDeleteQuickLink={handleDeleteQuickLink}
                onMoveQuickLink={handleMoveQuickLink}
              />
            </motion.div>
          )}
        </div>
      </div>

      <QuickLinkDialog
        open={quickLinkDialogOpen}
        onOpenChange={setQuickLinkDialogOpen}
        link={editingQuickLink}
        onSubmit={handleSubmitQuickLink}
      />
    </div>
  );
}
