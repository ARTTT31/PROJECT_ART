import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NotificationsPage from './page';
import { fetchServerHistory, readHistory } from '@/lib/notifications/history';

vi.mock('@/lib/notifications/history', () => ({
  readHistory: vi.fn(),
  syncHistoryToServer: vi.fn().mockResolvedValue(undefined),
  fetchServerHistory: vi.fn(),
  markAllReadOnServer: vi.fn(),
  clearHistory: vi.fn(),
  clearHistoryOnServer: vi.fn(),
}));

vi.mock('@/utils/sweetalert', () => ({
  showDeleteConfirm: vi.fn().mockResolvedValue({ isConfirmed: false }),
}));

beforeEach(() => {
  vi.mocked(readHistory).mockReturnValue([]);
  vi.mocked(fetchServerHistory).mockResolvedValue([]);
  window.localStorage.clear();
});

describe('/notifications', () => {
  it('shows the empty state when there is nothing archived', async () => {
    render(<NotificationsPage />);

    expect(await screen.findByText('ยังไม่มีการแจ้งเตือน')).toBeDefined();
  });

  it('renders the server archive and counts the unread entries', async () => {
    const now = new Date().toISOString();
    vi.mocked(fetchServerHistory).mockResolvedValue([
      {
        client_id: 'a',
        type: 'holiday',
        level: 'info',
        title: 'วันหยุดพิเศษ',
        body: 'หยุดเพิ่มเติม',
        at: now,
        read: false,
      },
      {
        client_id: 'b',
        type: 'weather',
        level: 'warning',
        title: 'ฝุ่น PM 2.5 สูง',
        body: 'ควรใส่หน้ากาก',
        at: now,
        read: true,
      },
    ]);

    render(<NotificationsPage />);

    expect(await screen.findByText('วันหยุดพิเศษ')).toBeDefined();
    expect(screen.getByText('ฝุ่น PM 2.5 สูง')).toBeDefined();
    // Two entries, one of them still unread.
    expect(screen.getByText(/ยังไม่ได้อ่าน/)).toBeDefined();
    expect(screen.getByText(/ซิงก์กับบัญชีแล้ว/)).toBeDefined();
  });
});
