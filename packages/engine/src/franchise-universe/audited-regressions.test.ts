import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type HotSeatDraftAsset,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { scoutProspect } from '../draft-lab/index.ts';
import {
  allocateMinutes,
  cpuRotationFor,
  rotationForPlayers,
  type LeagueRotationPlayer,
} from '../league/rotation.ts';
import { simulatePlayerProgression } from '../progression/index.ts';
import { createEngineContext } from '../sim/kernel.ts';
import { createRng } from '../sim/rng.ts';
import { createHotSeatProspect, createSyntheticHotSeatPlayer } from './player-factory.ts';
import { runHotSeatDraft, startHotSeatDraft } from './phases/draft.ts';
import { simulateHotSeatGame } from './phases/game-sim.ts';
import { createHotSeatState, type HotSeatInitialTeam } from './state.ts';
import { buildHistoricalDraftClass } from './variants/hot-seat/scenarios/draft-class.ts';
import type { HotSeatHistoricalCatalog, HotSeatHistoricalPlayer } from './variants/hot-seat/scenarios/types.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('hot-seat-audited-regressions'));
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`audited-regressions:${label}`));
}

// ---------------------------------------------------------------------------
// Rotation minutes (PHI seed 4, slot 49 crash)
// ---------------------------------------------------------------------------

function rotationPlayer(id: string, mpg: number, overall = 75): LeagueRotationPlayer {
  return {
    playerId: id,
    positions: { playable: ['PG', 'SG', 'SF', 'PF', 'C'], primary: 'SF' },
    summaryRatings: { overallRating: overall },
    anchors: { minutesPerGame: mpg, gamesPlayed: 60 },
    stamina: { historicalMpg: mpg },
  };
}

function targetsOf(players: readonly LeagueRotationPlayer[], targets: Record<string, number>) {
  return players.map((player) => targets[player.playerId] ?? 0);
}

