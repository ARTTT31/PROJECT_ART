import { describe, expect, it } from 'vitest';
import { AuthUserSchema } from './schemas';

const base = { id: 7, name: 'Repro', role: 'user' };

describe('AuthUserSchema', () => {
  it('accepts an account whose email column is NULL', () => {
    // `users.email` is nullable server-side (a username-only account), so the
    // API legitimately answers `email: null`. Rejecting it dropped a signed-in
    // session back to "anonymous" and left the login page stuck on its success
    // overlay.
    const parsed = AuthUserSchema.safeParse({ ...base, email: null });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.email).toBeNull();
  });

  it('accepts a normal email and a username-shaped login string', () => {
    expect(AuthUserSchema.safeParse({ ...base, email: 'a@example.com' }).success).toBe(true);
    expect(AuthUserSchema.safeParse({ ...base, email: 'someuser' }).success).toBe(true);
  });

  it('defaults a missing email to null instead of failing the parse', () => {
    const parsed = AuthUserSchema.safeParse(base);

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.email).toBeNull();
  });
});
