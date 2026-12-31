import type {
  UniverseDraftBoardEntry,
  UniverseDraftBoardView,
  UniverseLotteryRevealView,
} from '@hoop-rush/data-contracts';

export type UniverseDraftStage = 'lottery' | 'prospects' | 'draft';

export const UNIVERSE_DRAFT_STAGES: readonly UniverseDraftStage[] = [
  'lottery',
  'prospects',
  'draft',
];

export function draftBoardHasStarted(board: UniverseDraftBoardView | null): boolean {
  if (board === null) return false;
  return board.completed || board.picks.length > 0 || board.workoutsUsed > 0;
}

/**
 * Which draft-night page a freshly opened or reloaded room lands on. An
 * in-progress lottery always resumes at the envelopes; a finished lottery
 * opens on the class spotlight until the draft itself is under way.
 */
export function initialUniverseDraftStage(
  lottery: UniverseLotteryRevealView | null,
  draftBoard: UniverseDraftBoardView | null,
): UniverseDraftStage {
  if (lottery === null || !lottery.fullyRevealed) return 'lottery';
  if (draftBoardHasStarted(draftBoard)) return 'draft';
  return 'prospects';
}

/**
 * How long the "envelope is opening" beat holds before the result lands.
 * Pick 1 gets the longest drumroll, the rest of the top four a beat longer
 * than the back half of the lottery. Reduced motion skips the beat entirely.
 */
export function lotteryDrawDurationMs(pickNumber: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  if (pickNumber <= 1) return 1900;
  if (pickNumber <= 4) return 1200;
  return 600;
}

/**
 * How long a revealed pick stays on stage during the automatic draw before
 * the next envelope starts opening. The No. 1 pick and top four get a longer
 * look; the rest of the order moves briskly. Reduced motion skips the hold.
 */
export function lotteryRevealHoldMs(pickNumber: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  if (pickNumber <= 1) return 1600;
  if (pickNumber <= 4) return 1000;
  return 650;
}

/**
 * How long a revealed draft pick stays on the reveal stage before it
 * auto-advances. Roughly half the previous 4300/3500/2900ms holds: the
 * per-pick slam animation lands in about a second, and clicking anywhere on
 * the stage advances instantly, so the hold only needs to give the name and
 * the OVR ring time to read. The No. 1 pick still gets the longest look and
 * the user's own pick earns a small bonus beat. Reduced motion disables
 * auto-advance entirely (0) so the player steps through picks manually.
 */
export function draftPickRevealHoldMs(
  pickNumber: number,
  isUserPick: boolean,
  reducedMotion: boolean,
): number {
  if (reducedMotion) return 0;
  let hold: number;
  if (pickNumber <= 1) hold = 2600;
  else if (pickNumber <= 4) hold = 2200;
  else if (pickNumber <= 14) hold = 1900;
  else hold = 1600;
  return isUserPick ? hold + 400 : hold;
}

export function universeDraftStageUnlocked(
  stage: UniverseDraftStage,
  lottery: UniverseLotteryRevealView | null,
): boolean {
  if (stage === 'lottery') return true;
  return lottery?.fullyRevealed === true;
}

export function topDraftProspects(
  entries: readonly UniverseDraftBoardEntry[],
  limit = 5,
): UniverseDraftBoardEntry[] {
  return entries.slice(0, Math.max(0, limit));
}
