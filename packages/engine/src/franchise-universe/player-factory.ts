import { skillsOf } from './systems/util.ts';
import {
  CORE_RATING_KEYS,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  PROGRESSION_TENDENCY_KEYS,
  expandSimulationRatings,
  spacingWeightForEra,
  PROSPECT_REGIONS,
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  type BloodlineParent,
  type CoreRatingKey,
  type UniverseContract,
  type UniversePlayer,
  type UniverseProspect,
  type PlayerId,
  type PlayerVersionId,
  type Position,
  type ProspectBloodline,
  type ProspectBloodlineRelation,
  type ProspectClassTheme,
  type ProspectHiddenArc,
  type ProspectHypeTag,
  type ProspectOriginPath,
  type ProspectRegion,
  type Seed,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { assignProgressionTrajectory } from '../progression/index.ts';
import {
  applyWeaknessesToCoreRatings,
  attributeCenterForOverall,
  calibrateRatingsToOverall,
  extendCoreRatings,
  ratingPositionGroupFor,
} from '../skill-splits.ts';
import { abilitySummaryFor } from './overall.ts';
import { archetypeLabelFor, defensiveRoleFor, offensiveRoleFor, shadesOfCompsFor } from '../draft-lab/scouting.ts';
import { clamp, round1, round2 } from '../domain/math.ts';
import { createRng } from '../sim/rng.ts';
import { progressionTrajectoryForArc } from '../prospect-gen/adapters.ts';
import { generatePlayerAppearance } from '../prospect-gen/appearance.ts';
import {
  BASE_REGION_WEIGHTS,
  CLASS_THEME_DEFINITIONS,
  HIDDEN_ARCS,
  MOCK_BLOODLINE_ARCHIVE,
  ORIGIN_PATH_DEFINITIONS,
  PRIMARY_SKILL_PHRASES,
  bloodlineTraitFor,
  chooseClassTheme,
  chooseGreenFlag,
  chooseHiddenArc,
  chooseMotivation,
  chooseOriginDetail,
  chooseOriginPath,
  choosePosition,
  chooseRedFlag,
  chooseRegion,
  relationLabel,
  type RatingKey,
  type TendencyKey,
} from '../prospect-gen/backgrounds.ts';
import {
  ADJACENT_POSITIONS,
  PG_MOLD_TENDENCY_DELTA,
  POSITION_RATING_OFFSETS,
  POSITION_TENDENCY_BASE,
  WEIGHT_FACTORS,
  pickEmphasis,
  type EmphasisPackage,
} from '../prospect-gen/profiles.ts';
import { generateHypeNickname, generateProspectName, normalizeNameKey, regionNamePool } from '../prospect-gen/names.ts';
import { formatHeight, positionLabel, seededRngSeed } from '../prospect-gen/util.ts';
import { buildProspectIdentity } from './prospect-identity.ts';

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

/**
 * Synthetic names come from the rich region pools (prospect-gen): a region
 * is weighted-picked first, then first/last/city are drawn coherently from
 * that region's pool, with real-legend names blocked.
 */

/**
 * Deterministic varied name from the rich region name pools, on its own
 * seed stream. When takenNames is supplied it is normalized to name keys
 * and handed to the name engine's probing, so the returned name differs
 * from every taken name. If the region pool is somehow exhausted, a
 * deterministic numeric suffix guarantees the fallback still differs.
 */
export function syntheticNameForSeed(input: { readonly seed: Seed; readonly takenNames?: ReadonlySet<string> }): string {
  const rng = createRng(`${input.seed}:names`);
  const takenKeys = new Set([...(input.takenNames ?? [])].map((name) => normalizeNameKey(name)));
  const regionWeights = PROSPECT_REGIONS.map((region) => BASE_REGION_WEIGHTS[region]);
  const region = rng.weightedPick(PROSPECT_REGIONS, regionWeights);
  try {
    return generateProspectName({ rng, region, usedNameKeys: takenKeys, classSurnames: new Map() }).displayName;
  } catch {
    const pool = regionNamePool(region);
    const first = rng.pick(pool.firstNames);
    const last = rng.pick(pool.lastNames);
    let suffix = 2;
    let candidate = `${first} ${last} ${String(suffix)}`;
    while (takenKeys.has(normalizeNameKey(candidate))) {
      suffix += 1;
      candidate = `${first} ${last} ${String(suffix)}`;
    }
    return candidate;
  }
}

const POSITION_BODY_RANGES: Readonly<
  Record<Position, { readonly height: readonly [number, number]; readonly weight: readonly [number, number] }>
> = {
  PG: { height: [71, 76], weight: [165, 205] },
  SG: { height: [73, 79], weight: [175, 220] },
  SF: { height: [76, 82], weight: [190, 235] },
  PF: { height: [78, 84], weight: [205, 255] },
  C: { height: [80, 88], weight: [220, 285] },
};

function bodyForPosition(primary: Position, rng: ReturnType<typeof createRng>): { heightInches: number; weightLbs: number } {
  const range = POSITION_BODY_RANGES[primary];
  const heightInches = range.height[0] + rng.nextInt(0, range.height[1] - range.height[0]);
  // Weight follows height (BMI-coherent) instead of an independent uniform
  // roll, clamped back into the position's established weight band.
  const formulaWeight = Math.round(heightInches * WEIGHT_FACTORS[primary] + rng.nextInt(-8, 8));
  const weightLbs = clamp(formulaWeight, range.weight[0], range.weight[1]);
  return { heightInches, weightLbs };
}

function buildProspectBody(input: {
  readonly rng: ReturnType<typeof createRng>;
  readonly primaryPosition: Position;
  readonly originPath: ProspectOriginPath;
  readonly theme: ProspectClassTheme;
  readonly isUnicorn: boolean;
}): { heightInches: number; weightLbs: number; playablePositions: Position[] } {
  const range = POSITION_BODY_RANGES[input.primaryPosition];
  const themeDef = CLASS_THEME_DEFINITIONS[input.theme];
  let height = input.rng.nextInt(range.height[0], range.height[1]);
  if (input.primaryPosition === 'C' || input.primaryPosition === 'PF') {
    height += themeDef.heightBumpInches;
  } else if (input.primaryPosition === 'SF') {
    height += Math.floor(themeDef.heightBumpInches / 2);
  }
  if (input.isUnicorn) {
    if (input.primaryPosition === 'C') height = 86 + input.rng.nextInt(0, 2);
    else if (input.primaryPosition === 'PF' || input.primaryPosition === 'SF') height = 81 + input.rng.nextInt(0, 2);
    else height = 78 + input.rng.nextInt(0, 2);
  } else if (input.originPath === 'late-bloomer' && input.primaryPosition === 'PF') {
    // Growth-spurt bigs: grew into the frontcourt late.
    if (input.rng.chance(0.55)) height = clamp(80 + input.rng.nextInt(0, 3), 80, 84);
  }
  height = clamp(height, 66, 88);
  const formulaWeight =
    Math.round(height * WEIGHT_FACTORS[input.primaryPosition] + input.rng.nextInt(-8, 8)) +
    (input.theme === 'land-of-the-giants' ? 6 : 0) +
    (input.isUnicorn && input.primaryPosition === 'C' ? 10 : 0);
  const weightLbs = clamp(formulaWeight, Math.min(range.weight[0], 150), Math.max(range.weight[1], 320));
  const playable = new Set<Position>([input.primaryPosition]);
  const adjacent = ADJACENT_POSITIONS[input.primaryPosition];
  if (adjacent[0] !== undefined && input.rng.chance(0.62)) playable.add(adjacent[0]);
  if (adjacent[1] !== undefined && input.rng.chance(0.22)) playable.add(adjacent[1]);
  if (input.isUnicorn && (input.primaryPosition === 'PG' || input.primaryPosition === 'SG')) {
    playable.add('SF');
  }
  if (input.isUnicorn && input.primaryPosition === 'C') playable.add('PF');
  return { heightInches: height, weightLbs, playablePositions: [...playable].sort() };
}

function clampRating(value: number): number {
  return Math.round(clamp(value, 20, 99));
}

/** Rare generation variants that break positional templates (~6% of a class). */
export const RULE_BREAKER_VARIANTS = ['hub-big', 'jumbo-creator', 'switch-five', 'microwave', 'connector'] as const;
export type RuleBreakerVariant = (typeof RULE_BREAKER_VARIANTS)[number];

/** Memorable generation flaws (~10% of prospects): real weaknesses to build around. */
export const PROSPECT_FLAWS = ['hack-a-shaq', 'non-shooter', 'foul-magnet', 'ball-stopper'] as const;
export type ProspectFlaw = (typeof PROSPECT_FLAWS)[number];

const RULE_BREAKER_RATING_DELTA: Readonly<Record<RuleBreakerVariant, Readonly<Partial<Record<CoreRatingKey, number>>>>> = {
  'hub-big': { passing: 12, ballHandling: 7, offensiveIq: 6, threePoint: -3 },
  'jumbo-creator': { passing: 10, ballHandling: 9, offensiveIq: 6, speed: 3 },
  'switch-five': { perimeterDefense: 9, defensiveIq: 7, speed: 6, passing: 4 },
  microwave: { threePoint: 8, midrange: 9, ballHandling: 4, perimeterDefense: -6, defensiveIq: -4 },
  connector: { perimeterDefense: 7, defensiveIq: 6, passing: 6, offensiveIq: 5 },
};

const RULE_BREAKER_TENDENCY_DELTA: Readonly<Record<RuleBreakerVariant, Readonly<Partial<Record<TendencyKey, number>>>>> = {
  'hub-big': { passRate: 8, usageRate: 3, postUpRate: 3 },
  'jumbo-creator': { passRate: 7, usageRate: 4, isolationRate: 3 },
  'switch-five': { stealAttemptRate: 4, transitionRate: 3 },
  microwave: { usageRate: 8, isolationRate: 5, threePointRate: 6 },
  connector: { usageRate: -6, passRate: 4, turnoverRate: -3, spotUpRate: 3 },
};

const FLAW_RATING_DELTA: Readonly<Record<ProspectFlaw, Readonly<Partial<Record<CoreRatingKey, number>>>>> = {
  'hack-a-shaq': { freeThrow: -18 },
  'non-shooter': { threePoint: -14 },
  'foul-magnet': { defensiveIq: -4 },
  'ball-stopper': { passing: -5, offensiveIq: -4 },
};

const FLAW_TENDENCY_DELTA: Readonly<Record<ProspectFlaw, Readonly<Partial<Record<TendencyKey, number>>>>> = {
  'hack-a-shaq': { freeThrowRate: 6 },
  'non-shooter': { threePointRate: -10 },
  'foul-magnet': { foulRate: 9, blockAttemptRate: 5 },
  'ball-stopper': { isolationRate: 10, passRate: -10, usageRate: 4 },
};

interface RatingBuildExtras {
  readonly emphasis?: EmphasisPackage;
  readonly originPath?: ProspectOriginPath;
  readonly theme?: ProspectClassTheme;
  readonly bloodlineRatingDelta?: Readonly<Partial<Record<RatingKey, number>>>;
  readonly bloodlineTendencyDelta?: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly isUnicorn?: boolean;
  /** Modern-era stretch center: bypass the paint-big 3PT penalty (drafts 2013+). */
  readonly modernStretchBig?: boolean;
  readonly ruleBreaker?: RuleBreakerVariant;
  readonly flaw?: ProspectFlaw;
}

function buildCoreRatings(input: {
  overall: number;
  positions: readonly Position[];
  primary: Position;
  seed: Seed;
  extras?: RatingBuildExtras;
}): Record<CoreRatingKey, number> {
  const rng = createRng(`${input.seed}:ratings:${input.primary}`);
  const offsets = POSITION_RATING_OFFSETS[input.primary];
  const extras = input.extras ?? {};
  const pathDef = extras.originPath ? ORIGIN_PATH_DEFINITIONS[extras.originPath] : undefined;
  const themeDef = extras.theme ? CLASS_THEME_DEFINITIONS[extras.theme] : undefined;
  // Generated players live on the same attribute scale as the catalog:
  // 75 OVR centers around ~60-attribute role-player skills, while stars carry
  // wider skill spreads (high strengths, real weaknesses). The skill spread
  // widens with tier instead of every player being uniformly good at everything.
  const rawCenter = attributeCenterForOverall(input.overall, input.positions);
  const spread = 0.72 + 0.65 * clamp((input.overall - 55) / 40, 0, 1);
  const raw = {} as Record<CoreRatingKey, number>;
  for (const key of CORE_RATING_KEYS) {
    let offset = offsets[key] ?? 0;
    // Modern stretch five: the traditional paint-center 3PT penalty is
    // bypassed (emphasis delta still applies on top of the floored offset).
    if (extras.modernStretchBig === true && key === 'threePoint') offset = Math.max(offset, -2);
    const jitter = (rng.next() * 2 - 1) * 5;
    let emphasized =
      (extras.emphasis?.ratingDelta[key] ?? 0) +
      (pathDef?.ratingDelta[key] ?? 0) +
      (themeDef?.ratingDelta[key] ?? 0) +
      (extras.bloodlineRatingDelta?.[key] ?? 0) +
      (extras.isUnicorn === true ? (UNICORN_RATING_DELTA[key] ?? 0) : 0) +
      (extras.ruleBreaker === undefined ? 0 : (RULE_BREAKER_RATING_DELTA[extras.ruleBreaker][key] ?? 0)) +
      (extras.flaw === undefined ? 0 : (FLAW_RATING_DELTA[extras.flaw][key] ?? 0));
    // SF spikes amplify: wings separate into real identities instead of
    // averaging into generic hybrids (secondary weaknesses already come
    // from applyWeaknessesToCoreRatings).
    if (input.primary === 'SF' && emphasized > 0) emphasized += Math.min(4, emphasized * 0.4);
    raw[key] = clamp(20, 99, Math.round(rawCenter + (offset + emphasized + jitter) * spread));
  }
  return raw;
}

function buildRatings(input: {
  overall: number;
  positions: readonly Position[];
  primary: Position;
  seed: Seed;
  extras?: RatingBuildExtras;
  applyWeaknesses?: boolean;
}): SimulationRatings {
  let core = buildCoreRatings(input);
  if (input.applyWeaknesses !== false) {
    core = applyWeaknessesToCoreRatings({
      ratings: core,
      position: input.primary,
      emphasisId: input.extras?.emphasis?.id,
      seed: `${input.seed}:${input.primary}`,
    });
  }
  return extendCoreRatings({
    coreRatings: core,
    context: {
      position: input.primary,
      emphasis: input.extras?.emphasis,
      originPath: input.extras?.originPath,
      isUnicorn: input.extras?.isUnicorn,
      seed: `${input.seed}:${input.primary}`,
    },
  });
}

function buildTendencies(input: {
  overall: number;
  primary: Position;
  ratings: SimulationRatings;
  seed: Seed;
  extras?: RatingBuildExtras;
}): SimulationTendencies {
  const rng = createRng(`${input.seed}:tendencies:${input.primary}`);
  const extras = input.extras ?? {};
  const pathDef = extras.originPath ? ORIGIN_PATH_DEFINITIONS[extras.originPath] : undefined;
  const themeDef = extras.theme ? CLASS_THEME_DEFINITIONS[extras.theme] : undefined;
  const base = POSITION_TENDENCY_BASE[input.primary];
  const ratings = input.ratings;
  const next: Record<string, number> = {};
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    // Widen PG tendency variance so point guards split into distinct
    // molds (score-first, floor general, pull-up shooter) instead of
    // clustering on one usage/3PT template.
    const jitterScale = input.primary === 'PG' ? (key === 'usageRate' || key === 'threePointRate' ? 2.2 : key === 'passRate' ? 1.5 : 1) : 1;
    let adjusted =
      base[key] +
      (pathDef?.tendencyDelta[key] ?? 0) +
      (themeDef?.tendencyDelta[key] ?? 0) +
      (extras.emphasis?.tendencyDelta[key] ?? 0) +
      (extras.bloodlineTendencyDelta?.[key] ?? 0) +
      (rng.next() * 2 - 1) * 3 * jitterScale;
    if (extras.isUnicorn === true) {
      if (key === 'usageRate') adjusted += 3;
      if (key === 'passRate') adjusted += 3;
      if (key === 'transitionRate') adjusted += 2;
      if (key === 'spotUpRate') adjusted += 2;
      if (key === 'threePointRate') adjusted += 2;
    }
    if (extras.modernStretchBig === true && key === 'threePointRate') adjusted += 18;
    if (input.primary === 'PG' && extras.emphasis !== undefined) adjusted += PG_MOLD_TENDENCY_DELTA[extras.emphasis.id]?.[key] ?? 0;
    if (extras.ruleBreaker !== undefined) adjusted += RULE_BREAKER_TENDENCY_DELTA[extras.ruleBreaker][key] ?? 0;
    if (extras.flaw !== undefined) adjusted += FLAW_TENDENCY_DELTA[extras.flaw][key] ?? 0;
    if (key === 'passRate') adjusted += (ratings.passing - 62) * 0.2;
    if (key === 'threePointRate') adjusted += (ratings.threePoint - 62) * 0.3;
    if (key === 'driveRate') adjusted += (ratings.speed + ratings.ballHandling - 124) * 0.1;
    if (key === 'usageRate') adjusted += (input.overall - 70) * 0.22;
    if (key === 'stealAttemptRate') adjusted += (ratings.steal - 60) * 0.12;
    if (key === 'blockAttemptRate') adjusted += (ratings.block - 60) * 0.12;
    if (key === 'crashOffensiveGlassRate') adjusted += (ratings.offensiveRebound - 60) * 0.14;
    if (key === 'turnoverRate') adjusted += (60 - ratings.ballHandling) * 0.1;
    next[key] = round2(clamp(adjusted, 0, 100));
  }
  return next as unknown as SimulationTendencies;
}

