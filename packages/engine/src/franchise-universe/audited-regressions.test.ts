import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type UniverseDraftAsset,
  type UniversePlayer,
  type UniverseState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  cpuRotationFor,
  rotationForPlayers,
  type LeagueRotationPlayer,
} from '../league/rotation.ts';
import { simulatePlayerProgression } from '../progression/index.ts';
import { createEngineContext } from '../sim/kernel.ts';
import { createUniverseProspect, createSyntheticUniversePlayer } from './player-factory.ts';
import { runUniverseDraft, startUniverseDraft } from './phases/draft.ts';
import { simulateUniverseGame } from './phases/game-sim.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './state.ts';
import { buildHistoricalDraftClass } from './variants/hot-seat/scenarios/draft-class.ts';
import type {
  UniverseHistoricalCatalog,
  UniverseHistoricalPlayer,
} from './variants/hot-seat/scenarios/types.ts';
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
): UniversePlayer {
  const franchise = franchiseIdSchema.parse(teamId);
  const pid = playerIdSchema.parse(playerId);
  const overall = input.overall ?? 70;
  const player = createSyntheticUniversePlayer({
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
}): UniverseState {
  const teams: UniverseInitialTeam[] = [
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
  const players: UniversePlayer[] = [];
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
  const state = createUniverseBaseState({
    runId: 'audited-regressions-30',
    runSeed: options.seed ?? RUN_SEED,
    nowIso: NOW,
    seasonYear: options.seasonYear,
    userTeamId: franchiseIdSchema.parse(options.userTeamId ?? 'celtics'),
    teams,
    players,
  });
  // Pairwise results: the stronger team always wins, points 110-100.
  const games: UniverseState['season']['games'] = [];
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
  state: UniverseState,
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
  state: UniverseState,
  holder: string,
  counterparty: string,
  draftYear: number,
): void {
  const asset: UniverseDraftAsset = {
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

function roundOneSlot(state: UniverseState, originalTeamId: string) {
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
  test('simulateUniverseGame stays legal, plays the zero-MPG pair, and never recalls the injured', () => {
    const seasonYear = 2016;
    const userTeamId = 'audited-sixers';
    const oppTeamId = 'audited-opp';
    const teams: UniverseInitialTeam[] = [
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
    const state = createUniverseBaseState({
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
    const { result } = simulateUniverseGame(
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
    expect(universeStateSchema.parse(state)).toEqual(state);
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
    const draft = startUniverseDraft(state);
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
    expect(universeStateSchema.parse(state)).toEqual(state);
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
      const draft = startUniverseDraft(state);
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
}): UniverseHistoricalPlayer {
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
  seasons: readonly { seasonKey: string; seasonYear: number; roster: UniverseHistoricalPlayer[] }[],
): UniverseHistoricalCatalog {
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

function class2013Catalog(): UniverseHistoricalCatalog {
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
      createUniverseProspect({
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
    startUniverseDraft(state);
    const outcome = runUniverseDraft(state);
    expect(outcome.completed).toBe(true);
    const firstPick = state.draft?.picks[0];
    if (firstPick === undefined) throw new Error('missing first pick');
    const rookie = state.players.find((player) => player.playerId === firstPick.prospectId);
    if (rookie === undefined) throw new Error('missing rookie');
    expect(rookie.peakOverall).toBe(rookie.summaryRatings.overallRating);
    expect(rookie.potentialOverall).toBeGreaterThanOrEqual(rookie.summaryRatings.overallRating + 5);
    expect(rookie.potentialOverall).toBeLessThanOrEqual(99);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });
});
