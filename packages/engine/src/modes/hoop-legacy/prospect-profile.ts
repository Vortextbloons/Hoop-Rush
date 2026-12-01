import {
  REQUIRED_RATING_KEYS,
  type Position,
  type SeasonKey,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { clamp } from '../../domain/math.ts';
import type { HoopLegacyRatingKey } from './prospect.ts';

/**
 * Versioned V1.5 Rise path catalog. A path is a basketball background the
 * prospect brings into the draft, not an NBA team or a second league. Every
 * value here is tuning, so the version string travels with persisted choices.
 */
export const HOOP_LEGACY_RISE_PROFILE_RULES_VERSION = 'hoop-legacy-rise-profile-v1';

export type HoopLegacyRiseBackground = 'high-school' | 'college' | 'g-league' | 'euroleague';

export const HOOP_LEGACY_RISE_BACKGROUNDS: readonly HoopLegacyRiseBackground[] = [
  'high-school',
  'college',
  'g-league',
  'euroleague',
];

/**
 * Skill groups a background sets together. They follow the existing
 * development focus vocabulary so creation, scouting, and growth share names.
 */
export type HoopLegacyRiseSkillGroup =
  'scoring' | 'shooting' | 'playmaking' | 'defense' | 'rebounding' | 'athleticism';

export const HOOP_LEGACY_RISE_SKILL_GROUPS: readonly HoopLegacyRiseSkillGroup[] = [
  'scoring',
  'shooting',
  'playmaking',
  'defense',
  'rebounding',
  'athleticism',
];

const SKILL_GROUP_RATINGS: Readonly<
  Record<HoopLegacyRiseSkillGroup, readonly HoopLegacyRatingKey[]>
> = {
  scoring: ['insideScoring', 'closeShot', 'midrange'],
  shooting: ['midrange', 'threePoint', 'freeThrow'],
  playmaking: ['ballHandling', 'passing', 'offensiveIq'],
  defense: ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'],
  rebounding: ['offensiveRebound', 'defensiveRebound'],
  athleticism: ['speed', 'strength', 'vertical'],
};

/**
 * Which group each rating belongs to when a path only names a group. A rating
 * may appear in more than one focus group; the first declared group owns the
 * background default so a rating never receives two path adjustments.
 */
const RATING_SKILL_GROUP: Readonly<Record<HoopLegacyRatingKey, HoopLegacyRiseSkillGroup>> = {
  insideScoring: 'scoring',
  closeShot: 'scoring',
  midrange: 'shooting',
  threePoint: 'shooting',
  freeThrow: 'shooting',
  ballHandling: 'playmaking',
  passing: 'playmaking',
  offensiveIq: 'playmaking',
  offensiveRebound: 'rebounding',
  defensiveRebound: 'rebounding',
  perimeterDefense: 'defense',
  interiorDefense: 'defense',
  steal: 'defense',
  block: 'defense',
  defensiveIq: 'defense',
  speed: 'athleticism',
  strength: 'athleticism',
  vertical: 'athleticism',
};

function skillGroupRatings(group: HoopLegacyRiseSkillGroup): readonly HoopLegacyRatingKey[] {
  return SKILL_GROUP_RATINGS[group];
}

/** Readiness is a fraction of each rating's headroom above the free base. */
export interface HoopLegacyRiseBackgroundRules {
  readonly id: HoopLegacyRiseBackground;
  readonly label: string;
  /** Groups the path is furthest along in. */
  readonly readyGroups: readonly HoopLegacyRiseSkillGroup[];
  /** Groups the path leaves raw for the prospect to build in the league. */
  readonly rawGroups: readonly HoopLegacyRiseSkillGroup[];
  /**
   * Readiness share of each group's headroom at the reference age. Ready groups
   * sit near 0.75, raw groups near 0.3, and everything else near 0.5.
   */
  readonly readyShare: number;
  readonly rawShare: number;
  readonly neutralShare: number;
  /** Ages the path supports; high school skews younger, EuroLeague older. */
  readonly ageRange: readonly [number, number];
  /** Scouting confidence label shown before the draft. */
  readonly evidence: 'low' | 'medium' | 'high';
  /** One plain-basketball sentence for the builder and dossier. */
  readonly readinessNote: string;
}

export const HOOP_LEGACY_RISE_BACKGROUND_RULES: Readonly<
  Record<HoopLegacyRiseBackground, HoopLegacyRiseBackgroundRules>
> = Object.freeze({
  'high-school': {
    id: 'high-school',
    label: 'High School',
    readyGroups: ['athleticism'],
    rawGroups: ['playmaking', 'defense'],
    readyShare: 0.55,
    rawShare: 0.22,
    neutralShare: 0.36,
    ageRange: [18, 19] as const,
    evidence: 'low',
    readinessNote:
      'Young with one standout athletic tool and a long runway; secondary skills and scouting evidence are thin.',
  },
  college: {
    id: 'college',
    label: 'College',
    readyGroups: ['shooting', 'defense'],
    rawGroups: ['athleticism'],
    readyShare: 0.7,
    rawShare: 0.4,
    neutralShare: 0.55,
    ageRange: [19, 22] as const,
    evidence: 'high',
    readinessNote:
      'Polished fundamentals inside a defined college role, with the role they played the most reliable part of the profile.',
  },
  'g-league': {
    id: 'g-league',
    label: 'G League',
    readyGroups: ['scoring', 'playmaking'],
    rawGroups: ['defense'],
    readyShare: 0.68,
    rawShare: 0.34,
    neutralShare: 0.5,
    ageRange: [20, 23] as const,
    evidence: 'high',
    readinessNote:
      'Recent evidence against professional size and speed, so NBA role readiness reads clearly while weaknesses are already on film.',
  },
  euroleague: {
    id: 'euroleague',
    label: 'EuroLeague',
    readyGroups: ['shooting', 'playmaking'],
    rawGroups: ['rebounding'],
    readyShare: 0.72,
    rawShare: 0.32,
    neutralShare: 0.55,
    ageRange: [21, 23] as const,
    evidence: 'medium',
    readinessNote:
      'Professional-system habits and a defined skill mix, with more uncertainty when projecting NBA usage and fit.',
  },
});

/** Age turns readiness into a current-rating share and a runway multiplier. */
export interface HoopLegacyRiseAgeRules {
  /** Readiness shift applied across every group; older arrives more ready. */
  readonly readinessShift: number;
  /** Share of the remaining cap a season of growth can reach. */
  readonly runway: number;
}

/**
 * How far above a path baseline each supported starting age can develop. A
 * younger prospect starts lower and owns a longer runway to the same ceiling.
 */
const RUNWAY_CAP_POINTS = 14;

/**
 * A prospect's cap always sits meaningfully above the shared builder ceiling so
 * a sensible build can exceed 90 where the path and position support it.
 */
const READINESS_OFFSET = 12;

/** Versioned path display facts; persisted profiles keep the profile rules version. */
export const HOOP_LEGACY_RISE_PATH_CATALOG_VERSION = 1;

export type HoopLegacyRisePathClassification =
  'amateur' | 'professional-development' | 'professional-overseas';

/** Path facts that do not change with the pinned starting season. */
const RISE_PATH_CLASSIFICATION: Readonly<
  Record<HoopLegacyRiseBackground, HoopLegacyRisePathClassification>
> = Object.freeze({
  'high-school': 'amateur',
  college: 'amateur',
  'g-league': 'professional-development',
  euroleague: 'professional-overseas',
});

/** First season the NBA development league operated as the D-League. */
const NBA_DEVELOPMENT_LEAGUE_FIRST_SEASON = '2001-02';
/** First season it operated as the G League. */
const NBA_G_LEAGUE_FIRST_SEASON = '2017-18';
/** First season the EuroLeague carried its own competition name. */
const EUROLEAGUE_FIRST_SEASON = '2000-01';

function gLeagueDisplayLabel(seasonKey: SeasonKey): string {
  if (seasonKey < NBA_DEVELOPMENT_LEAGUE_FIRST_SEASON) return 'U.S. Minor-League Pro';
  if (seasonKey < NBA_G_LEAGUE_FIRST_SEASON) return 'NBA D-League';
  return 'NBA G League';
}

function euroLeagueDisplayLabel(seasonKey: SeasonKey): string {
  return seasonKey < EUROLEAGUE_FIRST_SEASON ? 'FIBA EuroLeague' : 'EuroLeague';
}

function risePathDisplayLabel(background: HoopLegacyRiseBackground, seasonKey: SeasonKey): string {
  if (background === 'g-league') return gLeagueDisplayLabel(seasonKey);
  if (background === 'euroleague') return euroLeagueDisplayLabel(seasonKey);
  return HOOP_LEGACY_RISE_BACKGROUND_RULES[background].label;
}

export interface HoopLegacyRisePath {
  readonly id: HoopLegacyRiseBackground;
  /** Season-aware display name; the profile keeps the durable bare path name. */
  readonly label: string;
  readonly classification: HoopLegacyRisePathClassification;
  readonly evidence: HoopLegacyRiseBackgroundRules['evidence'];
  readonly readinessNote: string;
}

export interface HoopLegacyRisePathCatalog {
  readonly version: typeof HOOP_LEGACY_RISE_PATH_CATALOG_VERSION;
  /** Pinned starting season the display labels are resolved against. */
  readonly seasonKey: SeasonKey;
  readonly paths: readonly HoopLegacyRisePath[];
}

/**
 * All four draft backgrounds for a save's pinned starting season. A path is
 * represented by the competition name in use that season: the development path
 * is the U.S. minor-league pro background before 2001-02, the NBA D-League
 * through 2016-17, and the NBA G League afterward; the 1999-00 start uses the
 * FIBA EuroLeague name. Every shipped starting season offers all four paths.
 */
export function hoopLegacyRisePathCatalog(seasonKey: SeasonKey): HoopLegacyRisePathCatalog {
  return {
    version: HOOP_LEGACY_RISE_PATH_CATALOG_VERSION,
    seasonKey,
    paths: HOOP_LEGACY_RISE_BACKGROUNDS.map((background) => {
      const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[background];
      return {
        id: background,
        label: risePathDisplayLabel(background, seasonKey),
        classification: RISE_PATH_CLASSIFICATION[background],
        evidence: rules.evidence,
        readinessNote: rules.readinessNote,
      };
    }),
  };
}

export interface HoopLegacyRiseProfileRules {
  readonly rulesVersion: typeof HOOP_LEGACY_RISE_PROFILE_RULES_VERSION;
  /** Cap breakers a standard builder receives. */
  readonly capBreakers: number;
  /** A breaker adds exactly this many points to the chosen attribute cap. */
  readonly capBreakerPoints: number;
  /** Hard ceiling no cap or breaker can exceed. */
  readonly absoluteRatingMaximum: number;
  /** Age rules inside the supported creation window. */
  readonly ageRules: Readonly<Record<number, HoopLegacyRiseAgeRules>>;
  /** Reference age used to document a neutral readiness baseline. */
  readonly referenceAge: number;
}

const AGE_RULES: Readonly<Record<number, HoopLegacyRiseAgeRules>> = Object.freeze({
  18: { readinessShift: -0.06, runway: 0.85 },
  19: { readinessShift: -0.03, runway: 0.75 },
  20: { readinessShift: 0, runway: 0.62 },
  21: { readinessShift: 0.03, runway: 0.5 },
  22: { readinessShift: 0.05, runway: 0.4 },
  23: { readinessShift: 0.07, runway: 0.3 },
});

export const HOOP_LEGACY_RISE_PROFILE_RULES: HoopLegacyRiseProfileRules = Object.freeze({
  rulesVersion: HOOP_LEGACY_RISE_PROFILE_RULES_VERSION,
  capBreakers: 3,
  capBreakerPoints: 1,
  absoluteRatingMaximum: 99,
  ageRules: AGE_RULES,
  referenceAge: 20,
});

export interface HoopLegacyRiseBreakdownInput {
  readonly background: HoopLegacyRiseBackground;
  readonly age: number;
  readonly positions: readonly Position[];
  /** Body informs physical ceilings; a neutral 6'4", 210 lb body when omitted. */
  readonly heightInches?: number;
  readonly weightLbs?: number;
  /** Attribute the prospect leans on; defaults to the path's best ready rating. */
  readonly standoutTool?: HoopLegacyRatingKey;
}

export interface HoopLegacyRiseAttributeCap {
  readonly rating: HoopLegacyRatingKey;
  /** Cap before breakers are applied. */
  readonly base: number;
  /** Cap after breakers; the stored development cap that growth honors. */
  readonly cap: number;
  /** Canonical effective rating the preview, scouting, and draft actually use. */
  readonly effective: number;
  /** Lowest value the builder may enter for this attribute. */
  readonly minimum: number;
  /** Highest value that still lands inside the cap once the frame is applied. */
  readonly maximum: number;
  /** How far above the shared builder base this cap reaches, for display. */
  readonly aboveBase: number;
}

export interface HoopLegacyRiseBackgroundProfile {
  readonly rulesVersion: typeof HOOP_LEGACY_RISE_PROFILE_RULES_VERSION;
  readonly background: HoopLegacyRiseBackground;
  readonly backgroundLabel: string;
  readonly age: number;
  readonly ageRunway: number;
  readonly readinessShift: number;
  readonly evidence: HoopLegacyRiseBackgroundRules['evidence'];
  readonly readinessNote: string;
  /**
   * Effective rating the path and age start each attribute at. It is the
   * canonical current rating before the frame trade-off in `prospect.ts` and
   * before any purchased points, so exactly one owner applies the frame.
   */
  readonly baselineRatings: SimulationRatings;
  /** Pre-breaker development cap per attribute. */
  readonly attributeCaps: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Attribute the path makes the prospect's standout tool. */
  readonly standoutTool: HoopLegacyRatingKey;
  /** Attribute with the most headroom for this path and build. */
  readonly growthFocus: HoopLegacyRatingKey;
}

function ageRuleOf(age: number): HoopLegacyRiseAgeRules {
  const rules = HOOP_LEGACY_RISE_PROFILE_RULES;
  const clamped = Math.round(clamp(age, rules.referenceAge - 2, rules.referenceAge + 3));
  return rules.ageRules[clamped] ?? { readinessShift: 0, runway: 0.5 };
}

function roundClamp(value: number, low: number, high: number): number {
  return Math.round(clamp(value, low, high));
}

/**
 * Position changes skill ceilings where the relationship has a credible
 * basketball explanation: guards carry more on-ball and shooting range, bigs
 * carry more interior defense and strength, and everyone keeps a floor.
 */
const POSITION_CAP_ADJUSTMENT: Readonly<
  Record<Position, Readonly<Partial<Record<HoopLegacyRatingKey, number>>>>
> = {
  PG: {
    threePoint: 4,
    ballHandling: 6,
    passing: 5,
    perimeterDefense: 3,
    speed: 4,
    interiorDefense: -8,
    block: -10,
    offensiveRebound: -8,
    defensiveRebound: -6,
    strength: -6,
  },
  SG: {
    threePoint: 4,
    ballHandling: 3,
    perimeterDefense: 2,
    speed: 3,
    interiorDefense: -6,
    block: -8,
    offensiveRebound: -6,
  },
  SF: {
    midrange: 2,
    threePoint: 2,
    perimeterDefense: 2,
  },
  PF: {
    insideScoring: 3,
    interiorDefense: 4,
    offensiveRebound: 4,
    defensiveRebound: 4,
    strength: 4,
    ballHandling: -4,
    threePoint: -3,
  },
  C: {
    insideScoring: 5,
    interiorDefense: 6,
    block: 6,
    offensiveRebound: 6,
    defensiveRebound: 5,
    strength: 6,
    ballHandling: -8,
    threePoint: -6,
    passing: -4,
    perimeterDefense: -6,
    speed: -4,
  },
};

/** Position adds a small athletic and positional priors shift to readiness. */
const POSITION_READINESS_ADJUSTMENT: Readonly<
  Record<Position, Readonly<Partial<Record<HoopLegacyRatingKey, number>>>>
> = {
  PG: { ballHandling: 0.08, passing: 0.06, speed: 0.06 },
  SG: { threePoint: 0.06, speed: 0.04 },
  SF: {},
  PF: { strength: 0.05, offensiveRebound: 0.05 },
  C: { interiorDefense: 0.07, block: 0.06, strength: 0.06 },
};

function primaryPositionOf(positions: readonly Position[]): Position {
  return positions[0] ?? 'SF';
}

/** Neutral body used when a caller previews a profile before setting size. */
const PROFILE_REFERENCE_HEIGHT_INCHES = 76;
const PROFILE_REFERENCE_LBS_PER_INCH = 2.6;

/**
 * Physical ceilings follow frame: length and mass raise strength and interior
 * defense ceilings while lowering the ceiling for quickness and lift. This is a
 * cap rule only; the effective-rating cost of a frame stays in `prospect.ts`,
 * which is the single place the frame moves a current rating.
 */
function frameRatingAdjustment(
  rating: HoopLegacyRatingKey,
  heightInches: number,
  weightLbs: number,
): number {
  const referenceWeight = Math.round(heightInches * PROFILE_REFERENCE_LBS_PER_INCH);
  const length = heightInches - PROFILE_REFERENCE_HEIGHT_INCHES;
  const mass = weightLbs - referenceWeight;
  if (rating === 'strength' || rating === 'interiorDefense') {
    return Math.round(clamp(length * 0.5 + mass / 12, -8, 8));
  }
  if (rating === 'block') return Math.round(clamp(length * 0.55, -8, 8));
  if (rating === 'offensiveRebound' || rating === 'defensiveRebound') {
    return Math.round(clamp(length * 0.35 + mass / 30, -6, 6));
  }
  if (rating === 'speed' || rating === 'vertical') {
    return Math.round(clamp(-length * 0.45 - mass / 18, -8, 8));
  }
  if (rating === 'perimeterDefense') return Math.round(clamp(-length * 0.3, -6, 6));
  return 0;
}

/** Where the shared builder base sits; readiness is measured above it. */
const READINESS_BASE = 40;

/** Lowest legal current rating for a baseline; a build can still lower it freely. */
const READINESS_FLOOR = 25;

function skillGroupShare(
  group: HoopLegacyRiseSkillGroup,
  background: HoopLegacyRiseBackgroundRules,
): number {
  if (background.readyGroups.includes(group)) return background.readyShare;
  if (background.rawGroups.includes(group)) return background.rawShare;
  return background.neutralShare;
}

/**
 * The standout tool is the leaning attribute itself: the build says what the
 * prospect does best, and every ready-group rating gets a small lift so the
 * stated tool shows up on the sheet. Position decides the default so a guard is
 * not handed a rim-protection tool.
 */
function standoutToolOf(
  requested: HoopLegacyRatingKey | undefined,
  background: HoopLegacyRiseBackgroundRules,
  baselineRatings: SimulationRatings,
): HoopLegacyRatingKey {
  const readyRatings = background.readyGroups.flatMap((group) => skillGroupRatings(group));
  if (requested !== undefined && readyRatings.includes(requested)) return requested;
  return readyRatings.reduce(
    (best, rating) => (baselineRatings[rating] > baselineRatings[best] ? rating : best),
    readyRatings[0] ?? 'threePoint',
  );
}

/**
 * Baselines a background and age produce. The prospect's standout tool is the
 * ready-group rating that best fits the position, and the rest of the profile
 * follows the same readiness share so a path reads as one basketball story.
 */
export function hoopLegacyRiseBackgroundProfile(
  input: HoopLegacyRiseBreakdownInput,
): HoopLegacyRiseBackgroundProfile {
  const background = HOOP_LEGACY_RISE_BACKGROUND_RULES[input.background];
  const age = ageRuleOf(input.age);
  const primary = primaryPositionOf(input.positions);
  const capAdjustment = POSITION_CAP_ADJUSTMENT[primary];
  const readinessAdjustment = POSITION_READINESS_ADJUSTMENT[primary];
  const heightInches = input.heightInches ?? PROFILE_REFERENCE_HEIGHT_INCHES;
  const weightLbs = input.weightLbs ?? Math.round(heightInches * PROFILE_REFERENCE_LBS_PER_INCH);

  const attributeCaps = {} as Record<HoopLegacyRatingKey, number>;
  const baselineRatings = {} as SimulationRatings;
  const headroom = HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum - READINESS_BASE;
  for (const rating of REQUIRED_RATING_KEYS) {
    const group = RATING_SKILL_GROUP[rating];
    const share = clamp(
      skillGroupShare(group, background) + age.readinessShift + (readinessAdjustment[rating] ?? 0),
      0.1,
      0.92,
    );
    const frameDelta = frameRatingAdjustment(rating, heightInches, weightLbs);
    const baseline = roundClamp(
      READINESS_BASE + Math.round(headroom * share * 0.62),
      READINESS_FLOOR,
      HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum,
    );
    baselineRatings[rating] = baseline;
    attributeCaps[rating] = roundClamp(
      baseline +
        Math.round(RUNWAY_CAP_POINTS * age.runway) +
        READINESS_OFFSET +
        (capAdjustment[rating] ?? 0) +
        frameDelta,
      baseline + 1,
      HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum,
    );
  }

  const standoutTool = standoutToolOf(input.standoutTool, background, baselineRatings);
  const growthFocus = REQUIRED_RATING_KEYS.reduce((best, rating) =>
    attributeCaps[rating] - baselineRatings[rating] > attributeCaps[best] - baselineRatings[best]
      ? rating
      : best,
  );

  return {
    rulesVersion: HOOP_LEGACY_RISE_PROFILE_RULES_VERSION,
    background: background.id,
    backgroundLabel: background.label,
    age: input.age,
    ageRunway: age.runway,
    readinessShift: age.readinessShift,
    evidence: background.evidence,
    readinessNote: background.readinessNote,
    baselineRatings,
    attributeCaps,
    standoutTool,
    growthFocus,
  };
}

export type HoopLegacyRiseInputIssueCode =
  | 'background-unknown'
  | 'age-outside-background-range'
  /** The Rise input echoes a starting age that disagrees with the build age. */
  | 'age-mismatch'
  | 'standout-tool-unknown'
  | 'breaker-count'
  | 'breaker-attribute-unknown'
  /** A breaker targets an attribute whose cap cannot take another full point. */
  | 'breaker-at-ceiling';

export interface HoopLegacyRiseInputIssue {
  readonly code: HoopLegacyRiseInputIssueCode;
  readonly field: string;
  readonly message: string;
}

export interface HoopLegacyRiseInput {
  readonly background: HoopLegacyRiseBackground;
  /**
   * Optional echo of the build's starting age. The build age is authoritative;
   * when this is present it must agree so preview, draft fact, and development
   * cannot disagree about how old the prospect was at entry.
   */
  readonly age?: number;
  /** Attribute the prospect leans on; defaults to the path's best ready rating. */
  readonly standoutTool?: HoopLegacyRatingKey;
  /**
   * Cap breakers spent at creation; each adds one point to one attribute cap.
   * Breakers may stack on the same attribute, up to the allocations provided.
   */
  readonly capBreakers?: readonly HoopLegacyRatingKey[];
}

const RISING_KEYS = new Set<string>(REQUIRED_RATING_KEYS);
const RISING_BACKGROUNDS = new Set<string>(HOOP_LEGACY_RISE_BACKGROUNDS);

/** True when the typed input exists at all; legacy Rise builds omit it. */
export function isHoopLegacyRiseInput(value: unknown): value is HoopLegacyRiseInput {
  return typeof value === 'object' && value !== null && 'background' in value;
}

/** Build-level facts the profile and breaker legality depend on. */
export interface HoopLegacyRiseResolutionContext {
  /** Authoritative starting age from the build; the Rise input only echoes it. */
  readonly age?: number;
  readonly heightInches?: number;
  readonly weightLbs?: number;
}

export interface HoopLegacyResolvedRiseInput {
  readonly profile: HoopLegacyRiseBackgroundProfile;
  /** Authoritative starting age shared by preview, draft fact, and development. */
  readonly age: number;
  readonly standoutTool: HoopLegacyRatingKey;
  readonly capBreakers: readonly HoopLegacyRatingKey[];
  readonly issues: readonly HoopLegacyRiseInputIssue[];
  readonly valid: boolean;
}

/**
 * Validates the optional V1.5 Rise input. A missing input resolves to `null`
 * from the caller so fixture records and the current web caller keep working.
 */
export function resolveHoopLegacyRiseInput(
  input: HoopLegacyRiseInput,
  positions: readonly Position[],
  context: HoopLegacyRiseResolutionContext = {},
): HoopLegacyResolvedRiseInput {
  const issues: HoopLegacyRiseInputIssue[] = [];
  const background = RISING_BACKGROUNDS.has(input.background)
    ? HOOP_LEGACY_RISE_BACKGROUND_RULES[input.background]
    : null;
  if (background === null) {
    issues.push({
      code: 'background-unknown',
      field: 'rise.background',
      message: 'Choose High School, College, G League, or EuroLeague.',
    });
  }

  const age = context.age ?? input.age ?? HOOP_LEGACY_RISE_PROFILE_RULES.referenceAge;
  if (input.age !== undefined && context.age !== undefined && input.age !== context.age) {
    issues.push({
      code: 'age-mismatch',
      field: 'rise.age',
      message: `This prospect starts at ${String(context.age)}; the Rise background also lists ${String(input.age)}. Use one starting age.`,
    });
  }
  if (background !== null && age < background.ageRange[0]) {
    issues.push({
      code: 'age-outside-background-range',
      field: 'age',
      message: `${background.label} starts at ${String(background.ageRange[0])} or older.`,
    });
  }
  if (background !== null && age > background.ageRange[1]) {
    issues.push({
      code: 'age-outside-background-range',
      field: 'age',
      message: `${background.label} starts at ${String(background.ageRange[1])} or younger.`,
    });
  }

  const fallback = hoopLegacyRiseBackgroundProfile({
    background: background?.id ?? 'college',
    age,
    positions,
    ...(context.heightInches === undefined ? {} : { heightInches: context.heightInches }),
    ...(context.weightLbs === undefined ? {} : { weightLbs: context.weightLbs }),
  });

  let standoutTool = fallback.standoutTool;
  if (input.standoutTool !== undefined) {
    if (!RISING_KEYS.has(input.standoutTool)) {
      issues.push({
        code: 'standout-tool-unknown',
        field: 'rise.standoutTool',
        message: `${input.standoutTool} is not a basketball attribute.`,
      });
    } else {
      standoutTool = input.standoutTool;
    }
  }

  const capBreakers = [...(input.capBreakers ?? [])];
  if (capBreakers.length > HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers) {
    issues.push({
      code: 'breaker-count',
      field: 'rise.capBreakers',
      message: `A standard build has ${String(HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers)} cap breakers.`,
    });
  }
  const ceiling = HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum;
  const workingCaps: Record<string, number> = { ...fallback.attributeCaps };
  const exhausted = new Set<HoopLegacyRatingKey>();
  for (const rating of capBreakers) {
    if (!RISING_KEYS.has(rating)) {
      issues.push({
        code: 'breaker-attribute-unknown',
        field: 'rise.capBreakers',
        message: `${rating} is not a basketball attribute.`,
      });
      continue;
    }
    const current = workingCaps[rating] ?? ceiling;
    // A point that cannot raise the cap is rejected rather than silently
    // dropped, so a stacked breaker always buys a full point.
    if (current >= ceiling) {
      if (!exhausted.has(rating)) {
        exhausted.add(rating);
        issues.push({
          code: 'breaker-at-ceiling',
          field: 'rise.capBreakers',
          message: `${rating} is already at the ${String(ceiling)} maximum here, so this breaker would not add a point.`,
        });
      }
      continue;
    }
    workingCaps[rating] = current + HOOP_LEGACY_RISE_PROFILE_RULES.capBreakerPoints;
  }

  return {
    profile: fallback,
    age,
    standoutTool,
    capBreakers,
    issues,
    valid: issues.length === 0,
  };
}

/**
 * Caps after breakers. A breaker only raises the stated attribute's cap; it
 * never changes a current rating, an overall, a tendency, or the budget.
 */
export function hoopLegacyRiseAttributeCaps(
  profile: HoopLegacyRiseBackgroundProfile,
  capBreakers: readonly HoopLegacyRatingKey[] = [],
): Readonly<Record<HoopLegacyRatingKey, number>> {
  const caps = { ...profile.attributeCaps };
  for (const rating of capBreakers) {
    if (!RISING_KEYS.has(rating)) continue;
    caps[rating] = Math.min(
      HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum,
      caps[rating] + HOOP_LEGACY_RISE_PROFILE_RULES.capBreakerPoints,
    );
  }
  return caps;
}
