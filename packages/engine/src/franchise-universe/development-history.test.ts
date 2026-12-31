import { describe, expect, test } from 'bun:test';
import { franchiseIdSchema, playerIdSchema, universeDevelopmentStatsSchema, type UniversePlayerSeasonStats } from '@hoop-rush/data-contracts';
import { buildUniverseDevelopmentStats } from './development-history.ts';

function statsRow(overrides: Partial<UniversePlayerSeasonStats>): UniversePlayerSeasonStats {
  return {
    playerId: playerIdSchema.parse('player-1'),
    teamId: franchiseIdSchema.parse('celtics'),
    gamesPlayed: 10,
    starts: 10,
    seconds: 0,
    points: 0,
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
    ...overrides,
  };
}

describe('buildUniverseDevelopmentStats', () => {
  test('clamps per-game rates to the schema maxima (overtime-heavy sample)', () => {
    // 54 minutes per game over 10 games: averages above the 48 cap.
    const stats = buildUniverseDevelopmentStats(
      statsRow({
        seconds: 10 * 54 * 60,
        points: 900,
        rebounds: 500,
        assists: 500,
        steals: 300,
        blocks: 300,
        turnovers: 300,
      }),
      { index: 40, offense: -40, defense: 40 },
    );
    expect(stats).not.toBeNull();
    expect(() => universeDevelopmentStatsSchema.parse(stats)).not.toThrow();
    expect(stats?.minutesPerGame).toBe(48);
    expect(stats?.pointsPerGame).toBe(80);
    expect(stats?.reboundsPerGame).toBe(45);
    expect(stats?.assistsPerGame).toBe(45);
    expect(stats?.stealsPerGame).toBe(25);
    expect(stats?.blocksPerGame).toBe(25);
    expect(stats?.turnoversPerGame).toBe(25);
    expect(stats?.impact).toBe(25);
    expect(stats?.impactOffense).toBe(-25);
    expect(stats?.impactDefense).toBe(25);
  });

  test('leaves ordinary lines untouched', () => {
    const stats = buildUniverseDevelopmentStats(
      statsRow({ seconds: 82 * 36 * 60, points: 82 * 27, gamesPlayed: 82, starts: 82 }),
    );
    expect(stats?.minutesPerGame).toBe(36);
    expect(stats?.pointsPerGame).toBe(27);
  });
});
