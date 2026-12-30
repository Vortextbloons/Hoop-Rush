import { describe, expect, it } from 'bun:test';
import { derivePlayerRecord, type DerivationInput } from './v2.ts';
import { estimateAttributes } from './statistical-attributes.ts';
import { starterStats } from './ratings-test-support.ts';
import {
  simulationRatingsSchema,
  simulationTendenciesSchema,
  REQUIRED_RATING_KEYS,
} from '@hoop-rush/data-contracts';

const era1962: DerivationInput['era'] = { pace: 122, league3PARate: 0, leaguePpg: 118 };

function expectPlayable(record: ReturnType<typeof derivePlayerRecord>): void {
  expect(simulationRatingsSchema.safeParse(record.ratings).success).toBe(true);
  expect(simulationTendenciesSchema.safeParse(record.tendencies).success).toBe(true);
  for (const key of REQUIRED_RATING_KEYS) {
    const value = record.ratings[key];
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(100);
  }
  for (const value of Object.values(record.tendencies)) {
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(100);
  }
  expect(Number.isFinite(record.summaryRatings.overallRating)).toBe(true);
}

describe('players without data still function', () => {
  it('derives a playable pre-1973 center with no blocks, steals, turnovers, or threes', () => {
    const record = derivePlayerRecord({
      season: '1961-62',
      position: 'C',
      heightInches: 82,
      weightLbs: 240,
      age: 28,
      era: era1962,
      stats: {
        gamesPlayed: 80,
        minutes: 3620,
        points: 1510,
        rebounds: 1890,
        offensiveRebounds: null,
        defensiveRebounds: null,
        assists: 380,
        steals: null,
        blocks: null,
        turnovers: null,
        fouls: 260,
        fgm: 600,
        fga: 1350,
        tpm: null,
        tpa: null,
        ftm: 310,
        fta: 500,
        usageRate: null,
      },
    });
    expectPlayable(record);
    // Defensive reconstruction from rebounding dominance/size must beat the
    // old flat positional prior (interior 65, block 73 for every pre-73 big).
    expect(record.ratings.interiorDefense).toBeGreaterThan(75);
    expect(record.ratings.block).toBeGreaterThan(80);
    expect(record.provenance.block?.kind).toBe('estimated');
    expect(record.provenance.interiorDefense?.kind).toBe('estimated');
  });

  it('ranks a dominant pre-1973 rebounder far above an ordinary center defensively', () => {
    const base: DerivationInput = {
      season: '1961-62',
      position: 'C',
      heightInches: 82,
      weightLbs: 240,
      age: 28,
      era: era1962,
      stats: {},
    };
    const dominant = estimateAttributes({
      ...base,
      stats: starterStats({
        rebounds: 1890,
        offensiveRebounds: null,
        defensiveRebounds: null,
        steals: null,
        blocks: null,
        turnovers: null,
        tpm: null,
        tpa: null,
      }),
    });
    const ordinary = estimateAttributes({
      ...base,
      stats: starterStats({
        rebounds: 600,
        offensiveRebounds: null,
        defensiveRebounds: null,
        steals: null,
        blocks: null,
        turnovers: null,
        tpm: null,
        tpa: null,
      }),
    });
    expect(dominant.interiorDefense.value).toBeGreaterThan(ordinary.interiorDefense.value + 10);
    expect(dominant.block.value).toBeGreaterThan(ordinary.block.value + 10);
  });

  it('derives a playable record with no height, weight, age, tracking, or zone data', () => {
    const record = derivePlayerRecord({
      season: '2024-25',
      position: 'PG',
      heightInches: null,
      weightLbs: null,
      age: null,
      era: { pace: 99, league3PARate: 0.39, leaguePpg: 115 },
      stats: starterStats(),
    });
    expectPlayable(record);
    expect(record.provenance.speed?.kind).toBe('estimated');
    expect(record.provenance.vertical?.kind).toBe('estimated');
    expect(record.provenance.strength?.kind).toBe('estimated');
  });

  it('derives a playable record for a tiny-minutes bench player', () => {
    const record = derivePlayerRecord({
      season: '1998-99',
      position: 'SF',
      heightInches: 79,
      weightLbs: 210,
      age: 24,
      era: { pace: 91, league3PARate: 0.18, leaguePpg: 95 },
      stats: starterStats({ gamesPlayed: 12, minutes: 140, points: 30, rebounds: 18, assists: 9 }),
    });
    expectPlayable(record);
    // Bench extrapolation is discounted, not crowned.
    expect(record.summaryRatings.overallRating).toBeLessThan(85);
  });

  it('keeps displayed overall coherent with offense and defense without a frozen scale', () => {
    const record = derivePlayerRecord({
      season: '1989-90',
      position: 'SG',
      heightInches: 78,
      weightLbs: 200,
      age: 27,
      era: { pace: 100, league3PARate: 0.1, leaguePpg: 105 },
      stats: starterStats(),
    });
    const { overallRating, offenseRating, defenseRating } = record.summaryRatings;
    expect(overallRating).toBeGreaterThanOrEqual(Math.min(offenseRating, defenseRating) - 6);
    expect(overallRating).toBeLessThanOrEqual(Math.max(offenseRating, defenseRating) + 6);
  });
});

