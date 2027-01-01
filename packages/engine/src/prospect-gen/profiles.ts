import {
  CORE_RATING_KEYS,
  PROGRESSION_TENDENCY_KEYS,
  REQUIRED_RATING_KEYS,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  summaryRatingsOfRatings,
  type BloodlineParent,
  type CoreRatingKey,
  type Position,
  type ProspectBloodline,
  type ProspectBloodlineRelation,
  type ProspectClassTheme,
  type ProspectHiddenArc,
  type ProspectOriginPath,
  type ProspectProfile,
  type ProspectRegion,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { archetypeLabelFor, defensiveRoleFor, offensiveRoleFor, shadesOfCompsFor } from '../draft-lab/scouting.ts';
import { createRng } from '../sim/rng.ts';
import {
  applyWeaknessesToCoreRatings,
  attributeCenterForOverall,
  calibrateRatingsToOverall,
  extendCoreRatings,
  ratingPositionGroupFor,
} from '../skill-splits.ts';
import {
  BLOODLINE_TRAITS,
  CLASS_THEME_DEFINITIONS,
  ORIGIN_PATH_DEFINITIONS,
  POSITIONS_ORDER,
  PRIMARY_SKILL_PHRASES,
  bloodlineTraitFor,
  chooseGreenFlag,
  chooseHiddenArc,
  chooseMotivation,
  chooseOriginDetail,
  chooseRedFlag,
  relationLabel,
  type RatingKey,
  type TendencyKey,
} from './backgrounds.ts';
import { generateProspectName, normalizeNameKey, regionNamePool } from './names.ts';
import { clamp, formatHeight, positionLabel, round2, seededRngSeed } from './util.ts';

export type ProspectCore = Omit<ProspectProfile, 'prospectId' | 'hypeTag' | 'nickname' | 'appearance'>;

export const POSITION_RATING_OFFSETS: Readonly<Record<Position, Readonly<Record<RatingKey, number>>>> = {
  PG: {
    insideScoring: -4,
    closeShot: -2,
    midrange: 3,
    threePoint: 6,
    freeThrow: 5,
    ballHandling: 8,
    passing: 8,
    offensiveIq: 5,
    offensiveRebound: -12,
    defensiveRebound: -8,
    perimeterDefense: 2,
    interiorDefense: -10,
    steal: 6,
    block: -10,
    defensiveIq: 3,
    speed: 9,
    strength: -8,
    vertical: -2,
  },
  SG: {
    insideScoring: -2,
    closeShot: 2,
    midrange: 5,
    threePoint: 7,
    freeThrow: 6,
    ballHandling: 7,
    passing: 2,
    offensiveIq: 4,
    offensiveRebound: -9,
    defensiveRebound: -5,
    perimeterDefense: 4,
    interiorDefense: -7,
    steal: 5,
    block: -6,
    defensiveIq: 2,
    speed: 7,
    strength: -3,
    vertical: 3,
  },
  SF: {
    insideScoring: 2,
    closeShot: 3,
    midrange: 3,
    threePoint: 4,
    freeThrow: 4,
    ballHandling: 2,
    passing: 1,
    offensiveIq: 2,
    offensiveRebound: -3,
    defensiveRebound: 0,
    perimeterDefense: 4,
    interiorDefense: 0,
    steal: 3,
    block: 0,
    defensiveIq: 2,
    speed: 4,
    strength: 1,
    vertical: 3,
  },
  PF: {
    insideScoring: 5,
    closeShot: 5,
    midrange: 1,
    threePoint: -2,
    freeThrow: 1,
    ballHandling: -4,
    passing: -2,
    offensiveIq: 0,
    offensiveRebound: 6,
    defensiveRebound: 6,
    perimeterDefense: -1,
    interiorDefense: 5,
    steal: -1,
    block: 5,
    defensiveIq: 1,
    speed: -3,
    strength: 7,
    vertical: 1,
  },
  C: {
    insideScoring: 7,
    closeShot: 7,
    midrange: -3,
    threePoint: -8,
    freeThrow: -2,
    ballHandling: -8,
    passing: -3,
    offensiveIq: 0,
    offensiveRebound: 9,
    defensiveRebound: 9,
    perimeterDefense: -5,
    interiorDefense: 9,
    steal: -4,
    block: 9,
    defensiveIq: 2,
    speed: -7,
    strength: 10,
    vertical: -1,
  },
};

export const POSITION_TENDENCY_BASE: Readonly<Record<Position, SimulationTendencies>> = {
  PG: {
    usageRate: 23,
    passRate: 36,
    shotRate: 18,
    driveRate: 25,
    postUpRate: 2,
    rimFrequency: 26,
    shortMidFrequency: 18,
    longMidFrequency: 14,
    cornerThreeFrequency: 8,
    aboveBreakThreeFrequency: 18,
    threePointRate: 26,
    freeThrowRate: 24,
    turnoverRate: 13,
    isolationRate: 9,
    pickAndRollBallHandlerRate: 38,
    pickAndRollRollManRate: 2,
    spotUpRate: 14,
    transitionRate: 20,
    cutRate: 7,
    foulRate: 1.6,
    stealAttemptRate: 10,
    blockAttemptRate: 4,
    crashOffensiveGlassRate: 5,
  },
  SG: {
    usageRate: 23,
    passRate: 20,
    shotRate: 24,
    driveRate: 20,
    postUpRate: 3,
    rimFrequency: 24,
    shortMidFrequency: 21,
    longMidFrequency: 17,
    cornerThreeFrequency: 13,
    aboveBreakThreeFrequency: 22,
    threePointRate: 34,
    freeThrowRate: 24,
    turnoverRate: 11,
    isolationRate: 14,
    pickAndRollBallHandlerRate: 22,
    pickAndRollRollManRate: 2,
    spotUpRate: 26,
    transitionRate: 18,
    cutRate: 9,
    foulRate: 1.8,
    stealAttemptRate: 10,
    blockAttemptRate: 5,
    crashOffensiveGlassRate: 8,
  },
  SF: {
    usageRate: 21,
    passRate: 19,
    shotRate: 22,
    driveRate: 17,
    postUpRate: 6,
    rimFrequency: 28,
    shortMidFrequency: 19,
    longMidFrequency: 14,
    cornerThreeFrequency: 12,
    aboveBreakThreeFrequency: 15,
    threePointRate: 26,
    freeThrowRate: 22,
    turnoverRate: 10,
    isolationRate: 11,
    pickAndRollBallHandlerRate: 14,
    pickAndRollRollManRate: 5,
    spotUpRate: 24,
    transitionRate: 18,
    cutRate: 13,
    foulRate: 2,
    stealAttemptRate: 10,
    blockAttemptRate: 8,
    crashOffensiveGlassRate: 12,
  },
  PF: {
    usageRate: 20,
    passRate: 15,
    shotRate: 21,
    driveRate: 12,
    postUpRate: 13,
    rimFrequency: 36,
    shortMidFrequency: 18,
    longMidFrequency: 10,
    cornerThreeFrequency: 10,
    aboveBreakThreeFrequency: 10,
    threePointRate: 16,
    freeThrowRate: 23,
    turnoverRate: 10,
    isolationRate: 10,
    pickAndRollBallHandlerRate: 6,
    pickAndRollRollManRate: 24,
    spotUpRate: 18,
    transitionRate: 14,
    cutRate: 16,
    foulRate: 2.4,
    stealAttemptRate: 8,
    blockAttemptRate: 12,
    crashOffensiveGlassRate: 21,
  },
  C: {
    usageRate: 19,
    passRate: 13,
    shotRate: 20,
    driveRate: 8,
    postUpRate: 18,
    rimFrequency: 44,
    shortMidFrequency: 16,
    longMidFrequency: 7,
    cornerThreeFrequency: 3,
    aboveBreakThreeFrequency: 5,
    threePointRate: 7,
    freeThrowRate: 24,
    turnoverRate: 11,
    isolationRate: 9,
    pickAndRollBallHandlerRate: 3,
    pickAndRollRollManRate: 28,
    spotUpRate: 8,
    transitionRate: 11,
    cutRate: 17,
    foulRate: 2.8,
    stealAttemptRate: 6,
    blockAttemptRate: 16,
    crashOffensiveGlassRate: 26,
  },
};

export interface EmphasisPackage {
  readonly id: string;
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly positionWeights: Readonly<Record<Position, number>>;
}

export const EMPHASIS_PACKAGES: readonly EmphasisPackage[] = [
  {
    id: 'shooting',
    ratingDelta: { threePoint: 7, midrange: 6, freeThrow: 5 },
    tendencyDelta: { threePointRate: 5, spotUpRate: 3, aboveBreakThreeFrequency: 3, cornerThreeFrequency: 2 },
    positionWeights: { PG: 18, SG: 18, SF: 16, PF: 10, C: 4 },
  },
  {
    id: 'stretch',
    ratingDelta: { threePoint: 7, midrange: 4, freeThrow: 4, strength: -2 },
    tendencyDelta: { threePointRate: 4, spotUpRate: 4, postUpRate: -2 },
    positionWeights: { PG: 4, SG: 8, SF: 12, PF: 18, C: 20 },
  },
  {
    id: 'creation',
    ratingDelta: { ballHandling: 7, passing: 6, offensiveIq: 5 },
    tendencyDelta: { usageRate: 3, passRate: 4, pickAndRollBallHandlerRate: 5, driveRate: 3, isolationRate: 2 },
    positionWeights: { PG: 14, SG: 14, SF: 8, PF: 3, C: 1 },
  },
  {
    id: 'playmaking',
    ratingDelta: { passing: 8, ballHandling: 5, offensiveIq: 4 },
    tendencyDelta: { passRate: 6, pickAndRollBallHandlerRate: 3, turnoverRate: -1 },
    positionWeights: { PG: 14, SG: 10, SF: 6, PF: 3, C: 2 },
  },
  {
    id: 'interior',
    ratingDelta: { insideScoring: 7, closeShot: 7, strength: 4 },
    tendencyDelta: { postUpRate: 4, rimFrequency: 4, freeThrowRate: 2 },
    positionWeights: { PG: 1, SG: 2, SF: 6, PF: 18, C: 22 },
  },
  {
    id: 'defense',
    ratingDelta: { perimeterDefense: 6, interiorDefense: 5, defensiveIq: 6, steal: 4, block: 3 },
    tendencyDelta: { stealAttemptRate: 4, blockAttemptRate: 3, foulRate: 0.3 },
    positionWeights: { PG: 16, SG: 14, SF: 16, PF: 14, C: 12 },
  },
  {
    id: 'rebounding',
    ratingDelta: { offensiveRebound: 7, defensiveRebound: 7, strength: 4 },
    tendencyDelta: { crashOffensiveGlassRate: 6 },
    positionWeights: { PG: 2, SG: 3, SF: 8, PF: 20, C: 24 },
  },
  {
    id: 'athleticism',
    ratingDelta: { speed: 7, vertical: 7, strength: 2 },
    tendencyDelta: { transitionRate: 5, driveRate: 4, cutRate: 2 },
    positionWeights: { PG: 18, SG: 18, SF: 16, PF: 10, C: 8 },
  },
];

const UNICORN_RATING_DELTA: Readonly<Partial<Record<RatingKey, number>>> = {
  threePoint: 7,
  midrange: 4,
  freeThrow: 5,
  ballHandling: 8,
  passing: 10,
  offensiveIq: 8,
  defensiveIq: 6,
  perimeterDefense: 4,
  interiorDefense: 4,
  block: 4,
  steal: 4,
};

const FORMER_GUARD_BIG_DELTA: Readonly<Partial<Record<RatingKey, number>>> = {
  ballHandling: 11,
  passing: 10,
  offensiveIq: 5,
  threePoint: 3,
  defensiveIq: 2,
};

const BODY_RANGES: Readonly<Record<Position, { readonly height: readonly [number, number] }>> = {
  PG: { height: [72, 77] },
  SG: { height: [74, 79] },
  SF: { height: [77, 82] },
  PF: { height: [79, 84] },
  C: { height: [81, 88] },
};

export const WEIGHT_FACTORS: Readonly<Record<Position, number>> = { PG: 2.35, SG: 2.45, SF: 2.6, PF: 2.8, C: 3.0 };

export const ADJACENT_POSITIONS: Readonly<Record<Position, readonly Position[]>> = {
  PG: ['SG'],
  SG: ['PG', 'SF'],
  SF: ['SG', 'PF'],
  PF: ['SF', 'C'],
  C: ['PF'],
};

export function pickEmphasis(rng: ReturnType<typeof createRng>, position: Position): EmphasisPackage {
  const weights = EMPHASIS_PACKAGES.map((entry) => entry.positionWeights[position]);
  return rng.weightedPick(EMPHASIS_PACKAGES, weights);
}

/**
 * PG mold tendency shifts by emphasis package: score-first downhill guards
 * (creation), pure table-setters (playmaking), pull-up shooters (shooting),
 * and 3-and-D point-of-attack guards (defense) should actually play
 * differently, not just label differently.
 */
export const PG_MOLD_TENDENCY_DELTA: Readonly<Record<string, Readonly<Partial<Record<TendencyKey, number>>>>> = {
  creation: { usageRate: 7, driveRate: 6, isolationRate: 4, passRate: 2 },
  playmaking: { passRate: 10, usageRate: -4, turnoverRate: -2 },
  shooting: { threePointRate: 9, usageRate: 3, spotUpRate: 4 },
  defense: { usageRate: -5, threePointRate: 4, stealAttemptRate: 5 },
  athleticism: { transitionRate: 6, driveRate: 5, usageRate: 2 },
};

interface BodyResult {
  readonly heightInches: number;
  readonly weightLbs: number;
  readonly playablePositions: Position[];
  readonly formerGuardBig: boolean;
  readonly weirdBuildLabel: string | null;
}

function buildBody(input: {
  readonly rng: ReturnType<typeof createRng>;
  readonly primaryPosition: Position;
  readonly originPath: ProspectOriginPath;
  readonly theme: ProspectClassTheme;
  readonly isUnicorn: boolean;
}): BodyResult {
  const range = BODY_RANGES[input.primaryPosition];
  let height = input.rng.nextInt(range.height[0], range.height[1]);
  const theme = CLASS_THEME_DEFINITIONS[input.theme];
  if (input.primaryPosition === 'C' || input.primaryPosition === 'PF') {
    height += theme.heightBumpInches;
  } else if (input.primaryPosition === 'SF') {
    height += Math.floor(theme.heightBumpInches / 2);
  }
  let formerGuardBig = false;
  let weirdBuildLabel: string | null = null;
  if (input.isUnicorn) {
    if (input.primaryPosition === 'C') {
      height = 86 + input.rng.nextInt(0, 2);
    } else if (input.primaryPosition === 'PF' || input.primaryPosition === 'SF') {
      height = 81 + input.rng.nextInt(0, 2);
    } else {
      height = 78 + input.rng.nextInt(0, 2);
    }
  } else if (input.originPath === 'late-bloomer') {
    if ((input.primaryPosition === 'PF' || input.primaryPosition === 'C') && input.rng.chance(0.55)) {
      height = clamp(81 + input.rng.nextInt(0, 2), 81, 84);
      formerGuardBig = true;
      weirdBuildLabel = `former point guard (${formatHeight(height)})`;
    } else if (input.rng.chance(0.55)) {
      const growth = input.rng.nextInt(2, 4);
      height = clamp(height + growth, 72, 82);
      weirdBuildLabel = `growth spurt (+${String(growth)}")`;
    }
  }
  height = clamp(height, 66, 90);
  let weight = Math.round(
    height * WEIGHT_FACTORS[input.primaryPosition] +
      input.rng.nextInt(-8, 8) +
      (input.theme === 'land-of-the-giants' ? 6 : 0) +
      (input.isUnicorn && input.primaryPosition === 'C' ? 10 : 0) -
      (formerGuardBig ? 4 : 0),
  );
  weight = clamp(weight, 150, 320);

  const playable = new Set<Position>([input.primaryPosition]);
  const adjacent = ADJACENT_POSITIONS[input.primaryPosition];
  if (adjacent[0] !== undefined && input.rng.chance(0.62)) playable.add(adjacent[0]);
  if (adjacent[1] !== undefined && input.rng.chance(0.22)) playable.add(adjacent[1]);
  if (formerGuardBig) playable.add('SF');
  if (input.isUnicorn && (input.primaryPosition === 'PG' || input.primaryPosition === 'SG')) {
    playable.add('SF');
  }
  if (input.isUnicorn && input.primaryPosition === 'C') playable.add('PF');
  return { heightInches: height, weightLbs: weight, playablePositions: [...playable].sort(), formerGuardBig, weirdBuildLabel };
}

function buildRatings(input: {
  readonly rng: ReturnType<typeof createRng>;
  readonly seed: string;
  readonly primaryPosition: Position;
  readonly playablePositions: readonly Position[];
  readonly originPath: ProspectOriginPath;
  readonly theme: ProspectClassTheme;
  readonly isUnicorn: boolean;
  readonly emphasis: EmphasisPackage;
  readonly bloodlineRatingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly formerGuardBig: boolean;
  readonly targetOverall: number;
}): { ratings: SimulationRatings; tendencies: SimulationTendencies } {
  const baseOffsets = POSITION_RATING_OFFSETS[input.primaryPosition];
  const pathDef = ORIGIN_PATH_DEFINITIONS[input.originPath];
  const themeDef = CLASS_THEME_DEFINITIONS[input.theme];
  const rawCenter = attributeCenterForOverall(input.targetOverall, input.playablePositions);
  const spread = 0.72 + 0.65 * clamp((input.targetOverall - 55) / 40, 0, 1);
  const raw = {} as Record<CoreRatingKey, number>;
  for (const key of CORE_RATING_KEYS) {
    const rawValue =
      rawCenter +
      (baseOffsets[key] +
        (pathDef.ratingDelta[key] ?? 0) +
        (themeDef.ratingDelta[key] ?? 0) +
        (input.emphasis.ratingDelta[key] ?? 0) +
        (input.bloodlineRatingDelta[key] ?? 0) +
        (input.isUnicorn ? (UNICORN_RATING_DELTA[key] ?? 0) : 0) +
        (input.formerGuardBig ? (FORMER_GUARD_BIG_DELTA[key] ?? 0) : 0) +
        input.rng.nextInt(-4, 4)) *
        spread;
    raw[key] = clamp(rawValue, 20, 99);
  }
  const weakCore = applyWeaknessesToCoreRatings({
    ratings: raw,
    position: input.primaryPosition,
    emphasisId: input.emphasis.id,
    seed: `${input.seed}:${input.primaryPosition}:${input.targetOverall}`,
  });
  const ratings = extendCoreRatings({
    coreRatings: weakCore,
    context: {
      position: input.primaryPosition,
      emphasis: input.emphasis,
      originPath: input.originPath,
      isUnicorn: input.isUnicorn,
      seed: `${input.seed}:${input.primaryPosition}`,
    },
  });

  const baseTendencies = POSITION_TENDENCY_BASE[input.primaryPosition];
  const rawTendencies: Record<TendencyKey, number> = {} as Record<TendencyKey, number>;
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    // Widened PG usage/3PT variance (mirrors the franchise factory) so
    // point guards split into distinct molds instead of one template.
    const jitterScale =
      input.primaryPosition === 'PG' ? (key === 'usageRate' || key === 'threePointRate' ? 2.2 : key === 'passRate' ? 1.5 : 1) : 1;
    let value =
      baseTendencies[key] +
      (pathDef.tendencyDelta[key] ?? 0) +
      (themeDef.tendencyDelta[key] ?? 0) +
      (input.emphasis.tendencyDelta[key] ?? 0) +
      (input.rng.next() * 6 - 3) * jitterScale;
    if (input.primaryPosition === 'PG') value += PG_MOLD_TENDENCY_DELTA[input.emphasis.id]?.[key] ?? 0;
    if (input.isUnicorn) {
      if (key === 'usageRate') value += 3;
      if (key === 'passRate') value += 3;
      if (key === 'transitionRate') value += 2;
      if (key === 'spotUpRate') value += 2;
      if (key === 'threePointRate') value += 2;
    }
    if (input.formerGuardBig) {
      if (key === 'pickAndRollBallHandlerRate') value += 5;
      if (key === 'passRate') value += 3;
      if (key === 'driveRate') value += 3;
    }
    if (key === 'passRate') value += (ratings.passing - 62) * 0.2;
    if (key === 'threePointRate') value += (ratings.threePoint - 62) * 0.3;
    if (key === 'driveRate') value += (ratings.speed + ratings.ballHandling - 124) * 0.1;
    if (key === 'usageRate') value += (input.targetOverall - 70) * 0.22;
    if (key === 'stealAttemptRate') value += (ratings.steal - 60) * 0.12;
    if (key === 'blockAttemptRate') value += (ratings.block - 60) * 0.12;
    if (key === 'crashOffensiveGlassRate') value += (ratings.offensiveRebound - 60) * 0.14;
    if (key === 'turnoverRate') value += (60 - ratings.ballHandling) * 0.1;
    rawTendencies[key] = round2(clamp(value, 0, 100));
  }
  const tendencies = simulationTendenciesSchema.parse(rawTendencies);
  const calibrated = calibrateRatingsToOverall({
    ratings,
    tendencies,
    positions: input.playablePositions,
    targetOverall: input.targetOverall,
  });
  return { ratings: simulationRatingsSchema.parse(roundRatings(calibrated)), tendencies };
}

