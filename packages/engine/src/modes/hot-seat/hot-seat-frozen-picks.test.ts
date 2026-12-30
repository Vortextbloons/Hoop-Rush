import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { validateTrade } from '../../trade/legality.ts';
import { buildOffseasonCapSheet } from '../../offseason/index.ts';
import { buildHotSeatCapSummary } from './insights.ts';
import {
  activeFrozenFirstRoundPicks,
  applyHardCapLockToCapSheet,
  nextUnconsumedDraftYear,
  syncSecondApronPickFreezes,
} from './hard-cap.ts';
import { createSyntheticHotSeatPlayer } from './player-factory.ts';
import { createHotSeatState, type HotSeatInitialTeam } from './state.ts';
import {
  advanceHotSeatNextSeason,
  advanceHotSeatOffseasonStep,
  evaluateHotSeatDraftTrade,
  evaluateHotSeatSignAndTrade,
  executeHotSeatDraftTrade,
  frozenPickAssetIdsForState,
  hotSeatOffseasonBoard,
  hotSeatShopTradeAsset,
  hotSeatTradeVerdict,
  revealHotSeatLottery,
  runHotSeatDraft,
  startHotSeatDraft,
  startHotSeatOffseason,
} from './index.ts';
import { toTradeLeagueSnapshot } from './projections.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const SEASON_YEAR = 2026;

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`frozen-picks test: expected ${label} to be defined`);
  return value;
}
function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`frozen-picks-test:${label}`));
}

function buildLeague(): HotSeatState {
  const seasonKey = seasonKeyForYear(SEASON_YEAR);
  const teams: HotSeatInitialTeam[] = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 3 ? ('east' as const) : ('west' as const),
  }));
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let p = 0; p < 8; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[p % 5] ?? 'SF';
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 24,
          primaryPosition: primary,
          playablePositions: [primary],
          overall: 70,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'frozen-picks-test',
    runSeed: RUN_SEED,
    seasonYear: SEASON_YEAR,
    userTeamId: must(teams[0], 'first team').teamId,
    teams,
    players,
    nowIso: '2026-01-01T00:00:00.000Z',
  });
}

function playersOf(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => (left.playerId < right.playerId ? -1 : 1));
}

/** Concentrate a team's payroll so it sits above the second apron. */
function putTeamAboveSecondApron(state: HotSeatState, teamId: string, total = 260_000_000): void {
  const roster = playersOf(state, teamId);
  roster.forEach((player, index) => {
    player.contract.salaryDollars =
      index === 0 ? total - 3_000_000 * (roster.length - 1) : 3_000_000;
  });
}

function originalFirstPick(state: HotSeatState, originalTeamId: string, draftYear: number) {
  const asset = state.draftAssets.find(
    (entry) =>
      entry.kind === 'pick' &&
      entry.round === 1 &&
      entry.draftYear === draftYear &&
      entry.originalTeamId === originalTeamId,
  );
  if (asset === undefined)
    throw new Error(`missing ${String(draftYear)} first for ${originalTeamId}`);
  return asset;
}

function partnerTeamOf(state: HotSeatState): string {
  return state.teams.find((team) => team.teamId !== state.userTeamId)?.teamId ?? '';
}

function equalSalarySwap(
  state: HotSeatState,
  senderTeamId: string,
  receiverTeamId: string,
  senderAssetId: string,
): TradeProposal {
  const sender = must(playersOf(state, senderTeamId)[1], 'sender player');
  // Index 2 keeps a concentrated whale salary on index 0 intact.
  const receiver = must(playersOf(state, receiverTeamId)[2], 'receiver player');
  sender.contract.salaryDollars = 30_000_000;
  receiver.contract.salaryDollars = 30_000_000;
  return {
    sides: [
      {
        teamId: senderTeamId as TradeProposal['sides'][number]['teamId'],
        playerIds: [sender.playerId],
        assetIds: [senderAssetId],
      },
      {
        teamId: receiverTeamId as TradeProposal['sides'][number]['teamId'],
        playerIds: [receiver.playerId],
        assetIds: [],
      },
    ],
  };
}

