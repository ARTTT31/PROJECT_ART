import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import CameraPage from './page';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { showToast } from '@/utils/sweetalert';

interface MockCameraTileProps {
  camera: { id: string; name: string };
  compact?: boolean;
  focused?: boolean;
  fit?: 'fit' | 'fill';
  zoomed?: boolean;
  onFocus?: () => void;
}

const renderedTiles = vi.hoisted(() => ({ value: [] as MockCameraTileProps[] }));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, name: 'สมชาย' }, updateUser: vi.fn() }),
}));

vi.mock('@/lib/i18n/I18nProvider', () => ({
  useI18n: () => ({
    tr: (th: string, _en?: string, vars?: Record<string, string | number>) =>
      th.replace(/\{(\w+)\}/g, (match, key: string) => String(vars?.[key] ?? match)),
    t: (key: string) => key,
  }),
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
vi.mock('@/components/Camera/CameraTile', () => ({
  default: (props: MockCameraTileProps) => {
    renderedTiles.value.push(props);
    return (
      <button
        type="button"
        data-testid={`camera-tile-${props.camera.id}`}
        data-compact={String(Boolean(props.compact))}
        data-focused={String(Boolean(props.focused))}
        data-fit={props.fit ?? 'fit'}
        data-zoomed={String(Boolean(props.zoomed))}
        aria-label={props.camera.name}
        onClick={props.onFocus}
      />
    );
  },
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
  renderedTiles.value = [];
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

  it('promotes the selected camera without changing the four-camera wall', async () => {
    vi.mocked(fetchWithAuth).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/v1/cameras') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              cameras: [
                {
                  id: 1,
                  stream_key: 'front',
                  name: 'ประตูหน้า',
                  location: 'ประตู',
                  preset: 'tapo',
                  masked_host: 'front',
                  hls_url: 'https://camera.example/front/index.m3u8',
                },
                {
                  id: 2,
                  stream_key: 'back',
                  name: 'ประตูหลัง',
                  location: 'หลังอาคาร',
                  preset: 'tapo',
                  masked_host: 'back',
                  hls_url: 'https://camera.example/back/index.m3u8',
                },
                {
                  id: 3,
                  stream_key: 'parking',
                  name: 'ลานจอด',
                  location: 'ลานจอด',
                  preset: 'tapo',
                  masked_host: 'parking',
                  hls_url: 'https://camera.example/parking/index.m3u8',
                },
                {
                  id: 4,
                  stream_key: 'store',
                  name: 'คลังสินค้า',
                  location: 'คลัง',
                  preset: 'tapo',
                  masked_host: 'store',
                  hls_url: 'https://camera.example/store/index.m3u8',
                },
              ],
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { shares: [] } }),
      } as unknown as Response;
    });

    render(<CameraPage />);

    await screen.findByTestId('camera-tile-rtsp:1');
    fireEvent.click(screen.getByRole('radio', { name: '4 กล้อง' }));

    await waitFor(() => expect(screen.getAllByTestId(/camera-tile-rtsp:/)).toHaveLength(4));
    expect(screen.getByTestId('camera-tile-rtsp:1')).toHaveAttribute('data-focused', 'true');
    expect(screen.getByTestId('camera-tile-rtsp:2')).toHaveAttribute('data-focused', 'false');
    expect(screen.getByTestId('camera-tile-rtsp:3')).toHaveAttribute('data-focused', 'false');
    expect(screen.getByTestId('camera-tile-rtsp:4')).toHaveAttribute('data-focused', 'false');
    expect(screen.getByTestId('camera-tile-rtsp:1').parentElement).toHaveClass('col-span-3');

    fireEvent.click(screen.getByTestId('camera-tile-rtsp:3'));

    expect(screen.getAllByTestId(/camera-tile-rtsp:/)).toHaveLength(4);
    expect(screen.getByTestId('camera-tile-rtsp:3')).toHaveAttribute('data-focused', 'true');
    expect(screen.getByTestId('camera-tile-rtsp:1')).toHaveAttribute('data-focused', 'false');
    expect(screen.getByTestId('camera-tile-rtsp:3').parentElement).toHaveClass('col-span-3');
  });

  it('changes framing and zoom for only the active camera from the mobile dock', async () => {
    vi.mocked(fetchWithAuth).mockImplementation(async (input) => {
      if (String(input) === '/api/v1/cameras') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              cameras: [
                {
                  id: 1,
                  stream_key: 'front',
                  name: 'ประตูหน้า',
                  location: 'ประตู',
                  preset: 'tapo',
                  masked_host: 'front',
                  hls_url: 'https://camera.example/front/index.m3u8',
                },
                {
                  id: 2,
                  stream_key: 'back',
                  name: 'ประตูหลัง',
                  location: 'หลังอาคาร',
                  preset: 'tapo',
                  masked_host: 'back',
                  hls_url: 'https://camera.example/back/index.m3u8',
                },
              ],
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { shares: [] } }),
      } as unknown as Response;
    });

    render(<CameraPage />);

    await screen.findByTestId('camera-tile-rtsp:1');
    fireEvent.click(screen.getByRole('button', { name: 'เติมภาพให้เต็มกรอบ' }));
    fireEvent.click(screen.getByRole('button', { name: 'ซูมเข้า' }));

    expect(screen.getByTestId('camera-tile-rtsp:1')).toHaveAttribute('data-fit', 'fill');
    expect(screen.getByTestId('camera-tile-rtsp:1')).toHaveAttribute('data-zoomed', 'true');

    fireEvent.click(screen.getByRole('radio', { name: '2 กล้อง' }));
    await screen.findByTestId('camera-tile-rtsp:2');
    fireEvent.click(screen.getByTestId('camera-tile-rtsp:2'));

    expect(screen.getByTestId('camera-tile-rtsp:2')).toHaveAttribute('data-fit', 'fit');
    expect(screen.getByTestId('camera-tile-rtsp:2')).toHaveAttribute('data-zoomed', 'false');
  });
});