/**
 * Pre-audit prospect generation, replicated exactly for drafts that were
 * already underway when the calibrated overhaul landed (class v1). Every
 * formula, coefficient and RNG draw below reproduces the generator those
 * boards were scouted under: attributes centered on the target overall,
 * 70-anchored tendency coefficients, a uniform summary-gap shift, the
 * truncated 55/45 summary blend, and the original hidden-arc weights and
 * floor spreads. Extended ratings equal their core parents, as they did
 * when only the 18 core ratings existed.
 */
function legacySummaryOf(input: {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly positions: readonly Position[];
}): { overall: number; offense: number; defense: number } {
  const ratings = input.ratings;
  const tendencies = input.tendencies;
  const group = ratingPositionGroupFor(input.positions);
  const spacingWeight = spacingWeightForEra(undefined);
  const threeShare = 0.16 * spacingWeight;
  const redistributed = 0.16 - threeShare;
  const truncRating = (value: number): number => Math.max(0, Math.min(100, Math.trunc(value)));
  const turnoverSecurity = 0.5 * ratings.ballHandling + 0.5 * (100 - Math.max(0, Math.min(100, (tendencies.turnoverRate - 5) * 5)));
  const offense =
    (0.16 + redistributed / 2) * ratings.insideScoring +
    threeShare * ratings.threePoint +
    (0.1 + redistributed / 2) * ratings.midrange +
    0.08 * ratings.freeThrow +
    0.15 * ratings.ballHandling +
    0.13 * ratings.passing +
    0.1 * turnoverSecurity +
    0.08 * ratings.offensiveIq +
    0.04 * ratings.offensiveRebound;
  const foulDiscipline = Math.max(0, Math.min(100, 100 - tendencies.foulRate * 8));
  const perimeterShare = group === 'C' ? 0.14 : group === 'F' ? 0.19 : 0.24;
  const interiorShare = group === 'C' ? 0.32 : group === 'F' ? 0.27 : 0.22;
  const defense =
    perimeterShare * ratings.perimeterDefense +
    interiorShare * ratings.interiorDefense +
    0.18 * ratings.defensiveIq +
    0.1 * ratings.steal +
    0.1 * ratings.block +
    0.1 * ratings.defensiveRebound +
    0.06 * foulDiscipline;
  const offenseRating = truncRating(offense);
  const defenseRating = truncRating(defense);
  return { overall: truncRating(0.55 * offenseRating + 0.45 * defenseRating), offense: offenseRating, defense: defenseRating };
}

