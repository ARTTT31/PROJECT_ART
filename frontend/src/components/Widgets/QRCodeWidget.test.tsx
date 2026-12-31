import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/Toast/ToastProvider';

// Both renderers need real canvas/SVG measurement, which jsdom does not
// provide; the widget's own state machine is what these tests cover.
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: () => <div data-testid="qr-preview" />,
}));
vi.mock('jsbarcode', () => ({ default: vi.fn() }));
vi.mock('@/utils/sweetalert', () => ({ showToast: vi.fn() }));

import QRCodeWidget from './QRCodeWidget';
import { scopedStorageKey } from '@/lib/offline/localStore';

const renderWithToast = (ui: ReactNode) => render(<ToastProvider>{ui}</ToastProvider>);

describe('QRCodeWidget', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts on QR Code', () => {
    renderWithToast(<QRCodeWidget />);

    expect(screen.getByRole('heading', { name: 'สร้าง QR Code' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'QR Code' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('switches to Code 128', () => {
    renderWithToast(<QRCodeWidget />);

    fireEvent.click(screen.getByRole('radio', { name: /Code 128/ }));

    expect(screen.getByRole('heading', { name: 'สร้างบาร์โค้ด Code 128' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Code 128/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('refuses non-ASCII text in Code 128 and points at QR instead', async () => {
    renderWithToast(<QRCodeWidget />);

    fireEvent.click(screen.getByRole('radio', { name: /Code 128/ }));
    fireEvent.change(screen.getByLabelText('ข้อความสำหรับสร้างโค้ด'), {
      target: { value: 'สินค้าไทย' },
    });

    expect(
      await screen.findByText(/บาร์โค้ด Code 128 รองรับเฉพาะภาษาอังกฤษและตัวเลข/),
    ).toBeInTheDocument();
  });

  it('remembers the typed code for the next visit', async () => {
    renderWithToast(<QRCodeWidget />);

    fireEvent.change(screen.getByLabelText('ข้อความสำหรับสร้างโค้ด'), {
      target: { value: 'ART-10023' },
    });

    await waitFor(() => {
      const saved = localStorage.getItem(scopedStorageKey('qr-widget'));
      expect(saved).toContain('ART-10023');
    });
  });
});
