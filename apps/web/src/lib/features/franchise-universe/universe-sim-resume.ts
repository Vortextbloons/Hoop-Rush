import type { UniverseState } from '@hoop-rush/data-contracts';

/**
 * Simulation-resume state, deliberately separate from notice state.
 *
 * When a quick-sim batch pauses mid-flight (live offer or pause
 * condition), the batch's original target slot is remembered here so
 * the player can resume toward it in one tap. Notices are pure
 * presentation: showing, replacing, or expiring a notice — including
 * the confirmation toast after accepting, declining, or countering a
 * trade — must never clear or consume the resume target. The target
 * only changes on the transitions below: a pause sets it, reaching it
 * (or leaving the regular season) clears it, the player resuming or
 * discarding clears it, and loading a run clears it.
 */
export interface SimResumeState {
  readonly targetSlot: number | null;
}

export const EMPTY_RESUME_STATE: SimResumeState = { targetSlot: null };

/** A batch paused early remembers where it was headed; reaching the target needs no resume. */
export function resumeStateWhenPaused(targetSlot: number, completedRegularSlots: number): SimResumeState {
  return { targetSlot: completedRegularSlots < targetSlot ? targetSlot : null };
}

/**
 * After any accepted dispatch, the resume target survives until the
 * simulated slot actually reaches it or the run leaves the regular
 * season. Trade responses, roster moves, and other single commands do
 * not advance the season, so they preserve the target untouched.
 */
export function resumeStateAfterDispatch(state: SimResumeState, after: Pick<UniverseState, 'phase' | 'season'>): SimResumeState {
  if (state.targetSlot === null) return state;
  if (after.phase !== 'regular-season') return EMPTY_RESUME_STATE;
  if (after.season.completedRegularSlots >= state.targetSlot) return EMPTY_RESUME_STATE;
  return state;
}