function buildLegacyCoreRatings(input: {
  readonly overall: number;
  readonly primary: Position;
  readonly seed: Seed;
  readonly extras?: RatingBuildExtras;
}): Record<CoreRatingKey, number> {
  const rng = createRng(`${input.seed}:ratings:${input.primary}`);
  const offsets = POSITION_RATING_OFFSETS[input.primary];
  const extras = input.extras ?? {};
  const pathDef = extras.originPath ? ORIGIN_PATH_DEFINITIONS[extras.originPath] : undefined;
  const themeDef = extras.theme ? CLASS_THEME_DEFINITIONS[extras.theme] : undefined;
  const raw = {} as Record<CoreRatingKey, number>;
  for (const key of CORE_RATING_KEYS) {
    const offset = offsets[key] ?? 0;
    const jitter = (rng.next() * 2 - 1) * 5;
    const emphasized =
      (extras.emphasis?.ratingDelta[key] ?? 0) +
      (pathDef?.ratingDelta[key] ?? 0) +
      (themeDef?.ratingDelta[key] ?? 0) +
      (extras.bloodlineRatingDelta?.[key] ?? 0) +
      (extras.isUnicorn === true ? (UNICORN_RATING_DELTA[key] ?? 0) : 0);
    raw[key] = clampRating(input.overall + offset + emphasized + jitter);
  }
  return raw;
}

