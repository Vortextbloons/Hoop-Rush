import type {
  HotSeatDraftBoardEntry,
  HotSeatDraftBoardView,
  HotSeatLotteryRevealView,
} from '@hoop-rush/data-contracts';

export type HotSeatDraftStage = 'lottery' | 'prospects' | 'draft';

export const HOT_SEAT_DRAFT_STAGES: readonly HotSeatDraftStage[] = [
  'lottery',
  'prospects',
  'draft',
];

export function draftBoardHasStarted(board: HotSeatDraftBoardView | null): boolean {
  if (board === null) return false;
  return board.completed || board.picks.length > 0 || board.workoutsUsed > 0;
}

/**
 * Which draft-night page a freshly opened or reloaded room lands on. An
 * in-progress lottery always resumes at the envelopes; a finished lottery
 * opens on the class spotlight until the draft itself is under way.
 */
export function initialHotSeatDraftStage(
  lottery: HotSeatLotteryRevealView | null,
  draftBoard: HotSeatDraftBoardView | null,
): HotSeatDraftStage {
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
  if (pickNumber <= 1) return 2400;
  if (pickNumber <= 4) return 1850;
  return 1050;
}

export function hotSeatDraftStageUnlocked(
  stage: HotSeatDraftStage,
  lottery: HotSeatLotteryRevealView | null,
): boolean {
  if (stage === 'lottery') return true;
  return lottery?.fullyRevealed === true;
}

export function topDraftProspects(
  entries: readonly HotSeatDraftBoardEntry[],
  limit = 5,
): HotSeatDraftBoardEntry[] {
  return entries.slice(0, Math.max(0, limit));
}
