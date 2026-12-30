import { clamp } from '../domain/math.ts';
import type { Rng } from '../sim/rng.ts';
import { minutesBaselineOf } from './rotation.ts';

export function staminaStrainScale(rating: number | undefined): number {
  return rating === undefined ? 1 : clamp(1 - (rating - 75) * 0.01, 0.75, 1.35);
}

export function excessWorkloadMinutes(minutes: number, historicalMpg: number): number {
  return Math.max(0, minutes - Math.max(18, historicalMpg) - 1);
}

export interface LeagueStaminaHealthProfile {
  readonly anchors?:
    { readonly minutesPerGame?: number; readonly gamesPlayed?: number } | undefined;
  readonly stamina: { readonly rating: number; readonly historicalMpg: number };
}

export interface LeagueInjuryProfile extends LeagueStaminaHealthProfile {
  readonly durability: { readonly rating: number };
}

export type LeagueInjurySeverity = 'day-to-day' | 'short-term' | 'long-term' | 'season-ending';
export type LeagueTrainingIntensity = 'light' | 'standard' | 'heavy';
export type LeagueStaffQuality = 'basic' | 'standard' | 'advanced' | 'elite';

export interface LeagueRecentLoad {
  readonly day: number;
  readonly minutes: number;
}

export interface LeagueLoadProfile {
  readonly acuteMinutes: number;
  readonly chronicMinutes: number;
  readonly weeklyBaseline: number;
  readonly riskMultiplier: number;
}

export interface LeagueInjuryModifiers {
  readonly frequencyScale?: number;
  readonly staffRiskScale?: number;
  readonly trainingRiskScale?: number;
  readonly durabilityAdjustment?: number;
  readonly loadRiskMultiplier?: number;
}

export interface LeagueTrainingProfile {
  readonly injuryRiskScale: number;
  readonly severityScale: number;
  readonly recoveryScale: number;
  readonly durationScale: number;
  readonly rustScale: number;
  readonly strainScale: number;
  readonly minutesLimitScale: number;
  readonly loadDelta: number;
}

export interface LeagueInjuryOutcome {
  readonly severity: LeagueInjurySeverity;
  readonly gamesOut: number;
  readonly seasonEnding: boolean;
  readonly label: string;
}

export interface LeagueInjurySampleInput {
  /** >1 makes severe injuries more likely; <1 makes day-to-day knocks dominate. */
  readonly severityScale?: number;
  /** Scales non-season-ending durations while preserving their severity band. */
  readonly durationScale?: number;
  /** Games remaining in the season for a rare season-ending injury. */
  readonly seasonEndingGames?: number;
}

const STAFF_PROFILES: Readonly<
  Record<
    LeagueStaffQuality,
    {
      readonly risk: number;
      readonly severity: number;
      readonly recovery: number;
      readonly duration: number;
      readonly rust: number;
      readonly limit: number;
    }
  >
> = {
  basic: { risk: 1.16, severity: 1.14, recovery: 0.86, duration: 1.12, rust: 1.2, limit: 0.86 },
  standard: { risk: 1, severity: 1, recovery: 1, duration: 1, rust: 1, limit: 1 },
  advanced: { risk: 0.88, severity: 0.9, recovery: 1.14, duration: 0.92, rust: 0.85, limit: 1.08 },
  elite: { risk: 0.78, severity: 0.82, recovery: 1.28, duration: 0.84, rust: 0.7, limit: 1.18 },
};

const TRAINING_PROFILES: Readonly<
  Record<
    LeagueTrainingIntensity,
    {
      readonly injuryRisk: number;
      readonly severity: number;
      readonly recovery: number;
      readonly duration: number;
      readonly rust: number;
      readonly strain: number;
      readonly limit: number;
      readonly loadDelta: number;
    }
  >
> = {
  light: {
    injuryRisk: 0.82,
    severity: 0.9,
    recovery: 1.15,
    duration: 0.9,
    rust: 0.85,
    strain: 0.9,
    limit: 1.08,
    loadDelta: -3,
  },
  standard: {
    injuryRisk: 1,
    severity: 1,
    recovery: 1,
    duration: 1,
    rust: 1,
    strain: 1,
    limit: 1,
    loadDelta: 0,
  },
  heavy: {
    injuryRisk: 1.3,
    severity: 1.12,
    recovery: 0.84,
    duration: 1.12,
    rust: 1.18,
    strain: 1.15,
    limit: 0.9,
    loadDelta: 4,
  },
};

