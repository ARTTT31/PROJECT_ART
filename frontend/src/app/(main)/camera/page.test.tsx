import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import CameraPage from './page';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { messages, type MessageKey } from '@/lib/i18n/messages';
import { showToast } from '@/utils/sweetalert';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, name: 'สมชาย' }, updateUser: vi.fn() }),
}));

vi.mock('@/lib/i18n/I18nProvider', () => ({
  useI18n: () => {
    const format = (template: string, vars?: Record<string, string | number>) =>
      template.replace(/\{(\w+)\}/g, (match, key: string) => String(vars?.[key] ?? match));
    return {
      tr: (th: string, _en?: string, vars?: Record<string, string | number>) => format(th, vars),
      t: (key: MessageKey, vars?: Record<string, string | number>) =>
        format(messages.th[key] ?? key, vars),
    };
  },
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

vi.mock('@/components/Camera/HlsPlayer', () => ({
  default: () => null,
  preloadHlsJs: vi.fn(() => Promise.resolve({ default: {} })),
}));
vi.mock('@/components/Camera/CameraTile', () => ({
  default: ({ onEdit }: { onEdit?: () => void }) =>
    onEdit ? (
      <button type="button" onClick={onEdit}>
        แก้ไขกล้อง
      </button>
    ) : null,
}));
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
  vi.mocked(fetchWithAuth).mockImplementation(async (input) => {
    const url = String(input);
    const body = url.includes('/api/v1/cameras/shares')
      ? { data: { shares: [] } }
      : { data: { cameras: [] } };
    return {
      ok: true,
      status: 200,
      json: async () => body,
    } as unknown as Response;
  });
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

  it('shows a pending share and accepts it', async () => {
    vi.mocked(fetchWithAuth).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/v1/cameras/shares') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              shares: [
                { id: 9, name: 'กล้องหน้าโรงงาน', location: 'ประตู 1', shared_by: 'สมหญิง' },
              ],
            },
          }),
        } as unknown as Response;
      }
      if (url === '/api/v1/cameras/shares/9/accept') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            message: 'รับกล้องเรียบร้อย',
            data: {
              camera: {
                id: 31,
                stream_key: 'cam_shared',
                name: 'กล้องหน้าโรงงาน',
                location: 'ประตู 1',
                preset: 'custom',
                masked_host: '203.0.113.9:554/stream2',
                hls_url: 'https://cctv.example.com/cam_shared/index.m3u8',
                shared_by: 'สมหญิง',
              },
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { cameras: [] } }),
      } as unknown as Response;
    });

    render(<CameraPage />);

    expect(await screen.findByText('กล้องหน้าโรงงาน')).toBeDefined();
    expect(screen.getByText(/แชร์โดย/).textContent).toContain('สมหญิง');
    fireEvent.click(screen.getByRole('button', { name: 'รับกล้อง' }));

    expect(fetchWithAuth).toHaveBeenCalledWith('/api/v1/cameras/shares/9/accept', {
      method: 'POST',
    });
    await waitFor(() =>
      expect(vi.mocked(showToast)).toHaveBeenCalledWith('รับกล้องเรียบร้อย', 'success'),
    );
    expect(screen.queryByText('กล้องหน้าโรงงาน')).toBeNull();
  });

  it('pre-fills RTSP host/port/path when editing a managed camera and saves the new IP', async () => {
    vi.mocked(fetchWithAuth).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/v1/cameras/shares') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { shares: [] } }),
        } as unknown as Response;
      }
      if (url === '/api/v1/cameras') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              mediamtx_configured: true,
              cameras: [
                {
                  id: 12,
                  stream_key: 'cam_front',
                  name: 'หน้าร้าน',
                  location: 'ประตูหน้า',
                  preset: 'tapo',
                  masked_host: '203.0.113.55:15554/stream2',
                  hls_url: 'https://cctv.example.com/cam_front/index.m3u8',
                  fps: 25,
                },
              ],
            },
          }),
        } as unknown as Response;
      }
      if (url === '/api/v1/cameras/12' && init?.method === 'PATCH') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            message: 'อัปเดตข้อมูลกล้องเรียบร้อย',
            data: {
              camera: {
                id: 12,
                stream_key: 'cam_front',
                name: 'หน้าร้าน',
                location: 'ประตูหน้า',
                preset: 'tapo',
                masked_host: '203.0.113.88:15554/stream2',
                hls_url: 'https://cctv.example.com/cam_front/index.m3u8',
                fps: 25,
                mediamtx_ready: true,
              },
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: {} }),
      } as unknown as Response;
    });

    render(<CameraPage />);

    const editBtn = await screen.findByRole('button', { name: 'แก้ไขกล้อง' });
    fireEvent.click(editBtn);

    const hostInput = (await screen.findByLabelText(/Host \/ DDNS/)) as HTMLInputElement;
    const portInput = screen.getByLabelText(/พอร์ต/) as HTMLInputElement;
    const pathInput = screen.getByLabelText('Stream Path') as HTMLInputElement;

    expect(hostInput.value).toBe('203.0.113.55');
    expect(portInput.value).toBe('15554');
    expect(pathInput.value).toBe('/stream2');

    fireEvent.change(hostInput, { target: { value: '203.0.113.88' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));

    await waitFor(() => {
      expect(fetchWithAuth).toHaveBeenCalledWith(
        '/api/v1/cameras/12',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            name: 'หน้าร้าน',
            location: 'ประตูหน้า',
            preset: 'tapo',
            fps: 25,
            host: '203.0.113.88',
            port: 15554,
            path: '/stream2',
          }),
        }),
      );
    });
    expect(vi.mocked(showToast)).toHaveBeenCalledWith('อัปเดตข้อมูลกล้องเรียบร้อย', 'success');
  });
});
