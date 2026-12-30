import { describe, expect, test } from 'bun:test';
import {
  rewriteScenarioSchema,
  seedSchema,
  storySparkReportSchema,
  storySparkSchema,
  type RewriteGameResult,
  type RewritePlayerBox,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { createRewriteRun } from './coaching.ts';
import { buildStorySparkReport, detectStorySparks } from './story-sparks.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function fixtureScenario(): RewriteScenario {
  const teams = Array.from({ length: 4 }, (_, teamIndex) => {
    const teamId = `team-${String(teamIndex).padStart(2, '0')}`;
    const roster = Array.from({ length: 8 }, (_, playerIndex) => ({
      ...buildSeasonDraftCandidate({ franchiseId: teamId, eraId: '1990s', index: playerIndex }),
      age: 21 + playerIndex,
      isRookie: false,
    }));
    const realWins = [30, 41, 25, 41][teamIndex] ?? 41;
    const color = `#${((teamIndex * 7919 + 0x12345) % 0xffffff).toString(16).padStart(6, '0')}`;
    return {
      teamId,
      displayName: `Team ${String(teamIndex)}`,
      abbreviation: `T${String(teamIndex)}`,
      conference: teamIndex < 2 ? ('east' as const) : ('west' as const),
      colors: { primary: color, secondary: '#101010' },
      realWins,
      realLosses: 82 - realWins,
      realWinPct: realWins / 82,
      realStats: {
        pace: 96,
        offRtg: 110,
        defRtg: 110,
        netRtg: 0,
        benchScoring: 25,
        homeWins: Math.ceil(realWins / 2),
        homeLosses: Math.floor((82 - realWins) / 2),
        awayWins: Math.floor(realWins / 2),
        awayLosses: Math.ceil((82 - realWins) / 2),
      },
      roster,
    };
  });
  const first = teams[0];
  const star = first?.roster[0];
  if (first === undefined || star === undefined) throw new Error('missing fixture teams');
  const base = rewriteScenarioSchema.parse({
    id: '1995-96-bulls',
    seasonKey: '1995-96',
    eraId: '1990s',
    teamId: first.teamId,
    teamName: first.displayName,
    city: 'Chicago',
    abbreviation: 'T0',
    colors: first.colors,
    conference: 'east',
    characterName: 'The Star',
    characterNote: 'fixture',
    coachName: 'Fixture Coach',
    nativeSystem: 'triangle',
    coachSystemLabel: 'Triangle',
    directiveTitle: 'Win it again',
    directiveDescription: 'fixture',
    benchmarkSummary: 'fixture',
    realWins: 67,
    realLosses: 15,
    realPlayoffWins: 15,
    realPlayoffLosses: 3,
    realPlayoffPointDifferential: 120,
    realPlayoffFinish: 'champion',
    realChampion: true,
    firstRoundBestOf: 7,
    seasonLeaguePace: 95,
    realStar: {
      playerId: star.playerId,
      displayName: star.displayName,
      ppg: 26,
      rpg: 6,
      apg: 4,
    },
    fidelityMarginWins: 3,
    teams,
  });
  // Role overrides on the user roster (index: overall, anchor mpg/ppg).
  const roles: Record<number, { overall: number; mpg: number; ppg: number }> = {
    0: { overall: 92, mpg: 34, ppg: 26 },
    2: { overall: 74, mpg: 16, ppg: 6 },
    3: { overall: 88, mpg: 33, ppg: 24 },
    4: { overall: 90, mpg: 32, ppg: 22 },
  };
  const scenario = structuredClone(base);
  const userTeam = scenario.teams[0];
  if (userTeam === undefined) throw new Error('missing user team');
  for (const [indexText, role] of Object.entries(roles)) {
    const player = userTeam.roster[Number(indexText)];
    if (player === undefined) throw new Error('missing roster player');
    player.summaryRatings = { ...player.summaryRatings, overallRating: role.overall };
    if (player.anchors !== undefined) {
      player.anchors = { ...player.anchors, minutesPerGame: role.mpg, pointsPerGame: role.ppg };
    }
  }
  const oppStar = scenario.teams[1]?.roster[0];
  if (oppStar !== undefined) {
    oppStar.summaryRatings = { ...oppStar.summaryRatings, overallRating: 88 };
    if (oppStar.anchors !== undefined) {
      oppStar.anchors = { ...oppStar.anchors, minutesPerGame: 31, pointsPerGame: 20 };
    }
  }
  return scenario;
}

