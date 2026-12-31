'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  fetchWithAuth,
  fetchWithAuthJson,
  forgetCsrfToken,
  getCsrfToken,
  refreshSessionToken,
} from '@/lib/api/fetchWithAuth';
import { AuthUserSchema } from '@/lib/api/schemas';
import { readUserCookie } from '@/lib/api/userCookie';
import { clearOfflineData } from '@/lib/offline/localStore';
import type { AuthUser, AuthRole } from '@/types';
import { translateText } from '@/lib/i18n/translate';
import { ZodError } from 'zod';

export type { AuthUser, AuthRole };

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: AuthStatus;
  isAuthenticated: boolean;
  /** True once the full profile has been hydrated from localStorage or `/api/v1/profile/me`. */
  profileLoaded: boolean;
  user: AuthUser | null;
  login: (user: AuthUser, sessionId?: string) => void;
  logout: () => void;
  updateUser: (next: Partial<AuthUser>) => void;
  /** Check if session is still valid - returns false if 401 */
  validateSession: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Parse raw JSON user string and validate with Zod runtime schema.
 * Falls back to null on parse failure (instead of silently returning `any`).
 */
function safeParseUser(raw: string | null): AuthUser | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const result = AuthUserSchema.safeParse(parsed);
    if (result.success) return result.data;
    if (typeof window !== 'undefined') {
      console.warn('[AUTH] localStorage user failed Zod validation:', result.error.message);
    }
    return null;
  } catch {
    return null;
  }
}