const INJURY_LABELS_BY_SEVERITY: Readonly<Record<LeagueInjurySeverity, readonly string[]>> = {
  'day-to-day': [
    'left ankle sprain',
    'right ankle soreness',
    'right knee soreness',
    'lower back tightness',
    'wrist contusion',
    'neck soreness',
    'quad contusion',
  ],
  'short-term': [
    'hamstring strain',
    'calf strain',
    'shoulder contusion',
    'groin strain',
    'patellar tendinitis',
    'high ankle sprain',
    'finger sprain',
  ],
  'long-term': [
    'grade 2 hamstring strain',
    'knee sprain',
    'foot fracture',
    'hand fracture',
    'labrum tear',
    'stress reaction',
    'high ankle sprain',
  ],
  'season-ending': [
    'torn ACL',
    'torn Achilles',
    'torn meniscus',
    'season-ending ankle fracture',
    'torn labrum',
    'season-ending foot fracture',
  ],
};

const SEVERITY_BOUNDS: Readonly<Record<LeagueInjurySeverity, readonly [number, number]>> = {
  'day-to-day': [1, 2],
  'short-term': [3, 7],
  'long-term': [8, 24],
  'season-ending': [1, 82],
};

export const LEAGUE_INJURY_SEVERITY_LABELS: Readonly<Record<LeagueInjurySeverity, string>> = {
  'day-to-day': 'Day-to-day',
  'short-term': 'Short-term',
  'long-term': 'Long-term',
  'season-ending': 'Season-ending',
};

export function leagueTrainingProfile(
  intensity: LeagueTrainingIntensity,
  staffQuality: LeagueStaffQuality,
): LeagueTrainingProfile {
  const training = TRAINING_PROFILES[intensity];
  const staff = STAFF_PROFILES[staffQuality];
  return {
    injuryRiskScale: training.injuryRisk * staff.risk,
    severityScale: training.severity * staff.severity,
    recoveryScale: training.recovery * staff.recovery,
    durationScale: training.duration * staff.duration,
    rustScale: training.rust * staff.rust,
    strainScale: training.strain,
    minutesLimitScale: training.limit * staff.limit,
    loadDelta: training.loadDelta,
  };
}

export function leagueInjuryFrequencyScale(frequency: number): number {
  if (!Number.isFinite(frequency)) return 0;
  return clamp(frequency, 0, 150) / 100;
}

export function leagueLoadProfile(
  loads: readonly LeagueRecentLoad[] | undefined,
  dayOffset: number,
  baselineMpg: number,
): LeagueLoadProfile {
  const weeklyBaseline = Math.max(24, Math.max(8, baselineMpg) * 2.5);
  if (loads === undefined || loads.length === 0) {
    return { acuteMinutes: 0, chronicMinutes: 0, weeklyBaseline, riskMultiplier: 1 };
  }
  let acuteMinutes = 0;
  let chronicMinutes = 0;
  for (const load of loads) {
    const age = dayOffset - load.day;
    if (age < 0) continue;
    if (age <= 7) acuteMinutes += load.minutes;
    if (age <= 28) chronicMinutes += load.minutes;
  }
  const acuteRatio = acuteMinutes / weeklyBaseline;
  const chronicRatio = chronicMinutes / (weeklyBaseline * 4);
  let riskMultiplier =
    1 +
    clamp(Math.max(0, acuteRatio - 1) * 0.22 + Math.max(0, chronicRatio - 0.65) * 0.18, 0, 0.75);
  if (chronicMinutes > 0 && chronicMinutes >= weeklyBaseline * 1.5) {
    const spiked = (acuteMinutes * 4) / chronicMinutes;
    if (spiked > 1.4) {
      riskMultiplier += clamp((spiked - 1.4) * 0.2, 0, 0.2);
    }
  }
  return {
    acuteMinutes,
    chronicMinutes,
    weeklyBaseline,
    riskMultiplier: clamp(riskMultiplier, 1, 2),
  };
}

