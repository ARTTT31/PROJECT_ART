import { describe, it, expect } from 'vitest';

import {
  QUICK_LINK_ICON_MAP,
  QUICK_LINK_ICON_OPTIONS,
  getQuickLinkFaviconSources,
  getQuickLinkFaviconUrl,
  hasQuickLinkUrl,
  isExternalUrl,
  isPublicExternalHostname,
  matchBrandIconByUrl,
  parseQuickLinks,
  serializeQuickLinks,
} from './quickLinks';

/**
 * These helpers are the only thing standing between user-editable JSON (from the
 * profile page and the saved cloud profile) and the sidebar's rendering, so the
 * rejection rules matter as much as the happy path.
 */

describe('isExternalUrl', () => {
  it('accepts http and https URLs', () => {
    expect(isExternalUrl('https://example.com')).toBe(true);
    expect(isExternalUrl('http://example.com')).toBe(true);
  });

  it('is case-insensitive about the scheme', () => {
    expect(isExternalUrl('HTTPS://Example.com')).toBe(true);
  });

  it('rejects in-app paths and non-http schemes', () => {
    expect(isExternalUrl('/dashboard')).toBe(false);
    expect(isExternalUrl('mailto:someone@example.com')).toBe(false);
    expect(isExternalUrl('example.com')).toBe(false);
  });
});

describe('parseQuickLinks', () => {
  it('returns an empty list for empty input', () => {
    expect(parseQuickLinks(null)).toEqual([]);
    expect(parseQuickLinks(undefined)).toEqual([]);
    expect(parseQuickLinks('')).toEqual([]);
  });

  it('returns an empty list for malformed JSON instead of throwing', () => {
    expect(parseQuickLinks('{not json')).toEqual([]);
  });

  it('returns an empty list when the payload is not an array', () => {
    expect(parseQuickLinks('{"id":"a","label":"A","url":"https://a.test","icon":"link"}')).toEqual(
      [],
    );
  });

  it('keeps a well-formed entry and trims its text fields', () => {
    const raw = JSON.stringify([
      {
        id: '  mail  ',
        label: '  อีเมล  ',
        url: '  https://mail.test  ',
        icon: 'mail',
        color: '  #ff0000  ',
      },
    ]);

    expect(parseQuickLinks(raw)).toEqual([
      { id: 'mail', label: 'อีเมล', url: 'https://mail.test', icon: 'mail', color: '#ff0000' },
    ]);
  });

  it('drops entries that are missing a label or a url', () => {
    const raw = JSON.stringify([
      { id: 'no-label', url: 'https://a.test', icon: 'link' },
      { id: 'no-url', label: 'No URL', icon: 'link' },
      { id: '   ', label: '   ', url: 'https://b.test', icon: 'link' },
      { id: 'ok', label: 'OK', url: 'https://ok.test', icon: 'link' },
    ]);

    expect(parseQuickLinks(raw).map((link) => link.id)).toEqual(['ok']);
  });

  it('drops entries whose icon is not in the known icon set', () => {
    const raw = JSON.stringify([
      { id: 'unknown', label: 'Unknown', url: 'https://a.test', icon: 'definitely-not-an-icon' },
      { id: 'missing', label: 'Missing Icon', url: 'https://b.test' },
      { id: 'ok', label: 'OK', url: 'https://ok.test', icon: 'globe' },
    ]);

    expect(parseQuickLinks(raw).map((link) => link.id)).toEqual(['ok']);
  });

  it('drops non-object entries', () => {
    const raw = JSON.stringify([
      'nope',
      42,
      null,
      { id: 'ok', label: 'OK', url: 'u', icon: 'link' },
    ]);

    expect(parseQuickLinks(raw).map((link) => link.id)).toEqual(['ok']);
  });

  it('invents an id when one is missing so React has a stable key source', () => {
    const raw = JSON.stringify([{ label: 'No id', url: 'https://a.test', icon: 'link' }]);

    const [link] = parseQuickLinks(raw);
    expect(link.id).toBeTruthy();
    expect(typeof link.id).toBe('string');
  });

  it('excludes main menu items and legacy seeded page shortcuts', () => {
    const raw = JSON.stringify([
      { id: 'seed-dashboard', label: 'หน้าหลัก', url: '/dashboard', icon: 'home' },
      { id: 'seed-camera', label: 'กล้องวงจรปิด', url: '/camera', icon: 'camera' },
      { id: 'custom-admin', label: 'จัดการระบบ', url: '/admin', icon: 'shield' },
      { id: 'mail', label: 'Mail', url: 'https://mail.test', icon: 'mail' },
    ]);

    expect(parseQuickLinks(raw).map((link) => link.id)).toEqual(['mail']);
  });
});

describe('serializeQuickLinks', () => {
  it('round-trips through parse without losing data', () => {
    const links = [
      { id: 'a', label: 'A', url: 'https://a.test', icon: 'star' as const },
      { id: 'b', label: 'B', url: 'https://b.test', icon: 'globe' as const, color: '#0066cc' },
    ];

    expect(parseQuickLinks(serializeQuickLinks(links))).toEqual(links);
  });

  it('cleans invalid entries instead of persisting them', () => {
    const dirty = [
      { id: 'ok', label: 'OK', url: 'https://ok.test', icon: 'link' as const },
      { id: 'bad', label: '', url: 'https://bad.test', icon: 'link' as const },
    ];

    expect(JSON.parse(serializeQuickLinks(dirty))).toEqual([
      { id: 'ok', label: 'OK', url: 'https://ok.test', icon: 'link' },
    ]);
  });
});