function freshState(scenario: RewriteScenario): RewriteRunState {
  return createRewriteRun({
    runId: 'story-sparks-run',
    runSeed: RUN_SEED,
    scenario,
    nowIso: NOW,
  });
}

function line(playerId: string, overrides: Partial<RewritePlayerBox> = {}): RewritePlayerBox {
  return {
    playerId,
    started: true,
    seconds: 1800,
    points: 10,
    rebounds: 4,
    offRebounds: 1,
    assists: 3,
    steals: 1,
    blocks: 1,
    turnovers: 2,
    fouls: 2,
    fgm: 4,
    fga: 9,
    tpm: 1,
    tpa: 3,
    ftm: 1,
    fta: 2,
    ...overrides,
  };
}

function fillerLines(prefix: string, totalPoints: number): RewritePlayerBox[] {
  const each = totalPoints / 5;
  return Array.from({ length: 5 }, (_, index) =>
    line(`${prefix}-${String(index)}`, { points: each, seconds: 1200 }),
  );
}

/** A game whose hero lines are explicit; the rest is 5-man filler to the target score. */
function makeGame(input: {
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  homeHeroes: RewritePlayerBox[];
  homePoints: number;
  awayHeroes?: RewritePlayerBox[];
  awayPoints: number;
}): RewriteGameResult {
  const homeHeroPoints = input.homeHeroes.reduce((sum, entry) => sum + entry.points, 0);
  const awayHeroPoints = (input.awayHeroes ?? []).reduce((sum, entry) => sum + entry.points, 0);
  const homePlayers = [
    ...input.homeHeroes,
    ...fillerLines(`filler-s${String(input.slot)}-h`, input.homePoints - homeHeroPoints),
  ];
  const awayPlayers = [
    ...(input.awayHeroes ?? []),
    ...fillerLines(`filler-s${String(input.slot)}-a`, input.awayPoints - awayHeroPoints),
  ];
  return {
    gameId: `spark-game-${String(input.slot)}-${input.homeTeamId}-${input.awayTeamId}`,
    phase: 'regular',
    slot: input.slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: input.slot * 3,
    homeTeamId: input.homeTeamId,
    awayTeamId: input.awayTeamId,
    homePoints: input.homePoints,
    awayPoints: input.awayPoints,
    overtimePeriods: 0,
    largestDeficit: { home: 0, away: 0 },
    home: {
      teamId: input.homeTeamId,
      displayName: input.homeTeamId,
      points: input.homePoints,
      quarters: [input.homePoints],
      players: homePlayers,
    },
    away: {
      teamId: input.awayTeamId,
      displayName: input.awayTeamId,
      points: input.awayPoints,
      quarters: [input.awayPoints],
      players: awayPlayers,
    },
  };
}

function userPlayer(scenario: RewriteScenario, index: number): string {
  const player = scenario.teams[0]?.roster[index];
  if (player === undefined) throw new Error(`missing user player ${String(index)}`);
  return player.playerId;
}

function expectValidSparks(scenario: RewriteScenario, state: RewriteRunState): void {
  const report = buildStorySparkReport(state, scenario, { includeChaosDeck: false });
  expect(storySparkReportSchema.parse(report)).toEqual(report);
  for (const spark of report.sparks) expect(storySparkSchema.parse(spark)).toEqual(spark);
}