export function leagueGameStrain(player: LeagueStaminaHealthProfile, minutes: number): number {
  const excess = excessWorkloadMinutes(minutes, minutesBaselineOf(player));
  return (minutes * 0.69 + excess * 1.65) * staminaStrainScale(player.stamina.rating);
}

export function leagueInjuryProbability(
  player: LeagueInjuryProfile,
  minutes: number,
  fatigue: number,
  gapDays: number,
  trainingLoadHigh: boolean,
  modifiers?: LeagueInjuryModifiers,
): number {
  let probability = 0.007 + Math.max(0, fatigue - 40) * 0.00035;
  probability += Math.max(0, minutes - 30) * 0.0011;
  if (gapDays === 1 && minutes > 25) probability += 0.005;
  if (trainingLoadHigh) probability += 0.004;
  const effectiveDurability = player.durability.rating + (modifiers?.durabilityAdjustment ?? 0);
  const durabilityFactor = clamp(1 + (75 - effectiveDurability) * 0.012, 0.7, 1.45);
  const base = probability * durabilityFactor;
  if (modifiers === undefined) return clamp(base, 0, 0.04);
  const frequencyScale = modifiers.frequencyScale ?? 1;
  if (frequencyScale <= 0) return 0;
  const scaled =
    base *
    frequencyScale *
    (modifiers.staffRiskScale ?? 1) *
    (modifiers.trainingRiskScale ?? 1) *
    (modifiers.loadRiskMultiplier ?? 1);
  return clamp(scaled, 0, 0.2);
}

export function recoverLeagueFatigue(
  fatigue: number,
  days: number,
  recoveryFocus: boolean,
): number {
  let next = fatigue;
  for (let day = 0; day < days && next > 0; day += 1) {
    next = Math.max(0, next * (recoveryFocus ? 0.68 : 0.76) - 2);
  }
  return Math.round(next * 100) / 100;
}

export function recoverLeagueFatigueWithProfile(
  fatigue: number,
  days: number,
  recoveryFocus: boolean,
  recoveryScale = 1,
): number {
  if (recoveryScale === 1) return recoverLeagueFatigue(fatigue, days, recoveryFocus);
  const scale = clamp(recoveryScale, 0.5, 1.8);
  let next = fatigue;
  const dailyDrain = 2 * clamp(scale, 0.65, 1.4);
  const baseDeficit = recoveryFocus ? 0.32 : 0.24;
  const deficit = clamp(baseDeficit * scale, 0.05, 0.85);
  for (let day = 0; day < days && next > 0; day += 1) {
    next = Math.max(0, next * (1 - deficit) - dailyDrain);
  }
  return Math.round(next * 100) / 100;
}

export function sampleLeagueInjuryOutcome(
  rng: Rng,
  input: LeagueInjurySampleInput = {},
): LeagueInjuryOutcome {
  const severityScale = clamp(input.severityScale ?? 1, 0.35, 2.5);
  const severities: readonly LeagueInjurySeverity[] = [
    'day-to-day',
    'short-term',
    'long-term',
    'season-ending',
  ];
  const weights = [
    56,
    28 * severityScale,
    13 * severityScale ** 1.35,
    3 * severityScale ** 2,
  ] as const;
  const severity = rng.weightedPick(severities, weights);
  const labels = INJURY_LABELS_BY_SEVERITY[severity];
  const label = rng.pick(labels);
  if (severity === 'season-ending') {
    return {
      severity,
      gamesOut: Math.max(1, Math.min(82, Math.round(input.seasonEndingGames ?? 82))),
      seasonEnding: true,
      label,
    };
  }
  const [minGames, maxGames] = SEVERITY_BOUNDS[severity];
  const durationScale = clamp(input.durationScale ?? 1, 0.5, 1.6);
  const raw = rng.nextInt(minGames, maxGames);
  let gamesOut = Math.max(minGames, Math.min(maxGames, Math.round(raw * durationScale)));
  if (severity === 'day-to-day') gamesOut = Math.max(1, Math.min(2, gamesOut));
  return { severity, gamesOut, seasonEnding: false, label };
}
