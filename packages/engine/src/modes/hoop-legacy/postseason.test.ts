import { describe, expect, it } from 'bun:test';
import {
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  franchiseIdSchema,
  hoopLegacyGameFactsSchema,
  seasonKeySchema,
  seedSchema,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import {
  appendHoopLegacyPlayoffGame,
  deriveHoopLegacyPostseason,
  hoopLegacyPlayoffGameSeed,
  type HoopLegacyPlayoffGameFact,
  type HoopLegacyPlayoffSeries,
} from './postseason.ts';
import { buildHoopLegacyLeagueSchedule } from './league.ts';
import { nextPlayoffGamePlan } from '../../league/playoffs.ts';

const FIELD = CAP_RUSH_FRANCHISE_ALIGNMENT.map((team) => ({
  teamId: team.franchiseId,
  displayName: team.franchiseId,
}));
const SEED = seedSchema.parse('2222222222222222');
const SEASON_KEY = seasonKeySchema.parse('2026-27');

function playerStats(prefix: string, points: number): HoopLegacyGameFacts['playerStats']['home'] {
  const fgm = Math.floor(points / 2);
  const ftm = points % 2;
  return [
    {
      playerId: `${prefix}-1`,
      started: true,
      seconds: 2880,
      points,
      rebounds: 0,
      offRebounds: 0,
      defRebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      fgm,
      fga: fgm,
      tpm: 0,
      tpa: 0,
      ftm,
      fta: ftm,
    },
    ...[2, 3, 4, 5].map((number) => ({
      playerId: `${prefix}-${String(number)}`,
      started: false,
      seconds: 0,
      points: 0,
      rebounds: 0,
      offRebounds: 0,
      defRebounds: 0,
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
    })),
  ];
}
function playoffGame(
  series: HoopLegacyPlayoffSeries,
  ordinal: number,
  winnerTeamId: string,
): HoopLegacyPlayoffGameFact {
  const seed = hoopLegacyPlayoffGameSeed(SEED, series.round, series.seriesSlot, ordinal);
  const plan = nextPlayoffGamePlan({
    series: {
      ...series,
      games: Array.from({ length: ordinal - 1 }, () => ({})),
    },
    seed,
    userTeamId: '',
    finalsRound: 4,
  });
  const winnerIsHome = winnerTeamId === plan.homeTeamId;
  const homePoints = winnerIsHome ? 101 : 94;
  const awayPoints = winnerIsHome ? 94 : 101;
  return {
    gameId: `hlpg-${String(series.round)}-${String(series.seriesSlot)}-${String(ordinal)}`,
    seasonKey: SEASON_KEY,
    round: series.round,
    seriesSlot: series.seriesSlot,
    gameOrdinal: ordinal,
    homeTeamId: plan.homeTeamId,
    awayTeamId: plan.awayTeamId,
    homePoints,
    awayPoints,
    winnerTeamId,
    overtimePeriods: 0,
    teamStats: {
      home: {
        franchiseId: franchiseIdSchema.parse(plan.homeTeamId),
        points: homePoints,
        possessions: 50,
        periods: [homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: franchiseIdSchema.parse(plan.awayTeamId),
        points: awayPoints,
        possessions: 50,
        periods: [awayPoints, 0, 0, 0],
      },
    },
    playerStats: {
      home: playerStats(`${plan.homeTeamId}-${String(ordinal)}`, homePoints),
      away: playerStats(`${plan.awayTeamId}-${String(ordinal)}`, awayPoints),
    },
  };
}

function regularGame(
  fixture: { readonly gameId: string; readonly homeTeamId: string; readonly awayTeamId: string },
  scheduleOrder: number,
): HoopLegacyGameFacts {
  const homePoints = 100;
  const awayPoints = 90;
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.gameId,
    scheduleOrder,
    seasonKey: SEASON_KEY,
    dayOffset: scheduleOrder,
    homeFranchiseId: fixture.homeTeamId,
    awayFranchiseId: fixture.awayTeamId,
    winnerFranchiseId: fixture.homeTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: {
        version: 'full-court-health-v1',
        teamId: fixture.homeTeamId,
        throughDay: scheduleOrder,
        players: {},
      },
      away: {
        version: 'full-court-health-v1',
        teamId: fixture.awayTeamId,
        throughDay: scheduleOrder,
        players: {},
      },
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: franchiseIdSchema.parse(fixture.homeTeamId),
        points: homePoints,
        possessions: 100,
        periods: [homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: franchiseIdSchema.parse(fixture.awayTeamId),
        points: awayPoints,
        possessions: 100,
        periods: [awayPoints, 0, 0, 0],
      },
    },
    playerStats: {
      home: playerStats(`${fixture.gameId}-${fixture.homeTeamId}`, homePoints),
      away: playerStats(`${fixture.gameId}-${fixture.awayTeamId}`, awayPoints),
    },
  });
}

const LEAGUE_SCHEDULE = buildHoopLegacyLeagueSchedule({ runSeed: SEED, field: FIELD });
const REGULAR_GAMES = LEAGUE_SCHEDULE.games.map((fixture, scheduleOrder) =>
  regularGame(fixture, scheduleOrder),
);

