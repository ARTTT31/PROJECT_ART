import { describe, expect, it } from 'vitest';

import { resolveProfileLocation } from './profileTab';

describe('resolveProfileLocation', () => {
  it('opens the security tab for ?tab=security', () => {
    expect(resolveProfileLocation('?tab=security', '')).toBe('security');
  });

  it('accepts the tab in the hash and aliases', () => {
    expect(resolveProfileLocation('', '#security')).toBe('security');
    expect(resolveProfileLocation('?tab=password', '')).toBe('security');
    expect(resolveProfileLocation('?tab=account', '')).toBe('profile');
  });

  it('keeps the other tabs and their aliases working', () => {
    expect(resolveProfileLocation('?tab=appearance', '')).toBe('appearance');
    expect(resolveProfileLocation('?tab=alerts', '')).toBe('notifications');
    expect(resolveProfileLocation('?tab=admin', '')).toBe('workspace');
  });

  it('returns null when the link names nothing or something unknown', () => {
    expect(resolveProfileLocation('', '')).toBeNull();
    expect(resolveProfileLocation('?tab=', '')).toBeNull();
    expect(resolveProfileLocation('?tab=billing', '')).toBeNull();
  });
});
