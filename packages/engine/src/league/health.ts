import { clamp } from '../domain/math.ts';
import { excessWorkloadMinutes, staminaStrainScale } from '../modes/full-court/health.ts';
import { minutesBaselineOf } from './rotation.ts';

export interface LeagueStaminaHealthProfile {
  readonly anchors?:
    { readonly minutesPerGame?: number; readonly gamesPlayed?: number } | undefined;
  readonly stamina: { readonly rating: number; readonly historicalMpg: number };
}

export interface LeagueInjuryProfile extends LeagueStaminaHealthProfile {
  readonly durability: { readonly rating: number };
}

export function leagueGameStrain(player: LeagueStaminaHealthProfile, minutes: number): number {
  const excess = excessWorkloadMinutes(minutes, minutesBaselineOf(player));
  return (minutes * 0.69 + excess * 1.65) * staminaStrainScale(player.stamina.rating);
}

/**
 * Postgame injury probability for one appearance. Calibrated so a starter at
 * his historical workload carries roughly a 1% per-game risk (about one
 * episode per season), rising steeply with fatigue, minutes over 30, short
 * turnarounds, heavy training load, and a low durability rating.
 */
export function leagueInjuryProbability(
  player: LeagueInjuryProfile,
  minutes: number,
  fatigue: number,
  gapDays: number,
  trainingLoadHigh: boolean,
): number {
  let probability = 0.007 + Math.max(0, fatigue - 40) * 0.00035;
  probability += Math.max(0, minutes - 30) * 0.0011;
  if (gapDays === 1 && minutes > 25) probability += 0.005;
  if (trainingLoadHigh) probability += 0.004;
  const durabilityFactor = clamp(1 + (75 - player.durability.rating) * 0.012, 0.7, 1.45);
  return clamp(probability * durabilityFactor, 0, 0.04);
}

export function recoverLeagueFatigue(
  fatigue: number,
  days: number,
  recoveryFocus: boolean,
): number {
  // Each night clears a share of accumulated strain plus a small amount of residual fatigue.
  let next = fatigue;
  for (let day = 0; day < days && next > 0; day += 1) {
    next = Math.max(0, next * (recoveryFocus ? 0.68 : 0.76) - 2);
  }
  return Math.round(next * 100) / 100;
}
