import { resolve } from '$app/paths';

/**
 * Resolve a catalog-driven dynamic href (nav items, draft/result links)
 * whose route is not a literal at the call site. Typed routes have no
 * plain-string overload, so the cast lives here, once, instead of at
 * every call site.
 */
export function resolveDynamicPath(href: string): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- typed-routes resolve() has no string overload; this helper is the single cast site.
  return resolve(href as any);
}
