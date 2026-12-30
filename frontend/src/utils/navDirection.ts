/**
 * Route depth used to pick the iOS push/pop direction for page transitions.
 *
 * The dashboard is the root of the stack; every other workspace page sits one
 * level below it, and nested paths add a level per segment. Moving deeper (or
 * sideways) pushes from the right; moving back to a shallower route slides in
 * from the left.
 */
export type NavDirection = 'forward' | 'back' | 'tab' | 'none';

const ROOT_ROUTES = new Set(['/dashboard']);

export function routeDepth(pathname: string): number {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return 0;
  const base = `/${segments[0]}`;
  const baseDepth = ROOT_ROUTES.has(base) ? 0 : 1;
  return baseDepth + Math.max(0, segments.length - 1);
}

let lastPath: string | null = null;

/** Direction for the render of `pathname`; reads the path stored by the last effect. */
export function directionFrom(pathname: string): NavDirection {
  if (lastPath === null || lastPath === pathname) return 'none';
  const nextDepth = routeDepth(pathname);
  const prevDepth = routeDepth(lastPath);
  if (nextDepth === prevDepth && nextDepth <= 1) return 'tab';
  return nextDepth > prevDepth ? 'forward' : 'back';
}

export function rememberPath(pathname: string) {
  lastPath = pathname;
}

/** Test hook: forget the previous route. */
export function resetLastPath() {
  lastPath = null;
}
