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
  /** Age the growth phase ends and the plateau begins (2K-style peak start). */
  peakStartAge: number;
  /** Age the plateau ends and steady decline begins (2K-style peak end). */
  peakEndAge: number;
  /**
   * Persistent per-player development speed (seeded, ~0.78-1.22, mean 1):
   * two same-trajectory, same-minutes players still arrive at different
   * times and heights instead of landing on the same curve.
   */
  growthTemperament: number;
}

function peakAgesFor(
  rng: Rng,
  startRange: readonly [number, number],
  endRange: readonly [number, number],
): { peakStartAge: number; peakEndAge: number } {
  const peakStartAge = rng.nextInt(startRange[0], startRange[1]);
  const peakEndAge = Math.max(peakStartAge + 2, rng.nextInt(endRange[0], endRange[1]));
  return { peakStartAge, peakEndAge };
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
  const peakRng = createRng(`${seed}/progression/${playerId}/peak-ages`);
  const temperamentRng = createRng(`${seed}/progression/${playerId}/temperament`);
  const growthTemperament = 0.78 + (temperamentRng.next() + temperamentRng.next()) * 0.22;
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
        growthTemperament,
        ...peakAgesFor(peakRng, [24, 26], [30, 33]),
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
        growthTemperament,
        ...peakAgesFor(peakRng, [25, 27], [30, 32]),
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
        growthTemperament,
        ...peakAgesFor(peakRng, [27, 29], [31, 34]),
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
            growthTemperament,
            ...peakAgesFor(peakRng, [26, 28], [30, 33]),
          }
        : {
            trajectory,
            boomOrBustOutcome: 'bust',
            ceilingMultiplier: 0.12,
            growthMultiplier: 0.15,
            declineMultiplier: 1.25,
            varianceMultiplier: 1.35,
            longevityYears: 0,
            reinventionMultiplier: 1,
            growthTemperament,
            ...peakAgesFor(peakRng, [23, 25], [27, 30]),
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
        growthTemperament,
        ...peakAgesFor(peakRng, [26, 28], [34, 38]),
      };
  }
}

export function trajectoryGrowthMultiplier(
  profile: CareerTrajectoryProfile,
  targetAge: number,
): number {
  if (profile.trajectory === 'Late Bloomer') {
    // Genuine late bloomers lag peers through 22, then surge 24-29 — the
    // lag/surge gap is wider than the other trajectories' timing shifts.
    if (targetAge <= 22) return profile.growthMultiplier * 0.55;
    if (targetAge <= 23) return profile.growthMultiplier * 0.75;
    if (targetAge <= 29) return profile.growthMultiplier * 1.8;
  }
  return profile.growthMultiplier;
}

export function careerPotentialOverall(
  currentOverall: number,
  age: number,
  profile: CareerTrajectoryProfile,
  rng: Rng,
): number {
  const growthYears = clamp(profile.peakStartAge - age, 0, 12);
  const baseHeadroom = growthYears * 1.35;
  const noise = (rng.next() + rng.next() + rng.next() - 1.5) * 2.4;
  const weightedNoise = noise * (0.45 + profile.varianceMultiplier * 0.45);
  if (age >= profile.peakStartAge) {
    return clamp(currentOverall + Math.max(0, weightedNoise) * 0.25, currentOverall, 99);
  }
  const headroom = Math.max(0, baseHeadroom * profile.ceilingMultiplier + weightedNoise);
  return clamp(currentOverall + headroom, currentOverall, 99);
}

// Low/mid-minutes multipliers are floored high enough that rotation
// rookies (8-18 MPG) still develop visibly; the 36+ MPG ceiling is unchanged.
const MINUTES_GROWTH_KEYFRAMES: readonly (readonly [minutes: number, multiplier: number])[] = [
  [0, 0.2],
  [6, 0.5],
  [12, 0.78],
  [18, 1.0],
  [22, 1.15],
  [24, 1.15],
  [28, 1.3],
  [32, 1.45],
  [36, 1.55],
  [40, 1.55],
  [48, 1.55],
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
  if (room <= 0) return 0;
  // Bigger remaining gap grows faster (2K's OVR-to-POT driver), capped so
  // extreme upside swings do not explode past ~1.45x.
  if (room >= 8) return Math.min(1 + (room - 8) * 0.045, 1.45);
  // Gentle sqrt taper: high-floor prospects keep closing the last points
  // toward their ceiling instead of stalling ~3 short for years.
  return Math.pow(room / 8, 0.55);
}

/**
 * Deadline pace toward the player's peak-start age: the OVR-per-year still
 * needed to reach potential by peak start, relative to a ~1.6/yr on-pace
 * baseline. Behind schedule accelerates (up to 1.9x); in the peak plateau
 * growth slows to 0.6x but does not stop while room remains.
 */
export function peakPaceFactor(
  profile: CareerTrajectoryProfile,
  targetAge: number,
  room: number,
): number {
  if (room <= 0) return 1;
  if (targetAge > profile.peakEndAge) return 0.5;
  if (targetAge >= profile.peakStartAge) return 0.6;
  const yearsToPeak = Math.max(1, profile.peakStartAge - targetAge + 1);
  // On-pace growth is never slowed in the growth phase (the headroom taper
  // handles easing near the ceiling); behind schedule accelerates to 1.9x.
  return clamp(room / yearsToPeak / 1.6, 1, 1.9);
}
