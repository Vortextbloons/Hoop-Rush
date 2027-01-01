import type { ProgressionFamilyScores, ProgressionRatingKey, ProgressionSkillFamily } from '@hoop-rush/data-contracts';
import { interpolateKeyframes } from './utils.ts';

export const SKILL_FAMILY_RATINGS = {
  athleticism: ['speed', 'vertical', 'strength', 'lateralQuickness', 'acceleration'],
  shooting: [
    'insideScoring',
    'closeShot',
    'midrange',
    'threePoint',
    'freeThrow',
    'ballHandling',
    'catchAndShootThree',
    'pullUpThree',
    'cornerThree',
    'drivingLayup',
    'drivingDunk',
    'contactFinishing',
    'postScoring',
  ],
  iq: [
    'offensiveIq',
    'passing',
    'defensiveIq',
    'shotSelection',
    'passAccuracy',
    'courtVision',
    'ballSecurity',
    'dribbleCreation',
    'helpDefense',
  ],
  defense: [
    'perimeterDefense',
    'interiorDefense',
    'steal',
    'block',
    'onBallContainment',
    'screenNavigation',
    'perimeterContest',
    'postDefense',
    'rimProtection',
    'onBallStripping',
    'passingLaneAnticipation',
  ],
  rebounding: ['offensiveRebound', 'defensiveRebound', 'boxOut'],
} as const satisfies Record<ProgressionSkillFamily, readonly ProgressionRatingKey[]>;

export const PROGRESSION_SKILL_FAMILIES = [
  'athleticism',
  'shooting',
  'iq',
  'defense',
  'rebounding',
] as const satisfies readonly ProgressionSkillFamily[];

/**
 * Internal growth families (Franchise Universe progression only). The legacy
 * 5-family reporting above stays the persisted/result shape, but growth is
 * applied per growth family: ballHandling leaves Shooting for Playmaking,
 * and Defense splits into perimeter vs rim protection so guards stop gaining
 * block point-for-point with perimeter defense (and vice versa).
 */
export const GROWTH_FAMILY_RATINGS = {
  athleticism: ['speed', 'vertical', 'strength', 'lateralQuickness', 'acceleration'],
  shooting: [
    'insideScoring',
    'closeShot',
    'midrange',
    'threePoint',
    'freeThrow',
    'drivingLayup',
    'drivingDunk',
    'contactFinishing',
    'postScoring',
    'catchAndShootThree',
    'pullUpThree',
    'cornerThree',
  ],
  playmaking: ['ballHandling', 'passing', 'offensiveIq', 'shotSelection', 'passAccuracy', 'courtVision', 'ballSecurity', 'dribbleCreation'],
  perimeterDefense: [
    'perimeterDefense',
    'steal',
    'defensiveIq',
    'onBallContainment',
    'screenNavigation',
    'perimeterContest',
    'onBallStripping',
    'passingLaneAnticipation',
    'helpDefense',
  ],
  rimProtection: ['interiorDefense', 'block', 'postDefense', 'rimProtection'],
  rebounding: ['offensiveRebound', 'defensiveRebound', 'boxOut'],
} as const satisfies Record<GrowthFamily, readonly ProgressionRatingKey[]>;

export type GrowthFamily = 'athleticism' | 'shooting' | 'playmaking' | 'perimeterDefense' | 'rimProtection' | 'rebounding';

export const PROGRESSION_GROWTH_FAMILIES = [
  'athleticism',
  'shooting',
  'playmaking',
  'perimeterDefense',
  'rimProtection',
  'rebounding',
] as const satisfies readonly GrowthFamily[];

/** Legacy family whose seeded noise stream a growth family reuses (keeps pre-split determinism where the mapping is 1:1). */
export const GROWTH_FAMILY_STREAM: Readonly<Record<GrowthFamily, string>> = {
  athleticism: 'athleticism',
  shooting: 'shooting',
  playmaking: 'iq',
  perimeterDefense: 'defense',
  rimProtection: 'rimProtection',
  rebounding: 'rebounding',
};

