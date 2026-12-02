import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DangerZoneCard from './DangerZoneCard';
import { showError } from '@/utils/sweetalert';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('@/utils/sweetalert', () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

beforeEach(() => {
  mockReplace.mockClear();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openDialog() {
  fireEvent.click(screen.getAllByRole('button', { name: /ลบบัญชีของฉัน/ })[0]);
  return screen.findByLabelText(/พิมพ์คำยืนยัน/);
}

describe('DangerZoneCard', () => {
  it('will not submit until the word is typed and a password is given', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<DangerZoneCard />);
    await openDialog();

    const submit = screen.getByRole('button', { name: /ลบบัญชีถาวร/ }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/พิมพ์คำยืนยัน/), { target: { value: 'ลบ' } });
    fireEvent.change(screen.getByLabelText(/รหัสผ่านปัจจุบัน/), { target: { value: 'pw123456' } });
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/พิมพ์คำยืนยัน/), { target: { value: 'ลบบัญชี' } });
    expect(submit.disabled).toBe(false);
  });

  it('calls the PDPA delete endpoint, clears the session and leaves for /login', async () => {
    localStorage.setItem('user', '{"id":1}');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: 'success' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<DangerZoneCard />);
    await openDialog();
    fireEvent.change(screen.getByLabelText(/พิมพ์คำยืนยัน/), { target: { value: 'ลบบัญชี' } });
    fireEvent.change(screen.getByLabelText(/รหัสผ่านปัจจุบัน/), { target: { value: 'pw123456' } });
    fireEvent.click(screen.getByRole('button', { name: /ลบบัญชีถาวร/ }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));

    // The first call is the CSRF token fetch; find the delete itself.
    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/v1/profile/me'));
    expect(call).toBeDefined();
    const [url, init] = call as [string, RequestInit];
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(String(init.body))).toEqual({ password: 'pw123456' });
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('keeps the account when the password is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ detail: 'รหัสผ่านไม่ถูกต้อง' }),
      }),
    );

    render(<DangerZoneCard />);
    await openDialog();
    fireEvent.change(screen.getByLabelText(/พิมพ์คำยืนยัน/), { target: { value: 'ลบบัญชี' } });
    fireEvent.change(screen.getByLabelText(/รหัสผ่านปัจจุบัน/), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /ลบบัญชีถาวร/ }));

    await waitFor(() => expect(vi.mocked(showError)).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