describe('story spark detector', () => {
  test('returns nothing for an empty run', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    expect(detectStorySparks(state, scenario)).toEqual([]);
    expect(buildStorySparkReport(state, scenario).gamesScanned).toBe(0);
  });

  test('flags a winning triple-double and an empty-stats blowout loss', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const star = userPlayer(scenario, 0);
    state.games.push(
      makeGame({
        slot: 1,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(star, { points: 30, rebounds: 12, assists: 11, fgm: 12, fga: 20 })],
        homePoints: 115,
        awayPoints: 95,
      }),
      makeGame({
        slot: 2,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(star, { points: 30, rebounds: 12, assists: 11, fgm: 11, fga: 24 })],
        homePoints: 90,
        awayPoints: 110,
      }),
    );

    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    const kinds = sparks.map((spark) => spark.kind);
    expect(kinds).toContain('triple-double');
    expect(kinds).toContain('empty-stats');
    const empty = sparks.find((spark) => spark.kind === 'empty-stats');
    expect(empty?.facts.margin).toBe(-20);
    expect(empty?.facts.points).toBe(30);
    expect(empty?.playerId).toBe(star);
    // Deterministic: identical input, identical output.
    expect(detectStorySparks(state, scenario, { includeChaosDeck: false })).toEqual(sparks);
    expectValidSparks(scenario, state);
  });

  test('flags a monster night and a revenge-game eruption vs the same opponent', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const star = userPlayer(scenario, 0);
    const oppStar = scenario.teams[1]?.roster[0]?.playerId ?? 'opp-star';
    state.games.push(
      makeGame({
        slot: 1,
        homeTeamId: 'team-01',
        awayTeamId: 'team-02',
        homeHeroes: [line(oppStar, { points: 8, fgm: 3, fga: 10 })],
        homePoints: 100,
        awayPoints: 90,
      }),
      makeGame({
        slot: 2,
        homeTeamId: 'team-02',
        awayTeamId: 'team-01',
        homeHeroes: [],
        awayHeroes: [line(oppStar, { points: 38, rebounds: 6, assists: 3, fgm: 15, fga: 24 })],
        homePoints: 95,
        awayPoints: 120,
      }),
      makeGame({
        slot: 3,
        homeTeamId: 'team-00',
        awayTeamId: 'team-03',
        homeHeroes: [line(star, { points: 45, rebounds: 7, assists: 4, fgm: 17, fga: 28 })],
        homePoints: 120,
        awayPoints: 100,
      }),
    );

    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    const revenge = sparks.find((spark) => spark.kind === 'revenge-game');
    expect(revenge?.playerId).toBe(oppStar);
    expect(revenge?.facts.priorPointsPerGameVsOpponent).toBe(8);
    expect(revenge?.facts.points).toBe(38);
    // A rematch bounce-back is not an ex-team revenge game. The spark
    // must say so, because downstream writers otherwise invent trades.
    expect(revenge?.facts.matchupType).toBe('rematch-bounce-back');
    expect(revenge?.facts.exTeam).toBe(false);
    expect(revenge?.summary).toContain('not a homecoming');
    const monster = sparks.find(
      (spark) => spark.kind === 'monster-night' && spark.playerId === star,
    );
    expect(monster?.facts.points).toBe(45);
    expectValidSparks(scenario, state);
  });

  test('flags a bench heater over a three-game stretch', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const bench = userPlayer(scenario, 2);
    const heaterPoints = [16, 18, 15];
    state.games.push(
      ...heaterPoints.map((points, index) =>
        makeGame({
          slot: index + 1,
          homeTeamId: 'team-00',
          awayTeamId: 'team-01',
          homeHeroes: [line(bench, { points, seconds: 1200, fgm: 6, fga: 11 })],
          homePoints: 110,
          awayPoints: 95,
        }),
      ),
      makeGame({
        slot: 4,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(bench, { points: 4, seconds: 900 })],
        homePoints: 105,
        awayPoints: 100,
      }),
      makeGame({
        slot: 5,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(bench, { points: 6, seconds: 900 })],
        homePoints: 105,
        awayPoints: 100,
      }),
    );

    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    const heater = sparks.find((spark) => spark.kind === 'bench-heater');
    expect(heater?.playerId).toBe(bench);
    expect(heater?.facts.games).toBe(3);
    expect(heater?.facts.pointsPerGame).toBeGreaterThan(16);
    expect(heater?.summary.toLowerCase()).not.toContain('baseline');
    expect(heater?.summary).not.toMatch(/\bOVR\b/i);
    expect(heater?.slotRange).toEqual({ first: 1, last: 3 });
    expectValidSparks(scenario, state);
  });

  test('flags a star slump and minutes drama during losing stretches', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const slumper = userPlayer(scenario, 3);
    const parked = userPlayer(scenario, 4);
    for (let slot = 1; slot <= 4; slot += 1) {
      state.games.push(
        makeGame({
          slot,
          homeTeamId: 'team-00',
          awayTeamId: 'team-01',
          homeHeroes: [
            line(slumper, { points: 12, fgm: 4, fga: 14 }),
            // The parked star plays a normal load here so only his later
            // three-game window reads as minutes drama.
            line(parked, { points: 20, seconds: 1800, fgm: 8, fga: 15 }),
          ],
          homePoints: slot === 4 ? 110 : 95,
          awayPoints: slot === 4 ? 100 : 110,
        }),
      );
    }
    for (let slot = 5; slot <= 7; slot += 1) {
      state.games.push(
        makeGame({
          slot,
          homeTeamId: 'team-00',
          awayTeamId: 'team-01',
          homeHeroes: [line(parked, { points: 8, seconds: 720, fgm: 3, fga: 8 })],
          homePoints: 90,
          awayPoints: 108,
        }),
      );
    }

    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    const slump = sparks.find((spark) => spark.kind === 'slump');
    expect(slump?.playerId).toBe(slumper);
    expect(slump?.facts.fieldGoalsMade).toBe(16);
    expect(slump?.facts.fieldGoalsAttempted).toBe(56);
    const minutes = sparks.find(
      (spark) => spark.kind === 'minutes-drama' && spark.playerId === parked,
    );
    expect(minutes?.playerId).toBe(parked);
    expect(minutes?.facts.minutesPerGame).toBe(12);
    expect(minutes?.facts.expectedMinutesPerGame).toBe(32);
    expectValidSparks(scenario, state);
  });

  test('does not treat a star absence or a low-overall ironman as minutes drama', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const star = userPlayer(scenario, 0);
    // Star plays big in game 1, then is absent for three losing games.
    state.games.push(
      makeGame({
        slot: 1,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(star, { points: 24, seconds: 1800 })],
        homePoints: 110,
        awayPoints: 95,
      }),
    );
    for (let slot = 2; slot <= 4; slot += 1) {
      state.games.push(
        makeGame({
          slot,
          homeTeamId: 'team-00',
          awayTeamId: 'team-01',
          homeHeroes: [],
          homePoints: 90,
          awayPoints: 108,
        }),
      );
    }
    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    expect(sparks.some((spark) => spark.kind === 'minutes-drama' && spark.playerId === star)).toBe(
      false,
    );
  });

  test('flags timeline divergence from win pace vs real wins', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    for (let slot = 1; slot <= 10; slot += 1) {
      state.games.push(
        makeGame({
          slot,
          homeTeamId: 'team-02',
          awayTeamId: 'team-03',
          homeHeroes: [],
          homePoints: 100,
          awayPoints: 90,
        }),
      );
    }
    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    const divergence = sparks.find(
      (spark) => spark.kind === 'timeline-divergence' && spark.teamId === 'team-02',
    );
    expect(divergence?.facts.wins).toBe(10);
    expect(divergence?.facts.winPace82).toBe(82);
    expect(divergence?.facts.realWins).toBe(25);
    expect(divergence?.playerId).toBeNull();
    expectValidSparks(scenario, state);
  });

  test('chaos deck is seeded, optional, and at most one spark', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const star = userPlayer(scenario, 0);
    state.games.push(
      makeGame({
        slot: 1,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(star, { points: 34, rebounds: 6, assists: 5, fgm: 13, fga: 22 })],
        homePoints: 112,
        awayPoints: 98,
      }),
    );
    const forced = detectStorySparks(state, scenario, { chaosChance: 1 });
    const chaos = forced.filter((spark) => spark.kind === 'chaos-deck');
    expect(chaos).toHaveLength(1);
    expect(chaos[0]?.facts.flavorOnly).toBe(true);
    expect(typeof chaos[0]?.facts.hookKind).toBe('string');
    expect(detectStorySparks(state, scenario, { chaosChance: 1 })).toEqual(forced);
    expect(
      detectStorySparks(state, scenario, { chaosChance: 0 }).some(
        (spark) => spark.kind === 'chaos-deck',
      ),
    ).toBe(false);
    expect(
      detectStorySparks(state, scenario, { includeChaosDeck: false }).some(
        (spark) => spark.kind === 'chaos-deck',
      ),
    ).toBe(false);
  });

  test('reserves a dedicated chaos-deck slot even when 5 higher-scoring sparks compete', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const p0 = userPlayer(scenario, 0);
    const p1 = userPlayer(scenario, 1);
    const p2 = userPlayer(scenario, 2);
    const p3 = userPlayer(scenario, 3);
    const p4 = userPlayer(scenario, 4);
    state.games.push(
      makeGame({
        slot: 1,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(p0, { points: 55, fgm: 22, fga: 30 })],
        homePoints: 135,
        awayPoints: 100,
      }),
      makeGame({
        slot: 2,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(p1, { points: 55, fgm: 22, fga: 30 })],
        homePoints: 135,
        awayPoints: 100,
      }),
      makeGame({
        slot: 3,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(p2, { points: 45, rebounds: 14, assists: 14, fgm: 18, fga: 26 })],
        homePoints: 135,
        awayPoints: 100,
      }),
      makeGame({
        slot: 4,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(p3, { points: 45, rebounds: 14, assists: 14, fgm: 18, fga: 26 })],
        homePoints: 135,
        awayPoints: 100,
      }),
      makeGame({
        slot: 5,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(p4, { points: 42, rebounds: 12, assists: 12, fgm: 15, fga: 30 })],
        homePoints: 100,
        awayPoints: 130,
      }),
    );
    const sparks = detectStorySparks(state, scenario, { maxSparks: 5, chaosChance: 1 });
    expect(sparks).toHaveLength(5);
    expect(sparks.some((spark) => spark.kind === 'chaos-deck')).toBe(true);
  });

  test('caps at five, ranks by drama, limits per player, and ignores DNP lines', () => {
    const scenario = fixtureScenario();
    const state = freshState(scenario);
    const star = userPlayer(scenario, 0);
    for (const [index, points] of [45, 47, 50].entries()) {
      state.games.push(
        makeGame({
          slot: index + 1,
          homeTeamId: 'team-00',
          awayTeamId: 'team-01',
          homeHeroes: [line(star, { points, fgm: 18, fga: 30 })],
          homePoints: 125,
          awayPoints: 100,
        }),
      );
    }
    state.games.push(
      makeGame({
        slot: 4,
        homeTeamId: 'team-00',
        awayTeamId: 'team-01',
        homeHeroes: [line(star, { points: 77, seconds: 0, fgm: 30, fga: 40 })],
        homePoints: 100,
        awayPoints: 110,
      }),
    );

    const sparks = detectStorySparks(state, scenario, { includeChaosDeck: false });
    expect(sparks.length).toBeLessThanOrEqual(5);
    const scores = sparks.map((spark) => spark.dramaScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(sparks.filter((spark) => spark.playerId === star).length).toBeLessThanOrEqual(2);
    expect(sparks.some((spark) => spark.facts.points === 77)).toBe(false);
    expect(sparks.some((spark) => spark.title.includes('77'))).toBe(false);
    // Repeated monster nights by one player dedupe to a single player-kind
    // spark, so this pool legitimately holds one story.
    expect(sparks.filter((spark) => spark.playerId === star)).toHaveLength(1);
    expect(
      detectStorySparks(state, scenario, { includeChaosDeck: false, maxSparks: 2 }),
    ).toHaveLength(1);
    expectValidSparks(scenario, state);
  });
});
