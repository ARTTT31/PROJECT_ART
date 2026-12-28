import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import ProfilePage from './page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    span: ({ className }: { className?: string }) => <span className={className} />,
  },
}));

const auth = vi.hoisted(() => ({
  user: {
    id: 1,
    name: 'สมชาย ใจดี',
    email: 'somchai@example.com',
    username: 'somchai',
    role: 'user' as 'user' | 'admin',
    avatar: null as string | null,
    accessible_pages: null as string | null,
  },
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: auth.user,
    profileLoaded: true,
    updateUser: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('@/lib/i18n/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key, tr: (th: string) => th }),
}));

vi.mock('@/hooks/useEnabledPages', () => ({
  useEnabledPages: () => [],
  isPageEnabled: () => true,
}));

vi.mock('@/components/ui/PageHeader', () => ({
  usePageHeading: () => ({ current: null }),
}));

vi.mock('@/lib/api/fetchWithAuth', () => ({
  fetchWithAuth: vi.fn().mockResolvedValue({ ok: true, json: async () => [] }),
}));

vi.mock('@/utils/sweetalert', () => ({
  showDeleteConfirm: vi.fn(),
  showToast: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

// The cards have their own tests; this file only checks the page-level tab
// selection, so they are replaced with markers instead of network clients.
vi.mock('@/components/Profile/ProfileHero', () => ({
  default: ({ name }: { name: string }) => <div data-testid="profile-hero">{name}</div>,
}));
vi.mock('@/components/Profile/AccountDetailsCard', () => ({ default: () => null }));
vi.mock('@/components/Profile/PasswordCard', () => ({ default: () => null }));
vi.mock('@/components/Profile/SecurityCard', () => ({ default: () => null }));
vi.mock('@/components/Profile/TrustedDevicesCard', () => ({ default: () => null }));
vi.mock('@/components/Profile/MyDevicesCard', () => ({ MyDevicesCard: () => null }));
vi.mock('@/components/Profile/PreferencesPanels', () => ({ default: () => null }));
vi.mock('@/components/Profile/QuickLinkDialog', () => ({ QuickLinkDialog: () => null }));

beforeEach(() => {
  auth.user.role = 'user';
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
});

describe('/profile', () => {
  it('renders the account identity and all five flat tabs for a normal account', () => {
    render(<ProfilePage />);

    expect(screen.getByTestId('profile-hero').textContent).toBe('สมชาย ใจดี');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.id)).toEqual([
      'profile-tab-profile',
      'profile-tab-security',
      'profile-tab-appearance',
      'profile-tab-notifications',
      'profile-tab-workspace',
    ]);
  });

  it('shows the workspace tab to an admin too', () => {
    auth.user.role = 'admin';

    render(<ProfilePage />);

    expect(screen.getByRole('tab', { name: 'profile.tab.workspace' })).toBeDefined();
  });

  it('keeps the workspace tab for a normal account', () => {
    render(<ProfilePage />);

    expect(screen.getByRole('tab', { name: 'profile.tab.workspace' })).toBeDefined();
  });
});
