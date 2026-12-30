import type { ProgressionRole } from '@hoop-rush/data-contracts';
import { clamp, interpolateKeyframes } from './utils.ts';

const RETIREMENT_AGE_KEYFRAMES: readonly (readonly [age: number, probability: number])[] = [
  [29, 0],
  [30, 0.01],
  [31, 0.02],
  [32, 0.04],
  [33, 0.07],
  [34, 0.12],
  [35, 0.18],
  [36, 0.26],
  [37, 0.35],
  [38, 0.45],
  [39, 0.56],
  [40, 0.67],
  [41, 0.78],
  [42, 0.87],
  [43, 0.94],
  [44, 0.98],
  [45, 1],
];

const ROLE_RETIREMENT_MODIFIER: Readonly<Record<ProgressionRole, number>> = {
  star: -0.03,
  starter: 0,
  rotation: 0.025,
  bench: 0.055,
};

export interface RetirementProbabilityInput {
  age: number;
  overall: number;
  previousOverall: number;
  peakOverall: number;
  role: ProgressionRole;
  longevityYears?: number;
}

export function retirementProbability(input: RetirementProbabilityInput): number {
  const { age, overall, previousOverall, peakOverall, role } = input;
  if (age < 30) return 0;
  if (age <= 33 && overall >= 78 && previousOverall - overall <= 4) return 0;
  if (age >= 45) return 1;
  const effectiveAge = age - (input.longevityYears ?? 0);
  const ageProbability = interpolateKeyframes(RETIREMENT_AGE_KEYFRAMES, effectiveAge);
  const annualDrop = Math.max(0, previousOverall - overall);
  const peakDrop = Math.max(0, peakOverall - overall);
  const dropPenalty =
    Math.min(0.28, annualDrop * 0.03) + Math.min(0.18, Math.max(0, peakDrop - 4) * 0.007);
  const roleModifier = ROLE_RETIREMENT_MODIFIER[role];
  return clamp(ageProbability + dropPenalty + roleModifier, 0, 0.99);
}
