import { describe, expect, test } from 'bun:test';
import {
  leagueGameStrain,
  leagueInjuryFrequencyScale,
  leagueInjuryProbability,
  leagueLoadProfile,
  leagueTrainingProfile,
  recoverLeagueFatigue,
  recoverLeagueFatigueWithProfile,
  sampleLeagueInjuryOutcome,
} from './health.ts';
import { createRng } from '../sim/rng.ts';

const PLAYER = {
  stamina: { rating: 75, historicalMpg: 32 },
  anchors: { minutesPerGame: 32 },
  durability: { rating: 75 },
};

describe('league health depth', () => {
  test('default injury probability stays compatible while modifiers scale it', () => {
    const base = leagueInjuryProbability(PLAYER, 30, 40, 1, false);
    expect(base).toBeCloseTo(0.012, 6);
    expect(
      leagueInjuryProbability(PLAYER, 30, 40, 1, false, { frequencyScale: 0.55 }),
    ).toBeCloseTo(base * 0.55, 6);
    expect(
      leagueInjuryProbability(PLAYER, 30, 40, 1, false, { frequencyScale: 0 }),
    ).toBe(0);
    expect(
      leagueInjuryProbability(PLAYER, 30, 40, 1, false, {
        staffRiskScale: 1.3,
        loadRiskMultiplier: 1.4,
      }),
    ).toBeGreaterThan(base);
    expect(leagueInjuryFrequencyScale(55)).toBeCloseTo(0.55, 6);
    expect(leagueInjuryFrequencyScale(0)).toBe(0);
    expect(leagueInjuryFrequencyScale(999)).toBe(1.5);
  });

  test('staff quality and heavy/light training reshape risk, recovery, rust, and limits', () => {
    const lightElite = leagueTrainingProfile('light', 'elite');
    const standard = leagueTrainingProfile('standard', 'standard');
    const heavyBasic = leagueTrainingProfile('heavy', 'basic');
    expect(lightElite.injuryRiskScale).toBeLessThan(standard.injuryRiskScale);
    expect(heavyBasic.injuryRiskScale).toBeGreaterThan(standard.injuryRiskScale);
    expect(lightElite.recoveryScale).toBeGreaterThan(standard.recoveryScale);
    expect(heavyBasic.recoveryScale).toBeLessThan(standard.recoveryScale);
    expect(lightElite.rustScale).toBeLessThan(standard.rustScale);
    expect(heavyBasic.rustScale).toBeGreaterThan(standard.rustScale);
    expect(lightElite.minutesLimitScale).toBeGreaterThan(standard.minutesLimitScale);
    expect(heavyBasic.minutesLimitScale).toBeLessThan(standard.minutesLimitScale);
    expect(heavyBasic.severityScale).toBeGreaterThan(lightElite.severityScale);
  });

  test('load profile reacts to acute and chronic workload', () => {
    expect(leagueLoadProfile(undefined, 10, 30).riskMultiplier).toBe(1);
    const fresh = leagueLoadProfile(
      [
        { day: 2, minutes: 24 },
        { day: 4, minutes: 24 },
      ],
      10,
      30,
    );
    expect(fresh.riskMultiplier).toBe(1);
    const overloaded = leagueLoadProfile(
      [
        { day: 4, minutes: 42 },
        { day: 5, minutes: 44 },
        { day: 6, minutes: 46 },
        { day: 7, minutes: 48 },
        { day: 8, minutes: 50 },
        { day: 9, minutes: 44 },
      ],
      10,
      30,
    );
    expect(overloaded.acuteMinutes).toBeGreaterThan(200);
    expect(overloaded.riskMultiplier).toBeGreaterThan(1.25);
  });

  test('recovery respects staff/load scaling while preserving the default path', () => {
    expect(recoverLeagueFatigueWithProfile(80, 3, false, 1)).toBe(
      recoverLeagueFatigue(80, 3, false),
    );
    expect(recoverLeagueFatigueWithProfile(80, 3, false, 1.28)).toBeLessThan(
      recoverLeagueFatigue(80, 3, false),
    );
    expect(recoverLeagueFatigueWithProfile(80, 3, false, 0.86)).toBeGreaterThan(
      recoverLeagueFatigue(80, 3, false),
    );
  });

  test('seeded severity spans day-to-day through rare season-ending injuries', () => {
    const rng = createRng('league-injury-severity-test');
    const counts = {
      'day-to-day': 0,
      'short-term': 0,
      'long-term': 0,
      'season-ending': 0,
    };
    for (let index = 0; index < 4000; index += 1) {
      const outcome = sampleLeagueInjuryOutcome(rng);
      counts[outcome.severity] += 1;
      expect(outcome.label.length).toBeGreaterThan(0);
      if (outcome.severity === 'day-to-day') expect(outcome.gamesOut).toBeLessThanOrEqual(2);
      if (outcome.severity === 'short-term') {
        expect(outcome.gamesOut).toBeGreaterThanOrEqual(3);
        expect(outcome.gamesOut).toBeLessThanOrEqual(7);
      }
      if (outcome.severity === 'long-term') {
        expect(outcome.gamesOut).toBeGreaterThanOrEqual(8);
        expect(outcome.gamesOut).toBeLessThanOrEqual(24);
      }
      if (outcome.severity === 'season-ending') {
        expect(outcome.seasonEnding).toBe(true);
        expect(outcome.gamesOut).toBe(82);
      }
    }
    expect(counts['day-to-day']).toBeGreaterThan(counts['short-term']);
    expect(counts['short-term']).toBeGreaterThan(counts['long-term']);
    expect(counts['long-term']).toBeGreaterThan(counts['season-ending']);
    expect(counts['season-ending']).toBeGreaterThan(0);
    expect(counts['season-ending'] / 4000).toBeLessThan(0.08);

    const first = createRng('league-injury-seeded');
    const second = createRng('league-injury-seeded');
    for (let index = 0; index < 12; index += 1) {
      expect(sampleLeagueInjuryOutcome(first)).toEqual(sampleLeagueInjuryOutcome(second));
    }

    const severe = sampleLeagueInjuryOutcome(createRng('league-injury-severe'), {
      severityScale: 2.5,
    });
    const calm = sampleLeagueInjuryOutcome(createRng('league-injury-calm'), {
      severityScale: 0.35,
    });
    expect(severe.gamesOut).toBeGreaterThanOrEqual(1);
    expect(calm.gamesOut).toBeGreaterThanOrEqual(1);
  });

  test('stamina strain still scales workload and stamina', () => {
    expect(leagueGameStrain(PLAYER, 32)).toBeGreaterThan(0);
    const strongStamina = {
      ...PLAYER,
      stamina: { rating: 95, historicalMpg: 32 },
    };
    expect(leagueGameStrain(strongStamina, 32)).toBeLessThan(leagueGameStrain(PLAYER, 32));
  });
});
