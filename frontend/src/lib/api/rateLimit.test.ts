import { describe, expect, it, vi } from 'vitest';
import { announceRateLimit, onRateLimited, retryAfterSeconds } from './rateLimit';

function responseWith(headers: Record<string, string>): Response {
  return new Response(null, { status: 429, headers });
}

describe('rateLimit', () => {
  it('reads the wait the API asked for', () => {
    expect(retryAfterSeconds(responseWith({ 'Retry-After': '42' }))).toBe(42);
    // Fractional values are rounded up: retrying after 0.4s would fail again.
    expect(retryAfterSeconds(responseWith({ 'Retry-After': '0.4' }))).toBe(1);
  });

  it('falls back to a minute when the header is missing or nonsense', () => {
    expect(retryAfterSeconds(responseWith({}))).toBe(60);
    expect(retryAfterSeconds(responseWith({ 'Retry-After': 'soon' }))).toBe(60);
    expect(retryAfterSeconds(responseWith({ 'Retry-After': '0' }))).toBe(60);
  });

  it('delivers the wait to listeners until they unsubscribe', () => {
    const handler = vi.fn();
    const unsubscribe = onRateLimited(handler);

    announceRateLimit('/api/v1/cameras', 15);
    expect(handler).toHaveBeenCalledWith({ retryAfter: 15, path: '/api/v1/cameras' });

    unsubscribe();
    announceRateLimit('/api/v1/cameras', 20);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