export function AuthProvider({
  children,
  initialUser = null,
}: {
  children: React.ReactNode;
  /**
   * Session the server read from the readable `user` cookie. Starting from it
   * means a reload renders the signed-in shell in the first HTML instead of a
   * spinner that disappears a moment later.
   */
  initialUser?: AuthUser | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<AuthStatus>(initialUser ? 'authenticated' : 'loading');
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [profileLoaded, setProfileLoaded] = useState(false);

  // ── Validate session helper ──
  // Refresh the token first so an expired access token doesn't 401 (and thus
  // log 'Failed to load resource' noise in the browser console).
  const validateSession = useCallback(async (): Promise<boolean> => {
    const refreshResult = await refreshSessionToken();
    if (!refreshResult.success && refreshResult.isUnauthenticated) return false;
    if (!refreshResult.success) return true; // transient failure — keep session
    try {
      // /profile/me already carries every field AuthUserSchema needs, so it is
      // the single session probe. Calling both it and /auth/session doubled the
      // backend + database work on every mount for the same user.
      const user = await fetchWithAuthJson('/api/v1/profile/me', {}, AuthUserSchema);
      if (user) return true;
      return true;
    } catch (err) {
      if (err instanceof Error) {
        const anyErr = err as Error & { status?: number };
        if (anyErr.status === 401 || anyErr.status === 403) return false;
        if (err instanceof ZodError) {
          // Schema mismatch — session data shape is unexpected but server returned 2xx,
          // keep session alive rather than logging the user out.
          console.warn('[AUTH] Session envelope Zod mismatch (server version drift?)');
          return true;
        }
      }
      // Network error / timeout — treat as valid to not punish cold-starts
      return true;
    }
  }, []);

  // ── Centralized 401 handler ──
  useEffect(() => {
    const handle401 = () => {
      setUser(null);
      setStatus('anonymous');
      localStorage.removeItem('user');
      localStorage.removeItem('session_id');
      // Offline mirrors hold this session's data; the next account on this
      // browser must not inherit them.
      clearOfflineData();
      // Preserve current path+search so login can return the user where they were.
      const publicAuthPaths = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];
      const currentPath = window.location.pathname;
      const isPublicAuthPage = publicAuthPaths.some(
        (p) => currentPath === p || currentPath.startsWith(`${p}/`),
      );
      if (isPublicAuthPage) {
        if (currentPath !== '/login') return;
        return;
      }
      const next = `${currentPath}${window.location.search}`;
      const loginUrl =
        next && next.startsWith('/') && !next.startsWith('//')
          ? `/login?next=${encodeURIComponent(next)}`
          : '/login';
      // Use router.replace for smooth navigation
      router.replace(loginUrl);
    };

    window.addEventListener('auth-logout', handle401);
    return () => window.removeEventListener('auth-logout', handle401);
  }, [router]);

  // 1. Session check on mount — fast-path from localStorage, background verify
  useEffect(() => {
    const initializeAuth = async () => {
      // ── Fast-path: use localStorage/cookie for instant display ──
      let localUser = safeParseUser(localStorage.getItem('user'));
      const hasCachedProfile = localUser !== null;

      // The readable `user` cookie only carries 4 fields (id, role, name, email),
      // whereas localStorage holds the full hydrated profile (quick_links,
      // dashboard_layout, camera_config, etc.). Merge instead of overwriting so
      // reload does not wipe profile fields while /profile/me is in flight.
      const cookieUser = readUserCookie();
      if (cookieUser) {
        const parsedCookie = AuthUserSchema.safeParse(cookieUser);
        if (parsedCookie.success) {
          localUser =
            localUser && localUser.id === parsedCookie.data.id
              ? {
                  ...localUser,
                  ...parsedCookie.data,
                  profile_version:
                    localUser.profile_version || parsedCookie.data.profile_version,
                }
              : parsedCookie.data;
        }
      }

      if (localUser) {
        setUser(localUser);
        setStatus('authenticated');
        if (hasCachedProfile && (!cookieUser || localUser.id === (cookieUser as { id?: unknown }).id)) {
          setProfileLoaded(true);
        }
      }

      // ── Background verify: only run if we have a local user/cookie to validate ──
      // Skip entirely on public pages like /login where no session exists yet.
      if (!localUser) {
        setStatus('anonymous');
        setProfileLoaded(true);
        return;
      }

      try {
        // Refresh the access token first, so the verification calls below don't
        // start with a guaranteed 401 when the token has expired (keeps the
        // browser console free of 'Failed to load resource: 401' noise).
        const refreshResult = await refreshSessionToken();
        if (!refreshResult.success && refreshResult.isUnauthenticated) {
          // Backend rejected the refresh token — session is genuinely invalid.
          setUser(null);
          localStorage.removeItem('user');
          localStorage.removeItem('session_id');
          setStatus('anonymous');
          setProfileLoaded(true);
          return;
        }

        // One authenticated profile read is enough to verify the session and
        // hydrate the user. It returns the user object directly, not the
        // standard envelope.
        const profileJson = await fetchWithAuthJson(
          '/api/v1/profile/me',
          {},
          AuthUserSchema,
        );
        const parsedProfile = AuthUserSchema.safeParse(profileJson);

        if (parsedProfile.success) {
          setUser(parsedProfile.data);
          localStorage.setItem('user', JSON.stringify(parsedProfile.data));
          setStatus('authenticated');
        } else if (!localUser) {
          // Network errors / schema parse failures should NOT log out a locally
          // authenticated user; only clear when there was no cached user.
          setUser(null);
          localStorage.removeItem('user');
          localStorage.removeItem('session_id');
          setStatus('anonymous');
        }
      } catch (e) {
        // Explicit 401 from backend (refresh token invalid / session revoked) → clear auth regardless of local state
        // Any other error (network / timeout / 5xx cold-start) → only clear if no local user cached
        const status = (e as Error & { status?: number })?.status;
        if (status === 401 || !localUser) {
          setUser(null);
          localStorage.removeItem('user');
          localStorage.removeItem('session_id');
          setStatus('anonymous');
        }
      } finally {
        setProfileLoaded(true);
      }
    };

    initializeAuth();

    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (['user', 'session_id'].includes(e.key)) {
        const u = safeParseUser(localStorage.getItem('user'));
        setUser(u);
        setStatus(u ? 'authenticated' : 'anonymous');
      }
    };

    const onLogout = () => {
      setUser(null);
      setStatus('anonymous');
    };

    const onLogin = () => {
      const u = safeParseUser(localStorage.getItem('user'));
      if (!u) return;
      setUser((prev) => {
        if (prev && prev.id === u.id && JSON.stringify(prev) === JSON.stringify(u)) {
          return prev;
        }
        return u;
      });
      setStatus('authenticated');
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('auth-logout', onLogout);
    window.addEventListener('auth-login', onLogin);

    // ── Proactive Keep-Alive: Refresh token + verify session every 15 mins ──
    const keepAliveInterval = setInterval(
      async () => {
        const u = safeParseUser(localStorage.getItem('user'));
        if (!u) return;
        try {
          // Refresh first so the keep-alive session ping doesn't log a 401 in
          // the browser console when the access token has expired.
          const refreshResult = await refreshSessionToken();
          if (!refreshResult.success && refreshResult.isUnauthenticated) {
            window.dispatchEvent(new Event('auth-logout'));
            return;
          }
          await fetchWithAuth('/api/v1/profile/me');
        } catch (e) {
          console.warn('Background session keep-alive ping:', e);
        }
      },
      15 * 60 * 1000,
    );

    // ── Tab re-focus / visibility change handler ──
    // Returning to the tab fires `focus` *and* `visibilitychange` for the same
    // switch, and an unfocused window can regain focus many times a minute.
    // Without a floor each of those refreshed the token (one rotation each) and
    // re-read the profile, which is pure load on the backend and looks like
    // abuse to the rate limiter.
    const SESSION_CHECK_MIN_INTERVAL_MS = 60_000;
    let lastSessionCheck = 0;
    let sessionCheckInFlight = false;

    const onVisibilityChange = async () => {
      if (document.visibilityState !== 'visible') return;
      const u = safeParseUser(localStorage.getItem('user'));
      if (!u) return;
      if (sessionCheckInFlight) return;
      if (Date.now() - lastSessionCheck < SESSION_CHECK_MIN_INTERVAL_MS) return;

      lastSessionCheck = Date.now();
      sessionCheckInFlight = true;
      try {
        // Same as keep-alive: refresh before the session ping so an expired
        // token doesn't surface a 401 in the browser console.
        const refreshResult = await refreshSessionToken();
        if (!refreshResult.success && refreshResult.isUnauthenticated) {
          window.dispatchEvent(new Event('auth-logout'));
          return;
        }
        await fetchWithAuth('/api/v1/profile/me');
      } catch (e) {
        console.warn('Visibility session check:', e);
      } finally {
        sessionCheckInFlight = false;
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);

    return () => {
      clearInterval(keepAliveInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('auth-logout', onLogout);
      window.removeEventListener('auth-login', onLogin);
    };
  }, []);

  const login = useCallback((nextUser: AuthUser, sessionId?: string) => {
    localStorage.setItem('user', JSON.stringify(nextUser));
    if (sessionId) localStorage.setItem('session_id', sessionId);

    setUser(nextUser);
    setStatus('authenticated');
    setProfileLoaded(true);
    window.dispatchEvent(new Event('auth-login'));
  }, []);

  const logout = useCallback(async () => {
    const sessionId = typeof window !== 'undefined' ? localStorage.getItem('session_id') : null;
    // Capture the active CSRF token before clearing local session state so the
    // background logout POST still passes double-submit checks cross-origin.
    const csrfToken = await getCsrfToken().catch(() => null);

    // 1. Immediately wipe local state & cookies for instant UI response
    try {
      localStorage.removeItem('session_id');
      localStorage.removeItem('user');
      clearOfflineData();
      // The CSRF token belongs to the session being ended; the next account in
      // this tab must not send it (see `forgetCsrfToken`).
      forgetCsrfToken();
      document.cookie = 'user=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0';
      document.cookie = 'access_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0';
      document.cookie = 'refresh_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0';
    } catch {}

    setUser(null);
    setStatus('anonymous');
    setProfileLoaded(false);
    window.dispatchEvent(new Event('auth-logout'));

    // T11: purge Cache Storage after logout so no cached (session-scoped)
    // response survives for the next signed-in account.
    try {
      const { clearServiceWorkerCaches } = await import('@/utils/swCacheRules');
      await clearServiceWorkerCaches();
    } catch (e) {
      console.warn('Logout cache purge:', e);
    }

    // 2. Notify backend in background to invalidate session & clear httpOnly cookies
    try {
      // The id travels in the body, never the query string (URLs land in
      // access logs and browser history).
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
      await fetchWithAuth('/api/v1/auth/logout', {
        method: 'POST',
        headers,
        body: JSON.stringify({ session_id: sessionId }),
      });
    } catch (e) {
      console.warn('Backend logout notification:', e);
    }
  }, []);

  const updateUser = useCallback((next: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, ...next };
      localStorage.setItem('user', JSON.stringify(merged));
      return merged;
    });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      isAuthenticated: status === 'authenticated',
      profileLoaded,
      user,
      login,
      logout,
      updateUser,
      validateSession,
    }),
    [status, profileLoaded, user, login, logout, updateUser, validateSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error(
      translateText('useAuth ต้องถูกเรียกภายใน <AuthProvider>', 'useAuth must be used inside <AuthProvider>'),
    );
  }
  return ctx;
}