function buildLegacyTendencies(input: {
  readonly overall: number;
  readonly primary: Position;
  readonly ratings: Readonly<Record<CoreRatingKey, number>>;
  readonly seed: Seed;
  readonly extras?: RatingBuildExtras;
}): SimulationTendencies {
  const rng = createRng(`${input.seed}:tendencies:${input.primary}`);
  const extras = input.extras ?? {};
  const pathDef = extras.originPath ? ORIGIN_PATH_DEFINITIONS[extras.originPath] : undefined;
  const themeDef = extras.theme ? CLASS_THEME_DEFINITIONS[extras.theme] : undefined;
  const base = POSITION_TENDENCY_BASE[input.primary];
  const ratings = input.ratings;
  const next: Record<string, number> = {};
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    let adjusted =
      base[key] +
      (pathDef?.tendencyDelta[key] ?? 0) +
      (themeDef?.tendencyDelta[key] ?? 0) +
      (extras.emphasis?.tendencyDelta[key] ?? 0) +
      (extras.bloodlineTendencyDelta?.[key] ?? 0) +
      (rng.next() * 2 - 1) * 3;
    if (extras.isUnicorn === true) {
      if (key === 'usageRate') adjusted += 3;
      if (key === 'passRate') adjusted += 3;
      if (key === 'transitionRate') adjusted += 2;
      if (key === 'spotUpRate') adjusted += 2;
      if (key === 'threePointRate') adjusted += 2;
    }
    if (key === 'passRate') adjusted += (ratings.passing - 70) * 0.18;
    if (key === 'threePointRate') adjusted += (ratings.threePoint - 70) * 0.22;
    if (key === 'driveRate') adjusted += (ratings.speed + ratings.ballHandling - 140) * 0.08;
    if (key === 'usageRate') adjusted += (input.overall - 70) * 0.22;
    if (key === 'stealAttemptRate') adjusted += (ratings.steal - 70) * 0.1;
    if (key === 'blockAttemptRate') adjusted += (ratings.block - 70) * 0.1;
    if (key === 'crashOffensiveGlassRate') adjusted += (ratings.offensiveRebound - 70) * 0.12;
    if (key === 'turnoverRate') adjusted += (70 - ratings.ballHandling) * 0.08;
    next[key] = round2(clamp(adjusted, 0, 100));
  }
  return next as unknown as SimulationTendencies;
}

function buildLegacyProspectRatings(input: {
  readonly overall: number;
  readonly primary: Position;
  readonly playable: readonly Position[];
  readonly seed: Seed;
  readonly extras?: RatingBuildExtras;
}): {
  readonly detailedRatings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly summary: { overall: number; offense: number; defense: number };
} {
  const core = buildLegacyCoreRatings({ overall: input.overall, primary: input.primary, seed: input.seed, extras: input.extras });
  const tendencies = buildLegacyTendencies({
    overall: input.overall,
    primary: input.primary,
    ratings: core,
    seed: input.seed,
    extras: input.extras,
  });
  const builtSummary = legacySummaryOf({ ratings: expandSimulationRatings(core), tendencies, positions: input.playable });
  const summaryGap = input.overall - builtSummary.overall;
  const shifted = {} as Record<CoreRatingKey, number>;
  for (const key of CORE_RATING_KEYS) {
    shifted[key] = clampRating(core[key] + summaryGap);
  }
  const detailedRatings = expandSimulationRatings(shifted);
  const summary = legacySummaryOf({ ratings: detailedRatings, tendencies, positions: input.playable });
  return { detailedRatings, tendencies, summary };
}

function chooseLegacyHiddenArc(rng: ReturnType<typeof createRng>, path: ProspectOriginPath, isUnicorn: boolean): ProspectHiddenArc {
  const weights = HIDDEN_ARCS.map((arc) => {
    const base = ORIGIN_PATH_DEFINITIONS[path].arcWeights[arc];
    if (isUnicorn) {
      if (arc === 'Prodigy') return base + 60;
      if (arc === 'Ageless Ironman') return base + 10;
      if (arc === 'Flash in the Pan' || arc === 'Boom-or-Bust') return base * 0.25;
    }
    return base;
  });
  return rng.weightedPick(HIDDEN_ARCS, weights);
}

function buildHealthProfiles(input: { overall: number; primary: Position; seed: Seed }): {
  stamina: UniversePlayer['stamina'];
  durability: UniversePlayer['durability'];
} {
  const rng = createRng(`${input.seed}:health:${input.primary}`);
  const bigPenalty = input.primary === 'C' ? 4 : input.primary === 'PF' ? 2 : 0;
  const staminaRating = Math.round(clamp(60 + (input.overall - 60) * 0.4 - bigPenalty + (rng.next() * 2 - 1) * 8, 45, 95));
  const durabilityRating = Math.round(clamp(64 + (input.overall - 60) * 0.3 - bigPenalty + (rng.next() * 2 - 1) * 12, 45, 95));
  const historicalMpg = round1(clamp(14 + (input.overall - 60) * 0.5 - bigPenalty * 0.4 + (rng.next() * 2 - 1) * 4, 8, 38));
  return {
    stamina: { rating: staminaRating, historicalMpg, derivationVersion: SEASON_STAMINA_VERSION },
    durability: { rating: durabilityRating, derivationVersion: SEASON_DURABILITY_VERSION },
  };
}

interface SyntheticPlayerInput {
  readonly playerId: PlayerId;
  readonly playerVersionId: PlayerVersionId;
  readonly displayName: string;
  readonly teamId: UniversePlayer['teamId'];
  readonly age: number;
  readonly primaryPosition: Position;
  readonly playablePositions: readonly Position[];
  readonly overall: number;
  readonly seed: Seed;
  readonly trajectorySeed: Seed;
  readonly contract: UniverseContract;
  readonly isRookie: boolean;
  readonly draftYear: number | null;
  /** Rich-profile arc from a generated prospect; drives the career trajectory. */
  readonly hiddenArc?: ProspectHiddenArc;
  /** Origin detail for identity; also triggers identity for non-draft synthetics. */
  readonly originDetail?: string;
  readonly hometown?: string;
  readonly country?: string;
  readonly nickname?: string | null;
}

