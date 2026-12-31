import {
  flipDurationMs as sharedFlipDurationMs,
  revealTabPanel as sharedRevealTabPanel,
} from '#lib/ui/motion.js';

/**
 * Hot Seat motion helpers. Shared logic lives in `#lib/ui/motion.ts`; these
 * wrappers keep Hot Seat's taller sticky hub chrome offsets.
 */
export function flipDurationMs(): number {
  return sharedFlipDurationMs();
}

export function revealTabPanel(panelId: string): void {
  sharedRevealTabPanel(panelId, {
    stickyOffset: 12,
    wideStickyOffset: 176,
    wideMinWidth: 1080,
  });
}
