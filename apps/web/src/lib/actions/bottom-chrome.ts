const tracked = new Set<HTMLElement>();
let observer: ResizeObserver | null = null;
let listening = false;

function measure(): void {
  let tallest = 0;
  for (const node of tracked) {
    if (!node.isConnected) {
      tracked.delete(node);
      continue;
    }
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) continue;
    tallest = Math.max(tallest, window.innerHeight - rect.top);
  }
  document.documentElement.style.setProperty(
    '--bottom-chrome-height',
    `${String(Math.max(0, Math.round(tallest)))}px`,
  );
}

function listen(): void {
  if (listening) return;
  listening = true;
  observer = new ResizeObserver(measure);
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('orientationchange', measure, { passive: true });
}

/**
 * Tracks a fixed/sticky bottom chrome element (bottom nav, bid dock, compare
 * tray, lineup summary) so pages reserve the exact height via
 * `--bottom-chrome-height`. The measurement includes any gap above the
 * viewport edge and the element's own safe-area padding.
 */
export function trackBottomChrome(node: HTMLElement): { destroy(): void } {
  if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') {
    return { destroy() {} };
  }
  tracked.add(node);
  listen();
  observer?.observe(node);
  measure();
  return {
    destroy() {
      tracked.delete(node);
      observer?.unobserve(node);
      measure();
    },
  };
}