// Young curves (<=27) are sized so a played rookie closes most of his
// potential gap by his mid-20s; the post-28 decline segment is unchanged.
const CURVE_KEYFRAMES: Record<ProgressionSkillFamily, readonly (readonly [age: number, delta: number])[]> = {
  athleticism: [
    [16, 3.0],
    [19, 2.8],
    [21, 2.4],
    [23, 1.7],
    [25, 0.8],
    [27, 0.0],
    [28, -0.45],
    [30, -1.2],
    [32, -2.1],
    [34, -3.0],
    [36, -3.8],
    [38, -4.5],
    [41, -5.1],
    [45, -5.5],
  ],
  shooting: [
    [16, 1.9],
    [19, 1.9],
    [22, 1.75],
    [25, 1.25],
    [28, 0.35],
    [30, 0.15],
    [32, 0.0],
    [33, -0.1],
    [34, -0.25],
    [36, -0.6],
    [38, -1.0],
    [41, -1.6],
    [45, -2.2],
  ],
  iq: [
    [16, 2.3],
    [19, 2.3],
    [22, 1.95],
    [25, 1.4],
    [28, 0.5],
    [30, 0.35],
    [32, 0.2],
    [34, 0.05],
    [35, -0.1],
    [37, -0.3],
    [39, -0.6],
    [42, -1.0],
    [45, -1.4],
  ],
  defense: [
    [16, 1.7],
    [19, 1.7],
    [22, 1.5],
    [25, 0.9],
    [27, 0.15],
    [29, -0.2],
    [31, -0.6],
    [33, -1.0],
    [35, -1.5],
    [38, -2.1],
    [41, -2.6],
    [45, -3.0],
  ],
  rebounding: [
    [16, 1.7],
    [19, 1.7],
    [22, 1.45],
    [25, 0.85],
    [27, 0.05],
    [29, -0.2],
    [31, -0.5],
    [33, -0.8],
    [35, -1.2],
    [38, -1.7],
    [41, -2.1],
    [45, -2.5],
  ],
};

export function progressionBaseDelta(family: ProgressionSkillFamily, age: number): number {
  return interpolateKeyframes(CURVE_KEYFRAMES[family], age);
}

/**
 * Growth-family curves: Playmaking inherits the old IQ curve (latest peak,
 * gentlest decline), Perimeter Defense the old Defense curve, and Rim
 * Protection ages a touch faster after 34 (big-man rim decline).
 */
const GROWTH_CURVE_KEYFRAMES: Record<GrowthFamily, readonly (readonly [age: number, delta: number])[]> = {
  athleticism: CURVE_KEYFRAMES.athleticism,
  shooting: CURVE_KEYFRAMES.shooting,
  playmaking: CURVE_KEYFRAMES.iq,
  perimeterDefense: CURVE_KEYFRAMES.defense,
  rimProtection: [
    [16, 1.7],
    [19, 1.7],
    [22, 1.5],
    [25, 0.9],
    [27, 0.15],
    [29, -0.2],
    [31, -0.6],
    [33, -1.0],
    [35, -1.7],
    [38, -2.4],
    [41, -3.0],
    [45, -3.6],
  ],
  rebounding: CURVE_KEYFRAMES.rebounding,
};

export function progressionGrowthBaseDelta(family: GrowthFamily, age: number): number {
  return interpolateKeyframes(GROWTH_CURVE_KEYFRAMES[family], age);
}

/**
 * Skill-specific aging: athletic pop, lateral quickness and on-ball defense
 * go first; pull-up shooting and finishing through contact drop with them,
 * while catch-and-shoot touch, free throws, passing vision and positional IQ
 * hold up (or keep improving) much longer.
 */
