import type { ProgressionRole } from '@hoop-rush/data-contracts';
import { clamp, interpolateKeyframes } from './utils.ts';

export type RetirementTier = 'elite-starter' | 'regular-starter' | 'rotation' | 'fringe';

export const RETIREMENT_TIERS: readonly RetirementTier[] = ['elite-starter', 'regular-starter', 'rotation', 'fringe'];

/**
 * Consolidated retirement calibration: probability a healthy player retires
 * this offseason by age and role tier. Contribution (tier) drives the base
 * risk; declining skill adds only a modest extra nudge, so productive
 * veterans keep playing and fringe players move on. Coaches/contracts/
 * production feed in through the role tier and optional production signal.
 */
const RETIREMENT_KEYFRAMES: Readonly<Record<RetirementTier, readonly (readonly [age: number, probability: number])[]>> = {
  'elite-starter': [
    [29, 0],
    [30, 0],
    [31, 0],
    [32, 0],
    [33, 0],
    [34, 0.01],
    [35, 0.01],
    [36, 0.02],
    [37, 0.04],
    [38, 0.08],
    [39, 0.15],
    [40, 0.28],
    [41, 0.42],
    [42, 0.58],
    [43, 0.76],
    [44, 0.9],
    [45, 1],
  ],
  'regular-starter': [
    [29, 0],
    [31, 0],
    [33, 0.005],
    [34, 0.03],
    [35, 0.03],
    [36, 0.06],
    [37, 0.1],
    [38, 0.18],
    [39, 0.3],
    [40, 0.48],
    [41, 0.63],
    [42, 0.78],
    [43, 0.9],
    [44, 0.97],
    [45, 1],
  ],
  rotation: [
    [29, 0],
    [31, 0],
    [32, 0.02],
    [33, 0.02],
    [34, 0.08],
    [35, 0.08],
    [36, 0.15],
    [37, 0.24],
    [38, 0.35],
    [39, 0.5],
    [40, 0.68],
    [41, 0.8],
    [42, 0.9],
    [43, 0.96],
    [44, 0.99],
    [45, 1],
  ],
  fringe: [
    [29, 0],
    [31, 0],
    [32, 0.08],
    [33, 0.08],
    [34, 0.2],
    [35, 0.2],
    [36, 0.32],
    [37, 0.45],
    [38, 0.6],
    [39, 0.75],
    [40, 0.85],
    [41, 0.92],
    [42, 0.97],
    [43, 0.99],
    [44, 0.99],
    [45, 1],
  ],
};

const ROLE_FALLBACK_MINUTES: Readonly<Record<ProgressionRole, number>> = { star: 32, starter: 28, rotation: 20, bench: 8 };

export interface RetirementProbabilityInput {
  age: number;
  overall: number;
  previousOverall: number;
  peakOverall: number;
  role: ProgressionRole;
  longevityYears?: number;
  minutesPerGame?: number;
  /** Recent evidence in [-1, 1] (positive = still producing); optional. */
  recentProduction?: number;
  /** Remaining guaranteed seasons; players under contract are less likely to walk away. */
  contractYearsRemaining?: number;
}

export function retirementTierFor(input: {
  readonly overall: number;
  readonly role: ProgressionRole;
  readonly minutesPerGame?: number;
}): RetirementTier {
  const minutes = input.minutesPerGame ?? ROLE_FALLBACK_MINUTES[input.role];
  if (input.overall >= 84 && minutes >= 24) return 'elite-starter';
  if (input.overall >= 76 && minutes >= 22) return 'regular-starter';
  if (input.overall >= 64 && minutes >= 12) return 'rotation';
  return 'fringe';
}

export function retirementProbability(input: RetirementProbabilityInput): number {
  const { age, overall, previousOverall, peakOverall } = input;
  if (age < 30) return 0;
  if (age >= 45) return 1;
  const tier = retirementTierFor({
    overall,
    role: input.role,
    ...(input.minutesPerGame === undefined ? {} : { minutesPerGame: input.minutesPerGame }),
  });
  const effectiveAge = Math.max(30, age - (input.longevityYears ?? 0));
  const ageProbability = interpolateKeyframes(RETIREMENT_KEYFRAMES[tier], effectiveAge);
  const annualDrop = Math.max(0, previousOverall - overall);
  const peakDrop = Math.max(0, peakOverall - overall);
  const dropPenalty = Math.min(0.05, annualDrop * 0.008) + Math.min(0.06, Math.max(0, peakDrop - 6) * 0.0025);
  const productionAdjustment = input.recentProduction === undefined ? 0 : -0.02 * clamp(input.recentProduction, -1, 1);
  const contractStability =
    input.contractYearsRemaining === undefined ? 0 : Math.min(0.025, Math.max(0, input.contractYearsRemaining - 1) * 0.008);
  return clamp(ageProbability + dropPenalty + productionAdjustment - contractStability, 0, 0.99);
}
