import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import CameraPage from './page';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, name: 'สมชาย' }, updateUser: vi.fn() }),
}));

vi.mock('@/lib/i18n/I18nProvider', () => ({
  useI18n: () => ({ tr: (th: string) => th, t: (key: string) => key }),
}));

vi.mock('@/components/Auth/PageAccessGuard', () => ({
  default: ({ children, page }: { children: ReactNode; page: string }) => (
    <div data-testid="page-guard" data-page={page}>
      {children}
    </div>
  ),
}));

vi.mock('@/components/ui/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
  usePageHeading: () => ({ current: null }),
}));

vi.mock('@/components/Camera/HlsPlayer', () => ({ default: () => null }));
vi.mock('@/components/Camera/CameraTile', () => ({ default: () => null }));
vi.mock('@/components/Camera/CameraPicker', () => ({ default: () => null }));

vi.mock('@/config/cctvStreams', () => ({ configuredCctvStreams: () => [] }));

vi.mock('@/lib/offline/localStore', () => ({
  scopedStorageKey: (key: string) => key,
  offlineScope: () => 'test',
}));

vi.mock('@/utils/sweetalert', () => ({
  showToast: vi.fn(),
  showDeleteConfirm: vi.fn(),
}));

vi.mock('@/lib/api/fetchWithAuth', () => ({ fetchWithAuth: vi.fn() }));

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(fetchWithAuth).mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ data: { cameras: [] } }),
  } as unknown as Response);
});

describe('/camera', () => {
  it('stays inside the camera page guard and shows the empty state', async () => {
    render(<CameraPage />);

    expect(await screen.findByText('ยังไม่มีกล้องในบัญชีนี้')).toBeDefined();
    expect(screen.getByTestId('page-guard').getAttribute('data-page')).toBe('camera');
    expect(screen.getByRole('button', { name: 'เพิ่มกล้องตัวแรก' })).toBeDefined();
  });

  it('asks the backend for the account cameras on mount', async () => {
    render(<CameraPage />);

    await screen.findByText('ยังไม่มีกล้องในบัญชีนี้');
    expect(fetchWithAuth).toHaveBeenCalledWith('/api/v1/cameras');
  });
});
