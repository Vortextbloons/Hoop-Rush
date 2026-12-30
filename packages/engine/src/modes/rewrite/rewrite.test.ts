import { describe, expect, test } from 'bun:test';
import {
  playerIdSchema,
  rewriteRunStateSchema,
  rewriteScenarioSchema,
  seedSchema,
  type RewriteGameResult,
  type RewritePlayerBox,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE, buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import {
  advanceRewritePlayoffs,
  advanceRewriteRegular,
  buildRewriteSchedule,
  computeRewriteMinutePlan,
  createRewriteRun,
  evaluateRewriteAchievements,
  rewriteAwards,
  rewriteFidelity,
  rewriteGameplanPreview,
  rewriteHistoryTracker,
  rewriteLeaderboards,
  rewriteNextUserFixture,
  rewriteLastTenRecord,
  rewritePlayoffDayOffset,
  rewritePlayerAggregates,
  rewritePlayerIdentityFit,
  rewriteRosterStats,
  rewriteSeriesNeededWins,
  rewriteSeriesWinner,
  rewriteStandings,
  rewriteStoryMoments,
  rewriteTeamStats,
} from './index.ts';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  recoverRewriteFatigue,
  rewriteCpuRotation,
  rewriteGameStrain,
  rewriteInjuryProbability,
} from './internal.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 30;
const ROSTER_SIZE = 10;

function fixtureScenario(teamCount = TEAM_COUNT): RewriteScenario {
  const teams = Array.from({ length: teamCount }, (_, teamIndex) => {
    const teamId = `team-${String(teamIndex).padStart(2, '0')}`;
    const roster: RewriteScenario['teams'][number]['roster'] = Array.from(
      { length: ROSTER_SIZE },
      (_, playerIndex) => ({
        ...buildSeasonDraftCandidate({
          franchiseId: teamId,
          eraId: '1990s',
          index: playerIndex,
        }),
        age: 21 + playerIndex,
        isRookie: playerIndex >= 8,
      }),
    );
    const realWins = teamIndex === 0 ? 67 : Math.max(18, 58 - teamIndex);
    const color = `#${((teamIndex * 7919 + 0x12345) % 0xffffff).toString(16).padStart(6, '0')}`;
    return {
      teamId,
      displayName: `Team ${String(teamIndex)}`,
      abbreviation: `T${String(teamIndex)}`,
      conference: teamIndex < Math.ceil(teamCount / 2) ? ('east' as const) : ('west' as const),
      colors: { primary: color, secondary: '#101010' },
      realWins,
      realLosses: 82 - realWins,
      realWinPct: realWins / 82,
      realStats: {
        pace: 96 + (teamIndex % 5),
        offRtg: 108 + (teamIndex % 7),
        defRtg: 110 - (teamIndex % 6),
        netRtg: 108 + (teamIndex % 7) - (110 - (teamIndex % 6)),
        benchScoring: 28 + (teamIndex % 9),
        homeWins: Math.ceil(realWins / 2),
        homeLosses: Math.floor((82 - realWins) / 2),
        awayWins: Math.floor(realWins / 2),
        awayLosses: Math.ceil((82 - realWins) / 2),
      },
      roster,
    };
  });
  const star = teams[0]?.roster[0];
  if (star === undefined) throw new Error('fixture star missing');
  return rewriteScenarioSchema.parse({
    id: '1995-96-bulls',
    seasonKey: '1995-96',
    eraId: '1990s',
    teamId: teams[0]?.teamId,
    teamName: teams[0]?.displayName,
    city: 'Chicago',
    abbreviation: 'T0',
    colors: teams[0]?.colors,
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
      ppg: star.anchors?.pointsPerGame ?? 20,
      rpg: star.anchors?.reboundsPerGame ?? 6,
      apg: star.anchors?.assistsPerGame ?? 4,
    },
    fidelityMarginWins: 3,
    teams,
  });
}

