import { describe, expect, test } from 'bun:test';
import type {
  HotSeatDraftBoardEntry,
  HotSeatDraftBoardView,
  HotSeatLotteryRevealView,
} from '@hoop-rush/data-contracts';
import {
  draftBoardHasStarted,
  draftPickRevealHoldMs,
  hotSeatDraftStageUnlocked,
  initialHotSeatDraftStage,
  lotteryDrawDurationMs,
  lotteryRevealHoldMs,
  topDraftProspects,
} from './hot-seat-draft-flow.js';

function lottery(fullyRevealed: boolean): HotSeatLotteryRevealView {
  return {
    draftYear: 2027,
    revealCount: fullyRevealed ? 14 : 3,
    totalEntries: 14,
    fullyRevealed,
    picks: [],
    conveyances: [],
    firstRoundObligations: [],
  };
}

function board(overrides: Partial<HotSeatDraftBoardView> = {}): HotSeatDraftBoardView {
  return {
    draftYear: 2027,
    scoutingLevel: 'basic',
    completed: false,
    lotteryFullyRevealed: true,
    onClock: false,
    currentPickNumber: 1,
    currentPickTeamId: null,
    nextUserPickNumber: null,
    workoutsUsed: 0,
    workoutsRemaining: 3,
    order: [],
    picks: [],
    entries: [],
    ...overrides,
  } as HotSeatDraftBoardView;
}

describe('hot seat draft flow', () => {
  test('lands on the lottery until the order is set, then the class, then the draft', () => {
    expect(initialHotSeatDraftStage(null, null)).toBe('lottery');
    expect(initialHotSeatDraftStage(lottery(false), board())).toBe('lottery');
    expect(initialHotSeatDraftStage(lottery(true), board())).toBe('prospects');
    expect(initialHotSeatDraftStage(lottery(true), board({ workoutsUsed: 1 }))).toBe('draft');
    expect(initialHotSeatDraftStage(lottery(true), board({ completed: true }))).toBe('draft');
  });

  test('recognizes a draft that is already under way', () => {
    expect(draftBoardHasStarted(null)).toBe(false);
    expect(draftBoardHasStarted(board())).toBe(false);
    expect(draftBoardHasStarted(board({ picks: [{}] as HotSeatDraftBoardView['picks'] }))).toBe(
      true,
    );
  });

  test('gives the top pick the longest draw beat and skips it for reduced motion', () => {
    expect(lotteryDrawDurationMs(1, true)).toBe(0);
    expect(lotteryDrawDurationMs(1, false)).toBeGreaterThan(lotteryDrawDurationMs(2, false));
    expect(lotteryDrawDurationMs(4, false)).toBeGreaterThan(lotteryDrawDurationMs(5, false));
    expect(lotteryDrawDurationMs(14, false)).toBeGreaterThan(0);
    expect(lotteryRevealHoldMs(1, true)).toBe(0);
    expect(lotteryRevealHoldMs(1, false)).toBeGreaterThan(lotteryRevealHoldMs(2, false));
    expect(lotteryRevealHoldMs(4, false)).toBeGreaterThan(lotteryRevealHoldMs(5, false));
    expect(lotteryRevealHoldMs(14, false)).toBeGreaterThan(0);
  });

  test('keeps draft pick reveals brisk, tiered, and manual under reduced motion', () => {
    expect(draftPickRevealHoldMs(1, false, false)).toBe(2600);
    expect(draftPickRevealHoldMs(4, false, false)).toBe(2200);
    expect(draftPickRevealHoldMs(14, false, false)).toBe(1900);
    expect(draftPickRevealHoldMs(15, false, false)).toBe(1600);
    expect(draftPickRevealHoldMs(30, false, false)).toBe(1600);
    expect(draftPickRevealHoldMs(1, false, false)).toBeGreaterThan(
      draftPickRevealHoldMs(4, false, false),
    );
    expect(draftPickRevealHoldMs(4, false, false)).toBeGreaterThan(
      draftPickRevealHoldMs(5, false, false),
    );
    expect(draftPickRevealHoldMs(14, false, false)).toBeGreaterThan(
      draftPickRevealHoldMs(15, false, false),
    );
    expect(draftPickRevealHoldMs(20, true, false)).toBe(
      draftPickRevealHoldMs(20, false, false) + 400,
    );
    expect(draftPickRevealHoldMs(1, true, true)).toBe(0);
  });

  test('locks class and draft pages until the lottery is fully revealed', () => {
    expect(hotSeatDraftStageUnlocked('lottery', null)).toBe(true);
    expect(hotSeatDraftStageUnlocked('prospects', lottery(false))).toBe(false);
    expect(hotSeatDraftStageUnlocked('draft', lottery(false))).toBe(false);
    expect(hotSeatDraftStageUnlocked('prospects', lottery(true))).toBe(true);
    expect(hotSeatDraftStageUnlocked('draft', lottery(true))).toBe(true);
  });

  test('takes the top five big-board rows in order', () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({
      scouted: { prospectId: `p${String(index + 1)}` },
    })) as unknown as HotSeatDraftBoardEntry[];
    expect(topDraftProspects(entries).map((entry) => entry.scouted.prospectId)).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
    ]);
    expect(topDraftProspects(entries, 2)).toHaveLength(2);
  });
});
