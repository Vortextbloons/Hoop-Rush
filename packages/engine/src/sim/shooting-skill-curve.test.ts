import { describe, expect, it } from 'bun:test';
import { buildGameSimulationInput, buildLegalSimulationTeam } from '@hoop-rush/test-fixtures';
import {
  THREE_POINT_RECONSTRUCTION_VERSION,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { makeProbability, shotComponents } from './shooting.ts';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing shooting fixture value');
  return value;
}

function shooterWith(threePoint: number, extra: Partial<SimulationPlayer> = {}): SimulationPlayer {
  const player = structuredClone(required(buildLegalSimulationTeam().players[0]));
  player.ratings = { ...player.ratings, threePoint };
  player.anchors = undefined;
  player.reconstructedThreePoint = undefined;
  return { ...player, ...extra };
}

function reconstructedProfile(
  accuracyConservative: number,
): NonNullable<SimulationPlayer['reconstructedThreePoint']> {
  return {
    modelVersion: THREE_POINT_RECONSTRUCTION_VERSION,
    accuracyConservative,
    accuracyMean: accuracyConservative,
    accuracyStdDev: 0.05,
    attemptRateConservative: 0.2,
    attemptRateMean: 0.22,
    attemptRateStdDev: 0.03,
    confidence: 'medium' as const,
    floor: 0.2,
    zoneFloors: { cornerThree: 0.25, aboveBreakThree: 0.2 },
    evidence: { missingFeatures: 1, sourceFields: ['ftm', 'fta'] },
  };
}

describe('nonlinear shooting skill', () => {
  const profile = buildGameSimulationInput().profile;
  const defender = required(buildLegalSimulationTeam().players[1]);
  const prep = { spacing: 0.5, twoPointAnchor: null };

  it('separates elite shooters more than equal gaps in the middle', () => {
    const make = (rating: number) =>
      makeProbability(
        shooterWith(rating),
        defender,
        profile,
        'aboveBreakThree',
        'isolation',
        12,
        prep,
      );
    const eliteGap = make(92) - make(80);
    const middleGap = make(80) - make(68);
    expect(eliteGap).toBeGreaterThan(middleGap);
    expect(eliteGap).toBeGreaterThan(0.03);
  });

  it('credits reconstructed three-point skill instead of a flat zero', () => {
    const skilled = shooterWith(85, {
      reconstructedThreePoint: reconstructedProfile(0.38),
    });
    const weak = shooterWith(55, {
      reconstructedThreePoint: reconstructedProfile(0.3),
    });
    const skilledSkill = shotComponents(
      skilled,
      profile,
      'aboveBreakThree',
      'isolation',
      0.5,
      null,
      undefined,
    )[1];
    const weakSkill = shotComponents(
      weak,
      profile,
      'aboveBreakThree',
      'isolation',
      0.5,
      null,
      undefined,
    )[1];
    expect(skilledSkill).toBeGreaterThan(0);
    expect(weakSkill).toBeLessThan(0);
  });

  it('subtracts the excess-volume penalty from make probability', () => {
    const shooter = shooterWith(75);
    const ordinary = makeProbability(shooter, defender, profile, 'rim', 'pickAndRoll', 12, prep);
    const penalized = makeProbability(shooter, defender, profile, 'rim', 'pickAndRoll', 12, {
      ...prep,
      volumePenalty: 0.05,
    });
    expect(ordinary - penalized).toBeCloseTo(0.05, 10);
  });

  it('still produces valid probabilities for players without anchors or reconstruction', () => {
    const bare = shooterWith(70);
    const p = makeProbability(bare, defender, profile, 'rim', 'pickAndRoll', 12, prep);
    expect(Number.isFinite(p)).toBe(true);
    expect(p).toBeGreaterThanOrEqual(0.03);
    expect(p).toBeLessThanOrEqual(0.97);
  });
});