export function createSyntheticUniversePlayer(input: SyntheticPlayerInput): UniversePlayer {
  const playable = [...new Set([input.primaryPosition, ...input.playablePositions])].sort();
  const builtRatings = buildRatings({ overall: input.overall, positions: playable, primary: input.primaryPosition, seed: input.seed });
  const tendencies = buildTendencies({ overall: input.overall, primary: input.primaryPosition, ratings: builtRatings, seed: input.seed });
  const detailedRatings = calibrateRatingsToOverall({
    ratings: builtRatings,
    tendencies,
    positions: playable,
    targetOverall: input.overall,
  });
  const summary = abilitySummaryFor({ ratings: detailedRatings, tendencies, positions: playable });
  const overall = summary.overall;
  const { stamina, durability } = buildHealthProfiles({ overall, primary: input.primaryPosition, seed: input.seed });
  const headroom = input.age <= 21 ? 12 : input.age <= 24 ? 7 : input.age <= 27 ? 3 : 0;
  const potentialOverall = clamp(overall + headroom, overall, 99);
  const trajectory =
    input.hiddenArc === undefined
      ? assignProgressionTrajectory(input.trajectorySeed, input.playerId)
      : progressionTrajectoryForArc(input.hiddenArc);
  const bodyRng = createRng(`${input.seed}:body`);
  const body = bodyForPosition(input.primaryPosition, bodyRng);
  const identitySkills = skillsOf(detailedRatings);
  const syntheticOffensiveRole = offensiveRoleFor(input.primaryPosition, identitySkills, tendencies);
  const syntheticDefensiveRole = defensiveRoleFor(input.primaryPosition, identitySkills);
  const identity =
    input.draftYear === null && input.originDetail === undefined
      ? undefined
      : buildProspectIdentity({
          primaryPosition: input.primaryPosition,
          skills: identitySkills,
          detailedRatings,
          heightInches: body.heightInches,
          weightLbs: body.weightLbs,
          durabilityRating: durability.rating,
          staminaRating: stamina.rating,
          draftYear: input.draftYear ?? 2024,
          age: input.age,
          seed: input.seed,
          ...(input.originDetail === undefined ? {} : { originLabel: input.originDetail }),
          compArchetype: archetypeLabelFor(input.primaryPosition, identitySkills),
          offensiveRole: syntheticOffensiveRole,
          defensiveRole: syntheticDefensiveRole,
        });
  return {
    playerId: input.playerId,
    playerVersionId: input.playerVersionId,
    displayName: input.displayName,
    teamId: input.teamId,
    age: input.age,
    positions: {
      primary: input.primaryPosition,
      secondary: playable.filter((position) => position !== input.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: body.heightInches,
    weightLbs: body.weightLbs,
    offensiveRole: syntheticOffensiveRole,
    defensiveRole: syntheticDefensiveRole,
    ...(identity === undefined ? {} : { identity }),
    ...(input.hometown === undefined ? {} : { hometown: input.hometown }),
    ...(input.country === undefined ? {} : { country: input.country }),
    ...(input.nickname === undefined ? {} : { nickname: input.nickname }),
    summaryRatings: { overallRating: summary.overall, offenseRating: summary.offense, defenseRating: summary.defense },
    detailedRatings,
    // Permanent generated face, drawn deterministically from the same
    // seeded identity this factory already owns (replacement/depth and
    // scenario-fill synthetics; drafted prospects keep their board face).
    appearance: generatePlayerAppearance({
      seed: `${String(input.seed)}:${String(input.playerId)}:appearance`,
      age: input.age,
      heightInches: body.heightInches,
      primaryPosition: input.primaryPosition,
    }),
    ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION,
    ratingProvenance: 'generated',
    tendencies,
    stamina,
    durability,
    isRookie: input.isRookie,
    draftYear: input.draftYear,
    trajectory,
    peakOverall: overall,
    potentialOverall,
    starPatience: 70,
    contract: input.contract,
  };
}

/**
 * Era-gate origin paths: prep-to-pro and one-and-done did not exist before
 * the 1990s, so early synthetic classes draw college/overseas paths only.
 */
function eraAllowedOriginPath(path: ProspectOriginPath, draftYear: number): ProspectOriginPath {
  if (draftYear < 1996 && (path === 'one-and-done' || path === 'prep-academy')) {
    return 'four-year-college';
  }
  return path;
}

function themeForClass(classSeed: Seed, draftYear: number): ProspectClassTheme {
  return chooseClassTheme(createRng(`${classSeed}:theme:${String(draftYear)}`));
}

const CLASS_STRENGTH_OFFSETS: readonly number[] = [-3, -2, -1, 0, 1, 2, 3];
const CLASS_STRENGTH_WEIGHTS: readonly number[] = [7, 13, 20, 24, 18, 11, 7];

/**
 * Whole-class talent shift for one draft year, on its own seed stream so it
 * never perturbs per-prospect draws: some years are loaded drafts, some are
 * thin, most land near the slot curve. Applied to every non-unicorn slot
 * target in the class.
 */
export function classStrengthOffsetFor(classSeed: Seed, draftYear: number): number {
  return createRng(`${String(classSeed)}:class-strength:${String(draftYear)}`).weightedPick(CLASS_STRENGTH_OFFSETS, CLASS_STRENGTH_WEIGHTS);
}

function unicornForIndex(classSeed: Seed, draftYear: number, index: number, unicornMultiplier: number): boolean {
  const rng = createRng(`${classSeed}:unicorn:${String(draftYear)}`);
  const first = rng.chance(0.09 * unicornMultiplier);
  const second = rng.chance(0.25 * unicornMultiplier);
  return (index === 0 && first) || (index === 1 && first && second);
}

function hypeTagForProspect(input: {
  readonly index: number;
  readonly originPath: ProspectOriginPath;
  readonly region: ProspectRegion;
  readonly isUnicorn: boolean;
  readonly hasBloodline: boolean;
  readonly ceilingGap: number;
}): ProspectHypeTag {
  const rank = input.index + 1;
  if (input.isUnicorn) return 'Generational Unicorn';
  if (input.hasBloodline) return 'Draft-Night Darling';
  if (rank <= 3) {
    return input.originPath === 'one-and-done' || input.originPath === 'prep-academy' ? 'Blue-Chip Phenom' : 'Top-Three Lock';
  }
  // Lottery/boom/raw checks precede the international label, or most of
  // every class collapses into "International Intrigue".
  if (rank <= 14) return 'Lottery Lock';
  if (input.ceilingGap >= 12) return 'Boom-or-Bust Swing';
  if (input.originPath === 'prep-academy') return 'Raw Project';
  const international =
    input.originPath === 'overseas-pro' || !['us-south', 'us-east', 'us-midwest', 'us-west', 'canada'].includes(input.region);
  if (international) return 'International Intrigue';
  if (input.originPath === 'late-bloomer' && rank >= 25) return 'Hometown Hero';
  if (input.originPath === 'four-year-college' && rank <= 45) return 'Ready-Made Rotation';
  if (rank >= 42 && input.ceilingGap >= 7) return 'Sleeper Special';
  if (rank >= 51) return 'Cult Hero';
  if (input.originPath === 'four-year-college') return 'Ready-Made Rotation';
  return 'Draft-Night Darling';
}

export interface ProspectClassBuildState {
  readonly usedNameKeys: Set<string>;
  readonly classSurnames: Map<string, number>;
  readonly usedNicknames: Set<string>;
}

export function newProspectClassBuildState(initialNames?: Iterable<string>): ProspectClassBuildState {
  return {
    usedNameKeys: new Set([...(initialNames ?? [])].map((name) => normalizeNameKey(name))),
    classSurnames: new Map(),
    usedNicknames: new Set(),
  };
}

/** Target-OVR shift for ordinary generated prospects from a draft-quality slider position. */
export function draftClassQualityOffsetFor(value: number): number {
  return (value - 50) * 0.12;
}

export function createUniverseProspect(input: {
  readonly draftYear: number;
  readonly index: number;
  readonly classSeed: Seed;
  readonly profileSeed: Seed;
  /** Ordinary-slot target shift (see draftClassQualityOffsetFor); unicorns ignore it. */
  readonly qualityOffset?: number;
  /**
   * Generator revision. Revision 2 (current drafts) lowers ordinary
   * rookie floors by slot and lets some top prospects enter as raw
   * projects; revision 1 is the first calibrated curve; revision 0 is
   * the pre-audit generator, kept exact for drafts already underway when
   * the overhaul landed so their boards never silently reroll.
   */
  readonly startingQualityRevision?: 0 | 1 | 2;
  /** Threaded class-level name/nickname uniqueness state (see createUniverseProspectClass). */
  readonly buildState?: ProspectClassBuildState;
  /** Name-only retry counter: same player, next name candidate. */
  readonly nameAttempt?: number;
}): UniverseProspect {
  const theme = themeForClass(input.classSeed, input.draftYear);
  const themeDef = CLASS_THEME_DEFINITIONS[theme];
  const isUnicorn = unicornForIndex(input.classSeed, input.draftYear, input.index, themeDef.unicornMultiplier);
  const nameAttempt = input.nameAttempt ?? 0;

  // Bloodline plan (per-prospect roll; surname/heritage follow the parent).
  const bloodlineRng = createRng(seededRngSeed(input.profileSeed, 'bloodline', input.draftYear, input.index));
  let bloodlineParent: BloodlineParent | undefined;
  let bloodlineRelation: ProspectBloodlineRelation | undefined;
  if (!isUnicorn && input.index > 0 && bloodlineRng.chance(0.008)) {
    bloodlineParent = bloodlineRng.pick(MOCK_BLOODLINE_ARCHIVE);
    bloodlineRelation = bloodlineRng.weightedPick(['son', 'nephew', 'younger-brother', 'cousin'], [0.55, 0.2, 0.15, 0.1]);
  }
  const trait = bloodlineParent === undefined ? null : bloodlineTraitFor(bloodlineParent.signatureTrait);

  const region =
    bloodlineParent?.region ?? chooseRegion(createRng(seededRngSeed(input.profileSeed, 'region', input.draftYear, input.index)), theme);
  const rolledOriginPath: ProspectOriginPath =
    bloodlineParent === undefined
      ? chooseOriginPath(createRng(seededRngSeed(input.profileSeed, 'origin', input.draftYear, input.index)), theme)
      : 'bloodline';
  const originPath = eraAllowedOriginPath(rolledOriginPath, input.draftYear);
  const pathDef = ORIGIN_PATH_DEFINITIONS[originPath];
  const primaryPosition =
    bloodlineParent !== undefined && bloodlineRelation !== undefined && bloodlineRng.chance(0.68)
      ? bloodlineParent.primaryPosition
      : choosePosition(createRng(seededRngSeed(input.profileSeed, 'position', input.draftYear, input.index)), theme);
  let age = createRng(seededRngSeed(input.profileSeed, 'age', input.draftYear, input.index)).nextInt(
    pathDef.ageRange[0],
    pathDef.ageRange[1],
  );
  if (isUnicorn) age = clamp(age, 19, 22);

  const prospectId = `hs-${String(input.draftYear)}-p${String(input.index + 1).padStart(3, '0')}`;
  // Calibrated to match historical draft classes (~64-65 mean OVR) while
  // preserving lottery studs, generational outliers, mid-round steals, and busts.
  const baseBySlot =
    input.index === 0
      ? 77
      : input.index < 5
        ? 75 - input.index * 0.6
        : input.index < 14
          ? 71.5 - (input.index - 5) * 0.45
          : input.index < 30
            ? 66.5 - (input.index - 14) * 0.32
            : 60.5 - (input.index - 30) * 0.22;
  const rng = createRng(`${input.classSeed}:prospect:${String(input.index)}`);
  const surpriseRoll = rng.next();
  let surprise =
    input.index < 3 && surpriseRoll < 0.25
      ? rng.nextInt(3, 7)
      : input.index >= 18 && input.index < 50 && surpriseRoll < 0.09
        ? rng.nextInt(5, 9)
        : input.index >= 5 && input.index < 18 && surpriseRoll > 0.88
          ? -rng.nextInt(4, 7)
          : 0;
  const qualityRevision = input.startingQualityRevision ?? 2;
  // Revision 2: some top-three prospects enter as projects (67-72 OVR with
  // a genuinely wide ceiling) instead of every top pick arriving polished.
  let isProject = false;
  if (qualityRevision >= 2 && input.index < 3 && surpriseRoll >= 0.25 && rng.next() < 0.2) {
    surprise -= rng.nextInt(5, 8);
    isProject = true;
  }
  // Revision 2 modestly lowers ordinary starting quality (unicorns keep
  // their exceptional target below); late picks and UDFA tails are unchanged.
  const slotQualityAdjustment = qualityRevision >= 2 ? (input.index < 3 ? -2 : input.index < 14 ? -1.5 : input.index < 30 ? -1 : 0) : 0;
  const slotTarget = Math.round(
    clamp(
      baseBySlot +
        slotQualityAdjustment +
        classStrengthOffsetFor(input.classSeed, input.draftYear) +
        (rng.next() * 4 - 2) +
        surprise +
        (input.qualityOffset ?? 0),
      52,
      86,
    ),
  );
  const targetOverall = isUnicorn
    ? clamp(
        91 + createRng(seededRngSeed(input.profileSeed, 'target', input.draftYear, input.index)).nextInt(0, 2) - (input.index > 0 ? 1 : 0),
        90,
        96,
      )
    : slotTarget;

  const emphasis = pickEmphasis(createRng(seededRngSeed(input.profileSeed, 'emphasis', input.draftYear, input.index)), primaryPosition);
  const ratingExtras: RatingBuildExtras = {
    emphasis,
    originPath,
    theme,
    bloodlineRatingDelta: trait?.ratingDelta ?? {},
    bloodlineTendencyDelta: trait?.tendencyDelta ?? {},
    isUnicorn,
    // Modern-era stretch bigs: centers rolling the stretch package in
    // 2013+ drafts bypass the paint-big 3PT penalty and shoot at wing
    // volume; earlier eras keep traditional interior centers.
    ...(qualityRevision > 0 && input.draftYear >= 2013 && primaryPosition === 'C' && emphasis.id === 'stretch'
      ? { modernStretchBig: true }
      : {}),
  };
  const bodyRng = createRng(seededRngSeed(input.profileSeed, 'body', input.draftYear, input.index));
  const body = buildProspectBody({ rng: bodyRng, primaryPosition, originPath, theme, isUnicorn });
  const playable = body.playablePositions;
  // Rare rule-breaker variant (~6%) + memorable flaw (~10%): separate
  // seeded streams, rev2+ only, unicorns excluded from rule-breakers.
  let ruleBreaker: RuleBreakerVariant | undefined;
  let flaw: ProspectFlaw | undefined;
  if (qualityRevision > 0) {
    const rbRng = createRng(seededRngSeed(input.profileSeed, 'rule-breaker', input.draftYear, input.index));
    if (!isUnicorn && rbRng.next() < 0.06) {
      const eligible: { id: RuleBreakerVariant; weight: number }[] = [];
      if (primaryPosition === 'C' || primaryPosition === 'PF') eligible.push({ id: 'hub-big', weight: 3 });
      if ((primaryPosition === 'SF' || primaryPosition === 'PF') && body.heightInches >= 78)
        eligible.push({ id: 'jumbo-creator', weight: 2 });
      if ((primaryPosition === 'C' || primaryPosition === 'PF') && body.heightInches <= 81) eligible.push({ id: 'switch-five', weight: 2 });
      if (primaryPosition === 'PG' || primaryPosition === 'SG' || primaryPosition === 'SF') eligible.push({ id: 'microwave', weight: 2 });
      eligible.push({ id: 'connector', weight: 3 });
      ruleBreaker = rbRng.weightedPick(
        eligible.map((entry) => entry.id),
        eligible.map((entry) => entry.weight),
      );
    }
    const flawRng = createRng(seededRngSeed(input.profileSeed, 'flaw', input.draftYear, input.index));
    if (flawRng.next() < 0.1) {
      const eligibleFlaws: ProspectFlaw[] =
        primaryPosition === 'C' || primaryPosition === 'PF'
          ? ['hack-a-shaq', 'foul-magnet']
          : primaryPosition === 'SF'
            ? ['hack-a-shaq', 'non-shooter', 'ball-stopper']
            : ['non-shooter', 'ball-stopper'];
      flaw = flawRng.pick(eligibleFlaws);
    }
  }
  const prospectExtras: RatingBuildExtras = {
    ...ratingExtras,
    ...(ruleBreaker === undefined ? {} : { ruleBreaker }),
    ...(flaw === undefined ? {} : { flaw }),
  };
  // Revision 0 (pre-audit drafts already underway) builds and anchors the
  // profile with the exact pre-audit formulas; current revisions build on
  // the calibrated scale and anchor to the displayed target.
  const legacyBuild =
    qualityRevision === 0
      ? buildLegacyProspectRatings({
          overall: targetOverall,
          primary: primaryPosition,
          playable,
          seed: input.profileSeed,
          extras: ratingExtras,
        })
      : null;
  const builtRatings =
    legacyBuild?.detailedRatings ??
    buildRatings({
      overall: targetOverall,
      positions: playable,
      primary: primaryPosition,
      seed: input.profileSeed,
      extras: prospectExtras,
    });
  const tendencies =
    legacyBuild?.tendencies ??
    buildTendencies({
      overall: targetOverall,
      primary: primaryPosition,
      ratings: builtRatings,
      seed: input.profileSeed,
      extras: prospectExtras,
    });
  // Anchor the generated profile to its class-position target on the
  // displayed overall scale while keeping the real skill spread/weaknesses.
  const detailedRatings =
    legacyBuild?.detailedRatings ?? calibrateRatingsToOverall({ ratings: builtRatings, tendencies, positions: playable, targetOverall });
  const summary = legacyBuild?.summary ?? abilitySummaryFor({ ratings: detailedRatings, tendencies, positions: playable });
  const trueOverall = clamp(summary.overall, 40, 99);
  const skills = skillsOf(detailedRatings);
  const compArchetype = archetypeLabelFor(primaryPosition, skills);
  const offensiveRole = offensiveRoleFor(primaryPosition, skills, tendencies);
  const defensiveRole = defensiveRoleFor(primaryPosition, skills);
  const { stamina, durability } = buildHealthProfiles({ overall: trueOverall, primary: primaryPosition, seed: input.profileSeed });

  // Name (region-coherent pools; threaded state keeps class names unique).
  const buildState = input.buildState ?? newProspectClassBuildState();
  const nameRng = createRng(seededRngSeed(input.profileSeed, 'name', input.draftYear, input.index, nameAttempt));
  const generatedName = generateProspectName({
    rng: nameRng,
    region,
    usedNameKeys: buildState.usedNameKeys,
    classSurnames: buildState.classSurnames,
    ...(bloodlineParent === undefined || bloodlineRelation === undefined
      ? {}
      : { bloodline: { parent: bloodlineParent, relation: bloodlineRelation } }),
  });
  buildState.usedNameKeys.add(normalizeNameKey(generatedName.displayName));
  const surnameKey = normalizeNameKey(generatedName.lastName);
  buildState.classSurnames.set(surnameKey, (buildState.classSurnames.get(surnameKey) ?? 0) + 1);
  const displayName = generatedName.displayName;

  // Story: arc, floor/ceiling (origin-shaped), origin detail, bio, flags.
  const storyRng = createRng(seededRngSeed(input.profileSeed, 'story', input.draftYear, input.index));
  // Revision 0 keeps the pre-audit arc weights and floor spreads (unicorn
  // floors were near-locks then); the story RNG draws line up either way.
  const hiddenArc =
    qualityRevision === 0
      ? chooseLegacyHiddenArc(storyRng, originPath, isUnicorn)
      : chooseHiddenArc(storyRng, originPath, isUnicorn, input.index < 5);
  // High picks carry real bust risk: their floor is no longer a near-lock
  // starter. Unicorns keep the widest outcome band, top-five picks widen too.
  const baseFloorSpread =
    qualityRevision === 0
      ? isUnicorn
        ? 2 + storyRng.nextInt(0, 2)
        : storyRng.nextInt(pathDef.floorSpread[0], pathDef.floorSpread[1])
      : isUnicorn
        ? storyRng.nextInt(12, 20)
        : storyRng.nextInt(pathDef.floorSpread[0], pathDef.floorSpread[1]);
  const topPickFloorBump = qualityRevision === 0 ? 0 : input.index < 3 ? 4 : input.index < 5 ? 3 : input.index < 14 ? 2 : 0;
  const floorSpread = qualityRevision === 0 ? baseFloorSpread : clamp(baseFloorSpread + topPickFloorBump, 3, 30);
  let ceilingSpread = isUnicorn ? 3 + storyRng.nextInt(0, 4) : storyRng.nextInt(pathDef.ceilingSpread[0], pathDef.ceilingSpread[1]);
  if (input.index < 5) ceilingSpread += 2;
  else if (input.index < 14) ceilingSpread += 1;
  // Every prospect carries at least +6 of headroom (the calibrated floor
  // graduation/potential logic relies on); origin paths differentiate
  // above that floor (prep/one-and-done ceilings run far wider).
  ceilingSpread = clamp(ceilingSpread, 6, 20);
  // A raw top-three project keeps legitimate superstar upside visible in
  // his ceiling even though his day-one overall is rotation-level.
  if (isProject) ceilingSpread = Math.max(ceilingSpread, 21);
  const trueFloorOverall = clamp(trueOverall - floorSpread, 40, trueOverall);
  // Hidden-gem tail: a rare late pick carries a star ceiling masked behind
  // a modest draft-day overall (the Jokic zone). Separate seeded stream so
  // existing prospect draws are untouched; the wide ceiling also widens
  // scouting fog automatically. Revision-0 boards keep their exact shapes.
  let hiddenGemCeiling: number | null = null;
  let specialistCeiling: number | null = null;
  if (qualityRevision > 0 && input.index >= 5) {
    const gemChance = input.index < 14 ? 0.012 : input.index < 29 ? 0.015 : 0.006;
    const gemRng = createRng(seededRngSeed(input.profileSeed, 'hidden-gem', input.draftYear, input.index));
    if (gemRng.next() < gemChance) {
      hiddenGemCeiling = 86 + gemRng.nextInt(0, 9);
      if (gemRng.next() < 0.12) hiddenGemCeiling = 95 + gemRng.nextInt(0, 2);
    }
    // Late-draft starter tier: a slice of picks 15+ carry a high-floor
    // specialist ceiling (81–85) — enough to legitimately start, capped
    // below superstar territory. Same stream, drawn after the gem roll.
    if (input.index >= 14) {
      const specialistChance = input.index < 29 ? 0.17 : input.index < 44 ? 0.12 : 0.08;
      if (gemRng.next() < specialistChance) {
        specialistCeiling = 81 + gemRng.nextInt(0, 4);
      }
    }
  }
  const trueCeilingOverall = clamp(Math.max(trueOverall + ceilingSpread, hiddenGemCeiling ?? 0, specialistCeiling ?? 0), trueOverall, 99);
  const originDetailRaw = chooseOriginDetail({
    rng: storyRng,
    path: originPath,
    region,
    city: generatedName.hometown.split(',')[0] ?? generatedName.hometown,
    ...(bloodlineParent === undefined ? {} : { parentName: bloodlineParent.displayName }),
    ...(bloodlineRelation === undefined ? {} : { relationLabel: relationLabel(bloodlineRelation) }),
  });
  // G League Ignite (2020-24) and Overtime Elite (2021+) programs cannot
  // appear in earlier classes' prep details.
  const originDetail = (
    input.draftYear < 2020
      ? originDetailRaw.replaceAll('G League Ignite', 'IMG Academy').replaceAll('Overtime Elite', 'IMG Academy')
      : originDetailRaw
  ).slice(0, 96);
  const topRatingKey = [...CORE_RATING_KEYS].sort((left, right) => detailedRatings[right] - detailedRatings[left])[0] as RatingKey;
  const skillPhrase = trait?.bioSkillPhrase ?? PRIMARY_SKILL_PHRASES[topRatingKey];
  const originShort =
    originPath === 'bloodline' ? (bloodlineParent?.displayName ?? 'Retired Star') : (originDetail.split('·')[1]?.trim() ?? originDetail);
  const rawBioTemplate = storyRng.pick(pathDef.bioTemplates);
  const rawBio = rawBioTemplate
    .replaceAll('{height}', formatHeight(body.heightInches))
    .replaceAll('{position}', positionLabel(primaryPosition))
    .replaceAll('{city}', generatedName.hometown.split(',')[0] ?? generatedName.hometown)
    .replaceAll('{country}', generatedName.country)
    .replaceAll('{region}', regionNamePool(region).label)
    .replaceAll('{origin}', originShort)
    .replaceAll('{skill}', skillPhrase)
    .replaceAll('{parent}', bloodlineParent?.displayName ?? 'Retired Star')
    .replaceAll('{relation}', bloodlineRelation === undefined ? 'legacy' : relationLabel(bloodlineRelation))
    .replace(/\bA ([AEIOU])/g, 'An $1')
    .replace(/\b a ([AEIOU])/g, ' an $1');
  const scoutingBio = rawBio.length > 180 ? `${rawBio.slice(0, 179)}…` : rawBio;
  const greenFlag = chooseGreenFlag(storyRng, originPath);
  let redFlag = chooseRedFlag(storyRng, originPath);
  for (let guard = 0; guard < 4 && greenFlag === redFlag; guard += 1) {
    redFlag = chooseRedFlag(storyRng, originPath);
  }
  const motivation = chooseMotivation(storyRng, originPath);
  const shadesOf = shadesOfCompsFor(primaryPosition, compArchetype, storyRng);

  const nickRng = createRng(seededRngSeed(input.profileSeed, 'nickname', input.draftYear, input.index));
  const wantsNickname = isUnicorn
    ? true
    : bloodlineParent !== undefined
      ? nickRng.chance(0.72)
      : nickRng.chance(input.index <= 2 ? 0.88 : input.index <= 5 ? 0.5 : input.index <= 13 ? 0.28 : 0.12);
  const nickname = wantsNickname
    ? generateHypeNickname({ rng: nickRng, region, primaryPosition, usedNicknames: buildState.usedNicknames })
    : null;
  if (nickname !== null) buildState.usedNicknames.add(normalizeNameKey(nickname));

  let bloodline: ProspectBloodline | null = null;
  if (bloodlineParent !== undefined && bloodlineRelation !== undefined && trait !== null) {
    bloodline = {
      parentPlayerId: bloodlineParent.parentId,
      parentName: bloodlineParent.displayName,
      relation: bloodlineRelation,
      inheritedTrait: trait.label,
      lookalikePoolTag: bloodlineParent.familyPoolTag ?? `region:${bloodlineParent.regionBucket}`,
      eraLabel: bloodlineParent.eraLabel,
    };
  }

  const identity = buildProspectIdentity({
    primaryPosition,
    skills,
    detailedRatings,
    heightInches: body.heightInches,
    weightLbs: body.weightLbs,
    durabilityRating: durability.rating,
    staminaRating: stamina.rating,
    draftYear: input.draftYear,
    age,
    seed: input.profileSeed,
    originLabel: originDetail,
    compArchetype,
    offensiveRole,
    defensiveRole,
  });
  return {
    prospectId,
    displayName,
    primaryPosition,
    playablePositions: playable,
    age,
    trueOverall,
    trueFloorOverall,
    trueCeilingOverall,
    skills,
    compArchetype: archetypeLabelFor(primaryPosition, skills),
    offensiveRole,
    defensiveRole,
    ...(ruleBreaker === undefined ? {} : { ruleBreaker }),
    ...(flaw === undefined ? {} : { flaw }),
    detailedRatings,
    tendencies,
    summaryRatings: { overallRating: trueOverall, offenseRating: summary.offense, defenseRating: summary.defense },
    stamina,
    durability,
    heightInches: body.heightInches,
    weightLbs: body.weightLbs,
    identity,
    region,
    hometown: generatedName.hometown,
    country: generatedName.country,
    nickname,
    originPath,
    originDetail,
    scoutingBio,
    hypeTag: hypeTagForProspect({
      index: input.index,
      originPath,
      region,
      isUnicorn,
      hasBloodline: bloodline !== null,
      ceilingGap: trueCeilingOverall - trueOverall,
    }),
    hiddenArc,
    motivation,
    greenFlag,
    redFlag,
    shadesOf,
    ...(bloodline === null ? {} : { bloodline }),
    heritageBucket: generatedName.heritageBucket,
    isGenerationalUnicorn: isUnicorn,
  };
}

/**
 * Class-level generation: threads name/nickname uniqueness state through
 * every slot so a full board (and, with `startIndex`, a UDFA tail built on
 * the same state) carries no duplicate names or nicknames.
 */
export function createUniverseProspectClass(input: {
  readonly draftYear: number;
  readonly classSeed: Seed;
  readonly profileSeedFor: (index: number) => Seed;
  readonly count?: number;
  readonly startIndex?: number;
  readonly buildState?: ProspectClassBuildState;
  readonly qualityOffset?: number;
  readonly startingQualityRevision?: 0 | 1 | 2;
}): UniverseProspect[] {
  const count = input.count ?? universeProspectCount();
  const startIndex = input.startIndex ?? 0;
  const buildState = input.buildState ?? newProspectClassBuildState();
  return Array.from({ length: count }, (_, offset) => {
    const index = startIndex + offset;
    return createUniverseProspect({
      draftYear: input.draftYear,
      index,
      classSeed: input.classSeed,
      profileSeed: input.profileSeedFor(index),
      buildState,
      ...(input.qualityOffset === undefined ? {} : { qualityOffset: input.qualityOffset }),
      ...(input.startingQualityRevision === undefined ? {} : { startingQualityRevision: input.startingQualityRevision }),
    });
  });
}

export function universeProspectCount(): number {
  return 60;
}

/**
 * Post-draft UDFA pool: synthetic prospects at indices just past the draft
 * board, under the same class/profile seeds the draft phase uses.
 */
export function createUniverseUdfaProspects(input: {
  readonly draftYear: number;
  readonly classSeed: Seed;
  readonly runSeed: Seed;
  readonly count?: number;
  readonly profileSeedFor: (index: number) => Seed;
  readonly takenNames?: ReadonlySet<string>;
  readonly qualityOffset?: number;
  readonly startingQualityRevision?: 0 | 1 | 2;
}): UniverseProspect[] {
  const count = input.count ?? 15;
  return createUniverseProspectClass({
    draftYear: input.draftYear,
    classSeed: input.classSeed,
    profileSeedFor: input.profileSeedFor,
    count,
    startIndex: universeProspectCount(),
    buildState: newProspectClassBuildState(input.takenNames),
    ...(input.qualityOffset === undefined ? {} : { qualityOffset: input.qualityOffset }),
    ...(input.startingQualityRevision === undefined ? {} : { startingQualityRevision: input.startingQualityRevision }),
  });
}
