import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockFetchWithAuth = vi.fn();
vi.mock('@/lib/api/fetchWithAuth', () => ({
  fetchWithAuth: (...args: unknown[]) => mockFetchWithAuth(...args),
}));

import HolidayWidget from './HolidayWidget';

const YEAR = new Date().getFullYear();

/** Two entries in the current year: one future, one already past. */
function companyCalendar() {
  return {
    years: {
      [String(YEAR)]: [
        { date: `${YEAR}-01-02`, title: 'หยุดบริษัทต้นปี' },
        { date: `${YEAR}-12-30`, title: 'หยุดบริษัทประจำปี' },
      ],
    },
  };
}

describe('HolidayWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockFetchWithAuth.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
  });

  it('shows an empty state with an add-PDF button when no company calendar exists', async () => {
    render(<HolidayWidget />);

    expect(screen.getByRole('heading', { name: 'วันหยุดนักขัตฤกษ์' })).toBeInTheDocument();
    expect(await screen.findByText('ยังไม่มีปฏิทินบริษัท')).toBeInTheDocument();
    expect(screen.getByText(/ยังไม่มีปฏิทินวันหยุดปี/)).toBeInTheDocument();

    const addButton = screen.getByRole('link', { name: /เพิ่มไฟล์ PDF/ });
    expect(addButton).toHaveAttribute('href', '/profile?tab=workspace#settings-holidays');

    // The bundled public calendar must not stand in for the company one.
    expect(screen.queryByText('วันหยุดถัดไป')).toBeNull();
  });

  it('renders only the company calendar when one is saved', async () => {
    mockFetchWithAuth.mockResolvedValue({ ok: true, json: async () => companyCalendar() });

    render(<HolidayWidget />);

    expect(await screen.findByText('ปฏิทินบริษัท')).toBeInTheDocument();
    // It appears in the "next holiday" card and again in the list.
    expect((await screen.findAllByText('หยุดบริษัทประจำปี')).length).toBeGreaterThan(0);
    expect(screen.queryByText('ยังไม่มีปฏิทินบริษัท')).toBeNull();
    expect(screen.queryByRole('link', { name: /เพิ่มไฟล์ PDF/ })).toBeNull();
  });

  it('switches the filter without losing the list', async () => {
    mockFetchWithAuth.mockResolvedValue({ ok: true, json: async () => companyCalendar() });

    render(<HolidayWidget />);

    const all = await screen.findByRole('button', { name: /ทั้งหมด \(\d+\)/ });
    expect(all).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(all);

    await waitFor(() => expect(all).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText('หยุดบริษัทต้นปี')).toBeInTheDocument();
  });

  it('keeps the empty state when the company calendar request fails', async () => {
    mockFetchWithAuth.mockRejectedValue(new Error('offline'));

    render(<HolidayWidget />);

    expect(await screen.findByText('ยังไม่มีปฏิทินบริษัท')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /เพิ่มไฟล์ PDF/ })).toBeInTheDocument();
  });
});