function roundRatings(ratings: SimulationRatings): Record<string, number> {
  const rounded: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) {
    rounded[key] = Math.round(ratings[key]);
  }
  return rounded as unknown as SimulationRatings;
}

export function draftSkillsOf(ratings: SimulationRatings) {
  const clampSkill = (value: number): number => Math.round(clamp(value, 0, 100));
  return {
    shooting: clampSkill(ratings.threePoint * 0.45 + ratings.midrange * 0.3 + ratings.freeThrow * 0.25),
    creation: clampSkill(ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25),
    defense: clampSkill((ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3),
    rebounding: clampSkill((ratings.offensiveRebound + ratings.defensiveRebound) / 2),
    athleticism: clampSkill((ratings.speed + ratings.strength + ratings.vertical) / 3),
  };
}

const RETIRE_AGE_BY_ARC: Readonly<Record<ProspectHiddenArc, number>> = {
  Prodigy: 36,
  Steady: 35,
  'Late Bloomer': 36,
  'Boom-or-Bust': 33,
  'Flash in the Pan': 30,
  'Ageless Ironman': 40,
};

export function retireAgeForArc(arc: ProspectHiddenArc, rng: ReturnType<typeof createRng>): number {
  return clamp(RETIRE_AGE_BY_ARC[arc] + rng.nextInt(-2, 2), 29, 44);
}

export interface GenerateProspectCoreInput {
  readonly seed: string;
  readonly classYear: number;
  readonly index: number;
  readonly theme: ProspectClassTheme;
  readonly region: ProspectRegion;
  readonly primaryPosition: Position;
  readonly originPath: ProspectOriginPath;
  readonly age: number;
  readonly targetOverall: number;
  readonly isUnicorn: boolean;
  readonly usedNameKeys: Set<string>;
  readonly classSurnames: Map<string, number>;
  readonly bloodline?: { readonly parent: BloodlineParent; readonly relation: ProspectBloodlineRelation };
}

export function generateProspectCore(input: GenerateProspectCoreInput): ProspectCore {
  const nameRng = createRng(seededRngSeed(input.seed, 'name', input.classYear, input.index));
  const bodyRng = createRng(seededRngSeed(input.seed, 'body', input.classYear, input.index));
  const ratingRng = createRng(seededRngSeed(input.seed, 'ratings', input.classYear, input.index));
  const storyRng = createRng(seededRngSeed(input.seed, 'story', input.classYear, input.index));

  const name = generateProspectName({
    rng: nameRng,
    region: input.region,
    usedNameKeys: input.usedNameKeys,
    classSurnames: input.classSurnames,
    ...(input.bloodline === undefined ? {} : { bloodline: input.bloodline }),
  });
  input.usedNameKeys.add(normalizeNameKey(name.displayName));
  const surnameKey = normalizeNameKey(name.lastName);
  input.classSurnames.set(surnameKey, (input.classSurnames.get(surnameKey) ?? 0) + 1);

  const body = buildBody({
    rng: bodyRng,
    primaryPosition: input.primaryPosition,
    originPath: input.originPath,
    theme: input.theme,
    isUnicorn: input.isUnicorn,
  });
  const emphasis = pickEmphasis(ratingRng, input.primaryPosition);
  const trait =
    input.originPath === 'bloodline' && input.bloodline !== undefined ? bloodlineTraitFor(input.bloodline.parent.signatureTrait) : null;
  const { ratings, tendencies } = buildRatings({
    rng: ratingRng,
    seed: `${input.seed}:${input.classYear}:${input.index}`,
    primaryPosition: input.primaryPosition,
    playablePositions: body.playablePositions,
    originPath: input.originPath,
    theme: input.theme,
    isUnicorn: input.isUnicorn,
    emphasis,
    bloodlineRatingDelta: trait?.ratingDelta ?? {},
    formerGuardBig: body.formerGuardBig,
    targetOverall: input.targetOverall,
  });
  const group = ratingPositionGroupFor(body.playablePositions);
  const summary = summaryRatingsOfRatings(ratings, tendencies, undefined, group);
  const draftSkills = draftSkillsOf(ratings);
  const compArchetype = archetypeLabelFor(input.primaryPosition, draftSkills);
  const shadesOf = shadesOfCompsFor(input.primaryPosition, compArchetype, storyRng);
  const arcRng = createRng(seededRngSeed(input.seed, 'arc', input.classYear, input.index));
  const hiddenArc = chooseHiddenArc(arcRng, input.originPath, input.isUnicorn, input.index < 5);
  const pathDef = ORIGIN_PATH_DEFINITIONS[input.originPath];
  const baseFloorSpread = input.isUnicorn ? storyRng.nextInt(12, 20) : storyRng.nextInt(pathDef.floorSpread[0], pathDef.floorSpread[1]);
  const topPickFloorBump = input.index < 3 ? 4 : input.index < 5 ? 3 : input.index < 14 ? 2 : 0;
  const floorSpread = clamp(baseFloorSpread + topPickFloorBump, 3, 30);
  const ceilingSpread = input.isUnicorn ? 3 + storyRng.nextInt(0, 4) : storyRng.nextInt(pathDef.ceilingSpread[0], pathDef.ceilingSpread[1]);
  const trueOverall = clamp(summary.overallRating, 40, 99);
  const trueFloorOverall = clamp(trueOverall - floorSpread, 40, trueOverall);
  const trueCeilingOverall = clamp(trueOverall + ceilingSpread, trueOverall, 99);

  const parent = input.bloodline?.parent;
  const relation = input.bloodline?.relation;
  const parentName = parent?.displayName ?? 'Retired Star';
  const relationText = relation === undefined ? 'legacy' : relationLabel(relation);
  const originDetail = chooseOriginDetail({
    rng: storyRng,
    path: input.originPath,
    region: input.region,
    city: name.hometown.split(',')[0] ?? name.hometown,
    ...(parent === undefined ? {} : { parentName: parent.displayName }),
    ...(relation === undefined ? {} : { relationLabel: relationText }),
  }).slice(0, 96);

  let bloodline: ProspectBloodline | null = null;
  if (parent !== undefined && relation !== undefined && trait !== null) {
    bloodline = {
      parentPlayerId: parent.parentId,
      parentName: parent.displayName,
      relation,
      inheritedTrait: trait.label,
      lookalikePoolTag: parent.familyPoolTag ?? `region:${parent.regionBucket}`,
      eraLabel: parent.eraLabel,
    };
  }

  const topRatingKey = [...CORE_RATING_KEYS].sort((left, right) => ratings[right] - ratings[left])[0] as RatingKey;
  const skillPhrase = trait?.bioSkillPhrase ?? PRIMARY_SKILL_PHRASES[topRatingKey];
  const originShort = input.originPath === 'bloodline' ? parentName : (originDetail.split('·')[1]?.trim() ?? originDetail);
  const regionLabel = regionNamePool(input.region).label;
  const bioTemplate = storyRng.pick(pathDef.bioTemplates);
  const rawBio = bioTemplate
    .replaceAll('{height}', formatHeight(body.heightInches))
    .replaceAll('{position}', positionLabel(input.primaryPosition))
    .replaceAll('{city}', name.hometown.split(',')[0] ?? name.hometown)
    .replaceAll('{country}', name.country)
    .replaceAll('{region}', regionLabel)
    .replaceAll('{origin}', originShort)
    .replaceAll('{skill}', skillPhrase)
    .replaceAll('{parent}', parentName)
    .replaceAll('{relation}', relationText);
  const scoutingBio = rawBio.length > 180 ? `${rawBio.slice(0, 179)}…` : rawBio;

  const greenFlag = chooseGreenFlag(storyRng, input.originPath);
  let redFlag = chooseRedFlag(storyRng, input.originPath);
  for (let guard = 0; guard < 4 && greenFlag === redFlag; guard += 1) {
    redFlag = chooseRedFlag(storyRng, input.originPath);
  }

  return {
    classYear: input.classYear,
    displayName: name.displayName,
    firstName: name.firstName,
    lastName: name.lastName,
    suffix: name.suffix,
    hometown: name.hometown,
    country: name.country,
    region: input.region,
    heritageBucket: name.heritageBucket,
    age: input.age,
    primaryPosition: input.primaryPosition,
    playablePositions: body.playablePositions,
    heightInches: body.heightInches,
    weightLbs: body.weightLbs,
    originPath: input.originPath,
    originDetail,
    scoutingBio,
    motivation: chooseMotivation(storyRng, input.originPath),
    greenFlag,
    redFlag,
    bloodline,
    hiddenArc,
    isGenerationalUnicorn: input.isUnicorn,
    ratings,
    tendencies,
    summaryRatings: { overallRating: summary.overallRating, offenseRating: summary.offenseRating, defenseRating: summary.defenseRating },
    trueOverall,
    trueFloorOverall,
    trueCeilingOverall,
    draftSkills,
    compArchetype,
    offensiveRole: offensiveRoleFor(input.primaryPosition, draftSkills, tendencies),
    defensiveRole: defensiveRoleFor(input.primaryPosition, draftSkills),
    shadesOf,
  };
}

export const POSITION_ORDER = POSITIONS_ORDER;
export const BLOODLINE_TRAIT_COUNT = BLOODLINE_TRAITS.length;