export const PROGRESSION_RATING_DECLINE_FACTOR: Readonly<Record<ProgressionRatingKey, number>> = {
  speed: 1.25,
  acceleration: 1.3,
  lateralQuickness: 1.3,
  vertical: 1.25,
  strength: 0.65,
  drivingDunk: 1.25,
  contactFinishing: 1.15,
  drivingLayup: 1.0,
  postScoring: 0.8,
  insideScoring: 0.9,
  closeShot: 0.85,
  midrange: 0.75,
  pullUpThree: 1.1,
  catchAndShootThree: 0.65,
  cornerThree: 0.65,
  threePoint: 0.8,
  freeThrow: 0.6,
  ballHandling: 0.95,
  dribbleCreation: 1.05,
  ballSecurity: 0.75,
  passing: 0.55,
  passAccuracy: 0.55,
  courtVision: 0.5,
  offensiveIq: 0.45,
  shotSelection: 0.55,
  perimeterDefense: 0.95,
  onBallContainment: 1.05,
  screenNavigation: 0.95,
  perimeterContest: 1.0,
  steal: 0.95,
  onBallStripping: 1.0,
  passingLaneAnticipation: 0.9,
  defensiveIq: 0.45,
  helpDefense: 0.5,
  interiorDefense: 0.9,
  rimProtection: 1.05,
  postDefense: 0.95,
  block: 1.0,
  offensiveRebound: 0.9,
  defensiveRebound: 0.9,
  boxOut: 0.8,
};

/** Growth-side per-skill multiplier (young players still develop their whole game; IQ details come along slightly faster). */
export const PROGRESSION_RATING_GROWTH_FACTOR: Readonly<Record<ProgressionRatingKey, number>> = {
  insideScoring: 1,
  closeShot: 1,
  midrange: 1,
  threePoint: 1,
  freeThrow: 1,
  ballHandling: 1,
  passing: 1,
  offensiveIq: 1,
  offensiveRebound: 1,
  defensiveRebound: 1,
  perimeterDefense: 1,
  interiorDefense: 1,
  steal: 1,
  block: 1,
  defensiveIq: 1,
  speed: 1,
  strength: 1,
  vertical: 1,
  catchAndShootThree: 1,
  pullUpThree: 1,
  cornerThree: 1,
  shotSelection: 1,
  drivingLayup: 1,
  drivingDunk: 1,
  contactFinishing: 1,
  postScoring: 1,
  passAccuracy: 1,
  courtVision: 1,
  ballSecurity: 1,
  dribbleCreation: 1,
  onBallContainment: 1,
  screenNavigation: 1,
  perimeterContest: 1,
  postDefense: 1,
  rimProtection: 1,
  helpDefense: 1,
  onBallStripping: 1,
  passingLaneAnticipation: 1,
  boxOut: 1,
  lateralQuickness: 1,
  acceleration: 1,
};

export function growthFamilyScores(ratings: Readonly<Record<ProgressionRatingKey, number>>): Record<GrowthFamily, number> {
  const scoreOf = (family: GrowthFamily): number => {
    const keys = GROWTH_FAMILY_RATINGS[family];
    return keys.reduce((sum, key) => sum + ratings[key], 0) / keys.length;
  };
  return {
    athleticism: scoreOf('athleticism'),
    shooting: scoreOf('shooting'),
    playmaking: scoreOf('playmaking'),
    perimeterDefense: scoreOf('perimeterDefense'),
    rimProtection: scoreOf('rimProtection'),
    rebounding: scoreOf('rebounding'),
  };
}

/** Hard cap on positive movement for a single rating in one offseason. */
export const PROGRESSION_MAX_YEARLY_GAIN = 4;
/** Hard cap on negative movement for a single rating in one offseason. */
export const PROGRESSION_MAX_YEARLY_LOSS = 6;

/**
 * Per-skill soft cap: gains shrink as a rating approaches the ceiling
 * range, so an OVR-wide headroom multiplier stack (trajectory ×
 * temperament × headroom × minutes × pace) cannot drag one skill to an
 * absurd outlier (e.g., +23 speed to 97) while overall still has room.
 * Neutral at ≤82, ~0.35× at 95.
 */
export function progressionSoftCapFactor(rating: number): number {
  return Math.min(1, Math.max(0.15, 1 - Math.max(0, rating - 82) * 0.05));
}

export function skillFamilyScores(ratings: Readonly<Record<ProgressionRatingKey, number>>): ProgressionFamilyScores {
  const scoreOf = (family: ProgressionSkillFamily): number => {
    const keys = SKILL_FAMILY_RATINGS[family];
    const total = keys.reduce((sum, key) => sum + ratings[key], 0);
    return total / keys.length;
  };
  return {
    athleticism: scoreOf('athleticism'),
    shooting: scoreOf('shooting'),
    iq: scoreOf('iq'),
    defense: scoreOf('defense'),
    rebounding: scoreOf('rebounding'),
  };
}
