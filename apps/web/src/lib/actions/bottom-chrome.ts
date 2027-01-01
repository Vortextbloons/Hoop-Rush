const tracked = new Set<HTMLElement>();
const trackedStickyControls = new Set<HTMLElement>();
let observer: ResizeObserver | null = null;
let stickyObserver: ResizeObserver | null = null;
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
  document.documentElement.style.setProperty('--bottom-chrome-height', `${String(Math.max(0, Math.round(tallest)))}px`);
}

function listen(): void {
  if (listening) return;
  listening = true;
  observer = new ResizeObserver(measure);
  stickyObserver = new ResizeObserver(measureStickyControls);
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('resize', measureStickyControls, { passive: true });
  window.addEventListener('orientationchange', measure, { passive: true });
  window.addEventListener('orientationchange', measureStickyControls, { passive: true });
}

/**
 * Measures the tallest *active* sticky control (unsaved-plan bars, phone
 * deal bar) by its own height — not its viewport extent, which depends on
 * --bottom-chrome-height and would feed back into itself. Consumers lift
 * fixed chrome by this amount only while such a control is on screen,
 * instead of reserving permanent space for it.
 */
function measureStickyControls(): void {
  let tallest = 0;
  for (const node of trackedStickyControls) {
    if (!node.isConnected) {
      trackedStickyControls.delete(node);
      continue;
    }
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) continue;
    tallest = Math.max(tallest, rect.height);
  }
  document.documentElement.style.setProperty('--sticky-control-height', `${String(Math.max(0, Math.round(tallest)))}px`);
}

export function trackStickyControlHeight(node: HTMLElement): { destroy(): void } {
  if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') {
    return { destroy() {} };
  }
  trackedStickyControls.add(node);
  listen();
  stickyObserver?.observe(node);
  measureStickyControls();
  return {
    destroy() {
      trackedStickyControls.delete(node);
      stickyObserver?.unobserve(node);
      measureStickyControls();
    },
  };
}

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
