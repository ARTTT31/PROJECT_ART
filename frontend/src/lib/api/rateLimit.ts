/**
 * 429 handling, shared by every request.
 *
 * The API now sends `Retry-After` on its own rate limits. Reading it in one
 * place means the whole app answers a refusal the same way — a toast that says
 * how long to wait — instead of each caller inventing its own message (or none,
 * which is how a burst of 429s used to look like a broken page).
 */

export const RATE_LIMIT_EVENT = 'api-rate-limited';

export interface RateLimitDetail {
  /** Seconds to wait, as the API asked. */
  retryAfter: number;
  /** Request path that was refused, for a more useful message. */
  path: string;
}

/** The wait the API asked for, or a sane minute when it did not say. */
export function retryAfterSeconds(response: Response): number {
  const header = response.headers.get('Retry-After');
  const seconds = Number(header);
  if (header && Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  return 60;
}

/** Announce a refusal once, so one listener can explain it. */
export function announceRateLimit(path: string, seconds: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<RateLimitDetail>(RATE_LIMIT_EVENT, {
      detail: { retryAfter: seconds, path },
    }),
  );
}

/** Subscribe to refusals; returns the unsubscribe function. */
export function onRateLimited(handler: (detail: RateLimitDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<RateLimitDetail>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(RATE_LIMIT_EVENT, listener);
  return () => window.removeEventListener(RATE_LIMIT_EVENT, listener);
}
