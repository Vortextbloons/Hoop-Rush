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

// Young curves (<=27) are sized so a played rookie closes most of his
// potential gap by his mid-20s; the post-28 decline segment is unchanged.
const CURVE_KEYFRAMES: Record<
  ProgressionSkillFamily,
  readonly (readonly [age: number, delta: number])[]
> = {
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
