/**
 * Shared motion helpers for Hot Seat list reordering (Svelte `animate:flip`).
 * Returns 0ms under `prefers-reduced-motion` so reorderings stay instant for
 * players who opt out of animation. SSR-safe: no window during server render.
 */
export function flipDurationMs(): number {
  if (typeof window === 'undefined') return 240;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240;
}

/**
 * After switching a tabbed section, bring the new panel back under the sticky
 * hub header when the player had scrolled past it. If the panel is already in
 * view, leave the scroll position untouched.
 */
export function revealTabPanel(panelId: string): void {
  if (typeof window === 'undefined') return;
  const panel = document.getElementById(panelId);
  if (panel === null) return;
  const stickyOffset = window.matchMedia('(min-width: 1080px)').matches ? 176 : 12;
  if (panel.getBoundingClientRect().top >= stickyOffset) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}
