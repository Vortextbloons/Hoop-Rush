import { describe, expect, it } from 'bun:test';
import {
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  hoopLegacyGameFactsSchema,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import { hoopLegacyStandings, hoopLegacyPlayoffSeeds } from './standings.ts';

const FIELD = CAP_RUSH_FRANCHISE_ALIGNMENT.map((team) => ({
  teamId: team.franchiseId,
  displayName: team.franchiseId,
}));

function sideStats(prefix: string, points: number): HoopLegacyGameFacts['playerStats']['home'] {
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

function game(
  fixtureId: string,
  scheduleOrder: number,
  homeFranchiseId: string,
  awayFranchiseId: string,
  homePoints: number,
  awayPoints: number,
): HoopLegacyGameFacts {
  const periods = (points: number) => [points, 0, 0, 0];
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId,
    scheduleOrder,
    seasonKey: '2026-27',
    dayOffset: scheduleOrder,
    homeFranchiseId,
    awayFranchiseId,
    winnerFranchiseId: homePoints > awayPoints ? homeFranchiseId : awayFranchiseId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: {
        version: 'full-court-health-v1',
        teamId: homeFranchiseId,
        throughDay: scheduleOrder,
        players: {},
      },
      away: {
        version: 'full-court-health-v1',
        teamId: awayFranchiseId,
        throughDay: scheduleOrder,
        players: {},
      },
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: homeFranchiseId,
        points: homePoints,
        possessions: 1,
        periods: periods(homePoints),
      },
      away: {
        franchiseId: awayFranchiseId,
        points: awayPoints,
        possessions: 1,
        periods: periods(awayPoints),
      },
    },
    playerStats: {
      home: sideStats(`${fixtureId}-h`, homePoints),
      away: sideStats(`${fixtureId}-a`, awayPoints),
    },
  });
}

describe('Hoop Legacy standings', () => {
  it('accounts settled games, resolves tied records, and directly qualifies eight teams per conference', () => {
    const games = [
      game('hl-test-0', 0, 'celtics', 'nets', 110, 90),
      game('hl-test-1', 1, 'nets', 'celtics', 100, 90),
    ];
    const standings = hoopLegacyStandings(FIELD, games);
    const celtics = standings.east.find((row) => row.teamId === 'celtics');
    const nets = standings.east.find((row) => row.teamId === 'nets');
    if (celtics === undefined || nets === undefined) throw new Error('Missing tied team');

    expect(celtics).toMatchObject({ wins: 1, losses: 1, pointDifferential: 10, qualified: true });
    expect(nets).toMatchObject({ wins: 1, losses: 1, pointDifferential: -10, qualified: true });
    expect(standings.east.indexOf(celtics)).toBeLessThan(standings.east.indexOf(nets));
    expect(standings.west).toHaveLength(15);
    expect(standings.east).toHaveLength(15);
    expect(standings.qualifiedTeamIds).toHaveLength(16);
    expect(hoopLegacyPlayoffSeeds(standings)).toEqual({
      west: standings.west.slice(0, 8).map((row) => row.teamId),
      east: standings.east.slice(0, 8).map((row) => row.teamId),
    });
    expect(hoopLegacyStandings([...FIELD].reverse(), [...games].reverse())).toEqual(standings);
  });
});
