import {
  PROGRESSION_TRAJECTORIES,
  type ProgressionTrajectory,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng, type Rng } from '../sim/rng.ts';
import { clamp, interpolateKeyframes } from './utils.ts';

export interface CareerTrajectoryProfile {
  trajectory: ProgressionTrajectory;
  boomOrBustOutcome: 'boom' | 'bust' | null;
  ceilingMultiplier: number;
  growthMultiplier: number;
  declineMultiplier: number;
  varianceMultiplier: number;
  longevityYears: number;
  reinventionMultiplier: number;
}

const TRAJECTORY_WEIGHTS: Readonly<Record<ProgressionTrajectory, number>> = {
  Prodigy: 0.12,
  Steady: 0.36,
  'Late Bloomer': 0.2,
  'Boom-or-Bust': 0.2,
  'Ageless Ironman': 0.12,
};

export function progressionTrajectoryWeights(): Readonly<Record<ProgressionTrajectory, number>> {
  return TRAJECTORY_WEIGHTS;
}

export function assignProgressionTrajectory(seed: Seed, playerId: string): ProgressionTrajectory {
  const rng = createRng(`${seed}/progression/${playerId}/trajectory`);
  const weights = PROGRESSION_TRAJECTORIES.map((trajectory) => TRAJECTORY_WEIGHTS[trajectory]);
  return rng.weightedPick(PROGRESSION_TRAJECTORIES, weights);
}

export function resolveCareerTrajectoryProfile(
  seed: Seed,
  playerId: string,
  trajectory: ProgressionTrajectory,
): CareerTrajectoryProfile {
  switch (trajectory) {
    case 'Prodigy':
      return {
        trajectory,
        boomOrBustOutcome: null,
        ceilingMultiplier: 1.55,
        growthMultiplier: 1.4,
        declineMultiplier: 1,
        varianceMultiplier: 0.75,
        longevityYears: 0,
        reinventionMultiplier: 0.95,
      };
    case 'Steady':
      return {
        trajectory,
        boomOrBustOutcome: null,
        ceilingMultiplier: 1,
        growthMultiplier: 1,
        declineMultiplier: 1,
        varianceMultiplier: 0.7,
        longevityYears: 0,
        reinventionMultiplier: 1,
      };
    case 'Late Bloomer':
      return {
        trajectory,
        boomOrBustOutcome: null,
        ceilingMultiplier: 1.15,
        growthMultiplier: 1,
        declineMultiplier: 0.85,
        varianceMultiplier: 0.9,
        longevityYears: 1,
        reinventionMultiplier: 1,
      };
    case 'Boom-or-Bust': {
      const rng = createRng(`${seed}/progression/${playerId}/trajectory-outcome`);
      const boom = rng.chance(0.5);
      return boom
        ? {
            trajectory,
            boomOrBustOutcome: 'boom',
            ceilingMultiplier: 1.75,
            growthMultiplier: 1.45,
            declineMultiplier: 1,
            varianceMultiplier: 1.7,
            longevityYears: 0,
            reinventionMultiplier: 1,
          }
        : {
            trajectory,
            boomOrBustOutcome: 'bust',
            ceilingMultiplier: 0.35,
            growthMultiplier: 0.65,
            declineMultiplier: 1.15,
            varianceMultiplier: 1.6,
            longevityYears: 0,
            reinventionMultiplier: 1,
          };
    }
    case 'Ageless Ironman':
      return {
        trajectory,
        boomOrBustOutcome: null,
        ceilingMultiplier: 1.05,
        growthMultiplier: 0.95,
        declineMultiplier: 0.55,
        varianceMultiplier: 0.65,
        longevityYears: 3,
        reinventionMultiplier: 0.8,
      };
  }
}

export function trajectoryGrowthMultiplier(
  profile: CareerTrajectoryProfile,
  targetAge: number,
): number {
  if (profile.trajectory === 'Late Bloomer') {
    if (targetAge <= 23) return profile.growthMultiplier * 0.55;
    if (targetAge <= 29) return profile.growthMultiplier * 1.55;
  }
  return profile.growthMultiplier;
}

export function careerPotentialOverall(
  currentOverall: number,
  age: number,
  profile: CareerTrajectoryProfile,
  rng: Rng,
): number {
  const growthYears = clamp(29 - age, 0, 12);
  const baseHeadroom = growthYears * 1.4;
  const noise = (rng.next() + rng.next() + rng.next() - 1.5) * 2.4;
  const weightedNoise = noise * (0.45 + profile.varianceMultiplier * 0.45);
  if (age >= 29) {
    return clamp(currentOverall + Math.max(0, weightedNoise) * 0.25, currentOverall, 99);
  }
  const headroom = Math.max(0, baseHeadroom * profile.ceilingMultiplier + weightedNoise);
  return clamp(currentOverall + headroom, currentOverall, 99);
}

const MINUTES_GROWTH_KEYFRAMES: readonly (readonly [minutes: number, multiplier: number])[] = [
  [0, 0.2],
  [6, 0.35],
  [12, 0.55],
  [18, 0.75],
  [22, 0.9],
  [24, 1],
  [28, 1.12],
  [32, 1.25],
  [36, 1.32],
  [40, 1.35],
  [48, 1.35],
];

export function minutesGrowthMultiplier(targetAge: number, minutesPerGame: number): number {
  const raw = interpolateKeyframes(MINUTES_GROWTH_KEYFRAMES, minutesPerGame);
  const ageInfluence = clamp((30 - targetAge) / 5, 0, 1);
  return 1 + (raw - 1) * ageInfluence;
}

export function minutesDeclineWearMultiplier(targetAge: number, minutesPerGame: number): number {
  if (targetAge < 30 || minutesPerGame <= 34) return 1;
  return clamp(1 + (minutesPerGame - 34) * 0.025, 1, 1.12);
}

export function mentorshipGrowthMultiplier(
  targetAge: number,
  mentorship: 'none' | 'standard' | 'elite',
): number {
  if (targetAge > 25) return 1;
  const strength = mentorship === 'elite' ? 1 : mentorship === 'standard' ? 0.5 : 0;
  return 1 + 0.22 * strength;
}

export function mentorshipVarianceMultiplier(
  targetAge: number,
  mentorship: 'none' | 'standard' | 'elite',
): number {
  if (targetAge > 25) return 1;
  const strength = mentorship === 'elite' ? 1 : mentorship === 'standard' ? 0.5 : 0;
  return 1 - 0.25 * strength;
}

export function mentorshipIqBonus(
  targetAge: number,
  mentorship: 'none' | 'standard' | 'elite',
): number {
  if (targetAge > 25) return 0;
  const strength = mentorship === 'elite' ? 1 : mentorship === 'standard' ? 0.5 : 0;
  return 0.25 * strength;
}

export function growthHeadroomFactor(currentOverall: number, potentialOverall: number): number {
  const room = potentialOverall - currentOverall;
  if (room <= 0) return 0.15;
  if (room >= 8) return 1.1;
  return 0.15 + (room / 8) * 0.95;
}
