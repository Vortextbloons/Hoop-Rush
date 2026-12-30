import { describe, expect, test } from 'bun:test';
import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
import {
  playerProfileStatsOf,
  playerProfileTagsOf,
  playerProfileVitalsOf,
} from './hot-seat-player-profile.ts';
import type { PlayerPerGame } from './hot-seat-league.ts';

function player(overrides: Partial<HotSeatPlayer> = {}): HotSeatPlayer {
  return {
    playerId: 'p1',
    displayName: 'Test Player',
    age: 24,
    heightInches: 79,
    weightLbs: 210,
    summaryRatings: { overallRating: 88, offenseRating: 90, defenseRating: 72 },
    potentialOverall: 93,
    starPatience: 70,
    contract: {
      salaryDollars: 10_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
    },
    ...overrides,
  } as unknown as HotSeatPlayer;
}

const PER_GAME: PlayerPerGame = {
  gamesPlayed: 40,
  starts: 40,
  minutesPerGame: 32.5,
  pointsPerGame: 21.4,
  reboundsPerGame: 6.2,
  assistsPerGame: 5.8,
  stealsPerGame: 1.4,
  blocksPerGame: 0.6,
  turnoversPerGame: 2.9,
  fgPct: 0.48,
  tpPct: 0.37,
  ftPct: 0.81,
};

describe('playerProfileTagsOf', () => {
  test('contract tags only by default', () => {
    expect(playerProfileTagsOf(player()).map((tag) => tag.label)).toEqual(['Bird rights']);
  });

  test('starter tag leads, injury tag trails in red', () => {
    const tags = playerProfileTagsOf(player(), { starter: true, injuryGamesRemaining: 4 });
    expect(tags.map((tag) => tag.label)).toEqual(['Starter', 'Bird rights', 'Out 4G']);
    expect(tags[0]?.tone).toBe('lime');
    expect(tags.at(-1)?.tone).toBe('red');
  });

  test('reserve tag and option/rookie tags', () => {
    const tags = playerProfileTagsOf(
      player({
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 2,
          optionType: 'team',
          rookieScale: true,
          birdRights: false,
        },
      }),
      { starter: false },
    );
    expect(tags.map((tag) => tag.label)).toEqual(['Reserve', 'Rookie scale', 'Team option']);
  });
});

describe('playerProfileVitalsOf', () => {
  test('age, height, weight in order', () => {
    expect(playerProfileVitalsOf(player())).toEqual([
      { label: 'AGE', value: '24' },
      { label: 'HT', value: `6'7"` },
      { label: 'WT', value: '210' },
    ]);
  });

  test('missing measurements are omitted', () => {
    expect(playerProfileVitalsOf(player({ heightInches: null, weightLbs: null }))).toEqual([
      { label: 'AGE', value: '24' },
    ]);
  });
});

describe('playerProfileStatsOf', () => {
  test('canonical stat tiles with per-game line and patience tone', () => {
    const stats = playerProfileStatsOf(player(), {
      scenarioId: 'okc-2012',
      perGame: PER_GAME,
      patience: 70,
    });
    expect(stats.map((stat) => stat.label)).toEqual([
      'SALARY',
      'YEARS',
      'PPG/RPG/APG',
      'POTENTIAL',
      'OFF · DEF',
      'PATIENCE',
    ]);
    expect(stats[2]?.value).toBe('21.4/6.2/5.8');
    expect(stats[3]?.value).toBe('93');
    expect(stats[4]?.value).toBe('90 · 72');
    expect(stats[5]).toMatchObject({ value: '70', tone: 'positive' });
  });

  test('patience tile omitted when null; unplayed season shows dashes', () => {
    const stats = playerProfileStatsOf(player(), {
      scenarioId: 'okc-2012',
      perGame: null,
      patience: null,
    });
    expect(stats.map((stat) => stat.label)).not.toContain('PATIENCE');
    expect(stats[2]?.value).toBe('—');
    expect(stats).toHaveLength(5);
  });

  test('low patience reads negative', () => {
    const stats = playerProfileStatsOf(player(), {
      scenarioId: 'okc-2012',
      perGame: PER_GAME,
      patience: 30,
    });
    expect(stats.at(-1)).toMatchObject({ label: 'PATIENCE', tone: 'negative' });
  });
});
