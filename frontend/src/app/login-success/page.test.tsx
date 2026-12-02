import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import LoginSuccessPage from './page';

const mockReplace = vi.fn();
const login = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ login }),
}));

beforeEach(() => {
  mockReplace.mockClear();
  login.mockClear();
  sessionStorage.clear();
  document.cookie = 'user=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/login-success', () => {
  it('falls back to the session API and lands on the dashboard', async () => {
    const user = { id: 1, name: 'Somchai', email: 'somchai@example.com', role: 'user' };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { user } }) }),
    );

    render(<LoginSuccessPage />);

    await waitFor(() => {
      expect(login).toHaveBeenCalledWith(user);
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('honours a same-origin ?next destination from sessionStorage', async () => {
    sessionStorage.setItem('post_login_redirect', '/camera');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { user: { id: 2, name: 'A', email: 'a@b.c', role: 'user' } } }),
      }),
    );

    render(<LoginSuccessPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/camera'));
    // The destination is one-shot: a later visit must not jump there again.
    expect(sessionStorage.getItem('post_login_redirect')).toBeNull();
  });

  it('never redirects to a protocol-relative or absolute URL', async () => {
    sessionStorage.setItem('post_login_redirect', '//evil.example.com/phish');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { user: { id: 3, name: 'B', email: 'b@c.d', role: 'user' } } }),
      }),
    );

    render(<LoginSuccessPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
  });

  it('sends the visitor back to /login when there is no session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));

    render(<LoginSuccessPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
    expect(login).not.toHaveBeenCalled();
  });
});