function derive(playoffGames: readonly HoopLegacyPlayoffGameFact[], userTeamId = 'celtics') {
  return deriveHoopLegacyPostseason({
    field: FIELD,
    regularSeasonGames: REGULAR_GAMES,
    playoffGames,
    runSeed: SEED,
    userTeamId,
  });
}

describe('Hoop Legacy postseason derivation', () => {
  it('uses seeded shared home-court order and advances a seven-game series', () => {
    const opening = derive([]);
    const openingRound = opening.series.filter((series) => series.round === 1);
    const games: HoopLegacyPlayoffGameFact[] = [];
    for (const series of openingRound) {
      games.push(playoffGame(series, 1, series.highTeamId));
      games.push(playoffGame(series, 2, series.lowTeamId));
    }
    const tied = derive(games);
    expect(tied.nextFixture).toMatchObject({
      round: 1,
      seriesSlot: 0,
      gameOrdinal: 3,
      homeTeamId: openingRound[0]?.lowTeamId,
      awayTeamId: openingRound[0]?.highTeamId,
    });
    expect(tied.nextFixture?.seed).toBe(hoopLegacyPlayoffGameSeed(SEED, 1, 0, 3));
    expect(derive(games).nextFixture).toEqual(tied.nextFixture);

    const first = openingRound[0];
    if (first === undefined) throw new Error('Missing opening series');
    const sevenGameSweep = [
      first.highTeamId,
      first.lowTeamId,
      first.highTeamId,
      first.lowTeamId,
      first.highTeamId,
      first.lowTeamId,
      first.highTeamId,
    ].map((winner, index) => playoffGame(first, index + 1, winner));
    const sevenGames = [
      ...sevenGameSweep,
      ...openingRound
        .slice(1)
        .flatMap((series) =>
          [1, 2, 3, 4].map((ordinal) => playoffGame(series, ordinal, series.highTeamId)),
        ),
    ];
    const advanced = derive(sevenGames);
    expect(
      advanced.series.find((series) => series.round === 1 && series.seriesSlot === 0)?.games,
    ).toHaveLength(7);
    expect(advanced.series.some((series) => series.round === 2)).toBe(true);
    expect(advanced.nextFixture?.round).toBe(2);
  });

  it('reconstructs each round and the champion from committed series game facts', () => {
    let result = derive([]);
    const games: HoopLegacyPlayoffGameFact[] = [];
    for (let round = 1; round <= 4; round += 1) {
      const series = result.series.filter((entry) => entry.round === round);
      expect(series.length).toBe(8 / 2 ** (round - 1));
      for (const entry of series) {
        for (let ordinal = 1; ordinal <= 4; ordinal += 1) {
          games.push(playoffGame(entry, ordinal, entry.highTeamId));
        }
      }
      result = derive(games);
    }
    expect(result.nextFixture).toBeNull();
    expect(result.championTeamId).not.toBeNull();
    expect(result.championTeamId).toBe('blazers');
    expect(result.series.find((entry) => entry.round === 4)?.highTeamId).toBe('blazers');
    expect(result.userOutcome).toEqual({ status: 'eliminated', round: 2 });
  });

  it('rejects games after a series has been clinched and mismatched winners', () => {
    const opening = derive([]);
    const series = opening.series[0];
    if (series === undefined) throw new Error('Missing opening series');
    const sweep = [1, 2, 3, 4].map((ordinal) => playoffGame(series, ordinal, series.highTeamId));
    const firstGame = sweep[0];
    if (firstGame === undefined) throw new Error('Missing series game');
    expect(() => derive([...sweep, playoffGame(series, 5, series.lowTeamId)])).toThrow(
      'after its clincher',
    );
    expect(() => derive([{ ...firstGame, winnerTeamId: series.lowTeamId }])).toThrow(
      'invalid playoff game',
    );
  });
});

describe('Hoop Legacy incremental postseason', () => {
  it('advances one settled game at a time to the same champion as a full derivation', () => {
    let postseason = derive([]);
    const games: HoopLegacyPlayoffGameFact[] = [];
    let guard = 0;
    while (postseason.nextFixture !== null && guard < 200) {
      guard += 1;
      const plan = postseason.nextFixture;
      const series = postseason.series.find(
        (entry) => entry.round === plan.round && entry.seriesSlot === plan.seriesSlot,
      );
      if (series === undefined) throw new Error('Missing series for next playoff game');
      const game = playoffGame(series, plan.gameOrdinal, plan.homeTeamId);
      games.push(game);
      postseason = appendHoopLegacyPlayoffGame({
        postseason,
        game,
        regularSeasonGames: REGULAR_GAMES,
        runSeed: SEED,
        userTeamId: 'celtics',
      });
    }
    expect(postseason.nextFixture).toBeNull();
    expect(postseason.championTeamId).not.toBeNull();
    const rederived = derive(games);
    expect(rederived.championTeamId).toBe(postseason.championTeamId);
    expect(rederived.series).toEqual(postseason.series);
    expect(rederived.userOutcome).toEqual(postseason.userOutcome);
  });
});
