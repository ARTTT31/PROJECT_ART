import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import VerifyEmailPage from './page';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const rest = { ...props };
    delete rest.priority;
    delete rest.unoptimized;
    // eslint-disable-next-line @next/next/no-img-element -- test double for next/image
    return <img alt="" {...rest} />;
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/verify-email', () => {
  it('redeems the token from the link and confirms the account', async () => {
    window.history.replaceState({}, '', '/verify-email?token=abc123');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    render(<VerifyEmailPage />);

    expect(await screen.findByText('ยืนยันอีเมลสำเร็จ')).toBeDefined();
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toEqual({ token: 'abc123' });
  });

  it('explains a link that arrived without a token instead of calling the API', async () => {
    window.history.replaceState({}, '', '/verify-email');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<VerifyEmailPage />);

    expect(
      await screen.findByText(/ลิงก์ยืนยันอีเมลไม่ถูกต้องหรือหมดอายุ/),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the API message when the token has expired', async () => {
    window.history.replaceState({}, '', '/verify-email?token=stale');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ detail: 'ลิงก์นี้ถูกใช้งานแล้ว' }),
      }),
    );

    render(<VerifyEmailPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('ลิงก์นี้ถูกใช้งานแล้ว');
    });
  });
});
