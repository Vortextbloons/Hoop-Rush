/**
 * Shared motion helpers for list reordering (Svelte `animate:flip`) and tab
 * panel reveals. Reduced-motion aware and SSR-safe.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function flipDurationMs(duration = 240): number {
  if (typeof window === 'undefined') return duration;
  return prefersReducedMotion() ? 0 : duration;
}

export interface RevealTabPanelOptions {
  /** Offset kept above the panel on small screens (default 12px). */
  stickyOffset?: number;
  /** Offset used on wide screens when the mode has taller sticky chrome. */
  wideStickyOffset?: number;
  /** Min-width breakpoint (px) for the wide offset (default 1080). */
  wideMinWidth?: number;
}

/**
 * After switching a tabbed section, bring the new panel back under sticky
 * chrome when the player had scrolled past it. Leaves in-view panels alone.
 */
export function revealTabPanel(panelId: string, options: RevealTabPanelOptions = {}): void {
  if (typeof window === 'undefined') return;
  const panel = document.getElementById(panelId);
  if (panel === null) return;
  const wide =
    options.wideStickyOffset !== undefined &&
    window.matchMedia(`(min-width: ${String(options.wideMinWidth ?? 1080)}px)`).matches;
  const stickyOffset = wide ? (options.wideStickyOffset ?? 12) : (options.stickyOffset ?? 12);
  if (panel.getBoundingClientRect().top >= stickyOffset) return;
  panel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
