import {
  OFFSEASON_MOTIVATION_TAGS,
  PROSPECT_CLASS_THEMES,
  PROSPECT_REGIONS,
  type BloodlineParent,
  type OffseasonMotivation,
  type Position,
  type ProspectClassStrengthTier,
  type CoreRatingKey,
  type ProspectClassTheme,
  type ProspectHiddenArc,
  type ProspectOriginPath,
  type ProspectRegion,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';
import backgroundsData from './data/backgrounds.json';

export const ROLLABLE_ORIGIN_PATHS = backgroundsData.rollableOriginPaths as ProspectOriginPath[];

export type RatingKey = CoreRatingKey;
export type TendencyKey = keyof SimulationTendencies;

export interface OriginPathDefinition {
  readonly id: ProspectOriginPath;
  readonly label: string;
  readonly ageRange: readonly [number, number];
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly floorSpread: readonly [number, number];
  readonly ceilingSpread: readonly [number, number];
  readonly arcWeights: Readonly<Record<ProspectHiddenArc, number>>;
  readonly motivationWeights: Readonly<Record<OffseasonMotivation, number>>;
  readonly weight: number;
  readonly bioTemplates: readonly string[];
  readonly greenFlags: readonly string[];
  readonly redFlags: readonly string[];
}

export interface ClassThemeDefinition {
  readonly id: ProspectClassTheme;
  readonly label: string;
  readonly weight: number;
  readonly strengthModifier: number;
  readonly strengthTier: ProspectClassStrengthTier;
  readonly unicornMultiplier: number;
  readonly bloodlineMultiplier: number;
  readonly positionWeights: Readonly<Record<Position, number>>;
  readonly regionWeights: Readonly<Record<ProspectRegion, number>>;
  readonly originMultipliers: Readonly<Partial<Record<ProspectOriginPath, number>>>;
  readonly heightBumpInches: number;
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
}

export interface BloodlineTraitDefinition {
  readonly id: string;
  readonly label: string;
  readonly keywords: readonly string[];
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly bioSkillPhrase: string;
}

const COMMON_GREEN_FLAGS: readonly string[] = [
  'First in the gym, last off the bus',
  'Coachable to a fault',
  'Film-room regular who asks the right questions',
  'Plays every possession like a tryout',
  'Teammates swear by his passes',
  'Never misses a treatment session',
  'Vocal leader in huddles',
  'Owns the rookie handbook before he owns a car',
  'Remembers every scout’s name and every rotation',
  'Stays after practice for free throws',
  'Shows up early to learn the playbook',
  'Takes charges like they’re personal',
  'Texts his old coach after every win',
  'Watches film with a notebook',
  'First to pick up a teammate after a bad miss',
  'Talks defense in his sleep',
  'Celebrates teammates louder than his own buckets',
  'Never met a scouting report he didn’t read',
];

const COMMON_RED_FLAGS: readonly string[] = [
  'Still chases every pump fake',
  'Free-throw routine is an adventure',
  'Will argue with a shot clock',
  'Loves a heat-check three too much',
  'Needs a nap after back-to-backs',
  'Refs know him by first name',
  'Celebrates before the ball goes in',
  'Locker room DJ with questionable taste',
  'Calls every coach “boss”',
  'Will try to dunk on five defenders',
  'Allergic to the rookie weight room',
  'Starts every story with “back home”',
  'Argues with the equipment manager',
  'Owns more headbands than suit jackets',
  'Sulks when the ball doesn’t swing his way',
  'Needs a map for the weak-side rotation',
  'Still learning how to spell “box out”',
  'Has a signature move and only one',
];

export const ORIGIN_PATH_DEFINITIONS = backgroundsData.originPathDefinitions as unknown as Readonly<
  Record<ProspectOriginPath, OriginPathDefinition>
>;

export const HIDDEN_ARCS = backgroundsData.hiddenArcs as ProspectHiddenArc[];

export const BASE_REGION_WEIGHTS = backgroundsData.baseRegionWeights as Readonly<Record<ProspectRegion, number>>;

export const POSITIONS_ORDER = backgroundsData.positionsOrder as Position[];

export const CLASS_THEME_DEFINITIONS = backgroundsData.classThemeDefinitions as unknown as Readonly<
  Record<ProspectClassTheme, ClassThemeDefinition>
>;

export const BLOODLINE_TRAITS = backgroundsData.bloodlineTraits as unknown as readonly BloodlineTraitDefinition[];

export const COLLEGE_PROGRAMS: readonly string[] = backgroundsData.collegePrograms;
export const OVERSEAS_CLUBS: readonly string[] = backgroundsData.overseasClubs;
export const PREP_PROGRAMS: readonly string[] = backgroundsData.prepPrograms;
export const SMALL_SCHOOLS: readonly string[] = backgroundsData.smallSchools;

export const MOCK_BLOODLINE_ARCHIVE: readonly BloodlineParent[] =
  backgroundsData.mockBloodlineArchive as unknown as readonly BloodlineParent[];

export const PRIMARY_SKILL_PHRASES = backgroundsData.primarySkillPhrases as Readonly<Record<RatingKey, string>>;

export function chooseClassTheme(rng: Rng): ProspectClassTheme {
  const weights = PROSPECT_CLASS_THEMES.map((theme) => CLASS_THEME_DEFINITIONS[theme].weight);
  return rng.weightedPick(PROSPECT_CLASS_THEMES, weights);
}

export function chooseRegion(rng: Rng, theme: ProspectClassTheme): ProspectRegion {
  const weights = PROSPECT_REGIONS.map((region) => CLASS_THEME_DEFINITIONS[theme].regionWeights[region]);
  return rng.weightedPick(PROSPECT_REGIONS, weights);
}

export function choosePosition(rng: Rng, theme: ProspectClassTheme): Position {
  const weights = POSITIONS_ORDER.map((position) => CLASS_THEME_DEFINITIONS[theme].positionWeights[position]);
  return rng.weightedPick(POSITIONS_ORDER, weights);
}

export function chooseOriginPath(rng: Rng, theme: ProspectClassTheme): ProspectOriginPath {
  const multipliers = CLASS_THEME_DEFINITIONS[theme].originMultipliers;
  const weights = ROLLABLE_ORIGIN_PATHS.map((path) => ORIGIN_PATH_DEFINITIONS[path].weight * (multipliers[path] ?? 1));
  return rng.weightedPick(ROLLABLE_ORIGIN_PATHS, weights);
}

export function chooseHiddenArc(rng: Rng, path: ProspectOriginPath, isUnicorn: boolean, isTopPick = false): ProspectHiddenArc {
  const weights = HIDDEN_ARCS.map((arc) => {
    let base = ORIGIN_PATH_DEFINITIONS[path].arcWeights[arc];
    if (isUnicorn) {
      if (arc === 'Prodigy') base += 28;
      else if (arc === 'Ageless Ironman') base += 6;
      else if (arc === 'Flash in the Pan' || arc === 'Boom-or-Bust') base *= 0.45;
    }
    // High picks are not guaranteed outcomes: top-five selections carry more
    // boom-or-bust and flash-in-the-pan risk than later, ready-made picks.
    if (isTopPick) {
      if (arc === 'Prodigy') base *= 0.62;
      else if (arc === 'Steady') base *= 0.78;
      else if (arc === 'Boom-or-Bust') base *= 1.4;
      else if (arc === 'Flash in the Pan') base *= 1.65;
    }
    return Math.max(0.01, base);
  });
  return rng.weightedPick(HIDDEN_ARCS, weights);
}

export function chooseMotivation(rng: Rng, path: ProspectOriginPath): OffseasonMotivation {
  const weights = OFFSEASON_MOTIVATION_TAGS.map((tag) => ORIGIN_PATH_DEFINITIONS[path].motivationWeights[tag]);
  return rng.weightedPick(OFFSEASON_MOTIVATION_TAGS, weights);
}

export function chooseGreenFlag(rng: Rng, path: ProspectOriginPath): string {
  const pool = [...COMMON_GREEN_FLAGS, ...ORIGIN_PATH_DEFINITIONS[path].greenFlags];
  return rng.pick(pool);
}

export function chooseRedFlag(rng: Rng, path: ProspectOriginPath): string {
  const pool = [...COMMON_RED_FLAGS, ...ORIGIN_PATH_DEFINITIONS[path].redFlags];
  return rng.pick(pool);
}

export function bloodlineTraitFor(signatureTrait: string): BloodlineTraitDefinition {
  const normalized = signatureTrait.toLowerCase();
  for (const trait of BLOODLINE_TRAITS) {
    if (trait.keywords.some((keyword) => normalized.includes(keyword))) {
      return trait;
    }
  }
  return BLOODLINE_TRAITS[BLOODLINE_TRAITS.length - 1] as BloodlineTraitDefinition;
}

export function chooseOriginDetail(input: {
  readonly rng: Rng;
  readonly path: ProspectOriginPath;
  readonly region: ProspectRegion;
  readonly city: string;
  readonly parentName?: string;
  readonly relationLabel?: string;
}): string {
  const { rng, path } = input;
  switch (path) {
    case 'one-and-done':
      return `One-and-Done · ${rng.pick(COLLEGE_PROGRAMS)}`;
    case 'four-year-college':
      return `Four-Year College · ${rng.pick(COLLEGE_PROGRAMS)}`;
    case 'overseas-pro':
      return `Overseas Pro · ${rng.pick(OVERSEAS_CLUBS)}`;
    case 'prep-academy':
      return `Prep Academy · ${rng.pick(PREP_PROGRAMS)}`;
    case 'late-bloomer': {
      const roll = rng.next();
      if (roll < 0.55) return `Small-School Sleeper · ${rng.pick(SMALL_SCHOOLS)}`;
      if (roll < 0.8) return `Growth Spurt · ${input.city}`;
      return `JuCo Late Bloomer · ${rng.pick(SMALL_SCHOOLS)}`;
    }
    case 'bloodline':
      return `Bloodline · ${input.parentName ?? 'Retired Star'} (${input.relationLabel ?? 'legacy'})`;
  }
}

export function relationLabel(relation: 'son' | 'nephew' | 'younger-brother' | 'cousin'): string {
  switch (relation) {
    case 'son':
      return 'son';
    case 'nephew':
      return 'nephew';
    case 'younger-brother':
      return 'younger brother';
    case 'cousin':
      return 'cousin';
  }
}
