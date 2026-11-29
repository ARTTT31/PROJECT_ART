import { describe, expect, it } from 'vitest';
import { normalizeHlsUrl, sanitizeCameraStreams, stripCameraCredentials } from './cameraUrl';

describe('stripCameraCredentials', () => {
  it('removes stored credentials from http camera URLs', () => {
    expect(stripCameraCredentials('https://admin:attack@cam.local/stream.jpg')).toBe(
      'https://cam.local/stream.jpg',
    );
  });

  it('removes user-only userinfo', () => {
    expect(stripCameraCredentials('http://viewer@cam.local/v1/mjpeg')).toBe(
      'http://cam.local/v1/mjpeg',
    );
  });

  it('leaves credential-free URLs untouched', () => {
    expect(stripCameraCredentials('https://cam.local/snap.jpg?token=short')).toBe(
      'https://cam.local/snap.jpg?token=short',
    );
  });

  it('handles schemes the URL parser rejects via the regex fallback', () => {
    expect(stripCameraCredentials('rtsp://admin:password@192.168.1.10/ch1')).toBe(
      'rtsp://192.168.1.10/ch1',
    );
  });
});

describe('sanitizeCameraStreams', () => {
  it('migrates the removed iframe type to simulated', () => {
    const [out] = sanitizeCameraStreams([
      { id: '1', name: 'Legacy', streamType: 'iframe', url: 'https://nvr.local/ui' },
    ]);
    expect(out.streamType).toBe('simulated');
    expect(out.url).toBeNull();
  });

  it('strips credentials from every stored URL', () => {
    const [out] = sanitizeCameraStreams([
      {
        id: '2',
        name: 'Backyard',
        streamType: 'snapshot',
        url: 'https://root:secret@cam.local/img',
      },
    ]);
    expect(out.url).toBe('https://cam.local/img');
  });
});

/**
 * A MediaMTX path (`https://host:8888/stream2`) is the most common thing an
 * operator types into the camera form, and hls.js rejects it outright. The
 * manifest name has to be filled in for those, and only those.
 */
describe('normalizeHlsUrl', () => {
  it('appends index.m3u8 to a MediaMTX path', () => {
    expect(normalizeHlsUrl('https://camera.example:8888/stream2')).toBe(
      'https://camera.example:8888/stream2/index.m3u8',
    );
  });

  it('treats a trailing slash as the same path', () => {
    expect(normalizeHlsUrl('https://camera.example:8888/stream2/')).toBe(
      'https://camera.example:8888/stream2/index.m3u8',
    );
  });

  it('fills in the file for a LAN camera on a bare origin', () => {
    expect(normalizeHlsUrl('http://192.168.1.50:8080/live')).toBe(
      'http://192.168.1.50:8080/live/index.m3u8',
    );
  });

  it('leaves an existing manifest alone', () => {
    const url = 'https://camera.example/live/main.m3u8';
    expect(normalizeHlsUrl(url)).toBe(url);
  });

  it('keeps the query string of an existing manifest', () => {
    const url = 'https://camera.example/live/main.m3u8?token=abc';
    expect(normalizeHlsUrl(url)).toBe(url);
  });

  it('accepts an upper-case extension without appending a second file', () => {
    const url = 'https://camera.example/live/MAIN.M3U8';
    expect(normalizeHlsUrl(url)).toBe(url);
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeHlsUrl('  https://camera.example/live  ')).toBe(
      'https://camera.example/live/index.m3u8',
    );
  });

  it('returns an empty value untouched', () => {
    expect(normalizeHlsUrl('')).toBe('');
  });

  it('returns unparseable input as typed instead of throwing', () => {
    expect(normalizeHlsUrl('not a url')).toBe('not a url');
  });
});
