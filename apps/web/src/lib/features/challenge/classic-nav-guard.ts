import { beforeNavigate } from '$app/navigation';
import type { ClassicDraftState } from '@hoop-rush/data-contracts';
let bypass = false;
export function setClassicGuardBypass(enabled: boolean): void {
  bypass = enabled;
}
export interface ClassicGuardTarget {
  pathname: string;
  search: string;
}
/**
 * The guard only protects a Classic draft while the Classic draft UI is the
 * visible one. In the Sandbox-free Quick Play preset a saved Classic draft
 * may exist in storage, but it is not on screen, so navigating away (e.g.
 * Play 82 into /classic/challenge) must not be blocked or discard it.
 */
export function classicDraftVisibleToGuard(
  draft: ClassicDraftState | null,
  sandboxPreset: boolean,
): ClassicDraftState | null {
  return sandboxPreset ? null : draft;
}
export function shouldBlockForClassicDraft(draft: ClassicDraftState | null): boolean {
  return draft?.status === 'drafting';
}
export function registerClassicDraftNavigationGuard(
  getDraft: () => ClassicDraftState | null,
  onBlocked: (target: ClassicGuardTarget) => void,
): () => void {
  let active = true;
  beforeNavigate((nav) => {
    const bypassOnce = bypass;
    bypass = false;
    if (nav.shallow && nav.type === 'goto') return;
    if (!active) return;
    if (bypassOnce) return;
    if (nav.willUnload) return;
    if (!shouldBlockForClassicDraft(getDraft())) return;
    nav.cancel();
    const url = nav.to?.url;
    onBlocked({ pathname: url?.pathname ?? '/', search: url?.search ?? '' });
  });
  return () => {
    active = false;
  };
}