function fakePlayerBox(playerId: string, points: number): RewritePlayerBox {
  return {
    playerId,
    started: true,
    seconds: 1800,
    points,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function fakeRegularGame(
  slot: number,
  homeTeamId: string,
  awayTeamId: string,
  homePoints: number,
  awayPoints: number,
): RewriteGameResult {
  return {
    gameId: `fake-${String(slot)}-${homeTeamId}-${awayTeamId}`,
    phase: 'regular',
    slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: slot * 3,
    homeTeamId,
    awayTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    largestDeficit: { home: 0, away: 0 },
    home: {
      teamId: homeTeamId,
      displayName: homeTeamId,
      points: homePoints,
      quarters: [homePoints],
      players: [fakePlayerBox('fake-home', homePoints)],
    },
    away: {
      teamId: awayTeamId,
      displayName: awayTeamId,
      points: awayPoints,
      quarters: [awayPoints],
      players: [fakePlayerBox('fake-away', awayPoints)],
    },
  };
}

function fakePlayoffGame(
  round: number,
  ordinal: number,
  homeTeamId: string,
  awayTeamId: string,
  winnerTeamId: string,
): RewriteGameResult {
  const homePoints = winnerTeamId === homeTeamId ? 110 : 100;
  const awayPoints = winnerTeamId === awayTeamId ? 110 : 100;
  return {
    ...fakeRegularGame(0, homeTeamId, awayTeamId, homePoints, awayPoints),
    gameId: `rw-r${String(round)}-fake-g${String(ordinal)}`,
    phase: 'playoff',
    round,
    seriesId: `r${String(round)}-fake`,
    gameOrdinal: ordinal,
    dayOffset: rewritePlayoffDayOffset(round, ordinal),
  };
}

describe('rewrite schedule', () => {
  test('plays 82 games per team with balanced pairs, homes, and back-to-back days', () => {
    const scenario = fixtureScenario();
    const { games } = buildRewriteSchedule(scenario, RUN_SEED);
    const perTeam = new Map<string, number>();
    const homePerTeam = new Map<string, number>();
    const pairCounts = new Map<string, number>();
    const slotTeams = new Map<number, Map<string, number>>();
    const ids = new Set<string>();
    for (const game of games) {
      expect(game.gameId.length).toBeLessThanOrEqual(80);
      ids.add(game.gameId);
      perTeam.set(game.homeTeamId, (perTeam.get(game.homeTeamId) ?? 0) + 1);
      perTeam.set(game.awayTeamId, (perTeam.get(game.awayTeamId) ?? 0) + 1);
      homePerTeam.set(game.homeTeamId, (homePerTeam.get(game.homeTeamId) ?? 0) + 1);
      const key = [game.homeTeamId, game.awayTeamId].sort().join('|');
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      const inSlot = slotTeams.get(game.slot) ?? new Map<string, number>();
      inSlot.set(game.homeTeamId, (inSlot.get(game.homeTeamId) ?? 0) + 1);
      inSlot.set(game.awayTeamId, (inSlot.get(game.awayTeamId) ?? 0) + 1);
      slotTeams.set(game.slot, inSlot);
      if (game.slot === 11) expect(game.dayOffset).toBe(31);
      if (game.slot === 1) expect(game.dayOffset).toBe(3);
    }
    expect(ids.size).toBe(games.length);
    expect(games.length).toBe(1230);
    for (const team of scenario.teams) {
      expect(perTeam.get(team.teamId)).toBe(82);
      expect(homePerTeam.get(team.teamId) ?? 0).toBe(41);
    }
    for (const count of pairCounts.values()) {
      expect(count).toBeGreaterThanOrEqual(2);
      expect(count).toBeLessThanOrEqual(4);
    }
    for (const inSlot of slotTeams.values()) {
      expect(inSlot.size).toBe(30);
      for (const count of inSlot.values()) expect(count).toBe(1);
    }
    const again = buildRewriteSchedule(scenario, RUN_SEED);
    expect(again.games).toEqual(games);
  });

  test('odd league sizes still play exactly 82 with doubleheaders', () => {
    for (const teamCount of [23, 29]) {
      const scenario = fixtureScenario(teamCount);
      const { games } = buildRewriteSchedule(scenario, RUN_SEED);
      const perTeam = new Map<string, number>();
      const homePerTeam = new Map<string, number>();
      for (const game of games) {
        perTeam.set(game.homeTeamId, (perTeam.get(game.homeTeamId) ?? 0) + 1);
        perTeam.set(game.awayTeamId, (perTeam.get(game.awayTeamId) ?? 0) + 1);
        homePerTeam.set(game.homeTeamId, (homePerTeam.get(game.homeTeamId) ?? 0) + 1);
      }
      expect(new Set(games.map((game) => game.slot)).size).toBe(82);
      for (const team of scenario.teams) {
        expect(perTeam.get(team.teamId)).toBe(82);
        expect(homePerTeam.get(team.teamId) ?? 0).toBe(41);
      }
    }
  });
});

describe('rewrite run creation and coaching', () => {
  test('creates a deterministic schema-valid run with native defaults', () => {
    const scenario = fixtureScenario();
    const first = createRewriteRun({
      runId: 'rewrite-test-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const second = createRewriteRun({
      runId: 'rewrite-test-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    expect(second).toEqual(first);
    expect(rewriteRunStateSchema.parse(first)).toEqual(first);
    expect(first.coaching.systemId).toBe('triangle');
    expect(first.coaching.gameplan.runSets).toBe(4);
    expect(first.identityFit).toBe(92);
    expect(first.playbookMastery).toBe(35);
    expect(first.completedRegularSlots).toBe(0);
    const userTeam = scenario.teams[0];
    if (userTeam === undefined) throw new Error('missing user team');
    expect(Object.keys(first.coaching.tiers)).toHaveLength(userTeam.roster.length);
    expect(Object.values(first.coaching.tiers).filter((tier) => tier === 'star')).toHaveLength(2);
    expect(Object.keys(first.health)).toHaveLength(30);
    for (const team of scenario.teams) {
      expect(Object.keys(first.health[team.teamId]?.players ?? {})).toHaveLength(
        team.roster.length,
      );
    }
  });

  test('minute plan sums to 240 with five starters and flags misuse', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-plan-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const plan = computeRewriteMinutePlan(scenario, state.coaching);
    const total = Object.values(plan.minuteTargets).reduce((sum, value) => sum + value, 0);
    expect(total).toBe(240);
    expect(plan.starters).toHaveLength(5);
    expect(new Set(plan.starters).size).toBe(5);
    const positive = Object.values(plan.minuteTargets).filter((value) => value > 0);
    expect(positive.length).toBeGreaterThanOrEqual(5);
    expect(positive.length).toBeLessThanOrEqual(12);
    for (const playerId of plan.starters) {
      expect(plan.minuteTargets[playerId] ?? 0).toBeGreaterThan(0);
    }

    const warned = structuredClone(scenario);
    const userTeam = warned.teams[0];
    if (userTeam === undefined) throw new Error('missing user team');
    for (const [index, player] of userTeam.roster.entries()) {
      if (player.anchors === undefined) continue;
      player.anchors = {
        ...player.anchors,
        minutesPerGame: index === 0 ? 10 : 2,
      };
    }
    const benchPlan = computeRewriteMinutePlan(warned, {
      ...state.coaching,
      tiers: Object.fromEntries(
        userTeam.roster.map((player) => [player.playerId, 'bench' as const]),
      ),
    });
    expect(
      benchPlan.warnings.some(
        (warning) =>
          warning.playerId === userTeam.roster[0]?.playerId && warning.kind === 'bench-overused',
      ),
    ).toBe(true);
  });

  test('gameplan preview describes the native preset', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-preview-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const preview = rewriteGameplanPreview(scenario, state.coaching);
    expect(preview.system.isNative).toBe(true);
    expect(preview.system.identityFit).toBeGreaterThanOrEqual(90);
    expect(preview.sliders.map((slider) => slider.id)).toEqual([
      'pace',
      'helpDefense',
      'crashBoards',
      'runSets',
      'defensiveAggression',
    ]);
    const runSets = preview.sliders.find((slider) => slider.id === 'runSets');
    expect(runSets?.value).toBe(4);
    expect(preview.focus.id).toBe('conditioning');
    expect(preview.focus.trainingLoad).toBeLessThan(0);
  });

  test('player identity fit stays within 0..100 and tracks the team meter', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-fit-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    for (const player of scenario.teams[0]?.roster ?? []) {
      const fit = rewritePlayerIdentityFit(scenario, state, player.playerId);
      expect(fit).toBeGreaterThanOrEqual(0);
      expect(fit).toBeLessThanOrEqual(100);
    }
    expect(rewritePlayerIdentityFit(scenario, state, 'missing-player')).toBe(92);
  });
});

describe('rewrite simulation', () => {
  test('CPU rotations protect established workloads and discount one-game outliers', () => {
    const base = fixtureScenario().teams[0]?.roster[0];
    if (!base?.anchors) throw new Error('missing fixture anchors');
    const anchors = base.anchors;
    const roster = [35, 34, 32, 31, 28, 27, 26, 26, 23, 22, 35].map((minutesPerGame, index) => ({
      ...base,
      playerId: playerIdSchema.parse(`p-rotation-${String(index)}`),
      anchors: { ...anchors, minutesPerGame, gamesPlayed: index === 10 ? 1 : 60 },
    }));
    const { selected, allocation } = rewriteCpuRotation(roster);
    expect(selected.map((player) => player.playerId)).not.toContain('p-rotation-10');
    expect(allocation.slice(0, 5)).toEqual([35, 34, 32, 31, 28]);
    expect(allocation.reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    expect(rewriteCpuRotation(roster.slice(0, 5)).allocation).toEqual([48, 48, 48, 48, 48]);
    const depleted = rewriteCpuRotation(roster.slice(1, 9)).allocation;
    expect(depleted.reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    expect(Math.max(...depleted)).toBeLessThanOrEqual(38);
  });

  test('stamina and usual minutes separately affect strain at the same workload', () => {
    const player = fixtureScenario().teams[0]?.roster[0];
    if (!player) throw new Error('missing fixture player');
    const withWorkload = (historicalMpg: number, rating: number) => ({
      ...player,
      anchors: undefined,
      stamina: { ...player.stamina, historicalMpg, rating },
    });
    const starter = withWorkload(36, 90);
    const normal = rewriteGameStrain(starter, 36);
    expect(rewriteGameStrain(withWorkload(36, 65), 36)).toBeGreaterThan(normal);
    expect(rewriteGameStrain(withWorkload(22, 90), 36)).toBeGreaterThan(normal);
    expect(rewriteGameStrain(starter, 0)).toBe(0);
    let fatigue = 0;
    for (let game = 0; game < 82; game += 1) {
      fatigue = recoverRewriteFatigue(fatigue, 3, false) + normal;
    }
    expect(fatigue).toBeLessThan(35);
    expect(recoverRewriteFatigue(fatigue, 1, false) + normal).toBeGreaterThan(35);
    expect(recoverRewriteFatigue(fatigue, 1, true)).toBeLessThan(
      recoverRewriteFatigue(fatigue, 1, false),
    );
    expect(recoverRewriteFatigue(100, 14, false)).toBe(0);
  });

  test('injury odds rise with minutes, fatigue, short rest, training load, and low durability', () => {
    const player = fixtureScenario().teams[0]?.roster[0];
    if (!player) throw new Error('missing fixture player');
    const baseline = rewriteInjuryProbability(player, 35, 30, 3, false);
    expect(baseline).toBeGreaterThan(0.008);
    expect(baseline).toBeLessThan(0.02);
    expect(rewriteInjuryProbability(player, 42, 30, 3, false)).toBeGreaterThan(baseline);
    expect(rewriteInjuryProbability(player, 35, 70, 3, false)).toBeGreaterThan(baseline);
    expect(rewriteInjuryProbability(player, 35, 30, 1, false)).toBeGreaterThan(baseline);
    expect(rewriteInjuryProbability(player, 35, 30, 3, true)).toBeGreaterThan(baseline);
    const fragile = {
      ...player,
      durability: { ...player.durability, rating: 50 },
    };
    const ironman = {
      ...player,
      durability: { ...player.durability, rating: 95 },
    };
    expect(rewriteInjuryProbability(fragile, 35, 30, 3, false)).toBeGreaterThan(
      rewriteInjuryProbability(ironman, 35, 30, 3, false),
    );
    expect(rewriteInjuryProbability(fragile, 48, 100, 1, true)).toBeLessThanOrEqual(0.04);
  });

  test('simulates regular slots deterministically and updates fatigue and standings', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-sim-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const first = advanceRewriteRegular(
      state,
      scenario,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
      1,
    );
    expect(first.simulatedSlots).toBe(1);
    expect(first.state.completedRegularSlots).toBe(1);
    expect(first.state.games).toHaveLength(15);
    expect(rewriteRunStateSchema.parse(first.state)).toEqual(first.state);
    for (const game of first.state.games) {
      const homeSum = game.home.players.reduce((sum, player) => sum + player.points, 0);
      const awaySum = game.away.players.reduce((sum, player) => sum + player.points, 0);
      expect(homeSum).toBe(game.homePoints);
      expect(awaySum).toBe(game.awayPoints);
    }
    const userHealth = first.state.health[scenario.teamId];
    const maxFatigue = Math.max(
      ...Object.values(userHealth?.players ?? {}).map((player) => player.fatigue),
    );
    expect(maxFatigue).toBeGreaterThan(0);
    const fixture = rewriteNextUserFixture(first.state, scenario);
    expect(fixture?.slot).toBe(2);

    const replay = advanceRewriteRegular(
      state,
      scenario,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
      1,
    );
    expect(replay.state).toEqual(first.state);

    const second = advanceRewriteRegular(
      first.state,
      scenario,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
      1,
    );
    expect(second.state.completedRegularSlots).toBe(2);
    expect(second.state.games).toHaveLength(30);

    // Three nights clear light fatigue before the next game's rotation is decided.
    const rested = rewriteRunStateSchema.parse(first.state);
    for (const team of Object.values(rested.health)) {
      for (const player of Object.values(team.players)) player.fatigue = 0;
    }
    const light = structuredClone(rested);
    for (const team of Object.values(light.health)) {
      for (const player of Object.values(team.players)) player.fatigue = 10;
    }
    const resume = (run: RewriteRunState) =>
      advanceRewriteRegular(run, scenario, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), 1);
    expect(resume(light)).toEqual(resume(rested));

    const standings = rewriteStandings(second.state, scenario);
    expect(standings.east).toHaveLength(15);
    expect(standings.east[0]?.seed).toBe(1);
    expect(standings.east.filter((row) => row.qualified)).toHaveLength(8);
    for (const row of [...standings.east, ...standings.west]) {
      expect(row.wins + row.losses).toBe(row.gamesPlayed);
    }
    const tracker = rewriteHistoryTracker(second.state, scenario);
    expect(tracker.gamesPlayed).toBe(2);
    expect(tracker.winPace).toBeGreaterThanOrEqual(0);
    const stats = rewriteTeamStats(second.state, scenario.teamId);
    expect(stats.games).toBe(2);
    expect(stats.pointsFor).toBeGreaterThan(0);
    expect(stats.pace).toBeGreaterThan(0);

    const boards = rewriteLeaderboards(second.state, scenario);
    const pointsBoard = boards.find((board) => board.id === 'points-per-game');
    expect(pointsBoard?.entries.length ?? 0).toBeGreaterThan(0);
    const boardValues = (pointsBoard?.entries ?? []).map((entry) => entry.value);
    expect(boardValues[0] ?? 0).toBeGreaterThanOrEqual(boardValues[1] ?? 0);

    const { awards } = rewriteAwards(second.state, scenario);
    const mvp = awards.find((award) => award.id === 'mvp');
    expect(mvp?.candidates.length ?? 0).toBeGreaterThan(0);
    expect(mvp?.winner ?? null).toBeNull();
    const finalsMvp = awards.find((award) => award.id === 'finals-mvp');
    expect(finalsMvp?.decided).toBe(false);
    expect(finalsMvp?.candidates).toHaveLength(0);
    const allLeague = awards.find((award) => award.id === 'all-league');
    expect(allLeague?.candidates.length ?? 0).toBeGreaterThan(0);
    expect(allLeague?.candidates.length).toBeLessThanOrEqual(5);

    expect(rewriteStoryMoments(second.state, scenario).length).toBeGreaterThan(0);
  }, 60_000);

  test('seeds playoffs from standings and advances a full round of series games', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-playoff-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    state.completedRegularSlots = 82;
    const eastTeams = scenario.teams.filter((team) => team.conference === 'east');
    let slot = 1;
    for (const opponent of eastTeams) {
      if (opponent.teamId === scenario.teamId) continue;
      state.games.push(fakeRegularGame(slot, scenario.teamId, opponent.teamId, 110, 90));
      slot += 1;
    }
    const next = advanceRewritePlayoffs(
      state,
      scenario,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    ).state;
    expect(next.playoffs.series.filter((series) => series.round === 1)).toHaveLength(8);
    for (const series of next.playoffs.series) {
      expect(series.games).toHaveLength(1);
    }
    expect(next.games.filter((game) => game.phase === 'playoff')).toHaveLength(8);
    expect(rewriteRunStateSchema.parse(next)).toEqual(next);
  }, 60_000);

  test('never strands the user without a next playoff fixture between rounds', () => {
    const scenario = fixtureScenario();
    let state = createRewriteRun({
      runId: 'rewrite-playoff-strand-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    state.completedRegularSlots = 82;
    const eastTeams = scenario.teams.filter((team) => team.conference === 'east');
    let slot = 1;
    for (const opponent of eastTeams) {
      if (opponent.teamId === scenario.teamId) continue;
      state.games.push(fakeRegularGame(slot, scenario.teamId, opponent.teamId, 110, 90));
      slot += 1;
    }
    let steps = 0;
    while (state.status !== 'completed' && steps < 32) {
      state = advanceRewritePlayoffs(
        state,
        scenario,
        DEFAULT_ERA_SIM_PROFILE,
        createEngineContext(),
      ).state;
      steps += 1;
      if (state.status === 'completed') break;
      const fixture = rewriteNextUserFixture(state, scenario);
      expect(fixture).not.toBeNull();
      if (fixture !== null) expect(fixture.phase).toBe('playoff');
    }
    expect(state.status).toBe('completed');
    expect(state.playoffs.championTeamId).not.toBeNull();
    expect(state.playoffs.userFinish).not.toBeNull();
    expect(rewriteRunStateSchema.parse(state)).toEqual(state);
  }, 60_000);

  test('completes the finals from a constructed deciding game', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-finals-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    state.completedRegularSlots = 82;
    const userTeamId = scenario.teamId;
    const westTeam = scenario.teams.find((team) => team.conference === 'west');
    if (westTeam === undefined) throw new Error('missing west team');
    const pattern: Array<[string, string]> = [
      [userTeamId, westTeam.teamId],
      [userTeamId, westTeam.teamId],
      [westTeam.teamId, userTeamId],
      [westTeam.teamId, userTeamId],
      [userTeamId, westTeam.teamId],
      [westTeam.teamId, userTeamId],
    ];
    const winners = [
      userTeamId,
      westTeam.teamId,
      userTeamId,
      westTeam.teamId,
      userTeamId,
      westTeam.teamId,
    ];
    const seriesGames = pattern.map(([home, away], index) => {
      const winner = winners[index] ?? home;
      const game = fakePlayoffGame(4, index + 1, home, away, winner);
      state.games.push(game);
      return {
        gameId: game.gameId,
        gameOrdinal: index + 1,
        homeTeamId: home,
        awayTeamId: away,
        dayOffset: game.dayOffset,
        homePoints: game.homePoints,
        awayPoints: game.awayPoints,
        winnerTeamId: winner,
      };
    });
    state.playoffs = {
      series: [
        {
          seriesId: 'r4-f0',
          round: 4,
          seriesSlot: 0,
          highSeed: 1,
          lowSeed: 1,
          highTeamId: userTeamId,
          lowTeamId: westTeam.teamId,
          games: seriesGames,
        },
      ],
      championTeamId: null,
      userFinish: null,
    };
    const next = advanceRewritePlayoffs(
      state,
      scenario,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    ).state;
    expect(next.status).toBe('completed');
    expect(next.playoffs.championTeamId).not.toBeNull();
    expect(next.games.filter((game) => game.phase === 'playoff')).toHaveLength(7);
    if (next.playoffs.championTeamId === userTeamId) {
      expect(next.playoffs.userFinish).toBe('champion');
    } else {
      expect(next.playoffs.userFinish).toBe('finals');
    }
    expect(next.completedAtIso).toBe(NOW);
  }, 60_000);
});

describe('rewrite most improved award', () => {
  test('credits genuine per-minute improvement over role expansion, short baselines, and rookies', () => {
    const baseScenario = fixtureScenario();
    // Roster indexes on the user team: 0 = MVP lock with a modest jump,
    // 1 = genuine improver at the same workload, 2 = role expander with a
    // bigger raw jump but no per-minute gain, 3 = big jump off a 6-game
    // baseline season, 4 = rookie with a big jump.
    const overrides: Record<number, { ppg: number; mpg: number; gp: number; rookie?: boolean }> = {
      0: { ppg: 28, mpg: 34, gp: 70 },
      1: { ppg: 10, mpg: 30, gp: 70 },
      2: { ppg: 10, mpg: 15, gp: 70 },
      3: { ppg: 12, mpg: 25, gp: 6 },
      4: { ppg: 8, mpg: 20, gp: 70, rookie: true },
    };
    const scenario: RewriteScenario = {
      ...baseScenario,
      teams: baseScenario.teams.map((team) => {
        if (team.teamId !== baseScenario.teamId) return team;
        return {
          ...team,
          roster: team.roster.map((player, index) => {
            const override = overrides[index];
            if (override === undefined) return player;
            if (player.anchors === undefined) throw new Error('fixture player missing anchors');
            return {
              ...player,
              isRookie: override.rookie ?? player.isRookie,
              anchors: {
                ...player.anchors,
                pointsPerGame: override.ppg,
                minutesPerGame: override.mpg,
                gamesPlayed: override.gp,
              },
            };
          }),
        };
      }),
    };
    const userTeam = scenario.teams.find((team) => team.teamId === scenario.teamId);
    const oppTeam = scenario.teams.find((team) => team.teamId !== scenario.teamId);
    if (userTeam === undefined || oppTeam === undefined) throw new Error('fixture teams missing');
    const playerAt = (index: number) => {
      const player = userTeam.roster[index];
      if (player === undefined) throw new Error(`missing roster player ${String(index)}`);
      return player;
    };
    const oppPlayer = oppTeam.roster[0];
    if (oppPlayer === undefined) throw new Error('missing opponent player');
    const oppLine: RewritePlayerBox = {
      ...fakePlayerBox(oppPlayer.playerId, 10),
      rebounds: 3,
      assists: 2,
      turnovers: 2,
      fouls: 2,
      fgm: 4,
      fga: 9,
      ftm: 2,
      fta: 2,
    };
    const userLine = (
      index: number,
      points: number,
      shooting: { fgm: number; fga: number; ftm: number; fta: number },
      opts: { seconds?: number; rebounds?: number; assists?: number } = {},
    ): RewritePlayerBox => ({
      ...fakePlayerBox(playerAt(index).playerId, points),
      seconds: opts.seconds ?? 1800,
      rebounds: opts.rebounds ?? 3,
      assists: opts.assists ?? 2,
      turnovers: 2,
      fouls: 2,
      ...shooting,
    });
    const games = Array.from({ length: 10 }, (_, slotIndex) => {
      const base = fakeRegularGame(slotIndex + 1, userTeam.teamId, oppTeam.teamId, 110, 90);
      return {
        ...base,
        home: {
          ...base.home,
          players: [
            userLine(
              0,
              32,
              { fgm: 13, fga: 24, ftm: 6, fta: 7 },
              { seconds: 2040, rebounds: 8, assists: 6 },
            ),
            userLine(1, 17, { fgm: 7, fga: 14, ftm: 3, fta: 3 }),
            userLine(2, 19, { fgm: 8, fga: 17, ftm: 3, fta: 3 }),
            userLine(3, 24, { fgm: 10, fga: 19, ftm: 4, fta: 4 }),
            userLine(4, 20, { fgm: 8, fga: 16, ftm: 4, fta: 4 }, { seconds: 1680 }),
          ],
        },
        away: { ...base.away, players: [oppLine] },
      };
    });

    const state = createRewriteRun({
      runId: 'rewrite-mip-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    state.games.push(...games);
    state.completedRegularSlots = 82;

    const { awards } = rewriteAwards(state, scenario);
    const mvp = awards.find((award) => award.id === 'mvp');
    expect(mvp?.winner?.playerId).toBe(playerAt(0).playerId);
    const mip = awards.find((award) => award.id === 'most-improved');
    expect(mip?.winner?.playerId).toBe(playerAt(1).playerId);
    const candidateIds = (mip?.candidates ?? []).map((candidate) => candidate.playerId);
    expect(candidateIds).not.toContain(playerAt(0).playerId);
    expect(candidateIds).not.toContain(playerAt(2).playerId);
    expect(candidateIds).not.toContain(playerAt(3).playerId);
    expect(candidateIds).not.toContain(playerAt(4).playerId);
  });
});

describe('rewrite player aggregates and roster stats', () => {
  function boxGame(
    scenario: RewriteScenario,
    input: {
      id: string;
      phase: 'regular' | 'playoff';
      homeTeamId: string;
      awayTeamId: string;
      homePoints: number;
      awayPoints: number;
      homeLines: Partial<RewritePlayerBox>[];
      awayPlayerId: string;
    },
  ): RewriteGameResult {
    const userTeam = scenario.teams.find((team) => team.teamId === input.homeTeamId);
    const lines = (overrides: Partial<RewritePlayerBox>[], fallbackId: string) =>
      overrides.map((line, index) => {
        const playerId = line.playerId ?? userTeam?.roster[index]?.playerId ?? fallbackId;
        return {
          ...fakePlayerBox(playerId, 0),
          started: false,
          seconds: 0,
          ...line,
          playerId,
        };
      });
    return {
      gameId: input.id,
      phase: input.phase,
      slot: 1,
      round: input.phase === 'playoff' ? 1 : null,
      seriesId: input.phase === 'playoff' ? 'r1-e0' : null,
      gameOrdinal: input.phase === 'playoff' ? 1 : null,
      dayOffset: 3,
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
        players: lines(input.homeLines, 'home-fallback'),
      },
      away: {
        teamId: input.awayTeamId,
        displayName: input.awayTeamId,
        points: input.awayPoints,
        quarters: [input.awayPoints],
        players: [fakePlayerBox(input.awayPlayerId, input.awayPoints)],
      },
    };
  }

  test('roster stats keep DNP players, count GP only with seconds, and split phases', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-roster-stats-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const userTeam = scenario.teams[0];
    const opponent = scenario.teams[1];
    if (userTeam === undefined || opponent === undefined) throw new Error('missing fixture teams');
    const star = userTeam.roster[0];
    const played = userTeam.roster[1];
    const dnp = userTeam.roster[2];
    if (star === undefined || played === undefined || dnp === undefined) {
      throw new Error('missing fixture players');
    }
    const regularLine = {
      playerId: star.playerId,
      started: true,
      seconds: 1800,
      points: 30,
      rebounds: 6,
      assists: 5,
      steals: 2,
      blocks: 1,
      turnovers: 3,
      fgm: 12,
      fga: 20,
      tpm: 2,
      tpa: 5,
      ftm: 4,
      fta: 5,
    };
    const benchLine = {
      playerId: played.playerId,
      seconds: 1200,
      points: 10,
      rebounds: 4,
      assists: 1,
      fgm: 4,
      fga: 8,
      ftm: 2,
      fta: 2,
    };
    // Nonzero counting stats on a zero-seconds line: a DNP must contribute
    // nothing, however the box line is populated.
    const dnpLine = {
      playerId: dnp.playerId,
      seconds: 0,
      points: 77,
      rebounds: 11,
      assists: 9,
      fgm: 30,
      fga: 40,
      ftm: 10,
      fta: 12,
    };
    state.games.push(
      boxGame(scenario, {
        id: 'agg-regular-1',
        phase: 'regular',
        homeTeamId: scenario.teamId,
        awayTeamId: opponent.teamId,
        homePoints: 110,
        awayPoints: 90,
        homeLines: [regularLine, benchLine, dnpLine],
        awayPlayerId: opponent.roster[0]?.playerId ?? 'opp-1',
      }),
      boxGame(scenario, {
        id: 'agg-regular-2',
        phase: 'regular',
        homeTeamId: scenario.teamId,
        awayTeamId: opponent.teamId,
        homePoints: 104,
        awayPoints: 100,
        homeLines: [benchLine, { playerId: star.playerId, seconds: 0 }],
        awayPlayerId: opponent.roster[0]?.playerId ?? 'opp-1',
      }),
    );
    state.games.push(
      boxGame(scenario, {
        id: 'agg-playoff-1',
        phase: 'playoff',
        homeTeamId: scenario.teamId,
        awayTeamId: opponent.teamId,
        homePoints: 108,
        awayPoints: 99,
        homeLines: [{ ...regularLine, points: 12, seconds: 900 }],
        awayPlayerId: opponent.roster[0]?.playerId ?? 'opp-1',
      }),
    );

    const regular = rewriteRosterStats(state, scenario, scenario.teamId);
    expect(regular.rows).toHaveLength(userTeam.roster.length);
    const starRow = regular.rows.find((row) => row.playerId === star.playerId);
    expect(starRow?.gamesPlayed).toBe(1);
    expect(starRow?.starts).toBe(1);
    expect(starRow?.pointsPerGame).toBe(30);
    expect(starRow?.minutesPerGame).toBe(30);
    expect(starRow?.fieldGoalPct).toBeCloseTo(0.6);
    expect(starRow?.threePointPct).toBeCloseTo(0.4);
    expect(starRow?.freeThrowPct).toBeCloseTo(0.8);
    expect(starRow?.trueShootingPct).toBeCloseTo(30 / (2 * (20 + 0.44 * 5)));
    expect(starRow?.pos).toBe(star.positions.playable[0]);
    const dnpRow = regular.rows.find((row) => row.playerId === dnp.playerId);
    expect(dnpRow?.gamesPlayed).toBe(0);
    expect(dnpRow?.seconds).toBe(0);
    expect(dnpRow?.points).toBe(0);
    expect(dnpRow?.rebounds).toBe(0);
    expect(dnpRow?.assists).toBe(0);
    expect(dnpRow?.fieldGoalPct).toBe(0);
    expect(dnpRow?.freeThrowPct).toBe(0);
    expect(dnpRow?.pointsPerGame).toBe(0);
    expect(regular.totals.games).toBe(2);
    expect(regular.totals.points).toBe(50);
    expect(regular.totals.pointsPerGame).toBe(25);
    expect(regular.totals.reboundsPerGame).toBe(7);

    const aggregate = rewritePlayerAggregates(state, scenario, { phase: 'regular' }).find(
      (agg) => agg.playerId === star.playerId && agg.teamId === scenario.teamId,
    );
    expect(aggregate?.gamesPlayed).toBe(1);
    expect(aggregate?.playerExternalId).toBe(star.playerExternalId);

    const playoff = rewriteRosterStats(state, scenario, scenario.teamId, { phase: 'playoff' });
    expect(playoff.totals.games).toBe(1);
    expect(playoff.rows.find((row) => row.playerId === star.playerId)?.points).toBe(12);
  });

  test('last ten counts only the ten most recent regular-season user games', () => {
    const scenario = fixtureScenario();
    const state = createRewriteRun({
      runId: 'rewrite-last-ten-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
    const opponent = scenario.teams[1];
    if (opponent === undefined) throw new Error('missing opponent');
    for (let slot = 1; slot <= 4; slot += 1) {
      state.games.push(fakeRegularGame(slot, scenario.teamId, opponent.teamId, 90, 110));
    }
    for (let slot = 5; slot <= 14; slot += 1) {
      state.games.push(fakeRegularGame(slot, scenario.teamId, opponent.teamId, 110, 90));
    }
    expect(rewriteLastTenRecord(state, scenario)).toEqual({ wins: 10, losses: 0 });
  });

  test('series winners honor a best-of-five first round only in round one', () => {
    const scenario = fixtureScenario();
    const bo5: RewriteScenario = { ...scenario, firstRoundBestOf: 5 };
    const games = (winnerTeamId: string, count: number) =>
      Array.from({ length: count }, () => ({ winnerTeamId }));
    const r1 = {
      round: 1,
      highTeamId: 'team-00',
      lowTeamId: 'team-15',
      games: games('team-00', 3),
    };
    expect(rewriteSeriesNeededWins(bo5, 1)).toBe(3);
    expect(rewriteSeriesWinner(bo5, r1)).toBe('team-00');
    expect(rewriteSeriesWinner(scenario, r1)).toBeNull();
    expect(rewriteSeriesNeededWins(bo5, 2)).toBe(4);
    expect(rewriteSeriesWinner(bo5, { ...r1, round: 2 })).toBeNull();
  });
});

describe('rewrite fidelity and achievements', () => {
  function fabricatedState(scenario: RewriteScenario): RewriteRunState {
    return createRewriteRun({
      runId: 'rewrite-fidelity-run',
      runSeed: RUN_SEED,
      scenario,
      nowIso: NOW,
    });
  }

  test('grades rewrote, matched, and fell-short finishes', () => {
    const scenario = fixtureScenario();
    // Rewrote: more wins than a lowered real mark.
    const rewroteScenario = { ...scenario, realWins: 2, realLosses: 80 };
    const rewroteState = fabricatedState(rewroteScenario);
    const opponentId = rewroteScenario.teams[1]?.teamId ?? '';
    for (let slot = 1; slot <= 3; slot += 1) {
      rewroteState.games.push(fakeRegularGame(slot, rewroteScenario.teamId, opponentId, 110, 90));
    }
    const rewrote = rewriteFidelity(rewroteState, rewroteScenario);
    expect(rewrote.grade).toBe('rewrote');
    expect(rewrote.stamp).toBe('rewrote');

    // Matched: within the margin of the real wins.
    const matchedScenario = { ...scenario, realWins: 5, realLosses: 77 };
    const matchedState = fabricatedState(matchedScenario);
    for (let slot = 1; slot <= 4; slot += 1) {
      matchedState.games.push(fakeRegularGame(slot, matchedScenario.teamId, opponentId, 110, 90));
    }
    const matched = rewriteFidelity(matchedState, matchedScenario);
    expect(matched.grade).toBe('matched');
    expect(matched.stamp).toBe('matched');

    // Fell short: well below the real wins.
    const shortState = fabricatedState(scenario);
    shortState.games.push(fakeRegularGame(1, scenario.teamId, opponentId, 90, 110));
    shortState.games.push(fakeRegularGame(2, scenario.teamId, opponentId, 90, 110));
    const fellShort = rewriteFidelity(shortState, scenario);
    expect(fellShort.grade).toBe('fell-short');
    expect(fellShort.stamp).toBeNull();
    expect(fellShort.directiveMet).toBe(false);
  });

  test('peak-form title and 70-win record breaker follow the spec criteria', () => {
    const base = fixtureScenario();
    const scenario: RewriteScenario = { ...base, realWins: 72, realLosses: 10 };
    const state = fabricatedState(scenario);
    const opponentId = scenario.teams[1]?.teamId ?? '';
    for (let slot = 1; slot <= 73; slot += 1) {
      state.games.push(fakeRegularGame(slot, scenario.teamId, opponentId, 110, 90));
    }
    state.completedRegularSlots = 73;
    state.coaching = { ...state.coaching, systemId: scenario.nativeSystem };
    state.playoffs = { series: [], championTeamId: scenario.teamId, userFinish: 'champion' };
    state.playbookMastery = 94;
    state.status = 'completed';
    const belowPeak = evaluateRewriteAchievements(state, scenario).map((unlock) => unlock.id);
    expect(belowPeak).toContain('rewrite-record-breaker');
    expect(belowPeak).not.toContain('rewrite-peak-title');

    state.playbookMastery = 96;
    const atPeak = evaluateRewriteAchievements(state, scenario).map((unlock) => unlock.id);
    expect(atPeak).toContain('rewrite-peak-title');

    const lowRealScenario: RewriteScenario = { ...base, realWins: 67, realLosses: 15 };
    const lowRealState = fabricatedState(lowRealScenario);
    for (let slot = 1; slot <= 68; slot += 1) {
      lowRealState.games.push(fakeRegularGame(slot, lowRealScenario.teamId, opponentId, 110, 90));
    }
    expect(
      evaluateRewriteAchievements(lowRealState, lowRealScenario).map((unlock) => unlock.id),
    ).not.toContain('rewrite-record-breaker');
  });

  test('revisionist champion unlocks takeover achievements', () => {
    const scenario = fixtureScenario();
    const fabricated = fabricatedState(scenario);
    const state: RewriteRunState = fabricated;
    state.status = 'completed';
    state.completedRegularSlots = 82;
    state.coaching = { ...state.coaching, systemId: 'pace-and-space' };
    state.playoffs = { series: [], championTeamId: scenario.teamId, userFinish: 'champion' };
    const fidelity = rewriteFidelity(state, scenario);
    expect(fidelity.champion).toBe(true);
    expect(fidelity.revisionist).toBe(true);
    expect(fidelity.banner).toBe(true);
    const ids = evaluateRewriteAchievements(state, scenario).map((unlock) => unlock.id);
    expect(ids).toContain('rewrite-takeover');
    expect(ids).toContain('rewrite-revisionist');
    expect(ids).toContain('rewrite-banner');
    for (const unlock of evaluateRewriteAchievements(state, scenario)) {
      expect(unlock.evidence.length).toBeLessThanOrEqual(250);
    }
  });
});
