import {
  PROGRESSION_TENDENCY_KEYS,
  type ProgressionRatingKey,
  type ProgressionTendencyKey,
  type ProgressionTendencyShift,
} from '@hoop-rush/data-contracts';
import { clamp, roundTo } from './utils.ts';

export type TendencyRecord = Record<ProgressionTendencyKey, number>;
export type RatingRecord = Record<ProgressionRatingKey, number>;

export type ReinventionStyle = 'slasher' | 'shooter' | 'creator' | 'post';

export interface PlaystyleReinventionInput {
  tendencies: TendencyRecord;
  ratings: RatingRecord;
  positions: readonly string[];
  age: number;
  athleticDelta: number;
  shootingDelta?: number;
  iqDelta?: number;
  reinventionMultiplier: number;
}

export interface PlaystyleReinventionResult {
  tendencies: TendencyRecord;
  topShift: ProgressionTendencyShift | null;
  style: ReinventionStyle | null;
}

function detectStyle(tendencies: TendencyRecord, ratings: RatingRecord, positions: readonly string[]): ReinventionStyle {
  const rimPressure =
    tendencies.driveRate * 1.1 +
    tendencies.rimFrequency * 0.9 +
    tendencies.transitionRate * 0.6 +
    tendencies.cutRate * 0.7 +
    tendencies.freeThrowRate * 0.25 -
    tendencies.threePointRate * 0.6 -
    tendencies.spotUpRate * 0.25;
  const perimeter =
    tendencies.threePointRate * 1.2 +
    tendencies.spotUpRate * 1.0 +
    (tendencies.cornerThreeFrequency + tendencies.aboveBreakThreeFrequency) * 0.35 +
    tendencies.longMidFrequency * 0.25;
  const creation =
    tendencies.isolationRate * 0.8 + tendencies.pickAndRollBallHandlerRate * 0.9 + tendencies.passRate * 0.7 + tendencies.usageRate * 0.35;
  const post = tendencies.postUpRate * 1.4 + (positions.includes('C') ? 6 : 0) + ratings.strength * 0.06;
  const scored: readonly (readonly [ReinventionStyle, number])[] = [
    ['slasher', rimPressure],
    ['shooter', perimeter],
    ['creator', creation],
    ['post', post],
  ];
  let best: ReinventionStyle = 'slasher';
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [style, score] of scored) {
    if (score > bestScore) {
      best = style;
      bestScore = score;
    }
  }
  return best;
}

function slasherBranch(tendencies: TendencyRecord, ratings: RatingRecord): 'perimeter' | 'playmaking' | 'midrange' {
  if (ratings.passing >= 66 && ratings.offensiveIq >= 60 && (tendencies.passRate >= 10 || ratings.ballHandling >= 65)) {
    return 'playmaking';
  }
  if (ratings.threePoint >= 55 || ratings.midrange >= 60) return 'perimeter';
  return 'midrange';
}

