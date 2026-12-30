import { describe, expect, it } from 'bun:test';
import {
  compareSimpleStandings,
  nextStreakValue,
  teamRecordOfGames,
  winPctRounded,
  type TeamGameLine,
} from './standings.ts';

function game(
  phase: string,
  homeTeamId: string,
  awayTeamId: string,
  homePoints: number,
  awayPoints: number,
): TeamGameLine {
  return { phase, homeTeamId, awayTeamId, homePoints, awayPoints };
}

const GAMES: TeamGameLine[] = [
  game('regular', 'us', 'opp', 110, 100),
  game('regular', 'opp', 'us', 105, 99),
  game('regular', 'us', 'opp', 120, 118),
  game('playoff', 'us', 'opp', 90, 95),
  game('regular', 'other', 'third', 100, 90),
];

describe('league standings helpers', () => {
  it('rounds win percentage to three decimals', () => {
    expect(winPctRounded(0, 0)).toBe(0);
    expect(winPctRounded(41, 82)).toBe(0.5);
    expect(winPctRounded(2, 3)).toBe(0.667);
  });

  it('extends, restarts, and starts streaks', () => {
    expect(nextStreakValue(0, 1)).toBe(1);
    expect(nextStreakValue(2, 1)).toBe(3);
    expect(nextStreakValue(2, -1)).toBe(-1);
    expect(nextStreakValue(-3, -1)).toBe(-4);
  });

  it('orders simply by winPct, differential, points, then team id', () => {
    const rows = [
      { teamId: 'b', winPct: 0.5, pointDifferential: 10, pointsFor: 100 },
      { teamId: 'a', winPct: 0.5, pointDifferential: 10, pointsFor: 100 },
      { teamId: 'c', winPct: 0.5, pointDifferential: 20, pointsFor: 90 },
      { teamId: 'd', winPct: 0.6, pointDifferential: -50, pointsFor: 0 },
    ];
    expect([...rows].sort(compareSimpleStandings).map((row) => row.teamId)).toEqual([
      'd',
      'c',
      'a',
      'b',
    ]);
  });

  it('tallies a team record over a phase and its most recent games', () => {
    expect(teamRecordOfGames(GAMES, 'us', { phase: 'regular' })).toEqual({
      wins: 2,
      losses: 1,
      gamesPlayed: 3,
      pointDifferential: 10 - 6 + 2,
    });
    expect(teamRecordOfGames(GAMES, 'us', { phase: 'regular', last: 2 })).toEqual({
      wins: 1,
      losses: 1,
      gamesPlayed: 2,
      pointDifferential: -6 + 2,
    });
    expect(teamRecordOfGames(GAMES, 'us', { phase: 'playoff' })).toEqual({
      wins: 0,
      losses: 1,
      gamesPlayed: 1,
      pointDifferential: -5,
    });
  });
});
