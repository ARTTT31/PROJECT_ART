import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockFetchWithAuth = vi.fn();
vi.mock('@/lib/api/fetchWithAuth', () => ({
  fetchWithAuth: (...args: unknown[]) => mockFetchWithAuth(...args),
}));

import HolidayWidget from './HolidayWidget';

const YEAR = new Date().getFullYear();

/** Two entries in the current year: one past, one future. */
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

  it('falls back to the bundled public calendar when HR has not published one', async () => {
    render(<HolidayWidget />);

    expect(screen.getByRole('heading', { name: 'วันหยุดนักขัตฤกษ์' })).toBeInTheDocument();
    // The confirmed public list (including BE 2570) is what the tile shows
    // until a company calendar exists.
    expect(await screen.findByText(/วันหยุดตามประเพณี/)).toBeInTheDocument();
    expect(screen.getByText('วันหยุดถัดไป')).toBeInTheDocument();
    expect(screen.queryByText(/ยังไม่มีปฏิทินวันหยุดปี/)).toBeNull();
  });

  it('renders the company calendar instead of the public list when one is saved', async () => {
    mockFetchWithAuth.mockResolvedValue({ ok: true, json: async () => companyCalendar() });

    render(<HolidayWidget />);

    expect(await screen.findByText(/ปฏิทินบริษัท/)).toBeInTheDocument();
    expect((await screen.findAllByText('หยุดบริษัทประจำปี')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/วันหยุดตามประเพณี/)).toBeNull();

    // One way into the calendar, not two links to the same settings section.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /ดูปฏิทินทั้งหมด/ })).toHaveAttribute(
      'href',
      '/profile?tab=workspace#settings-holidays',
    );
  });

  it('switches the filter without losing the list', async () => {
    mockFetchWithAuth.mockResolvedValue({ ok: true, json: async () => companyCalendar() });

    render(<HolidayWidget />);

    const all = await screen.findByRole('button', { name: /ทั้งหมด/ });
    expect(all).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(all);

    await waitFor(() => expect(all).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getAllByText('หยุดบริษัทต้นปี').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the public calendar when the company request fails', async () => {
    mockFetchWithAuth.mockRejectedValue(new Error('offline'));

    render(<HolidayWidget />);

    expect(await screen.findByText(/วันหยุดตามประเพณี/)).toBeInTheDocument();
    expect(screen.getByText('วันหยุดถัดไป')).toBeInTheDocument();
  });
});