export function applyPlaystyleReinvention(input: PlaystyleReinventionInput): PlaystyleReinventionResult {
  const { tendencies, ratings, positions, age, athleticDelta, reinventionMultiplier } = input;
  const unchanged: TendencyRecord = { ...tendencies };
  if (age < 30) {
    const developmentChanges = developmentTendencyChanges(input);
    if (developmentChanges === null) {
      return { tendencies: unchanged, topShift: null, style: null };
    }
    return applyTendencyChanges(tendencies, developmentChanges, null);
  }
  if (athleticDelta > -0.05) {
    return { tendencies: unchanged, topShift: null, style: null };
  }
  const ageRamp = clamp((age - 28) / 8, 0, 1);
  const declineRamp = clamp(0.35 + Math.abs(athleticDelta) / 4.5, 0.35, 1.2);
  const intensity = clamp(ageRamp * declineRamp * reinventionMultiplier, 0, 1.05);
  if (intensity <= 0) {
    return { tendencies: unchanged, topShift: null, style: null };
  }
  const style = detectStyle(tendencies, ratings, positions);
  const changes: Partial<Record<ProgressionTendencyKey, number>> = {};
  const add = (key: ProgressionTendencyKey, amount: number): void => {
    changes[key] = (changes[key] ?? 0) + amount;
  };
  const i = intensity;

  if (style === 'slasher') {
    const branch = slasherBranch(tendencies, ratings);
    add('driveRate', -Math.min(3.5, tendencies.driveRate * 0.09) * i);
    add('rimFrequency', -Math.min(3.0, tendencies.rimFrequency * 0.08) * i);
    add('transitionRate', -Math.min(2.5, tendencies.transitionRate * 0.08) * i);
    add('cutRate', -Math.min(2.0, tendencies.cutRate * 0.08) * i);
    add('freeThrowRate', -Math.min(1.8, tendencies.freeThrowRate * 0.07) * i);
    add('isolationRate', -Math.min(1.4, tendencies.isolationRate * 0.06) * i);
    add('usageRate', -0.55 * i);
    if (branch === 'playmaking') {
      add('passRate', 2.4 * i);
      add('pickAndRollBallHandlerRate', 2.6 * i);
      add('spotUpRate', 1.1 * i);
      add('threePointRate', 0.8 * i);
      add('shortMidFrequency', 0.5 * i);
      add('turnoverRate', -0.6 * i);
    } else if (branch === 'perimeter') {
      add('spotUpRate', 2.6 * i);
      add('threePointRate', 2.2 * i);
      add('cornerThreeFrequency', 1.1 * i);
      add('aboveBreakThreeFrequency', 1.4 * i);
      add('longMidFrequency', 1.0 * i);
      add('shortMidFrequency', 0.7 * i);
      add('passRate', 0.6 * i);
    } else {
      add('longMidFrequency', 1.8 * i);
      add('shortMidFrequency', 1.4 * i);
      add('spotUpRate', 1.5 * i);
      add('threePointRate', 1.2 * i);
      add('cornerThreeFrequency', 0.5 * i);
      add('aboveBreakThreeFrequency', 0.7 * i);
      add('passRate', 0.8 * i);
    }
  } else if (style === 'shooter') {
    add('driveRate', -Math.min(1.8, tendencies.driveRate * 0.07) * i);
    add('rimFrequency', -Math.min(1.5, tendencies.rimFrequency * 0.06) * i);
    add('transitionRate', -Math.min(1.8, tendencies.transitionRate * 0.06) * i);
    add('cutRate', -Math.min(1.2, tendencies.cutRate * 0.06) * i);
    add('isolationRate', -Math.min(1.0, tendencies.isolationRate * 0.05) * i);
    add('usageRate', -0.25 * i);
    add('spotUpRate', 1.8 * i);
    add('threePointRate', 1.5 * i);
    add('cornerThreeFrequency', 0.9 * i);
    add('aboveBreakThreeFrequency', 1.0 * i);
    add('longMidFrequency', 0.5 * i);
  } else if (style === 'creator') {
    add('isolationRate', -Math.min(2.4, tendencies.isolationRate * 0.09) * i);
    add('driveRate', -Math.min(2.2, tendencies.driveRate * 0.07) * i);
    add('transitionRate', -Math.min(1.6, tendencies.transitionRate * 0.06) * i);
    add('cutRate', -Math.min(1.2, tendencies.cutRate * 0.06) * i);
    add('usageRate', -0.5 * i);
    add('turnoverRate', -0.5 * i);
    add('passRate', 2.0 * i);
    add('pickAndRollBallHandlerRate', 0.7 * i);
    add('spotUpRate', 1.4 * i);
    add('threePointRate', 1.2 * i);
    add('longMidFrequency', 0.6 * i);
  } else {
    add('driveRate', -Math.min(1.0, tendencies.driveRate * 0.05) * i);
    add('rimFrequency', -Math.min(1.8, tendencies.rimFrequency * 0.06) * i);
    add('transitionRate', -Math.min(1.5, tendencies.transitionRate * 0.06) * i);
    add('cutRate', -Math.min(1.0, tendencies.cutRate * 0.05) * i);
    add('postUpRate', 0.5 * i);
    add('shortMidFrequency', 0.9 * i);
    add('longMidFrequency', 0.8 * i);
    add('spotUpRate', 1.3 * i);
    add('threePointRate', 0.9 * i);
    add('passRate', 0.8 * i);
  }

  return applyTendencyChanges(tendencies, changes, style);
}