describe('hasQuickLinkUrl', () => {
  const links = [
    { id: 'a', url: 'https://a.test' },
    { id: 'b', url: 'https://b.test' },
  ];

  it('detects a destination another link already uses', () => {
    expect(hasQuickLinkUrl(links, 'https://a.test')).toBe(true);
    expect(hasQuickLinkUrl(links, '  https://b.test  ')).toBe(true);
  });

  it('ignores the link being edited', () => {
    expect(hasQuickLinkUrl(links, 'https://a.test', 'a')).toBe(false);
  });

  it('allows a new destination and ignores an empty value', () => {
    expect(hasQuickLinkUrl(links, 'https://c.test')).toBe(false);
    expect(hasQuickLinkUrl(links, '   ')).toBe(false);
  });
});

describe('icon catalogue', () => {
  it('offers a picker entry for every selectable icon', () => {
    // A key present in the picker but missing from the map would render as an
    // undefined component at runtime, so both must stay in lockstep.
    for (const option of QUICK_LINK_ICON_OPTIONS) {
      expect(QUICK_LINK_ICON_MAP[option.key]).toBeTruthy();
      expect(option.label).toBeTruthy();
    }
  });

  it('has no duplicate picker keys', () => {
    const keys = QUICK_LINK_ICON_OPTIONS.map((option) => option.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('includes both general UI icons and brand icons with categories', () => {
    const generalIcons = QUICK_LINK_ICON_OPTIONS.filter((o) => o.category === 'general');
    const brandIcons = QUICK_LINK_ICON_OPTIONS.filter((o) => o.category === 'brand');

    expect(generalIcons.length).toBeGreaterThan(30);
    expect(brandIcons.length).toBeGreaterThanOrEqual(20);

    const brandKeys = brandIcons.map((o) => o.key);
    expect(brandKeys).toContain('google');
    expect(brandKeys).toContain('github');
    expect(brandKeys).toContain('line');
    expect(brandKeys).toContain('youtube');
  });
});

describe('favicon helpers', () => {
  it('accepts public external hostnames and rejects local/private hosts', () => {
    expect(isPublicExternalHostname('github.com')).toBe(true);
    expect(isPublicExternalHostname('mail.google.com')).toBe(true);
    expect(isPublicExternalHostname('localhost')).toBe(false);
    expect(isPublicExternalHostname('127.0.0.1')).toBe(false);
    expect(isPublicExternalHostname('192.168.1.50')).toBe(false);
    expect(isPublicExternalHostname('10.0.0.1')).toBe(false);
    expect(isPublicExternalHostname('172.16.0.1')).toBe(false);
    expect(isPublicExternalHostname('nas.local')).toBe(false);
  });

  it('builds a favicon URL only for public http(s) destinations', () => {
    expect(getQuickLinkFaviconUrl('https://github.com/org/repo')).toBe(
      'https://www.google.com/s2/favicons?domain=github.com&sz=64',
    );
    expect(getQuickLinkFaviconUrl('http://192.168.1.10:8080')).toBeNull();
    expect(getQuickLinkFaviconUrl('/dashboard')).toBeNull();
    expect(getQuickLinkFaviconUrl('not-a-url')).toBeNull();
  });

  it('tries the server resolver first for public sites, then fallbacks', () => {
    expect(getQuickLinkFaviconSources('https://github.com/org/repo')).toEqual([
      '/quick-link-icon?url=https%3A%2F%2Fgithub.com%2Forg%2Frepo&sz=64',
      'https://www.google.com/s2/favicons?domain=github.com&sz=64',
      'https://icons.duckduckgo.com/ip3/github.com.ico',
      'https://github.com/favicon.ico',
    ]);
    expect(getQuickLinkFaviconSources('/dashboard')).toEqual([]);
  });

  it('loads the site icon files directly for private LAN hosts', () => {
    expect(getQuickLinkFaviconSources('http://192.168.1.10:8080/app')).toEqual([
      'http://192.168.1.10:8080/favicon.ico',
      'http://192.168.1.10:8080/apple-touch-icon.png',
      'http://192.168.1.10:8080/apple-touch-icon-precomposed.png',
    ]);
  });

  it('matches known brand domains as vector fallbacks', () => {
    expect(matchBrandIconByUrl('https://mail.google.com/mail')).toBe('gmail');
    expect(matchBrandIconByUrl('https://drive.google.com/drive')).toBe('googledrive');
    expect(matchBrandIconByUrl('https://www.github.com/user')).toBe('github');
    expect(matchBrandIconByUrl('https://youtu.be/abc')).toBe('youtube');
    expect(matchBrandIconByUrl('https://unknown-site.example')).toBeNull();
    expect(matchBrandIconByUrl('/camera')).toBeNull();
  });

  it('round-trips favicon quick links through parse/serialize', () => {
    const links = [
      { id: 'f1', label: 'GitHub', url: 'https://github.com', icon: 'favicon' as const },
    ];
    expect(parseQuickLinks(serializeQuickLinks(links))).toEqual(links);
  });
});