describe('rotation minute conservation', () => {
  test('six eligible players with two zero-MPG scores stay legal and sum to 240', () => {
    // Mirrors the crash: historical Simmons/Noel minutes baseline is zero,
    // the other four eligible players carry all the positive weight.
    const players = [
      rotationPlayer('zero-a', 0, 82),
      rotationPlayer('zero-b', 0, 80),
      rotationPlayer('pos-a', 32, 78),
      rotationPlayer('pos-b', 30, 76),
      rotationPlayer('pos-c', 28, 74),
      rotationPlayer('pos-d', 26, 72),
    ];
    const selection = rotationForPlayers(players, { tiers: {} });
    const values = targetsOf(players, selection.minuteTargets);
    expect(values.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...values)).toBeLessThanOrEqual(48);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(selection.starters).toHaveLength(5);
  });

  test('ordinary valid distributions keep their previous shape', () => {
    const players = Array.from({ length: 10 }, (_, index) =>
      rotationPlayer(`p-${String(index)}`, 34 - index * 2, 80 - index),
    );
    const before = allocateMinutes(
      players.map((player) => player.anchors?.minutesPerGame ?? 0),
      240,
      38,
    );
    expect(before.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...before)).toBeLessThanOrEqual(38);
    const selection = rotationForPlayers(players, { tiers: {} });
    const values = targetsOf(players, selection.minuteTargets);
    expect(values.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...values)).toBeLessThanOrEqual(48);

    // A zero-baseline player in a full rotation still only receives the
    // token minute the allocator has always granted outside the defect.
    const eleven = [...players, rotationPlayer('zero-tail', 0, 60)];
    const withZero = rotationForPlayers(eleven, { tiers: {} });
    expect(withZero.minuteTargets['zero-tail']).toBe(1);
    expect(targetsOf(eleven, withZero.minuteTargets).reduce((s, v) => s + v, 0)).toBe(240);
  });

  test('pinned overrides below 240 still distribute the remainder legally', () => {
    const players = [
      rotationPlayer('star-a', 34, 88),
      rotationPlayer('star-b', 32, 85),
      rotationPlayer('pos-a', 28, 75),
      rotationPlayer('pos-b', 26, 73),
      rotationPlayer('zero-a', 0, 80),
      rotationPlayer('zero-b', 0, 79),
    ];
    const selection = rotationForPlayers(players, {
      tiers: {},
      minuteTargets: { 'star-a': 36, 'star-b': 30 },
    });
    const values = targetsOf(players, selection.minuteTargets);
    expect(selection.minuteTargets['star-a']).toBe(36);
    expect(selection.minuteTargets['star-b']).toBe(30);
    expect(values.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...values)).toBeLessThanOrEqual(48);
  });

  test('pinned overrides at or above 240 and all-zero unlocked pools conserve 240 legally', () => {
    const pinned = [
      rotationPlayer('a', 30),
      rotationPlayer('b', 30),
      rotationPlayer('c', 30),
      rotationPlayer('d', 30),
      rotationPlayer('e', 30),
      rotationPlayer('f', 30),
    ];
    const pinnedSelection = rotationForPlayers(pinned, {
      tiers: {},
      minuteTargets: { a: 40, b: 40, c: 40, d: 40, e: 40, f: 40 },
    });
    expect(targetsOf(pinned, pinnedSelection.minuteTargets).reduce((s, v) => s + v, 0)).toBe(240);
    expect(Math.max(...targetsOf(pinned, pinnedSelection.minuteTargets))).toBeLessThanOrEqual(48);

    const zeroUnlocked = [
      rotationPlayer('pinned', 30),
      ...Array.from({ length: 5 }, (_, index) => rotationPlayer(`z-${String(index)}`, 0)),
    ];
    const zeroSelection = rotationForPlayers(zeroUnlocked, {
      tiers: {},
      minuteTargets: { pinned: 30 },
    });
    const zeroValues = targetsOf(zeroUnlocked, zeroSelection.minuteTargets);
    expect(zeroValues.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...zeroValues)).toBeLessThanOrEqual(48);
    expect(zeroSelection.minuteTargets['pinned']).toBe(30);
  });

  test('cpu rotation with zero-MPG eligible players stays legal', () => {
    const players = [
      rotationPlayer('zero-a', 0, 82),
      rotationPlayer('zero-b', 0, 80),
      rotationPlayer('pos-a', 34, 79),
      rotationPlayer('pos-b', 32, 77),
      rotationPlayer('pos-c', 30, 75),
      rotationPlayer('pos-d', 28, 73),
    ];
    const { allocation } = cpuRotationFor(players);
    expect(allocation.reduce((sum, value) => sum + value, 0)).toBe(240);
    expect(Math.max(...allocation)).toBeLessThanOrEqual(48);
    expect(Math.min(...allocation)).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Shared league builders
// ---------------------------------------------------------------------------

function syntheticPlayer(
  playerId: string,
  teamId: string,
  seasonYear: number,
  input: { overall?: number; mpg?: number; index?: number } = {},
): HotSeatPlayer {
  const franchise = franchiseIdSchema.parse(teamId);
  const pid = playerIdSchema.parse(playerId);
  const overall = input.overall ?? 70;
  const player = createSyntheticHotSeatPlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, franchise, 'hot-seat', seasonKeyForYear(seasonYear)),
    displayName: `Player ${playerId}`,
    teamId: franchise,
    age: 25,
    primaryPosition: 'SF',
    playablePositions: ['PG', 'SG', 'SF', 'PF', 'C'],
    overall,
    seed: testSeed(`profile:${playerId}`),
    trajectorySeed: testSeed(`career:${playerId}`),
    contract: {
      salaryDollars: 5_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: seasonKeyForYear(seasonYear),
    },
    isRookie: false,
    draftYear: null,
  });
  if (input.mpg !== undefined) {
    return {
      ...player,
      stamina: { ...player.stamina, historicalMpg: input.mpg, rating: player.stamina.rating },
    };
  }
  return player;
}

const EAST_FILLERS = Array.from(
  { length: 12 },
  (_, index) => `east-${String(index + 4).padStart(2, '0')}`,
);
const WEST_FILLERS = Array.from(
  { length: 14 },
  (_, index) => `west-${String(index + 2).padStart(2, '0')}`,
);
const EAST_IDS = ['celtics', 'nets', 'hawks', ...EAST_FILLERS];
const WEST_IDS = ['spurs', ...WEST_FILLERS];

/** Build a 30-team league whose standings follow strongestFirst exactly. */
function buildLeague30(options: {
  readonly seasonYear: number;
  readonly strongestFirst: readonly string[];
  readonly userTeamId?: string;
  readonly seed?: Seed;
}): HotSeatState {
  const teams: HotSeatInitialTeam[] = [
    ...EAST_IDS.map((teamId) => ({
      teamId: franchiseIdSchema.parse(teamId),
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'east' as const,
    })),
    ...WEST_IDS.map((teamId) => ({
      teamId: franchiseIdSchema.parse(teamId),
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'west' as const,
    })),
  ];
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < 8; index += 1) {
      players.push(
        syntheticPlayer(`p-${team.teamId}-${String(index)}`, team.teamId, options.seasonYear, {
          overall: 68 + ((index * 3) % 10),
          index,
        }),
      );
    }
  }
  const state = createHotSeatState({
    runId: 'audited-regressions-30',
    runSeed: options.seed ?? RUN_SEED,
    nowIso: NOW,
    seasonYear: options.seasonYear,
    userTeamId: franchiseIdSchema.parse(options.userTeamId ?? 'celtics'),
    teams,
    players,
  });
  // Pairwise results: the stronger team always wins, points 110-100.
  const games: HotSeatState['season']['games'] = [];
  let gameIndex = 0;
  for (let i = 0; i < options.strongestFirst.length; i += 1) {
    for (let j = i + 1; j < options.strongestFirst.length; j += 1) {
      const home = options.strongestFirst[i] ?? '';
      const away = options.strongestFirst[j] ?? '';
      gameIndex += 1;
      games.push({
        gameId: `audited-g-${String(gameIndex)}`,
        phase: 'regular',
        slot: (gameIndex % 82) + 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: gameIndex,
        homeTeamId: franchiseIdSchema.parse(home),
        awayTeamId: franchiseIdSchema.parse(away),
        homePoints: 110,
        awayPoints: 100,
        overtimePeriods: 0,
      });
    }
  }
  state.season.games = games;
  return state;
}