function applyTendencyChanges(
  tendencies: TendencyRecord,
  changes: Partial<Record<ProgressionTendencyKey, number>>,
  style: ReinventionStyle | null,
): PlaystyleReinventionResult {
  const next = { ...tendencies };
  let topShift: ProgressionTendencyShift | null = null;
  let topMagnitude = 0;
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    const change = changes[key] ?? 0;
    if (change === 0) continue;
    next[key] = clamp(tendencies[key] + change, 0, 100);
  }
  const zoneKeys: readonly ProgressionTendencyKey[] = [
    'rimFrequency',
    'shortMidFrequency',
    'longMidFrequency',
    'cornerThreeFrequency',
    'aboveBreakThreeFrequency',
  ];
  const originalZoneSum = zoneKeys.reduce((sum, key) => sum + tendencies[key], 0);
  const nextZoneSum = zoneKeys.reduce((sum, key) => sum + next[key], 0);
  if (originalZoneSum > 0 && nextZoneSum > 0 && Math.abs(nextZoneSum - originalZoneSum) > 0.01) {
    const scale = originalZoneSum / nextZoneSum;
    for (const key of zoneKeys) {
      next[key] = clamp(next[key] * scale, 0, 100);
    }
  }
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    const applied = next[key] - tendencies[key];
    if (Math.abs(applied) > topMagnitude) {
      topMagnitude = Math.abs(applied);
      topShift = { tendency: key, delta: roundTo(applied, 2) };
    }
  }
  return { tendencies: next, topShift, style };
}

function developmentTendencyChanges(input: PlaystyleReinventionInput): Partial<Record<ProgressionTendencyKey, number>> | null {
  const { athleticDelta, shootingDelta = 0, iqDelta = 0 } = input;
  const changes: Partial<Record<ProgressionTendencyKey, number>> = {};
  const add = (key: ProgressionTendencyKey, amount: number): void => {
    changes[key] = (changes[key] ?? 0) + amount;
  };

  if (shootingDelta > 0.25) {
    const s = clamp(shootingDelta / 1.5, 0, 1);
    add('spotUpRate', 0.9 * s);
    add('threePointRate', 0.75 * s);
    add('cornerThreeFrequency', 0.35 * s);
    add('aboveBreakThreeFrequency', 0.45 * s);
    add('longMidFrequency', 0.3 * s);
    add('driveRate', -0.2 * s);
  }
  if (athleticDelta > 0.3) {
    const a = clamp(athleticDelta / 1.5, 0, 1);
    add('driveRate', 0.5 * a);
    add('rimFrequency', 0.4 * a);
    add('transitionRate', 0.3 * a);
  }
  if (iqDelta > 0.25) {
    const q = clamp(iqDelta / 1.2, 0, 1);
    add('passRate', 0.5 * q);
    add('pickAndRollBallHandlerRate', 0.3 * q);
    add('turnoverRate', -0.2 * q);
  }

  // Role expansion: a young player who is genuinely improving earns a
  // bigger slice of the offense. Usage/shot creation tendencies were
  // previously frozen under 30, so OVR could climb +10 while the shot
  // diet never changed. Bounded (~+1.1 usage/yr at full signal) and
  // gated on real improvement plus a development-window age.
  const improving = Math.max(shootingDelta, iqDelta, athleticDelta);
  if (input.age <= 26 && improving > 0.5) {
    const s = clamp(improving / 1.5, 0, 1);
    add('usageRate', 1.1 * s);
    add('shotRate', 0.9 * s);
    if (input.positions.some((p) => p === 'PG' || p === 'SG' || p === 'SF')) {
      add('isolationRate', 0.6 * s);
      if (iqDelta > 0.25) add('pickAndRollBallHandlerRate', 0.4 * s);
    }
    if (input.positions.some((p) => p === 'C' || p === 'PF')) {
      add('postUpRate', 0.5 * s);
    }
  }

  return Object.keys(changes).length > 0 ? changes : null;
}
