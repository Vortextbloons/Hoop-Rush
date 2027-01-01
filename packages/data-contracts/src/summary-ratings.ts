import { REQUIRED_RATING_KEYS, type SimulationRatings, type SimulationTendencies } from './simulation.ts';

export type OffenseDefenseTendencies = Pick<SimulationTendencies, 'turnoverRate' | 'foulRate'>;

function splitValue(ratings: SimulationRatings, key: keyof SimulationRatings, fallback: number): number {
  const value = (ratings as unknown as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function spacingWeightForEra(leagueThreePARate?: number | null): number {
  if (leagueThreePARate == null || !Number.isFinite(leagueThreePARate)) return 1;
  return Math.min(1, Math.max(0.35, leagueThreePARate / 0.15));
}

/**
 * Role-aware basketball skill score on the raw attribute scale. Extended
 * rating splits are blended with their core anchors so data whose extended
 * ratings equal their core ratings produces the exact legacy score, while
 * genuinely differentiated players are evaluated by their actual skill mix.
 */
export function rawOffenseDefenseOf(
  ratings: SimulationRatings,
  tendencies: OffenseDefenseTendencies,
  leagueThreePARate?: number | null,
  positionGroup?: 'G' | 'F' | 'C' | null,
): { offenseRating: number; defenseRating: number } {
  const spacingWeight = spacingWeightForEra(leagueThreePARate);
  const threeShare = 0.16 * spacingWeight;
  const redistributed = 0.16 - threeShare;

  const three = ratings.threePoint;
  const inside = ratings.insideScoring;
  const passingBase = ratings.passing;
  const handleBase = ratings.ballHandling;
  const iqBase = ratings.offensiveIq;
  const close = ratings.closeShot;
  const effectiveThree =
    0.4 * three +
    0.2 * splitValue(ratings, 'cornerThree', three) +
    0.2 * splitValue(ratings, 'catchAndShootThree', three) +
    0.2 * splitValue(ratings, 'pullUpThree', three);
  const effectiveInside =
    0.5 * inside +
    0.2 * splitValue(ratings, 'drivingLayup', inside) +
    0.15 * splitValue(ratings, 'drivingDunk', inside) +
    0.15 * splitValue(ratings, 'contactFinishing', inside);
  const effectivePassing =
    0.5 * passingBase + 0.25 * splitValue(ratings, 'courtVision', passingBase) + 0.25 * splitValue(ratings, 'passAccuracy', passingBase);
  const effectiveHandle =
    0.6 * handleBase + 0.2 * splitValue(ratings, 'dribbleCreation', handleBase) + 0.2 * splitValue(ratings, 'ballSecurity', handleBase);
  const effectiveSecurity = 0.5 * handleBase + 0.5 * splitValue(ratings, 'ballSecurity', handleBase);
  const turnoverPenalty = Math.max(0, Math.min(100, (tendencies.turnoverRate - 5) * 5));
  const turnoverSecurity = 0.5 * effectiveSecurity + 0.5 * (100 - turnoverPenalty);
  const effectiveOffIq = 0.5 * iqBase + 0.5 * splitValue(ratings, 'shotSelection', iqBase);
  const effectiveClose =
    0.5 * close + 0.25 * splitValue(ratings, 'postScoring', inside) + 0.25 * splitValue(ratings, 'contactFinishing', inside);

  const offense =
    (0.15 + redistributed / 2) * effectiveInside +
    threeShare * effectiveThree +
    (0.05 + redistributed / 2) * ratings.midrange +
    0.04 * effectiveClose +
    0.07 * ratings.freeThrow +
    0.14 * effectiveHandle +
    0.15 * effectivePassing +
    0.11 * turnoverSecurity +
    0.07 * effectiveOffIq +
    0.04 * ratings.offensiveRebound;

  const perimeterBase = ratings.perimeterDefense;
  const interiorBase = ratings.interiorDefense;
  const defIqBase = ratings.defensiveIq;
  const stealBase = ratings.steal;
  const drebBase = ratings.defensiveRebound;
  const effectivePerimeter =
    0.45 * perimeterBase +
    0.2 * splitValue(ratings, 'onBallContainment', perimeterBase) +
    0.15 * splitValue(ratings, 'screenNavigation', perimeterBase) +
    0.2 * splitValue(ratings, 'perimeterContest', perimeterBase);
  const effectiveInterior =
    0.55 * interiorBase +
    0.25 * splitValue(ratings, 'rimProtection', interiorBase) +
    0.2 * splitValue(ratings, 'postDefense', interiorBase);
  const effectiveDefIq = 0.6 * defIqBase + 0.4 * splitValue(ratings, 'helpDefense', defIqBase);
  const effectiveSteal =
    0.5 * stealBase +
    0.25 * splitValue(ratings, 'onBallStripping', stealBase) +
    0.25 * splitValue(ratings, 'passingLaneAnticipation', stealBase);
  const effectiveDreb = 0.8 * drebBase + 0.2 * splitValue(ratings, 'boxOut', drebBase);

  const foulDiscipline = Math.max(0, Math.min(100, 100 - tendencies.foulRate * 8));
  const perimeterShare = positionGroup === 'C' ? 0.14 : positionGroup === 'F' ? 0.19 : 0.24;
  const interiorShare = positionGroup === 'C' ? 0.32 : positionGroup === 'F' ? 0.27 : 0.22;
  const defense =
    perimeterShare * effectivePerimeter +
    interiorShare * effectiveInterior +
    0.18 * effectiveDefIq +
    0.1 * effectiveSteal +
    0.1 * ratings.block +
    0.1 * effectiveDreb +
    0.06 * foulDiscipline;
  return { offenseRating: Math.max(0, Math.min(100, offense)), defenseRating: Math.max(0, Math.min(100, defense)) };
}

/**
 * Raw skill summary used by progression for relative year-over-year deltas.
 * Overall is weighted 60% offense / 40% defense so primary creation and
 * scoring carry more weight than generic two-way competence. Kept fractional
 * so the calibration curve can land on every integer overall.
 */
export function rawSummaryRatingsOfRatings(
  ratings: SimulationRatings,
  tendencies: OffenseDefenseTendencies,
  leagueThreePARate?: number | null,
  positionGroup?: 'G' | 'F' | 'C' | null,
): { offenseRating: number; defenseRating: number; overallRating: number } {
  const { offenseRating, defenseRating } = rawOffenseDefenseOf(ratings, tendencies, leagueThreePARate, positionGroup);
  return { offenseRating, defenseRating, overallRating: Math.max(0, Math.min(100, 0.6 * offenseRating + 0.4 * defenseRating)) };
}

/**
 * Calibrated mapping from the raw attribute summary onto the displayed
 * overall scale. The catalog's canonical overalls sit roughly on this linear
 * function of the raw attribute score, so an imported 75 OVR player and a
 * generated 75 OVR prospect share one rating scale. Ability stays distinct
 * from performance: franchise-universe overall evaluation blends this anchor
 * with sustained production and lineup impact.
 */
const SKILL_CALIBRATION = {
  overall: { offset: -60.36, slope: 2.27, positionAdjustment: { G: 0.1, F: -2.7, C: -2.1 } },
  offense: { offset: -50.87, slope: 2.05 },
  defense: { offset: -31.68, slope: 1.77 },
} as const;

export type SummaryCalibrationDomain = keyof typeof SKILL_CALIBRATION;

export function calibrateSkillScoreToOverall(
  rawScore: number,
  positionGroup?: 'G' | 'F' | 'C' | null,
  domain: SummaryCalibrationDomain = 'overall',
): number {
  const calibration = SKILL_CALIBRATION[domain];
  const positionAdjustment =
    domain === 'overall' && positionGroup !== null && positionGroup !== undefined
      ? SKILL_CALIBRATION.overall.positionAdjustment[positionGroup]
      : 0;
  return Math.max(0, Math.min(100, Math.round(calibration.offset + calibration.slope * rawScore + positionAdjustment)));
}

/** Inverse of the calibration slope: raw attribute points to move per overall point. */
export function rawSkillDeltaForOverallDelta(overallDelta: number): number {
  return overallDelta / SKILL_CALIBRATION.overall.slope;
}

/** Inverse mapping: the raw attribute-score center corresponding to a displayed overall. */
export function rawSkillScoreForOverall(overall: number, positionGroup?: 'G' | 'F' | 'C' | null): number {
  const adjustment =
    positionGroup === null || positionGroup === undefined ? 0 : SKILL_CALIBRATION.overall.positionAdjustment[positionGroup];
  return (overall - SKILL_CALIBRATION.overall.offset - adjustment) / SKILL_CALIBRATION.overall.slope;
}

/**
 * Displayed-scale ability estimate derived only from the player's underlying
 * ratings and tendencies. This is the "Ability" evaluation; overall evaluation
 * blends it with performance and impact.
 */
export function summaryRatingsOfRatings(
  ratings: SimulationRatings,
  tendencies: OffenseDefenseTendencies,
  leagueThreePARate?: number | null,
  positionGroup?: 'G' | 'F' | 'C' | null,
): { offenseRating: number; defenseRating: number; overallRating: number } {
  const raw = rawSummaryRatingsOfRatings(ratings, tendencies, leagueThreePARate, positionGroup);
  return {
    offenseRating: calibrateSkillScoreToOverall(raw.offenseRating, positionGroup, 'offense'),
    defenseRating: calibrateSkillScoreToOverall(raw.defenseRating, positionGroup, 'defense'),
    overallRating: calibrateSkillScoreToOverall(raw.overallRating, positionGroup, 'overall'),
  };
}

/** Position-group bucket used by the overall calibration curve. */
export function ratingPositionGroupOf(positions: readonly string[]): 'G' | 'F' | 'C' {
  if (positions.includes('C')) return 'C';
  if (positions.includes('PG') || positions.includes('SG')) return 'G';
  return 'F';
}

function clampedRatingsRecord(fractional: Readonly<Record<string, number>>): Record<string, number> {
  const rounded: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) {
    rounded[key] = Math.max(0, Math.min(100, Math.round(fractional[key] ?? 0)));
  }
  return rounded;
}

/**
 * Uniformly shift a rating profile so its calibrated ability overall lands
 * on `targetOverall`, preserving every relative strength, weakness and
 * split delta. Used to migrate players generated on the pre-calibration
 * attribute scale (ratings centered on their overall) onto the calibrated
 * scale without changing the overall anyone sees. The shift is computed
 * from the *raw* skill score (not the clamped displayed overall), so very
 * inflated legacy profiles converge in a few passes instead of stalling
 * against the 100 cap.
 */
export function shiftRatingsToDisplayedOverall(input: {
  readonly ratings: SimulationRatings;
  readonly tendencies: OffenseDefenseTendencies;
  readonly positions: readonly string[];
  readonly targetOverall: number;
}): SimulationRatings {
  const group = ratingPositionGroupOf(input.positions);
  const targetRaw = rawSkillScoreForOverall(input.targetOverall, group);
  const fractional: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) fractional[key] = input.ratings[key] ?? 0;
  const rawOf = (record: Readonly<Record<string, number>>): number =>
    rawSummaryRatingsOfRatings(clampedRatingsRecord(record) as SimulationRatings, input.tendencies, undefined, group).overallRating;
  for (let pass = 0; pass < 8; pass += 1) {
    const delta = targetRaw - rawOf(fractional);
    if (Math.abs(delta) <= 0.05) break;
    for (const key of REQUIRED_RATING_KEYS) {
      fractional[key] = Math.max(0, Math.min(100, (fractional[key] ?? 0) + delta));
    }
  }
  let best = clampedRatingsRecord(fractional) as SimulationRatings;
  let bestDistance = Math.abs(targetRaw - rawOf(best));
  // Integer-rounding fine tune: single-point moves on the key with the
  // largest pull toward the target raw score, bounded so migration can
  // never wander away from the uniform shift.
  for (let step = 0; step < 6 && bestDistance > 0.1; step += 1) {
    const direction = targetRaw > rawOf(best) ? 1 : -1;
    let improved = false;
    for (const key of REQUIRED_RATING_KEYS) {
      const candidate = { ...(best as unknown as Record<string, number>) };
      candidate[key] = Math.max(0, Math.min(100, (candidate[key] ?? 0) + direction));
      const distance = Math.abs(targetRaw - rawOf(candidate));
      if (distance + 1e-6 < bestDistance) {
        bestDistance = distance;
        best = candidate as SimulationRatings;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return best;
}