function setPickAsset(
  state: HotSeatState,
  originalTeamId: string,
  draftYear: number,
  ownerTeamId: string,
  protection: 'unprotected' | 'top-3' | 'lottery' = 'unprotected',
): void {
  const asset = state.draftAssets.find(
    (entry) =>
      entry.kind === 'pick' &&
      entry.originalTeamId === franchiseIdSchema.parse(originalTeamId) &&
      entry.draftYear === draftYear &&
      entry.round === 1,
  );
  if (asset === undefined) throw new Error(`missing pick asset for ${originalTeamId}`);
  asset.ownerTeamId = franchiseIdSchema.parse(ownerTeamId);
  asset.protection = protection;
}

function addSwapAsset(
  state: HotSeatState,
  holder: string,
  counterparty: string,
  draftYear: number,
): void {
  const asset: HotSeatDraftAsset = {
    pickId: `swap-${holder}-${counterparty}-${String(draftYear)}`,
    kind: 'swap',
    counterpartyTeamId: franchiseIdSchema.parse(counterparty),
    round: 1,
    draftYear,
    protection: 'unprotected',
    ownerTeamId: franchiseIdSchema.parse(holder),
  };
  state.draftAssets.push(asset);
}

function roundOneSlot(state: HotSeatState, originalTeamId: string) {
  const draft = state.draft;
  if (draft === null) throw new Error('missing draft');
  const slot = draft.order.find(
    (entry) =>
      entry.round === 1 && entry.originalTeamId === franchiseIdSchema.parse(originalTeamId),
  );
  if (slot === undefined) throw new Error(`missing round-1 slot for ${originalTeamId}`);
  return slot;
}

// ---------------------------------------------------------------------------
// Game-sim integration (the slot-49 crash path)
// ---------------------------------------------------------------------------

