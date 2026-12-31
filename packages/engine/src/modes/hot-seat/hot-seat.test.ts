import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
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
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { simulatePlayerProgression } from '../../progression/index.ts';
import { applyHotSeatCommand, createHotSeatState, offseasonPrimaryActionOf } from './index.ts';
import { createSyntheticHotSeatPlayer } from './player-factory.ts';
import { scheduleForState } from './phases/game-sim.ts';
import type { HotSeatInitialTeam } from './state.ts';
import { executeHotSeatTrade } from './commands.ts';
import { makeHotSeatDraftPick, runHotSeatDraft, startHotSeatDraft } from './phases/draft.ts';
import { toTradeLeagueIndex, toTradeLeagueSnapshot } from './projections.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 8;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-test:${label}`));
}

function buildTestLeague(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: TEAM_COUNT }, (_, teamIndex) => {
    const teamId = franchiseIdSchema.parse(`team-0${String(teamIndex)}`);
    return {
      teamId,
      displayName: `Team ${String(teamIndex)}`,
      abbreviation: `T${String(teamIndex)}`,
      conference: teamIndex < TEAM_COUNT / 2 ? 'east' : 'west',
    };
  });
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < ROSTER_SIZE; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      const primary = primaryPositions[playerIndex % primaryPositions.length] ?? 'SF';
      const overall = 66 + ((playerIndex + Number(team.teamId.slice(-1))) % 16);
      const age = 23 + (playerIndex % 8);
      const trajectorySeed = testSeed(`career:${playerId}`);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age,
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed,
          contract: {
            salaryDollars: 3_000_000 + overall * 100_000,
            yearsRemaining: 1 + ((playerIndex + 1) % 4),
            optionType: playerIndex === 0 ? 'team' : playerIndex === 1 ? 'player' : 'none',
            rookieScale: false,
            birdRights: playerIndex % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    clockYears: 4,
    teams,
    players,
  });
}

const ENV = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

