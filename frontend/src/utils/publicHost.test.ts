import { describe, expect, it } from 'vitest';
import { isPrivateIpv4, isPrivateIpv6, isPublicExternalHostname } from './publicHost';

describe('publicHost SSRF guards', () => {
  it('blocks private, CGNAT, metadata, multicast, and reserved IPv4 addresses', () => {
    for (const ip of [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '192.0.2.1',
      '192.168.1.1',
      '198.18.0.1',
      '224.0.0.1',
      '240.0.0.1',
    ]) {
      expect(isPrivateIpv4(ip), ip).toBe(true);
      expect(isPublicExternalHostname(ip), ip).toBe(false);
    }
    expect(isPrivateIpv4('8.8.8.8')).toBe(false);
    expect(isPublicExternalHostname('example.com')).toBe(true);
  });

  it('blocks non-public IPv6 literals including IPv4-mapped loopback', () => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
      expect(isPrivateIpv6(ip), ip).toBe(true);
    }
    expect(isPrivateIpv6('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('blocks home.arpa, internal, local, hex and decimal IP hostnames', () => {
    for (const host of ['router.home.arpa', 'db.internal', 'printer.local', '0x7f000001', '2130706433']) {
      expect(isPublicExternalHostname(host), host).toBe(false);
    }
  });
});
