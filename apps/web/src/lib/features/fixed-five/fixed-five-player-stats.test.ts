import { describe, expect, it } from 'bun:test';
import {
  playerIdSchema,
  type FixedFiveWorkerResultEntry,
  type GameResult,
  type PlayerBoxScore,
  type TeamResult,
} from '@hoop-rush/data-contracts';
import { aggregateRoomPlayerStats } from '#lib/features/multiplayer/room-player-stats.js';
import { aggregateFixedFivePlayerStats } from './fixed-five-player-stats.js';

function box(playerId: string, points: number): PlayerBoxScore {
  return {
    playerId: playerIdSchema.parse(playerId),
    minutes: 30,
    points,
    fieldGoals: { made: points, attempted: points + 2 },
    threes: { made: 1, attempted: 3 },
    freeThrows: { made: 2, attempted: 2 },
    rebounds: { total: 5, offensive: 1, defensive: 4 },
    assists: 4,
    steals: 1,
    blocks: 0,
    turnovers: 2,
    fouls: 3,
  };
}

function team(teamId: string, prefix: string, pointsOffset: number): TeamResult {
  return {
    teamId,
    displayName: teamId,
    box: {
      teamId,
      points: 0,
      fieldGoals: { made: 0, attempted: 0 },
      threes: { made: 0, attempted: 0 },
      freeThrows: { made: 0, attempted: 0 },
      rebounds: { total: 0, offensive: 0, defensive: 0, team: 0 },
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      possessions: 0,
    },
    players: [
      box(`${prefix}-0`, pointsOffset + 1),
      box(`${prefix}-1`, pointsOffset + 2),
      box(`${prefix}-2`, pointsOffset + 3),
      box(`${prefix}-3`, pointsOffset + 4),
      box(`${prefix}-4`, pointsOffset + 5),
    ],
    shotZones: [
      { zone: 'rim', attempts: 0, makes: 0 },
      { zone: 'shortMid', attempts: 0, makes: 0 },
      { zone: 'longMid', attempts: 0, makes: 0 },
      { zone: 'cornerThree', attempts: 0, makes: 0 },
      { zone: 'aboveBreakThree', attempts: 0, makes: 0 },
    ],
  };
}

function game(gameNumber: number, home: TeamResult, away: TeamResult): GameResult {
  return {
    schemaVersion: 1,
    gameNumber,
    seed: 'seed-1',
    engineVersion: 'test',
    dataVersion: 'test',
    profileVersion: 'test',
    home,
    away,
    periodScores: { home: [25, 25, 25, 25], away: [20, 20, 20, 20] },
    winner: 'home',
    overtimePeriods: 0,
    facts: [],
  };
}

const FIXED_FIVE_LINE_KEYS = [
  'playerId',
  'games',
  'minutes',
  'points',
  'fieldGoalsMade',
  'fieldGoalsAttempted',
  'threesMade',
  'threesAttempted',
  'freeThrowsMade',
  'freeThrowsAttempted',
  'rebounds',
  'offensiveRebounds',
  'defensiveRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
];

describe('aggregateFixedFivePlayerStats', () => {
  it('returns the pre-consolidation enumerable keys, order, and values', () => {
    const entries: FixedFiveWorkerResultEntry[] = [
      { tag: 'h2h', game: game(1, team('p1', 'p1-player', 0), team('p2', 'p2-player', 10)) },
      { tag: 'h2h', game: game(2, team('p1', 'p1-player', 100), team('p2', 'p2-player', 110)) },
    ];

    const stats = aggregateFixedFivePlayerStats('classic-shared-82', entries);

    for (const line of [...stats.p1, ...stats.p2]) {
      expect(Object.keys(line)).toEqual(FIXED_FIVE_LINE_KEYS);
      expect('slotIndex' in line).toBe(false);
    }
    expect(stats.p1[0]).toEqual({
      playerId: 'p1-player-0',
      games: 2,
      minutes: 60,
      points: 102,
      fieldGoalsMade: 102,
      fieldGoalsAttempted: 106,
      threesMade: 2,
      threesAttempted: 6,
      freeThrowsMade: 4,
      freeThrowsAttempted: 4,
      rebounds: 10,
      offensiveRebounds: 2,
      defensiveRebounds: 8,
      assists: 8,
      steals: 2,
      blocks: 0,
      turnovers: 4,
      fouls: 6,
    });
  });

  it('leaves the shared aggregate slotIndex in place for Draft Duel', () => {
    const players = team('p1', 'p1-player', 0).players;

    const lines = aggregateRoomPlayerStats([players]);

    const third = lines[2];
    if (!third) throw new Error('Missing third player line');
    expect(third.slotIndex).toBe(2);
    expect(Object.keys(third)).toEqual(['playerId', 'slotIndex', ...FIXED_FIVE_LINE_KEYS.slice(1)]);
  });
});
