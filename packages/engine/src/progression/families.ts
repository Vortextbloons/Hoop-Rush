import type {
  ProgressionFamilyScores,
  ProgressionRatingKey,
  ProgressionSkillFamily,
} from '@hoop-rush/data-contracts';
import { interpolateKeyframes } from './utils.ts';

export const SKILL_FAMILY_RATINGS = {
  athleticism: ['speed', 'vertical', 'strength'],
  shooting: ['insideScoring', 'closeShot', 'midrange', 'threePoint', 'freeThrow', 'ballHandling'],
  iq: ['offensiveIq', 'passing', 'defensiveIq'],
  defense: ['perimeterDefense', 'interiorDefense', 'steal', 'block'],
  rebounding: ['offensiveRebound', 'defensiveRebound'],
} as const satisfies Record<ProgressionSkillFamily, readonly ProgressionRatingKey[]>;

export const PROGRESSION_SKILL_FAMILIES = [
  'athleticism',
  'shooting',
  'iq',
  'defense',
  'rebounding',
] as const satisfies readonly ProgressionSkillFamily[];

const CURVE_KEYFRAMES: Record<
  ProgressionSkillFamily,
  readonly (readonly [age: number, delta: number])[]
> = {
  athleticism: [
    [16, 2.4],
    [19, 2.2],
    [21, 1.7],
    [23, 0.7],
    [24, 0.0],
    [25, -0.6],
    [27, -1.4],
    [29, -2.0],
    [31, -2.6],
    [33, -3.2],
    [35, -3.8],
    [38, -4.6],
    [41, -5.2],
    [45, -5.6],
  ],
  shooting: [
    [16, 1.4],
    [19, 1.4],
    [22, 1.25],
    [25, 0.85],
    [28, 0.45],
    [30, 0.2],
    [32, 0.0],
    [33, -0.1],
    [34, -0.25],
    [36, -0.6],
    [38, -1.0],
    [41, -1.6],
    [45, -2.2],
  ],
  iq: [
    [16, 2.0],
    [19, 1.8],
    [22, 1.4],
    [25, 1.0],
    [28, 0.65],
    [30, 0.45],
    [32, 0.25],
    [34, 0.05],
    [35, -0.1],
    [37, -0.3],
    [39, -0.6],
    [42, -1.0],
    [45, -1.4],
  ],
  defense: [
    [16, 1.2],
    [19, 1.2],
    [22, 1.0],
    [25, 0.6],
    [27, 0.2],
    [29, -0.2],
    [31, -0.6],
    [33, -1.0],
    [35, -1.5],
    [38, -2.1],
    [41, -2.6],
    [45, -3.0],
  ],
  rebounding: [
    [16, 1.4],
    [19, 1.2],
    [22, 1.0],
    [25, 0.5],
    [27, 0.1],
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

export function skillFamilyScores(
  ratings: Readonly<Record<ProgressionRatingKey, number>>,
): ProgressionFamilyScores {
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
