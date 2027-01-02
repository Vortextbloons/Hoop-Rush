import { resolve } from '$app/paths';

/**
 * Resolve a catalog-driven dynamic href (nav items, mode entries) whose
 * route is not a literal at the call site. Typed routes have no
 * plain-string overload, so the cast lives here, once.
 */
export function resolveDynamicPath(href: string): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- typed-routes resolve() has no string overload; single cast site.
  return resolve(href as any);
}
