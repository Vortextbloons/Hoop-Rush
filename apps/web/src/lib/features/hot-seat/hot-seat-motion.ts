/**
 * Shared motion helpers for Hot Seat list reordering (Svelte `animate:flip`).
 * Returns 0ms under `prefers-reduced-motion` so reorderings stay instant for
 * players who opt out of animation. SSR-safe: no window during server render.
 */
export function flipDurationMs(): number {
  if (typeof window === 'undefined') return 240;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240;
}
