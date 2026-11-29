import { describe, expect, it } from 'vitest';
import { isSingleRenditionWall } from './cameraQuality';

/**
 * The "ชัดสุด" switch only does something when a stream offers more than one
 * rendition. It has to stay usable before any manifest has been parsed (unknown
 * is not the same as "single"), show as unavailable when every camera really
 * publishes one level, and stay available as soon as one camera has a choice.
 */
describe('isSingleRenditionWall', () => {
  it('is not single-rendition before any level is known', () => {
    expect(isSingleRenditionWall([undefined, undefined])).toBe(false);
    expect(isSingleRenditionWall([])).toBe(false);
  });

  it('is single-rendition when every known camera publishes one level', () => {
    expect(isSingleRenditionWall([1, 1])).toBe(true);
    expect(isSingleRenditionWall([1, undefined])).toBe(true);
  });

  it('is not single-rendition when any camera offers a choice', () => {
    expect(isSingleRenditionWall([1, 2])).toBe(false);
    expect(isSingleRenditionWall([3])).toBe(false);
  });

  it('treats a report of zero levels as nothing to switch', () => {
    expect(isSingleRenditionWall([0])).toBe(true);
  });
});