describe('peak-season selection crux: historic scoring volume', () => {
  // Wilt Chamberlain's 50.4ppg 1961-62 season used to lose his own pool peak
  // to 1962-63: production tied despite 40.1 vs 37.4 pts/100 possessions
  // (linear volume credit, efficiency surplus double-counted) and 1962
  // finishing was judged against a modern .51 2P% prior when the league
  // shot .427. Era-relative priors + convex volume credit flip it back.
  const wilt = (
    season: string,
    age: number,
    era: DerivationInput['era'],
    stats: DerivationInput['stats'],
  ) =>
    derivePlayerRecord({
      season,
      position: 'C',
      heightInches: 85,
      weightLbs: 270,
      age,
      era,
      stats,
    });
  it('rates the 50.4ppg season above the more efficient 44.8ppg season', () => {
    const season1961 = wilt(
      '1961-62',
      25,
      { pace: 122, league3PARate: 0, leaguePpg: 118.1, league2pPct: 0.427 },
      {
        gamesPlayed: 80,
        minutes: 3882,
        points: 4029,
        rebounds: 2052,
        offensiveRebounds: null,
        defensiveRebounds: null,
        assists: 192,
        steals: null,
        blocks: null,
        turnovers: null,
        fouls: 300,
        fgm: 1597,
        fga: 3159,
        tpm: null,
        tpa: null,
        ftm: 835,
        fta: 1363,
      },
    );
    const season1962 = wilt(
      '1962-63',
      26,
      { pace: 123, league3PARate: 0, leaguePpg: 115.4, league2pPct: 0.427 },
      {
        gamesPlayed: 80,
        minutes: 3806,
        points: 3586,
        rebounds: 1946,
        offensiveRebounds: null,
        defensiveRebounds: null,
        assists: 275,
        steals: null,
        blocks: null,
        turnovers: null,
        fouls: 290,
        fgm: 1463,
        fga: 2770,
        tpm: null,
        tpa: null,
        ftm: 660,
        fta: 1113,
      },
    );
    expect(season1961.ratingProfile.production.score).toBeGreaterThan(
      season1962.ratingProfile.production.score + 3,
    );
    expect(season1961.ratingProfile.rawOverallScore).toBeGreaterThan(
      season1962.ratingProfile.rawOverallScore,
    );
    expect(season1961.ratings.insideScoring).toBeGreaterThan(80);
  });
});

describe('nonlinear spread', () => {
  const base: DerivationInput = {
    season: '1989-90',
    position: 'SG',
    heightInches: 78,
    weightLbs: 200,
    age: 27,
    era: { pace: 100, league3PARate: 0.1, leaguePpg: 105 },
    stats: starterStats(),
  };

  it('separates elite creation from low creation by a wide passing margin', () => {
    const elite = estimateAttributes({ ...base, stats: starterStats({ assists: 700 }) });
    const low = estimateAttributes({ ...base, stats: starterStats({ assists: 80 }) });
    expect(elite.passing.value).toBeGreaterThan(85);
    expect(elite.passing.value - low.passing.value).toBeGreaterThan(35);
  });

  it('does not crown a small-sample hot streak as the best shooter ever', () => {
    const curryLike = estimateAttributes({
      ...base,
      stats: starterStats({
        gamesPlayed: 79,
        minutes: 2700,
        tpm: 402,
        tpa: 724,
        usageRate: 31,
      }),
    });
    const streakLike = estimateAttributes({
      ...base,
      stats: starterStats({ tpm: 73, tpa: 140, usageRate: 18 }),
    });
    expect(curryLike.threePoint.value).toBeGreaterThan(streakLike.threePoint.value + 10);
  });

  it('spreads isolation tendency between high- and low-usage players', () => {
    const guard = derivePlayerRecord({
      ...base,
      position: 'PG',
      stats: starterStats({ usageRate: 34 }),
    });
    const big = derivePlayerRecord({
      ...base,
      position: 'C',
      heightInches: 84,
      stats: starterStats({ usageRate: 12 }),
    });
    expect(guard.tendencies.isolationRate - big.tendencies.isolationRate).toBeGreaterThan(8);
  });

  it('does not stack the league on one short-midfrequency value', () => {
    const lowThree = derivePlayerRecord({
      ...base,
      position: 'C',
      stats: starterStats({ tpm: 5, tpa: 25 }),
    });
    const highThree = derivePlayerRecord({
      ...base,
      position: 'PG',
      stats: starterStats({ tpm: 300, tpa: 750 }),
    });
    expect(lowThree.tendencies.shortMidFrequency).not.toBe(highThree.tendencies.shortMidFrequency);
    expect(lowThree.tendencies.shortMidFrequency).toBeLessThanOrEqual(52);
  });
});