describe('hot seat canonical state', () => {
  test('creates a schema-valid six-team league with a balanced 82-slot schedule', () => {
    const state = buildTestLeague();
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    expect(state.phase).toBe('regular-season');
    expect(state.header.clockYears).toBe(4);
    expect(state.header.tradeDeadlineSlot).toBe(52);
    expect(state.header.ownerMandate.label.length).toBeGreaterThan(0);
    expect(state.draftAssets).toHaveLength(TEAM_COUNT * 2 * 5);
    expect(state.players).toHaveLength(TEAM_COUNT * ROSTER_SIZE);
    expect(state.teams.every((team) => team.gmPersonality.length > 0)).toBe(true);

    const schedule = scheduleForState(state);
    expect(schedule).toHaveLength((TEAM_COUNT * 82) / 2);
    expect(new Set(schedule.map((game) => game.gameId)).size).toBe(schedule.length);
    const perTeam = new Map<string, number>();
    const homePerTeam = new Map<string, number>();
    const slots = new Map<number, number>();
    for (const game of schedule) {
      perTeam.set(game.homeTeamId, (perTeam.get(game.homeTeamId) ?? 0) + 1);
      perTeam.set(game.awayTeamId, (perTeam.get(game.awayTeamId) ?? 0) + 1);
      homePerTeam.set(game.homeTeamId, (homePerTeam.get(game.homeTeamId) ?? 0) + 1);
      slots.set(game.slot, (slots.get(game.slot) ?? 0) + 1);
    }
    expect(slots.size).toBe(82);
    for (const count of slots.values()) expect(count).toBe(TEAM_COUNT / 2);
    for (const team of state.teams) {
      expect(perTeam.get(team.teamId)).toBe(82);
      expect(homePerTeam.get(team.teamId)).toBe(41);
    }
  });

  test('projects to a valid trade snapshot/index and supports a deterministic command slot', () => {
    const state = buildTestLeague();
    const snapshot = toTradeLeagueSnapshot(state);
    expect(snapshot.teams).toHaveLength(TEAM_COUNT);
    expect(snapshot.players).toHaveLength(TEAM_COUNT * ROSTER_SIZE);
    for (const team of snapshot.teams) {
      expect(team.wins + team.losses).toBe(82);
      expect(team.draftAssets.length).toBeGreaterThan(0);
    }
    expect(toTradeLeagueIndex(state).teams).toHaveLength(TEAM_COUNT);

    const command = {
      type: 'advance-hot-seat-regular' as const,
      commandId: commandIdSchema.parse('cmd-0001'),
      runId: state.runId,
      expectedRevision: 0,
      slots: 1,
    };
    const first = applyHotSeatCommand(state, command, ENV);
    const second = applyHotSeatCommand(state, command, ENV);
    expect(first.result.status).toBe('accepted');
    expect(first.result.revisionAfter).toBe(1);
    expect(first.state).toEqual(second.state);
    expect(first.result).toEqual(second.result);
    expect(first.state.season.completedRegularSlots).toBe(1);
    expect(first.state.season.games).toHaveLength(TEAM_COUNT / 2);
    expect(first.state.season.playerStats.length).toBeGreaterThan(0);

    const stale = applyHotSeatCommand(
      first.state,
      { ...command, commandId: commandIdSchema.parse('cmd-0002') },
      ENV,
    );
    expect(stale.result.status).toBe('rejected');
    expect(stale.result.rejection?.code).toBe('revision-mismatch');
    const wrongPhase = applyHotSeatCommand(
      state,
      {
        type: 'run-hot-seat-draft',
        commandId: commandIdSchema.parse('cmd-0003'),
        runId: state.runId,
        expectedRevision: 0,
      },
      ENV,
    );
    expect(wrongPhase.result.status).toBe('rejected');
    expect(wrongPhase.result.rejection?.code).toBe('phase-mismatch');
  });

  test('locks trades at the mid-season deadline until the offseason', () => {
    const state = buildTestLeague();
    const afterDeadline = structuredClone(state);
    afterDeadline.season.completedRegularSlots = afterDeadline.header.tradeDeadlineSlot;
    const firstPlayer = state.players.find((player) => player.teamId === state.teams[0]?.teamId);
    const secondPlayer = state.players.find((player) => player.teamId === state.teams[1]?.teamId);
    if (firstPlayer === undefined || secondPlayer === undefined) throw new Error('missing players');
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: state.teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
          playerIds: [firstPlayer.playerId],
          assetIds: [],
        },
        {
          teamId: state.teams[1]?.teamId ?? franchiseIdSchema.parse('team-01'),
          playerIds: [secondPlayer.playerId],
          assetIds: [],
        },
      ],
    };
    const locked = executeHotSeatTrade(afterDeadline, proposal);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.rejection.code).toBe('trade-deadline-passed');
  });

  test('runs lottery, auto-draft, and rookie graduation with full canonical profiles', () => {
    const state = buildTestLeague();
    const initialPlayerCount = state.players.length;
    const draft = startHotSeatDraft(state);
    expect(draft.lottery.resolvedPicks).toHaveLength(2);
    expect(draft.order).toHaveLength(TEAM_COUNT * 2);
    const result = runHotSeatDraft(state);
    expect(result.picksMade).toBe(TEAM_COUNT * 2);
    expect(result.completed).toBe(true);
    expect(state.draft?.completed).toBe(true);
    expect(state.players.length).toBe(initialPlayerCount + TEAM_COUNT * 2);
    const firstPick = state.draft?.picks[0];
    if (firstPick === undefined) throw new Error('missing first pick');
    const rookie = state.players.find((player) => player.playerId === firstPick.prospectId);
    if (rookie === undefined) throw new Error('missing graduated rookie');
    expect(rookie.isRookie).toBe(true);
    expect(rookie.draftYear).toBe(draft.draftYear);
    expect(rookie.contract.rookieScale).toBe(true);
    expect(rookie.contract.optionType).toBe('team');
    expect(rookie.contract.yearsRemaining).toBe(4);
    expect(rookie.contract.salaryDollars).toBeGreaterThan(0);
    expect(rookie.contract.signedSeasonKey).toBe(seasonKeyForYear(draft.draftYear));
    expect(Object.keys(rookie.detailedRatings)).toHaveLength(18);
    expect(Object.keys(rookie.tendencies)).toHaveLength(23);
    expect(rookie.trajectory.length).toBeGreaterThan(0);
    expect(rookie.potentialOverall).toBeGreaterThanOrEqual(rookie.summaryRatings.overallRating);
    expect(state.gmLedger.filter((entry) => entry.kind === 'draft-pick').length).toBe(2);
    expect(
      state.draftAssets.some(
        (asset) => asset.kind === 'pick' && asset.draftYear === draft.draftYear,
      ),
    ).toBe(false);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('accepts an explicit user draft pick and logs it to the GM ledger', () => {
    const state = buildTestLeague();
    const draft = startHotSeatDraft(state);
    const firstSlot = draft.order[0];
    if (firstSlot === undefined) throw new Error('missing draft slot');
    firstSlot.teamId = state.userTeamId;
    const prospectId = `hs-${String(draft.draftYear)}-p001`;
    const picked = makeHotSeatDraftPick(state, prospectId);
    expect(picked.result.prospectId).toBe(prospectId);
    expect(picked.result.teamId).toBe(state.userTeamId);
    expect(
      state.gmLedger.some(
        (entry) => entry.kind === 'draft-pick' && entry.prospectId === prospectId,
      ),
    ).toBe(true);
  });

  test('persists progression potential and shifts year-indexed undrafted state', () => {
    const base = buildSeasonDraftCandidate({
      franchiseId: 'team-00',
      eraId: '1990s',
      index: 0,
    });
    const player = {
      playerId: base.playerId,
      displayName: base.displayName,
      positions: base.positions.playable,
      age: 25,
      ratings: base.detailedRatings,
      tendencies: base.tendencies,
      minutesPerGame: 30,
      trajectory: 'Steady' as const,
      peakOverall: 80,
      potentialOverall: 93,
      baselineSummary: base.summaryRatings,
    };
    const first = simulatePlayerProgression({
      seed: RUN_SEED,
      years: 1,
      yearOffset: 0,
      player,
    });
    const shifted = simulatePlayerProgression({
      seed: RUN_SEED,
      years: 1,
      yearOffset: 3,
      player,
    });
    expect(first.potentialOverall).toBe(93);
    expect(shifted.potentialOverall).toBe(93);
    expect(first.rows[1]?.age).toBe(26);
    expect(shifted.rows[1]).not.toEqual(first.rows[1]);
  });
});

describe('offseasonPrimaryActionOf', () => {
  test('a completed offseason always continues — live offers never gate progression', () => {
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: true,
        offseasonStarted: true,
        inOffseasonView: true,
      }),
    ).toEqual({ kind: 'continue-to-progression' });
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: true,
        offseasonStarted: true,
        inOffseasonView: false,
      }),
    ).toEqual({ kind: 'continue-to-progression' });
  });

  test('an unfinished offseason keeps its normal next step', () => {
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: false,
        offseasonStarted: true,
        inOffseasonView: true,
      }),
    ).toEqual({ kind: 'auto-complete' });
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: false,
        offseasonStarted: false,
        inOffseasonView: false,
      }),
    ).toEqual({ kind: 'open-offseason' });
  });
});
