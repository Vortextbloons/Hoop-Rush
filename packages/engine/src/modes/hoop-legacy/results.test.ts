import { describe, expect, it } from 'bun:test';
import {
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  hoopLegacyGameFactsSchema,
  franchiseIdSchema,
  seasonKeySchema,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import {
  assertHoopLegacyGameFactsAccounted,
  buildHoopLegacyPlayerCareerSummary,
} from './results.ts';
import type { HoopLegacyPlayoffGameFact } from './postseason.ts';

function line(playerId: string, points: number, started = false) {
  const fgm = Math.floor(points / 2);
  const ftm = points % 2;
  return {
    playerId,
    started,
    seconds: started ? 1200 : 0,
    points,
    rebounds: 5,
    offRebounds: 2,
    defRebounds: 3,
    assists: 4,
    steals: 1,
    blocks: 1,
    turnovers: 2,
    fouls: 3,
    fgm,
    fga: fgm,
    tpm: 0,
    tpa: 0,
    ftm,
    fta: ftm,
  };
}

function regularGame(homePoints = 10, awayPoints = 8): HoopLegacyGameFacts {
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: 'hl-results-regular-1',
    scheduleOrder: 0,
    seasonKey: seasonKeySchema.parse('2026-27'),
    dayOffset: 0,
    homeFranchiseId: 'celtics',
    awayFranchiseId: 'nets',
    winnerFranchiseId: 'celtics',
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: { version: 'full-court-health-v1', teamId: 'celtics', throughDay: 0, players: {} },
      away: { version: 'full-court-health-v1', teamId: 'nets', throughDay: 0, players: {} },
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: 'celtics',
        points: homePoints,
        possessions: 1,
        periods: [homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: 'nets',
        points: awayPoints,
        possessions: 1,
        periods: [awayPoints, 0, 0, 0],
      },
    },
    playerStats: {
      home: [
        line('legacy-player', homePoints, true),
        ...[2, 3, 4, 5].map((id) => line(`home-${String(id)}`, 0)),
      ],
      away: [
        line('away-player', awayPoints),
        ...[2, 3, 4, 5].map((id) => line(`away-${String(id)}`, 0)),
      ],
    },
  });
}

describe('Hoop Legacy result facts', () => {
  it('reconciles recorded scores and aggregates season and career lines by game facts', () => {
    const regular = regularGame();
    const playoff: HoopLegacyPlayoffGameFact = {
      gameId: 'hlpg-1-0-1',
      seasonKey: seasonKeySchema.parse('2026-27'),
      round: 1,
      seriesSlot: 0,
      gameOrdinal: 1,
      homeTeamId: 'celtics',
      awayTeamId: 'nets',
      homePoints: 12,
      awayPoints: 8,
      winnerTeamId: 'celtics',
      overtimePeriods: 0,
      teamStats: {
        home: {
          franchiseId: franchiseIdSchema.parse('celtics'),
          points: 12,
          possessions: 50,
          periods: [12, 0, 0, 0],
        },
        away: {
          franchiseId: franchiseIdSchema.parse('nets'),
          points: 8,
          possessions: 50,
          periods: [8, 0, 0, 0],
        },
      },
      playerStats: {
        home: [
          line('legacy-player', 12, true),
          ...[2, 3, 4, 5].map((id) => line(`home-${String(id)}`, 0)),
        ],
        away: [line('away-player', 8), ...[2, 3, 4, 5].map((id) => line(`away-${String(id)}`, 0))],
      },
    };
    const summary = buildHoopLegacyPlayerCareerSummary({
      playerId: 'legacy-player',
      regularSeasonGames: [regular],
      playoffGames: [playoff],
    });
    expect(summary.seasons).toHaveLength(1);
    const season = summary.seasons[0];
    if (season === undefined) throw new Error('Missing player season summary');
    expect(season).toMatchObject({
      regularSeason: { gamesPlayed: 1, gamesStarted: 1, points: 10, rebounds: 5 },
      playoffs: { gamesPlayed: 1, gamesStarted: 1, points: 12, rebounds: 5 },
      totals: { gamesPlayed: 2, points: 22, rebounds: 10 },
    });
    expect(summary.totals).toEqual(season.totals);
    expect(assertHoopLegacyGameFactsAccounted(regular)).toEqual(regular);
  });

  it('rejects compact facts whose player box does not reconcile with the team score', () => {
    const facts = regularGame();
    const inconsistent = {
      ...facts,
      playerStats: {
        ...facts.playerStats,
        home: facts.playerStats.home.map((player, index) =>
          index === 0
            ? { ...player, points: player.points + 1, ftm: player.ftm + 1, fta: player.fta + 1 }
            : player,
        ),
      },
    } as HoopLegacyGameFacts;
    expect(() => assertHoopLegacyGameFactsAccounted(inconsistent)).toThrow(
      'points do not reconcile',
    );
  });

  it('keeps one stat line through a mid-season franchise change and starts a new season at zero', () => {
    const firstTeam = regularGame();
    // Same player ID, now rostered by the away franchise after a trade.
    const secondTeam = hoopLegacyGameFactsSchema.parse({
      ...regularGame(),
      fixtureId: 'hl-results-regular-2',
      scheduleOrder: 1,
      dayOffset: 1,
      health: {
        home: { version: 'full-court-health-v1', teamId: 'celtics', throughDay: 1, players: {} },
        away: { version: 'full-court-health-v1', teamId: 'nets', throughDay: 1, players: {} },
      },
      playerStats: {
        home: [
          line('home-1', 10, true),
          ...[2, 3, 4, 5].map((id) => line(`home-${String(id)}`, 0)),
        ],
        away: [
          line('legacy-player', 8, true),
          ...[2, 3, 4, 5].map((id) => line(`away-${String(id)}`, 0)),
        ],
      },
    });
    const summary = buildHoopLegacyPlayerCareerSummary({
      playerId: 'legacy-player',
      regularSeasonGames: [firstTeam, secondTeam],
    });
    expect(summary.seasons).toHaveLength(1);
    expect(summary.seasons[0]?.regularSeason).toMatchObject({
      gamesPlayed: 2,
      gamesStarted: 2,
      points: 18,
    });
    expect(summary.regularSeason.points).toBe(18);
    expect(summary.regularSeason.gamesPlayed).toBe(2);

    const nextSeason = hoopLegacyGameFactsSchema.parse({
      ...regularGame(),
      fixtureId: 'hl-results-regular-3',
      seasonKey: seasonKeySchema.parse('2027-28'),
    });
    const twoSeasons = buildHoopLegacyPlayerCareerSummary({
      playerId: 'legacy-player',
      regularSeasonGames: [firstTeam, secondTeam, nextSeason],
    });
    expect(twoSeasons.seasons.map((season) => String(season.seasonKey))).toEqual([
      '2026-27',
      '2027-28',
    ]);
    expect(twoSeasons.seasons[1]?.regularSeason.points).toBe(10);
  });
});
