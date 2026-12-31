import { describe, expect, test } from 'bun:test';
import type { HotSeatPlayerSeasonStats } from '@hoop-rush/data-contracts';
import { buildHotSeatDevelopmentStats } from './development-history.ts';

function statLine(overrides: Partial<HotSeatPlayerSeasonStats> = {}): HotSeatPlayerSeasonStats {
  return {
    playerId: 'p1' as HotSeatPlayerSeasonStats['playerId'],
    teamId: 'okc' as HotSeatPlayerSeasonStats['teamId'],
    gamesPlayed: 40,
    starts: 40,
    seconds: 40 * 32 * 60,
    points: 840,
    rebounds: 240,
    offRebounds: 40,
    assists: 200,
    steals: 48,
    blocks: 20,
    turnovers: 80,
    fouls: 70,
    fgm: 300,
    fga: 640,
    tpm: 80,
    tpa: 220,
    ftm: 160,
    fta: 200,
    ...overrides,
  };
}

describe('buildHotSeatDevelopmentStats', () => {
  test('condenses a season into chart-ready rates with optional impact', () => {
    const snapshot = buildHotSeatDevelopmentStats(statLine(), {
      index: 3.24,
      offense: 4.1,
      defense: -0.86,
    });
    expect(snapshot).toEqual({
      gamesPlayed: 40,
      starts: 40,
      minutesPerGame: 32,
      pointsPerGame: 21,
      reboundsPerGame: 6,
      assistsPerGame: 5,
      stealsPerGame: 1.2,
      blocksPerGame: 0.5,
      turnoversPerGame: 2,
      fgPct: 0.469,
      tpPct: 0.364,
      ftPct: 0.8,
      trueShootingPct: 0.577,
      impact: 3.2,
      impactOffense: 4.1,
      impactDefense: -0.9,
    });
  });

  test('leaves unrecorded shooting splits null and skips empty seasons', () => {
    const snapshot = buildHotSeatDevelopmentStats(
      statLine({ tpa: 0, tpm: 0, fta: 0, ftm: 0, fga: 0, fgm: 0 }),
    );
    expect(snapshot?.tpPct).toBeNull();
    expect(snapshot?.ftPct).toBeNull();
    expect(snapshot?.fgPct).toBeNull();
    expect(snapshot?.trueShootingPct).toBeNull();
    expect(snapshot?.impact).toBeNull();
    expect(buildHotSeatDevelopmentStats(statLine({ gamesPlayed: 0 }))).toBeNull();
    expect(buildHotSeatDevelopmentStats(undefined)).toBeNull();
  });
});