describe('second-apron frozen first-round picks', () => {
  test('blocks the penalized team from trading its next first-rounder in the shared verdict and snapshot', () => {
    const state = buildLeague();
    putTeamAboveSecondApron(state, state.userTeamId);
    const frozen = originalFirstPick(state, state.userTeamId, SEASON_YEAR + 1);

    expect(frozenPickAssetIdsForState(state)).toContain(frozen.pickId);
    expect(toTradeLeagueSnapshot(state).frozenPickAssetIds).toContain(frozen.pickId);

    const proposal = equalSalarySwap(state, state.userTeamId, partnerTeamOf(state), frozen.pickId);
    const verdict = hotSeatTradeVerdict(state, proposal);
    expect(verdict.executable).toBe(false);
    expect(verdict.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');
    expect(verdict.violations[0]?.message).toContain('frozen');
    expect(verdict.violations[0]?.message).toContain(String(SEASON_YEAR + 1));

    // The generic snapshot legality behind AI execution agrees.
    const generic = validateTrade(toTradeLeagueSnapshot(state), proposal);
    expect(generic.legal).toBe(false);
    expect(generic.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');

    // A later first-rounder from the same over-apron team is not frozen.
    const later = originalFirstPick(state, state.userTeamId, SEASON_YEAR + 3);
    expect(frozenPickAssetIdsForState(state)).not.toContain(later.pickId);
    const laterVerdict = hotSeatTradeVerdict(
      state,
      equalSalarySwap(state, state.userTeamId, partnerTeamOf(state), later.pickId),
    );
    expect(laterVerdict.violations.map((entry) => entry.code)).not.toContain(
      'second-apron-pick-frozen',
    );

    // Shopping the frozen pick finds no legal market either.
    expect(hotSeatShopTradeAsset(state, frozen.pickId)).toEqual([]);
  });

  test('blocks a frozen pick sent by the third team in a three-team cycle', () => {
    const state = buildLeague();
    const partnerId = partnerTeamOf(state);
    const thirdId =
      state.teams.find((team) => team.teamId !== state.userTeamId && team.teamId !== partnerId)
        ?.teamId ?? '';
    putTeamAboveSecondApron(state, thirdId);
    const thirdFrozen = originalFirstPick(state, thirdId, SEASON_YEAR + 1);

    const userPlayer = must(playersOf(state, state.userTeamId)[1], 'user player');
    const partnerPlayer = must(playersOf(state, partnerId)[1], 'partner player');
    const thirdPlayer = must(playersOf(state, thirdId)[1], 'third-team player');
    for (const player of [userPlayer, partnerPlayer, thirdPlayer]) {
      player.contract.salaryDollars = 30_000_000;
    }
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: state.userTeamId,
          playerIds: [userPlayer.playerId],
          assetIds: [],
        },
        {
          teamId: partnerId as TradeProposal['sides'][number]['teamId'],
          playerIds: [partnerPlayer.playerId],
          assetIds: [],
        },
        {
          teamId: thirdId as TradeProposal['sides'][number]['teamId'],
          playerIds: [thirdPlayer.playerId],
          assetIds: [thirdFrozen.pickId],
        },
      ],
    };
    const verdict = hotSeatTradeVerdict(state, proposal);
    const frozenViolation = verdict.violations.find(
      (entry) => entry.code === 'second-apron-pick-frozen',
    );
    expect(frozenViolation?.teamId).toBe(thirdId);
    expect(verdict.executable).toBe(false);
  });

  test('freeze follows the original team, not the current owner', () => {
    const state = buildLeague();
    const partnerId = partnerTeamOf(state);
    putTeamAboveSecondApron(state, state.userTeamId);
    const partnerPick = originalFirstPick(state, partnerId, SEASON_YEAR + 1);
    partnerPick.ownerTeamId = state.userTeamId;

    // The user may freely move another club's first-rounder.
    const ownVerdict = hotSeatTradeVerdict(
      state,
      equalSalarySwap(state, state.userTeamId, partnerId, partnerPick.pickId),
    );
    expect(ownVerdict.violations.map((entry) => entry.code)).not.toContain(
      'second-apron-pick-frozen',
    );

    // Once the partner itself is over the second apron, its original
    // pick freezes in whoever's hands hold it.
    putTeamAboveSecondApron(state, partnerId);
    expect(frozenPickAssetIdsForState(state)).toContain(partnerPick.pickId);
    const frozenVerdict = hotSeatTradeVerdict(
      state,
      equalSalarySwap(state, state.userTeamId, partnerId, partnerPick.pickId),
    );
    expect(frozenVerdict.violations.map((entry) => entry.code)).toContain(
      'second-apron-pick-frozen',
    );
  });

  test('a hard-cap lock alone never freezes a pick', () => {
    const state = buildLeague();
    state.hardCapLocks = [
      {
        teamId: state.userTeamId,
        seasonKey: state.seasonKey,
        hardCap: 'second-apron',
        reason: 'Test lock.',
      },
    ];

    const summary = buildHotSeatCapSummary(state);
    expect(summary.hardCappedAt).toBe('second-apron');
    expect(summary.apronPickPenaltyYear).toBeNull();
    expect(summary.apronPenaltyNote).toContain('only when payroll is above the second apron');
    expect(summary.apronPenaltyNote).not.toContain('is frozen to the end');

    const sheet = buildOffseasonCapSheet({
      teamId: state.userTeamId,
      payrollDollars: 24_000_000,
      seasonYear: SEASON_YEAR,
      baseSeasonYear: SEASON_YEAR,
    });
    const locked = applyHardCapLockToCapSheet(sheet, state.hardCapLocks[0] ?? null);
    expect(locked.hardCappedAt).toBe('second-apron');
    expect(locked.apronPickPenaltyYear ?? null).toBeNull();

    const own = originalFirstPick(state, state.userTeamId, SEASON_YEAR + 1);
    const verdict = hotSeatTradeVerdict(
      state,
      equalSalarySwap(state, state.userTeamId, partnerTeamOf(state), own.pickId),
    );
    expect(verdict.violations.map((entry) => entry.code)).not.toContain('second-apron-pick-frozen');
    expect(frozenPickAssetIdsForState(state)).not.toContain(own.pickId);
  });

  test('assessed freezes persist across reload and rollover, then re-assess for the new season', () => {
    const state = buildLeague();
    putTeamAboveSecondApron(state, state.userTeamId);
    syncSecondApronPickFreezes(state);
    expect(state.frozenFirstRoundPicks).toEqual([
      { originalTeamId: state.userTeamId, draftYear: SEASON_YEAR + 1 },
    ]);

    // Payroll dips below the apron after assessment: the freeze sticks.
    for (const player of playersOf(state, state.userTeamId)) {
      player.contract.salaryDollars = 3_000_000;
    }
    const reloaded = hotSeatStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reloaded.frozenFirstRoundPicks).toEqual(state.frozenFirstRoundPicks);
    expect(buildHotSeatCapSummary(reloaded).apronPickPenaltyYear).toBe(SEASON_YEAR + 1);
    const frozen = originalFirstPick(reloaded, reloaded.userTeamId, SEASON_YEAR + 1);
    const verdict = hotSeatTradeVerdict(
      reloaded,
      equalSalarySwap(reloaded, reloaded.userTeamId, partnerTeamOf(reloaded), frozen.pickId),
    );
    expect(verdict.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');

    // Rollover prunes the past draft year and assesses the new season.
    putTeamAboveSecondApron(reloaded, reloaded.userTeamId);
    const rolled = advanceHotSeatNextSeason(reloaded);
    expect(rolled.completed).toBe(false);
    expect(reloaded.seasonYear).toBe(SEASON_YEAR + 1);
    expect(reloaded.frozenFirstRoundPicks).toEqual([
      { originalTeamId: reloaded.userTeamId, draftYear: SEASON_YEAR + 2 },
    ]);
    expect(hotSeatStateSchema.parse(reloaded)).toEqual(reloaded);
  });

  test('draft-night trades cannot move a frozen live slot', () => {
    const state = buildLeague();
    putTeamAboveSecondApron(state, state.userTeamId);
    state.phase = 'lottery-and-draft';
    const draft = startHotSeatDraft(state);
    revealHotSeatLottery(state, 99);
    expect(state.frozenFirstRoundPicks).toContainEqual({
      originalTeamId: state.userTeamId,
      draftYear: draft.draftYear,
    });

    const slot = draft.order.find(
      (entry) =>
        entry.round === 1 &&
        entry.originalTeamId === state.userTeamId &&
        entry.teamId === state.userTeamId,
    );
    if (slot === undefined) throw new Error('missing user first-round slot');
    const partnerId = state.teams.find((team) => team.teamId !== state.userTeamId)?.teamId ?? '';
    const proposal = equalSalarySwap(state, state.userTeamId, partnerId, slot.pickId);

    const preview = evaluateHotSeatDraftTrade(state, proposal);
    expect(preview.legal).toBe(false);
    expect(preview.executable).toBe(false);
    expect(preview.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');
    expect(() => executeHotSeatDraftTrade(state, proposal)).toThrow(/frozen/);
  });

  test('sign-and-trade packages cannot spend a frozen pick as consideration', () => {
    const state = buildLeague();
    // Every fixture contract runs two years; shorten the target's deal.
    const target_rival = must(
      state.players.find((player) => player.teamId !== state.userTeamId),
      'rival target player',
    );
    target_rival.contract.yearsRemaining = 1;
    target_rival.contract.birdRights = true;
    target_rival.summaryRatings = { ...target_rival.summaryRatings, overallRating: 88 };
    target_rival.starPatience = 90;

    state.phase = 'options-extensions-fa';
    startHotSeatOffseason(state);
    advanceHotSeatOffseasonStep(state);
    const board = hotSeatOffseasonBoard(state);
    const target = board?.freeAgents.find((fa) => fa.playerId === target_rival.playerId);
    if (target === undefined) throw new Error('missing sign-and-trade target');

    putTeamAboveSecondApron(state, state.userTeamId);
    const frozen = originalFirstPick(state, state.userTeamId, SEASON_YEAR + 1);
    const evaluation = evaluateHotSeatSignAndTrade(state, {
      playerId: target.playerId,
      firstYearSalaryDollars: target.expectedSalaryDollars,
      years: 3,
      option: 'none',
      outgoingPlayerIds: [],
      outgoingAssetIds: [frozen.pickId],
      role: 'star',
      minutes: 34,
    });
    expect(evaluation.legal).toBe(false);
    expect(evaluation.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');
  });

  test('completed draft drops the spent freeze and projects onto the next unconsumed year in FA', () => {
    const state = buildLeague();
    putTeamAboveSecondApron(state, state.userTeamId);
    state.phase = 'lottery-and-draft';
    const draft = startHotSeatDraft(state);
    const spentYear = draft.draftYear;
    const nextYear = spentYear + 1;
    const spentSlot = draft.order.find(
      (slot) => slot.round === 1 && slot.originalTeamId === state.userTeamId,
    );
    if (spentSlot === undefined) throw new Error('missing user first-round slot');

    // In progress, the live slot is the frozen asset.
    expect(nextUnconsumedDraftYear(state)).toBe(spentYear);
    expect(frozenPickAssetIdsForState(state)).toContain(spentSlot.pickId);

    revealHotSeatLottery(state, 99);
    const result = runHotSeatDraft(state);
    expect(result.completed).toBe(true);
    expect(state.draft?.completed).toBe(true);
    // Spent assets are consumed from the future cupboard.
    expect(state.draftAssets.some((asset) => asset.pickId === spentSlot.pickId)).toBe(false);

    // The spent freeze is gone everywhere; the projection now targets
    // the next unconsumed draft year.
    expect(nextUnconsumedDraftYear(state)).toBe(nextYear);
    expect(activeFrozenFirstRoundPicks(state)).toEqual([
      { originalTeamId: state.userTeamId, draftYear: nextYear },
    ]);
    expect(state.frozenFirstRoundPicks).toEqual([
      { originalTeamId: state.userTeamId, draftYear: nextYear },
    ]);
    const frozenIds = frozenPickAssetIdsForState(state);
    expect(frozenIds).not.toContain(spentSlot.pickId);
    const nextPick = originalFirstPick(state, state.userTeamId, nextYear);
    expect(frozenIds).toContain(nextPick.pickId);
    expect(toTradeLeagueSnapshot(state).frozenPickAssetIds).toEqual([nextPick.pickId]);

    const summary = buildHotSeatCapSummary(state);
    expect(summary.apronPickPenaltyYear).toBe(nextYear);
    expect(summary.apronPenaltyNote).toContain(`${String(nextYear)} first-round pick`);
    expect(summary.apronPenaltyNote).not.toContain(`${String(spentYear)} first-round pick`);

    // Shared legality in the post-draft window blocks the next pick,
    // not the spent one (which no longer exists as an asset).
    const verdict = hotSeatTradeVerdict(
      state,
      equalSalarySwap(state, state.userTeamId, partnerTeamOf(state), nextPick.pickId),
    );
    expect(verdict.violations.map((entry) => entry.code)).toContain('second-apron-pick-frozen');
    expect(verdict.violations[0]?.message).toContain(String(nextYear));

    // FA cap-sheet messaging follows the same next-year rule.
    state.phase = 'options-extensions-fa';
    startHotSeatOffseason(state);
    advanceHotSeatOffseasonStep(state);
    const boardSheet = hotSeatOffseasonBoard(state)?.capSheet;
    expect(boardSheet?.apronPickPenaltyYear).toBe(nextYear);
    expect(boardSheet?.apronPenaltyNote).toContain(`${String(nextYear)} first-round pick`);
    expect(boardSheet?.apronPenaltyNote).not.toContain(`${String(spentYear)} first-round pick`);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});
