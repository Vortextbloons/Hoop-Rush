import { describe, expect, test } from 'bun:test';
import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
import { progressionRecapOf, progressionWatchlistOf } from './hot-seat-progression.js';

function player(partial: Record<string, unknown> & { playerId: string }): HotSeatPlayer {
  return {
    displayName: partial.playerId,
    teamId: 'spurs',
    age: 24,
    summaryRatings: { overallRating: 80, offenseRating: 81, defenseRating: 79 },
    potentialOverall: 82,
    ...partial,
  } as unknown as HotSeatPlayer;
}

function runWith(partial: Record<string, unknown>): HotSeatState {
  return {
    phase: 'progression-and-retirements',
    userTeamId: 'spurs',
    teams: [
      { teamId: 'spurs', abbreviation: 'SAS' },
      { teamId: 'suns', abbreviation: 'PHX' },
    ],
    players: [],
    season: { health: {} },
    progression: null,
    ...partial,
  } as unknown as HotSeatState;
}

describe('progressionWatchlistOf', () => {
  test('flags career-ending injuries first, then decline risks and breakout candidates', () => {
    const run = runWith({
      players: [
        player({ playerId: 'broken', displayName: 'Broken Star', age: 29 }),
        player({
          playerId: 'old',
          displayName: 'Old Guard',
          age: 35,
          summaryRatings: { overallRating: 78, offenseRating: 80, defenseRating: 76 },
        }),
        player({
          playerId: 'kid',
          displayName: 'Young Wing',
          age: 21,
          summaryRatings: { overallRating: 74, offenseRating: 76, defenseRating: 72 },
          potentialOverall: 88,
        }),
        player({
          playerId: 'rival-vet',
          displayName: 'Rival Vet',
          teamId: 'suns',
          age: 37,
          summaryRatings: { overallRating: 85, offenseRating: 86, defenseRating: 84 },
        }),
        player({ playerId: 'prime', displayName: 'Prime', age: 27 }),
      ],
      season: {
        health: {
          spurs: {
            players: {
              broken: { careerEnding: true, injuryLabel: 'torn Achilles' },
            },
          },
        },
      },
    });
    const watchlist = progressionWatchlistOf(run);
    expect(watchlist.map((entry) => String(entry.playerId))).toEqual([
      'broken',
      'old',
      'kid',
      'rival-vet',
    ]);
    expect(watchlist[0]?.reason).toContain('torn Achilles');
    expect(watchlist[1]?.reason).toContain('decline risk');
    expect(watchlist[2]?.reason).toContain('Breakout candidate');
    expect(watchlist[3]?.userTeam).toBe(false);
  });

  test('is empty outside the progression phase and after progression ran', () => {
    const players = [player({ playerId: 'old', age: 38 })];
    expect(progressionWatchlistOf(runWith({ players, phase: 'regular-season' }))).toEqual([]);
    expect(
      progressionWatchlistOf(
        runWith({ players, progression: { completed: true, retirements: [] } }),
      ),
    ).toEqual([]);
  });
});

describe('progressionRecapOf', () => {
  test('compares live ratings to the last pre-progression snapshot', () => {
    const run = runWith({
      phase: 'next-season-setup',
      progression: {
        completed: true,
        retirements: [
          {
            playerId: 'gone',
            displayName: 'Gone',
            teamId: 'spurs',
            age: 39,
            overall: 76,
            seasonKey: '2026-27',
          },
          {
            playerId: 'rival-gone',
            displayName: 'Rival Gone',
            teamId: 'suns',
            age: 38,
            overall: 80,
            seasonKey: '2026-27',
          },
        ],
      },
      players: [
        player({
          playerId: 'riser',
          displayName: 'Riser',
          summaryRatings: { overallRating: 84, offenseRating: 86, defenseRating: 80 },
          developmentHistory: [
            {
              seasonYear: 2026,
              seasonKey: '2026-27',
              age: 23,
              overall: 79,
              offense: 80,
              defense: 77,
              potentialOverall: 88,
            },
          ],
        }),
        player({
          playerId: 'faller',
          displayName: 'Faller',
          age: 34,
          summaryRatings: { overallRating: 72, offenseRating: 74, defenseRating: 70 },
          developmentHistory: [
            {
              seasonYear: 2026,
              seasonKey: '2026-27',
              age: 33,
              overall: 76,
              offense: 77,
              defense: 74,
              potentialOverall: 76,
            },
          ],
        }),
        player({
          playerId: 'rival-mover',
          displayName: 'Rival Mover',
          teamId: 'suns',
          summaryRatings: { overallRating: 90, offenseRating: 91, defenseRating: 88 },
          developmentHistory: [
            {
              seasonYear: 2026,
              seasonKey: '2026-27',
              age: 25,
              overall: 85,
              offense: 86,
              defense: 83,
              potentialOverall: 92,
            },
          ],
        }),
        player({ playerId: 'steady', displayName: 'Steady' }),
      ],
    });
    const recap = progressionRecapOf(run);
    expect(recap.completed).toBe(true);
    expect(recap.gainers.map((row) => [String(row.playerId), row.delta])).toEqual([['riser', 5]]);
    expect(recap.gainers[0]?.offenseDelta).toBe(6);
    expect(recap.losers.map((row) => [String(row.playerId), row.delta])).toEqual([['faller', -4]]);
    expect(recap.leagueMovers.map((row) => String(row.playerId))).toEqual(['rival-mover']);
    expect(recap.userRetirements.map((record) => String(record.playerId))).toEqual(['gone']);
    expect(recap.leagueRetirements.map((record) => String(record.playerId))).toEqual([
      'rival-gone',
    ]);
  });

  test('reports incomplete with empty sides before progression runs', () => {
    const recap = progressionRecapOf(runWith({ players: [player({ playerId: 'a' })] }));
    expect(recap.completed).toBe(false);
    expect(recap.gainers).toEqual([]);
    expect(recap.losers).toEqual([]);
    expect(recap.leagueMovers).toEqual([]);
  });
});
