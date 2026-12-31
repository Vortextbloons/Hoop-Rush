import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatGameSummarySchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatGameSummary,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { createSyntheticHotSeatPlayer } from './player-factory.ts';
import { simulateHotSeatGame } from './phases/game-sim.ts';
import { createHotSeatState, type HotSeatInitialTeam } from './state.ts';
import { seasonKeyForYear } from './util.ts';
import { buildHotSeatImpact } from './impact.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('hot-seat-box-score'));
const NOW = '2026-01-01T00:00:00.000Z';
const SEASON_YEAR = 2026;

const USER_TEAM = 'box-user';
const OPP_TEAM = 'box-opp';
const OTHER_TEAM = 'box-other';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-box-score:${label}`));
}

function buildState(): HotSeatState {
  const teams: HotSeatInitialTeam[] = [
    {
      teamId: franchiseIdSchema.parse(USER_TEAM),
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east',
    },
    {
      teamId: franchiseIdSchema.parse(OPP_TEAM),
      displayName: 'Opp Team',
      abbreviation: 'OPP',
      conference: 'west',
    },
    {
      teamId: franchiseIdSchema.parse(OTHER_TEAM),
      displayName: 'Other Team',
      abbreviation: 'OTH',
      conference: 'east',
    },
  ];
  const players = teams.flatMap((team, teamIndex) =>
    Array.from({ length: 8 }, (_, index) => {
      const pid = playerIdSchema.parse(`p-${team.teamId}-${String(index)}`);
      const player = createSyntheticHotSeatPlayer({
        playerId: pid,
        playerVersionId: playerVersionId(
          pid,
          team.teamId,
          'hot-seat',
          seasonKeyForYear(SEASON_YEAR),
        ),
        displayName: `${team.displayName} Player ${String(index)}`,
        teamId: team.teamId,
        age: 25,
        primaryPosition: 'SF',
        playablePositions: ['PG', 'SG', 'SF', 'PF', 'C'],
        overall: 76 - index - teamIndex,
        seed: testSeed(`profile:${pid}`),
        trajectorySeed: testSeed(`career:${pid}`),
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 3,
          optionType: 'none',
          rookieScale: false,
          birdRights: false,
          signedSeasonKey: seasonKeyForYear(SEASON_YEAR),
        },
        isRookie: false,
        draftYear: null,
      });
      return { ...player, stamina: { ...player.stamina, historicalMpg: 28 } };
    }),
  );
  return createHotSeatState({
    runId: 'hot-seat-box-score-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: SEASON_YEAR,
    userTeamId: franchiseIdSchema.parse(USER_TEAM),
    teams,
    players,
  });
}

function sumByTeam(lines: NonNullable<HotSeatGameSummary['boxScore']>, teamId: string): number {
  return lines.filter((line) => line.teamId === teamId).reduce((sum, line) => sum + line.points, 0);
}

describe('hot seat user-game box score', () => {
  test('regular user game carries both sides played lines copied from the engine result', () => {
    const state = buildState();
    const { summary, result } = simulateHotSeatGame(
      state,
      {
        gameId: 'box-user-regular-1',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: USER_TEAM,
        awayTeamId: OPP_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );

    const boxScore = summary.boxScore;
    if (boxScore === undefined) throw new Error('user game must carry a box score');
    expect(boxScore.length).toBeGreaterThan(0);
    expect(boxScore.length).toBeLessThanOrEqual(30);
    // Both sides, played players only.
    const boxTeams = [...new Set(boxScore.map((line): string => line.teamId))].sort();
    expect(boxTeams).toEqual([...new Set<string>([USER_TEAM, OPP_TEAM])].sort());
    expect(boxScore.every((line) => line.seconds > 0)).toBe(true);
    expect(new Set(boxScore.map((line) => line.playerId)).size).toBe(boxScore.length);

    // Verbatim copy of every played line in the actual engine result.
    type CompactLine = Omit<NonNullable<HotSeatGameSummary['boxScore']>[number], 'displayName'>;
    const played: CompactLine[] = [result.home, result.away].flatMap((box) =>
      box.players
        .filter((line) => line.seconds > 0)
        .map((line) => ({
          playerId: playerIdSchema.parse(line.playerId),
          teamId: franchiseIdSchema.parse(box.teamId),
          seconds: line.seconds,
          points: line.points,
          rebounds: line.rebounds,
          assists: line.assists,
          steals: line.steals,
          blocks: line.blocks,
          turnovers: line.turnovers,
          fgm: line.fgm,
          fga: line.fga,
          tpm: line.tpm,
          tpa: line.tpa,
          ftm: line.ftm,
          fta: line.fta,
        })),
    );
    expect(
      boxScore.map((line): CompactLine => ({
        playerId: line.playerId,
        teamId: line.teamId,
        seconds: line.seconds,
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        steals: line.steals,
        blocks: line.blocks,
        turnovers: line.turnovers,
        fgm: line.fgm,
        fga: line.fga,
        tpm: line.tpm,
        tpa: line.tpa,
        ftm: line.ftm,
        fta: line.fta,
      })),
    ).toEqual(played);

    // Points accounting per team and per player.
    expect(sumByTeam(boxScore, USER_TEAM)).toBe(summary.homePoints);
    expect(sumByTeam(boxScore, OPP_TEAM)).toBe(summary.awayPoints);
    for (const line of boxScore) {
      expect(line.points).toBe(2 * line.fgm + line.tpm + line.ftm);
      expect(line.fgm).toBeLessThanOrEqual(line.fga);
      expect(line.tpm).toBeLessThanOrEqual(line.tpa);
      expect(line.tpm).toBeLessThanOrEqual(line.fgm);
      expect(line.ftm).toBeLessThanOrEqual(line.fta);
    }

    // displayName snapshots the roster name at tip-off.
    const nameByPlayerId = new Map<string, string>(
      state.players.map((player): [string, string] => [player.playerId, player.displayName]),
    );
    for (const line of boxScore) {
      const expectedName = nameByPlayerId.get(line.playerId);
      if (expectedName === undefined) throw new Error('missing roster display name');
      expect(line.displayName).toBe(expectedName);
    }

    // The persisted summary is the same object in state and survives a
    // JSON save / reload round-trip through the state schema.
    expect(state.season.games[state.season.games.length - 1]).toBe(summary);
    const reloaded = hotSeatStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reloaded.season.games[reloaded.season.games.length - 1]?.boxScore).toEqual(boxScore);

    expect(summary.lineups?.side).toBe('home');
    expect(summary.lineups?.pairs.length).toBeGreaterThan(0);
    expect(reloaded.season.games[reloaded.season.games.length - 1]?.lineups).toEqual(
      summary.lineups,
    );
    const lineups = summary.lineups;
    if (lineups === undefined) throw new Error('user game must carry lineup pairs');
    expect(
      lineups.pairs.reduce((sum, pair) => sum + pair.homePoints, 0) +
        lineups.omittedPairs.homePoints,
    ).toBe(summary.homePoints);
    expect(
      lineups.pairs.reduce((sum, pair) => sum + pair.awayPoints, 0) +
        lineups.omittedPairs.awayPoints,
    ).toBe(summary.awayPoints);
    const tamperedLineups = structuredClone(summary);
    const firstPair = tamperedLineups.lineups?.pairs[0];
    if (firstPair === undefined) throw new Error('missing lineup pair');
    firstPair.homePoints += 1;
    expect(() => hotSeatGameSummarySchema.parse(tamperedLineups)).toThrow();

    // Later rename/trade of a participant does not rewrite the finished line.
    const firstLine = boxScore[0];
    if (firstLine === undefined) throw new Error('missing box score line');
    const traded = state.players.find((player) => player.playerId === firstLine.playerId);
    if (traded === undefined) throw new Error('missing box score player');
    const originalLine = { ...firstLine };
    traded.displayName = 'Renamed After Trade';
    traded.teamId = franchiseIdSchema.parse(OTHER_TEAM);
    expect(summary.boxScore?.[0]).toEqual(originalLine);

    // Tampered accounting is rejected by the schema.
    const tampered = structuredClone(summary);
    const tamperedLine = tampered.boxScore?.[0];
    if (tamperedLine === undefined) throw new Error('missing box score line');
    tamperedLine.points += 1;
    expect(() => hotSeatGameSummarySchema.parse(tampered)).toThrow();
  });

  test('AI-only game omits boxScore entirely but still records the result', () => {
    const state = buildState();
    const { summary, result } = simulateHotSeatGame(
      state,
      {
        gameId: 'box-ai-only-1',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: OPP_TEAM,
        awayTeamId: OTHER_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );

    expect(result.home.players.some((line) => line.seconds > 0)).toBe(true);
    expect(summary.boxScore).toBeUndefined();
    expect('boxScore' in summary).toBe(false);
    expect(summary.lineups).toBeUndefined();
    expect('lineups' in summary).toBe(false);
    expect(JSON.parse(JSON.stringify(summary)) as Record<string, unknown>).not.toHaveProperty(
      'boxScore',
    );
    const reloaded = hotSeatStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reloaded.season.games[reloaded.season.games.length - 1]?.boxScore).toBeUndefined();
    expect(reloaded.season.games[reloaded.season.games.length - 1]?.lineups).toBeUndefined();
  });

  test('reuses stable sim players but invalidates after rating and mood changes', () => {
    const state = buildState();
    const descriptor = (gameId: string, slot: number) => ({
      gameId,
      phase: 'regular' as const,
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: slot,
      homeTeamId: USER_TEAM,
      awayTeamId: OPP_TEAM,
    });
    const context = createEngineContext();
    simulateHotSeatGame(state, descriptor('stable-1', 1), DEFAULT_ERA_SIM_PROFILE, context);
    const independent = structuredClone(state);
    for (const players of [state.players, independent.players]) {
      for (const player of players) {
        player.persistedMood = 95;
        player.detailedRatings.threePoint = Math.max(5, player.detailedRatings.threePoint - 35);
        player.tendencies.usageRate = Math.min(99, player.tendencies.usageRate + 25);
      }
    }
    state.persistedMorale!.teamChemistry[USER_TEAM] = 15;
    independent.persistedMorale!.teamChemistry[USER_TEAM] = 15;
    const cachedResult = simulateHotSeatGame(
      state,
      descriptor('stable-2', 2),
      DEFAULT_ERA_SIM_PROFILE,
      context,
    );
    const independentResult = simulateHotSeatGame(
      independent,
      descriptor('stable-2', 2),
      DEFAULT_ERA_SIM_PROFILE,
      context,
    );
    expect(cachedResult.result).toEqual(independentResult.result);
  });

  test('builds impact rows from recorded user-game lineup pairs', () => {
    const state = buildState();
    simulateHotSeatGame(
      state,
      {
        gameId: 'box-user-impact-1',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: OPP_TEAM,
        awayTeamId: USER_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    simulateHotSeatGame(
      state,
      {
        gameId: 'box-ai-impact-1',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: OPP_TEAM,
        awayTeamId: OTHER_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );

    expect(state.season.games[0]?.lineups?.side).toBe('away');
    expect(state.season.games[1]?.lineups).toBeUndefined();
    const impact = buildHotSeatImpact(state);
    expect(impact.regularGames).toBe(1);
    expect(impact.gamesRecorded).toBe(1);
    expect(impact.pairsRecorded).toBeGreaterThan(0);
    expect(impact.rows.length).toBeGreaterThan(0);
    expect(
      impact.rows.some((row) =>
        state.players.some((player) => player.playerId === row.player.playerId),
      ),
    ).toBe(true);
    expect(Number.isFinite(impact.rows[0]?.index ?? Number.NaN)).toBe(true);

    const legacyImpact = structuredClone(state);
    for (const game of legacyImpact.season.games) delete game.lineups;
    const emptyImpact = buildHotSeatImpact(legacyImpact);
    expect(emptyImpact.regularGames).toBe(1);
    expect(emptyImpact.gamesRecorded).toBe(0);
    expect(emptyImpact.rows).toEqual([]);
  });

  test('playoff user game (user away) also carries a box score', () => {
    const state = buildState();
    const { summary } = simulateHotSeatGame(
      state,
      {
        gameId: 'box-user-playoff-1',
        phase: 'playoff',
        slot: 0,
        round: 1,
        seriesId: 'box-series-1',
        gameOrdinal: 1,
        dayOffset: 250,
        homeTeamId: OPP_TEAM,
        awayTeamId: USER_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );

    expect(summary.phase).toBe('playoff');
    expect(summary.lineups?.side).toBe('away');
    const boxScore = summary.boxScore;
    if (boxScore === undefined) throw new Error('playoff user game must carry a box score');
    expect(sumByTeam(boxScore, OPP_TEAM)).toBe(summary.homePoints);
    expect(sumByTeam(boxScore, USER_TEAM)).toBe(summary.awayPoints);
    expect(hotSeatGameSummarySchema.parse(JSON.parse(JSON.stringify(summary)) as unknown)).toEqual(
      summary,
    );
  });

  test('legacy summaries and legacy saves without boxScore still parse', () => {
    const state = buildState();
    const { summary } = simulateHotSeatGame(
      state,
      {
        gameId: 'box-user-legacy-1',
        phase: 'regular',
        slot: 2,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 2,
        homeTeamId: USER_TEAM,
        awayTeamId: OPP_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(summary.boxScore).toBeDefined();

    // Simulate a save written before box scores existed.
    const legacyState = JSON.parse(JSON.stringify(state)) as {
      season: { games: Array<Record<string, unknown>> };
    };
    for (const game of legacyState.season.games) {
      delete game['boxScore'];
      delete game['lineups'];
    }
    const parsedLegacy = hotSeatStateSchema.parse(legacyState);
    expect(parsedLegacy.season.games.length).toBeGreaterThan(0);
    expect(parsedLegacy.season.games.every((game) => game.boxScore === undefined)).toBe(true);
    expect(parsedLegacy.season.games.every((game) => game.lineups === undefined)).toBe(true);

    const legacySummary: HotSeatGameSummary = { ...summary };
    delete legacySummary.boxScore;
    delete legacySummary.lineups;
    expect(hotSeatGameSummarySchema.parse(legacySummary).boxScore).toBeUndefined();
    expect(hotSeatGameSummarySchema.parse(legacySummary).lineups).toBeUndefined();
  });
});
