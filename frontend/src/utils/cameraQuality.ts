/**
 * Quality-switch decisions for the camera wall.
 *
 * MediaMTX typically publishes one rendition, so "sharp" has nothing to switch
 * to — the control must say so instead of being a button that changes nothing.
 * Levels are reported per camera by the player; `undefined` means "not known
 * yet" (the manifest has not parsed), which is not the same as "one level".
 */
export function isSingleRenditionWall(levels: Array<number | undefined>): boolean {
  const known = levels.filter((count): count is number => typeof count === 'number');
  return known.length > 0 && known.every((count) => count <= 1);
}
