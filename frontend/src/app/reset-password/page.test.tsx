import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ResetPasswordPage from './page';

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

async function fillPasswords(password: string, confirm: string) {
  fireEvent.change(await screen.findByLabelText(/รหัสผ่านใหม่/, { selector: '#reset-password' }), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText(/ยืนยันรหัสผ่านใหม่/), { target: { value: confirm } });
}

describe('/reset-password', () => {
  it('refuses a link with no token without calling the API', async () => {
    window.history.replaceState({}, '', '/reset-password');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<ResetPasswordPage />);

    expect(
      await screen.findByText(/ลิงก์ตั้งรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว/),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops before the request when the two passwords differ', async () => {
    window.history.replaceState({}, '', '/reset-password?token=t1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<ResetPasswordPage />);
    await fillPasswords('newpassword1', 'newpassword2');
    fireEvent.click(screen.getByRole('button', { name: /ตั้งรหัสผ่านใหม่/ }));

    expect(await screen.findByText('รหัสผ่านทั้งสองช่องไม่ตรงกัน')).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the token and says every device was signed out', async () => {
    window.history.replaceState({}, '', '/reset-password?token=t1');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    render(<ResetPasswordPage />);
    await fillPasswords('newpassword1', 'newpassword1');
    fireEvent.click(screen.getByRole('button', { name: /ตั้งรหัสผ่านใหม่/ }));

    expect(await screen.findByText('ตั้งรหัสผ่านใหม่สำเร็จ')).toBeDefined();
    expect(screen.getByText(/อุปกรณ์ทั้งหมดถูกออกจากระบบแล้ว/)).toBeDefined();
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toEqual({ token: 't1', password: 'newpassword1' });
  });

  it('reports the API message when the token is already used', async () => {
    window.history.replaceState({}, '', '/reset-password?token=used');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ detail: 'ลิงก์นี้ถูกใช้งานไปแล้ว' }),
      }),
    );

    render(<ResetPasswordPage />);
    await fillPasswords('newpassword1', 'newpassword1');
    fireEvent.click(screen.getByRole('button', { name: /ตั้งรหัสผ่านใหม่/ }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('ลิงก์นี้ถูกใช้งานไปแล้ว');
    });
  });
});