describe('hot seat game simulation with zero-MPG eligible players', () => {
  test('simulateHotSeatGame stays legal, plays the zero-MPG pair, and never recalls the injured', () => {
    const seasonYear = 2016;
    const userTeamId = 'audited-sixers';
    const oppTeamId = 'audited-opp';
    const teams: HotSeatInitialTeam[] = [
      {
        teamId: franchiseIdSchema.parse(userTeamId),
        displayName: 'Audited Sixers',
        abbreviation: 'PHI',
        conference: 'east',
      },
      {
        teamId: franchiseIdSchema.parse(oppTeamId),
        displayName: 'Audited Opponent',
        abbreviation: 'OPP',
        conference: 'west',
      },
    ];
    const positiveIds = ['pos-a', 'pos-b', 'pos-c', 'pos-d'];
    const zeroIds = ['zero-a', 'zero-b'];
    const injuredIds = ['inj-a', 'inj-b'];
    const players = [
      ...positiveIds.map((id, index) =>
        syntheticPlayer(`p-${id}`, userTeamId, seasonYear, { overall: 76 - index, mpg: 30 }),
      ),
      ...zeroIds.map((id, index) =>
        syntheticPlayer(`p-${id}`, userTeamId, seasonYear, { overall: 82 - index, mpg: 0 }),
      ),
      ...injuredIds.map((id) =>
        syntheticPlayer(`p-${id}`, userTeamId, seasonYear, { overall: 70, mpg: 24 }),
      ),
      ...Array.from({ length: 8 }, (_, index) =>
        syntheticPlayer(`p-opp-${String(index)}`, oppTeamId, seasonYear, {
          overall: 72,
          mpg: 28,
        }),
      ),
    ];
    const state = createHotSeatState({
      runId: 'audited-game-sim',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear,
      userTeamId: franchiseIdSchema.parse(userTeamId),
      teams,
      players,
    });
    const health = state.season.health[userTeamId];
    if (health === undefined) throw new Error('missing user health');
    for (const id of injuredIds) {
      const entry = health.players[`p-${id}`];
      if (entry !== undefined) {
        entry.injuryGamesRemaining = 4;
        entry.injuryLabel = 'test injury';
      }
    }
    const { result } = simulateHotSeatGame(
      state,
      {
        gameId: 'audited-slot49',
        phase: 'regular',
        slot: 49,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 49,
        homeTeamId: userTeamId,
        awayTeamId: oppTeamId,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    const userBox = result.homeTeamId === userTeamId ? result.home : result.away;
    const maxSeconds = (48 + 5 * result.overtimePeriods) * 60;
    for (const line of userBox.players) {
      expect(line.seconds).toBeLessThanOrEqual(maxSeconds);
    }
    const playedIds = new Set(
      userBox.players.filter((line) => line.seconds > 0).map((line) => line.playerId),
    );
    for (const id of zeroIds) expect(playedIds.has(`p-${id}`)).toBe(true);
    for (const id of injuredIds) {
      expect(playedIds.has(`p-${id}`)).toBe(false);
      expect(health.players[`p-${id}`]?.injuryGamesRemaining).toBe(3);
    }
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});

// ---------------------------------------------------------------------------
// Draft swap resolution over the full order
// ---------------------------------------------------------------------------

describe('hot seat draft swap resolution', () => {
  const fillersMixed = [
    ...EAST_FILLERS.slice(0, 6),
    ...WEST_FILLERS.slice(0, 7),
    ...EAST_FILLERS.slice(6),
    ...WEST_FILLERS.slice(7),
  ];

  test('playoff holder swaps into a lottery counterparty pick (Boston/Nets 2017 shape)', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'nets', 2017, 'nets');
    setPickAsset(state, 'celtics', 2017, 'celtics');
    addSwapAsset(state, 'celtics', 'nets', 2017);
    const draft = startHotSeatDraft(state);
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('nets'));
    expect(roundOneSlot(state, 'nets').pickNumber).toBeLessThanOrEqual(14);
    expect(roundOneSlot(state, 'celtics').pickNumber).toBeGreaterThanOrEqual(15);
    const resolvedNets = draft.lottery.resolvedPicks.find(
      (pick) => pick.originalTeamId === franchiseIdSchema.parse('nets'),
    );
    expect(resolvedNets?.ownerTeamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(
      draft.lottery.conveyances.some(
        (entry) => entry.outcome === 'swapped' && entry.holderTeamId === 'celtics',
      ),
    ).toBe(true);
    const roundOne = draft.order.filter((slot) => slot.round === 1);
    expect(new Set(roundOne.map((slot) => slot.originalTeamId as string)).size).toBe(30);
    expect(new Set(draft.order.map((slot) => slot.pickId)).size).toBe(draft.order.length);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('playoff holder swaps into a lottery counterparty pick (San Antonio/Atlanta 2026 shape)', () => {
    const state = buildLeague30({
      seasonYear: 2025,
      strongestFirst: ['spurs', 'celtics', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'hawks', 2026, 'hawks');
    setPickAsset(state, 'spurs', 2026, 'spurs');
    addSwapAsset(state, 'spurs', 'hawks', 2026);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'hawks').teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(roundOneSlot(state, 'spurs').teamId).toBe(franchiseIdSchema.parse('hawks'));
  });

  test('lottery holder does not swap down into a playoff counterparty pick', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'nets', 2017, 'nets');
    setPickAsset(state, 'celtics', 2017, 'celtics');
    addSwapAsset(state, 'nets', 'celtics', 2017);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('nets'));
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('celtics'));
  });

  test('both-playoff swap exchanges the weakest qualified pick for the strongest', () => {
    const strongestFirst = [
      'spurs',
      'celtics',
      ...WEST_FILLERS.slice(0, 7),
      ...EAST_FILLERS.slice(0, 6),
      'hawks',
      ...EAST_FILLERS.slice(6),
      ...WEST_FILLERS.slice(7),
      'nets',
    ];
    const state = buildLeague30({ seasonYear: 2016, strongestFirst });
    setPickAsset(state, 'spurs', 2017, 'spurs');
    setPickAsset(state, 'hawks', 2017, 'hawks');
    addSwapAsset(state, 'spurs', 'hawks', 2017);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'hawks').pickNumber).toBe(15);
    expect(roundOneSlot(state, 'spurs').pickNumber).toBe(30);
    expect(roundOneSlot(state, 'hawks').teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(roundOneSlot(state, 'spurs').teamId).toBe(franchiseIdSchema.parse('hawks'));
  });

  test('a counterparty pick already conveyed to a third team cannot also be swapped', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'nets', 2017, 'spurs');
    setPickAsset(state, 'celtics', 2017, 'celtics');
    addSwapAsset(state, 'celtics', 'nets', 2017);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('celtics'));
  });

  test('lottery protection retains the pick, after which the swap can still exercise', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'nets', 2017, 'spurs', 'lottery');
    setPickAsset(state, 'celtics', 2017, 'celtics');
    addSwapAsset(state, 'celtics', 'nets', 2017);
    const draft = startHotSeatDraft(state);
    expect(
      draft.lottery.conveyances.some(
        (entry) => entry.outcome === 'protected-retained' && entry.pickId.includes('nets'),
      ),
    ).toBe(true);
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('nets'));
  });

  test('a holder whose own pick was conveyed away cannot exercise the swap', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'celtics', 2017, 'spurs');
    setPickAsset(state, 'nets', 2017, 'nets');
    addSwapAsset(state, 'celtics', 'nets', 2017);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('nets'));
  });

  test('two swap rights on the same target exercise only once', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
    });
    setPickAsset(state, 'nets', 2017, 'nets');
    setPickAsset(state, 'celtics', 2017, 'celtics');
    setPickAsset(state, 'spurs', 2017, 'spurs');
    addSwapAsset(state, 'celtics', 'nets', 2017);
    addSwapAsset(state, 'spurs', 'nets', 2017);
    startHotSeatDraft(state);
    expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(roundOneSlot(state, 'celtics').teamId).toBe(franchiseIdSchema.parse('nets'));
    expect(roundOneSlot(state, 'spurs').teamId).toBe(franchiseIdSchema.parse('spurs'));
  });

  test('lottery-versus-lottery swaps follow the drawn final picks across seeds', () => {
    for (let seedIndex = 0; seedIndex < 6; seedIndex += 1) {
      const state = buildLeague30({
        seasonYear: 2016,
        strongestFirst: ['celtics', 'spurs', ...fillersMixed, 'hawks', 'nets'],
        seed: testSeed(`swap-loop-${String(seedIndex)}`),
      });
      setPickAsset(state, 'nets', 2017, 'nets');
      setPickAsset(state, 'hawks', 2017, 'hawks');
      addSwapAsset(state, 'hawks', 'nets', 2017);
      const draft = startHotSeatDraft(state);
      const netsFinal = draft.lottery.resolvedPicks.find(
        (pick) => pick.originalTeamId === franchiseIdSchema.parse('nets'),
      )?.finalPick;
      const hawksFinal = draft.lottery.resolvedPicks.find(
        (pick) => pick.originalTeamId === franchiseIdSchema.parse('hawks'),
      )?.finalPick;
      if (netsFinal === undefined || hawksFinal === undefined) throw new Error('missing picks');
      if (netsFinal < hawksFinal) {
        expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('hawks'));
        expect(roundOneSlot(state, 'hawks').teamId).toBe(franchiseIdSchema.parse('nets'));
      } else {
        expect(roundOneSlot(state, 'nets').teamId).toBe(franchiseIdSchema.parse('nets'));
        expect(roundOneSlot(state, 'hawks').teamId).toBe(franchiseIdSchema.parse('hawks'));
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Historical prospect estimation
// ---------------------------------------------------------------------------

function histPlayer(input: {
  readonly name: string;
  readonly seasonKey: string;
  readonly overall: number;
  readonly age?: number;
  readonly draftYear?: number | null;
  readonly draftPick?: number | null;
  readonly mpg?: number;
  readonly games?: number;
  readonly threePoint?: number;
}): HotSeatHistoricalPlayer {
  const base = buildSeasonDraftCandidate({
    franchiseId: 'sixers',
    eraId: '2010s',
    index: 3,
  });
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const pid = playerIdSchema.parse(`p-audited-${slug}`);
  return {
    ...base,
    playerId: pid,
    playerVersionId: playerVersionId(pid, 'sixers', '2010s', input.seasonKey),
    franchiseId: franchiseIdSchema.parse('sixers'),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    displayName: input.name,
    summaryRatings: {
      overallRating: input.overall,
      offenseRating: input.overall,
      defenseRating: input.overall,
    },
    detailedRatings:
      input.threePoint === undefined
        ? base.detailedRatings
        : { ...base.detailedRatings, threePoint: input.threePoint },
    stamina: { ...base.stamina, historicalMpg: input.mpg ?? 24 },
    anchors: {
      gamesPlayed: input.games ?? 60,
      minutesPerGame: input.mpg ?? 24,
      pointsPerGame: 8,
      reboundsPerGame: 3,
      offensiveReboundsPerGame: 1,
      defensiveReboundsPerGame: 2,
      assistsPerGame: 2,
      stealsPerGame: 0.8,
      blocksPerGame: 0.5,
      turnoversPerGame: 1.2,
      fieldGoalPct: 0.45,
      threePointPct: null,
      freeThrowPct: 0.75,
      threePointAttemptRate: null,
      freeThrowAttemptRate: 0.15,
    },
    age: input.age ?? 20,
    draftYear: input.draftYear !== undefined ? input.draftYear : 2013,
    draftPick: input.draftPick ?? null,
    isRookie: (input.games ?? 60) >= 0,
  };
}

function histCatalog(
  seasons: readonly { seasonKey: string; seasonYear: number; roster: HotSeatHistoricalPlayer[] }[],
): HotSeatHistoricalCatalog {
  return {
    schemaVersion: 1,
    catalogVersion: 'audited-fixture',
    seasons: seasons.map((season) => ({
      seasonKey: seasonKeySchema.parse(season.seasonKey),
      seasonYear: season.seasonYear,
      teams: [
        {
          teamId: franchiseIdSchema.parse('sixers'),
          displayName: 'Sixers',
          abbreviation: 'PHI',
          conference: 'east' as const,
          roster: season.roster,
        },
      ],
    })),
  };
}

function class2013Catalog(): HotSeatHistoricalCatalog {
  return histCatalog([
    {
      seasonKey: '2013-14',
      seasonYear: 2013,
      roster: [
        histPlayer({
          name: 'Bust One',
          seasonKey: '2013-14',
          overall: 42,
          age: 20,
          draftPick: 1,
          mpg: 13,
          games: 52,
        }),
        histPlayer({
          name: 'Raw Two',
          seasonKey: '2013-14',
          overall: 42,
          age: 19,
          draftPick: 2,
          mpg: 29,
          games: 79,
        }),
        histPlayer({
          name: 'Redshirt Three',
          seasonKey: '2013-14',
          overall: 78,
          age: 19,
          draftPick: 3,
          mpg: 0,
          games: 0,
        }),
        histPlayer({
          name: 'Only Sample Five',
          seasonKey: '2013-14',
          overall: 40,
          age: 21,
          draftPick: 5,
          mpg: 22,
          games: 82,
        }),
        histPlayer({
          name: 'Normal Ten',
          seasonKey: '2013-14',
          overall: 69,
          age: 19,
          draftPick: 10,
          mpg: 30,
          games: 80,
          threePoint: 90,
        }),
        histPlayer({
          name: 'Fringe Fourteen',
          seasonKey: '2013-14',
          overall: 75,
          age: 20,
          draftPick: 14,
          mpg: 28,
          games: 70,
        }),
      ],
    },
    {
      seasonKey: '2014-15',
      seasonYear: 2014,
      roster: [
        histPlayer({
          name: 'Bust One',
          seasonKey: '2014-15',
          overall: 65,
          age: 21,
          draftPick: 1,
          mpg: 16,
          games: 57,
        }),
        histPlayer({
          name: 'Raw Two',
          seasonKey: '2014-15',
          overall: 75,
          age: 20,
          draftPick: 2,
          mpg: 33,
          games: 59,
        }),
        histPlayer({
          name: 'Redshirt Three',
          seasonKey: '2014-15',
          overall: 89,
          age: 20,
          draftPick: 3,
          mpg: 34,
          games: 81,
        }),
        histPlayer({
          name: 'Normal Ten',
          seasonKey: '2014-15',
          overall: 74,
          age: 20,
          draftPick: 10,
          mpg: 32,
          games: 78,
          threePoint: 90,
        }),
      ],
    },
  ]);
}

describe('historical prospect estimation', () => {
  test('elite picks on tiny or crushed rookie samples become credible prospects, not 40s', () => {
    const result = buildHistoricalDraftClass({
      catalog: class2013Catalog(),
      draftYear: 2013,
      runSeed: RUN_SEED,
    });
    const byName = new Map(result.prospects.map((prospect) => [prospect.displayName, prospect]));
    const bustOne = byName.get('Bust One');
    const rawTwo = byName.get('Raw Two');
    const onlyFive = byName.get('Only Sample Five');
    const redshirt = byName.get('Redshirt Three');
    if (
      bustOne === undefined ||
      rawTwo === undefined ||
      onlyFive === undefined ||
      redshirt === undefined
    ) {
      throw new Error('missing prospects');
    }
    expect(bustOne.trueOverall).toBeGreaterThanOrEqual(63);
    expect(bustOne.trueOverall).toBeLessThanOrEqual(85);
    expect(rawTwo.trueOverall).toBeGreaterThanOrEqual(63);
    expect(onlyFive.trueOverall).toBeGreaterThanOrEqual(60);
    expect(onlyFive.trueOverall).toBeLessThanOrEqual(78);
    expect(redshirt.trueOverall).toBeGreaterThanOrEqual(72);
    expect(redshirt.trueOverall).toBeLessThanOrEqual(90);
    // Identity comes from the first credible season, so the redshirt
    // graduate no longer carries a zero-MPG stamina profile.
    expect(redshirt.stamina.historicalMpg).toBeGreaterThan(20);
    for (const prospect of result.prospects.slice(0, result.realCount)) {
      expect(prospect.trueCeilingOverall).toBeGreaterThanOrEqual(prospect.trueOverall + 5);
      expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
    }
  });

  test('ordinary credible rookies stay near their evidence and keep their rating shape', () => {
    const result = buildHistoricalDraftClass({
      catalog: class2013Catalog(),
      draftYear: 2013,
      runSeed: RUN_SEED,
    });
    const normal = result.prospects.find((prospect) => prospect.displayName === 'Normal Ten');
    const fringe = result.prospects.find((prospect) => prospect.displayName === 'Fringe Fourteen');
    if (normal === undefined || fringe === undefined) throw new Error('missing prospects');
    expect(normal.trueOverall).toBeGreaterThanOrEqual(64);
    expect(normal.trueOverall).toBeLessThanOrEqual(78);
    expect(fringe.trueOverall).toBeGreaterThanOrEqual(67);
    expect(normal.detailedRatings.threePoint).toBeGreaterThanOrEqual(80);
    expect(normal.detailedRatings.threePoint).toBeGreaterThan(normal.detailedRatings.midrange + 20);
    expect(normal.age).toBe(19);
  });

  test('a generational sample is shrunk toward a credible rookie level', () => {
    const catalog = histCatalog([
      {
        seasonKey: '2023-24',
        seasonYear: 2023,
        roster: [
          histPlayer({
            name: 'Generational One',
            seasonKey: '2023-24',
            overall: 94,
            age: 19,
            draftYear: 2023,
            draftPick: 1,
            mpg: 30,
            games: 71,
          }),
        ],
      },
      {
        seasonKey: '2024-25',
        seasonYear: 2024,
        roster: [
          histPlayer({
            name: 'Generational One',
            seasonKey: '2024-25',
            overall: 93,
            age: 20,
            draftYear: 2023,
            draftPick: 1,
            mpg: 33,
            games: 46,
          }),
        ],
      },
    ]);
    const result = buildHistoricalDraftClass({ catalog, draftYear: 2023, runSeed: RUN_SEED });
    const generational = result.prospects[0];
    if (generational === undefined) throw new Error('missing prospect');
    expect(generational.trueOverall).toBeLessThanOrEqual(91);
    expect(generational.trueOverall).toBeGreaterThanOrEqual(78);
  });

  test('draft-slot priors lift equal-evidence picks in slot order on average across seeds', () => {
    const rosterFor = (seasonKey: string, overall: number, age: number) =>
      Array.from({ length: 14 }, (_, index) =>
        histPlayer({
          name: `Equal Evidence ${String(index + 1)}`,
          seasonKey,
          overall,
          age,
          draftPick: index + 1,
          mpg: 28,
          games: 75,
        }),
      );
    const catalog = histCatalog([
      { seasonKey: '2013-14', seasonYear: 2013, roster: rosterFor('2013-14', 65, 20) },
      { seasonKey: '2014-15', seasonYear: 2014, roster: rosterFor('2014-15', 68, 21) },
    ]);
    let pick1Total = 0;
    let pick14Total = 0;
    const trials = 8;
    for (let trial = 0; trial < trials; trial += 1) {
      const result = buildHistoricalDraftClass({
        catalog,
        draftYear: 2013,
        runSeed: testSeed(`equal-evidence-${String(trial)}`),
      });
      const pick1 = result.prospects.find((p) => p.displayName === 'Equal Evidence 1');
      const pick14 = result.prospects.find((p) => p.displayName === 'Equal Evidence 14');
      if (pick1 === undefined || pick14 === undefined) throw new Error('missing prospects');
      pick1Total += pick1.trueOverall;
      pick14Total += pick14.trueOverall;
    }
    expect(pick1Total / trials).toBeGreaterThan(pick14Total / trials + 2);
    // Determinism preserved.
    const first = buildHistoricalDraftClass({ catalog, draftYear: 2013, runSeed: RUN_SEED });
    const second = buildHistoricalDraftClass({ catalog, draftYear: 2013, runSeed: RUN_SEED });
    expect(second.prospects).toEqual(first.prospects);
  });

  test('uncertain elite prospects carry a wide true range for scouting fog', () => {
    const result = buildHistoricalDraftClass({
      catalog: class2013Catalog(),
      draftYear: 2013,
      runSeed: RUN_SEED,
    });
    const bustOne = result.prospects.find((prospect) => prospect.displayName === 'Bust One');
    if (bustOne === undefined) throw new Error('missing prospect');
    expect(bustOne.trueCeilingOverall - bustOne.trueFloorOverall).toBeGreaterThanOrEqual(14);
    const scouted = scoutProspect(
      {
        prospectId: bustOne.prospectId,
        displayName: bustOne.displayName,
        primaryPosition: bustOne.primaryPosition,
        playablePositions: bustOne.playablePositions,
        age: bustOne.age,
        trueOverall: bustOne.trueOverall,
        trueFloorOverall: bustOne.trueFloorOverall,
        trueCeilingOverall: bustOne.trueCeilingOverall,
        skills: bustOne.skills,
        compArchetype: bustOne.compArchetype,
      },
      'basic',
      createRng('audited-fog'),
    );
    expect(scouted.floorOverall).toBeLessThanOrEqual(scouted.scoutedOverall);
    expect(scouted.scoutedOverall).toBeLessThanOrEqual(scouted.ceilingOverall);
    expect(scouted.scoutedOverall).toBeGreaterThanOrEqual(55);
  });

  test('prospect ceiling actually drives progression growth', () => {
    const result = buildHistoricalDraftClass({
      catalog: class2013Catalog(),
      draftYear: 2013,
      runSeed: RUN_SEED,
    });
    const normal = result.prospects.find((prospect) => prospect.displayName === 'Normal Ten');
    if (normal === undefined) throw new Error('missing prospect');
    const baseInput = {
      playerId: playerIdSchema.parse('p-progression-check'),
      displayName: normal.displayName,
      positions: normal.playablePositions,
      age: normal.age,
      ratings: normal.detailedRatings,
      tendencies: normal.tendencies,
      minutesPerGame: 26,
      trajectory: 'Steady' as const,
      peakOverall: normal.trueOverall,
      baselineSummary: normal.summaryRatings,
    };
    const withCeiling = simulatePlayerProgression({
      seed: RUN_SEED,
      years: 5,
      player: { ...baseInput, potentialOverall: normal.trueCeilingOverall },
    });
    const atOverall = simulatePlayerProgression({
      seed: RUN_SEED,
      years: 5,
      player: { ...baseInput, potentialOverall: normal.trueOverall },
    });
    const ceilingFinal = withCeiling.rows[withCeiling.rows.length - 1]?.overall ?? 0;
    const overallFinal = atOverall.rows[atOverall.rows.length - 1]?.overall ?? 0;
    expect(withCeiling.potentialOverall).toBe(normal.trueCeilingOverall);
    expect(ceilingFinal).toBeGreaterThan(overallFinal);
  });

  test('synthetic prospects correlate with class position and carry real headroom', () => {
    const prospects = Array.from({ length: 60 }, (_, index) =>
      createHotSeatProspect({
        draftYear: 2027,
        index,
        classSeed: RUN_SEED,
        profileSeed: testSeed(`synthetic-profile-${String(index)}`),
      }),
    );
    const meanOf = (values: readonly number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const topFive = meanOf(prospects.slice(0, 5).map((p) => p.trueOverall));
    const middle = meanOf(prospects.slice(25, 30).map((p) => p.trueOverall));
    const tail = meanOf(prospects.slice(55).map((p) => p.trueOverall));
    expect(topFive).toBeGreaterThan(middle + 8);
    expect(middle).toBeGreaterThan(tail + 4);
    for (const prospect of prospects.slice(0, 5)) {
      expect(prospect.trueOverall).toBeGreaterThanOrEqual(70);
    }
    for (const prospect of prospects) {
      expect(prospect.trueCeilingOverall).toBeGreaterThanOrEqual(
        Math.min(99, prospect.trueOverall + 6),
      );
      expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
    }
  });

  test('graduation feeds prospect ceiling room into player potential', () => {
    const state = buildLeague30({
      seasonYear: 2016,
      strongestFirst: ['celtics', 'spurs', ...EAST_FILLERS, ...WEST_FILLERS, 'hawks', 'nets'],
    });
    startHotSeatDraft(state);
    const outcome = runHotSeatDraft(state);
    expect(outcome.completed).toBe(true);
    const firstPick = state.draft?.picks[0];
    if (firstPick === undefined) throw new Error('missing first pick');
    const rookie = state.players.find((player) => player.playerId === firstPick.prospectId);
    if (rookie === undefined) throw new Error('missing rookie');
    expect(rookie.peakOverall).toBe(rookie.summaryRatings.overallRating);
    expect(rookie.potentialOverall).toBeGreaterThanOrEqual(rookie.summaryRatings.overallRating + 5);
    expect(rookie.potentialOverall).toBeLessThanOrEqual(99);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});
