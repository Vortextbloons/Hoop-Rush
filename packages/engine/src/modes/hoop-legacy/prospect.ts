import {
  POSITIONS,
  REQUIRED_RATING_KEYS,
  SIMULATION_TENDENCIES,
  playerIdSchema,
  portraitIdForPlayer,
  portraitIdSchema,
  simulationPlayerSchema,
  type PlayerId,
  type PortraitId,
  type Position,
  type Seed,
  type SimulationPlayer,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { classifyArchetype, type Archetype } from '../../domain/archetypes.ts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng, fnv1a32, hex32, type Rng } from '../../sim/rng.ts';
import {
  HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES,
  HOOP_LEGACY_ORIGIN_STORY_CAP_BREAKER_RULES,
  HOOP_LEGACY_ORIGIN_STORY_CAP_RULES,
  HOOP_LEGACY_RISE_PROFILE_RULES,
  hoopLegacyAttributeCapsFor,
  hoopLegacyRiseAttributeCaps,
  hoopLegacyRiseBackgroundProfile,
  resolveHoopLegacyCapBreakers,
  resolveHoopLegacyRiseInput,
  type HoopLegacyRiseAttributeCap,
  type HoopLegacyRiseBackgroundProfile,
  type HoopLegacyRiseInput,
} from './prospect-profile.ts';
import { findHoopLegacyOriginStory, type HoopLegacyOriginStoryPreset } from './setup.ts';

/** Canonical engine-seeded prospect generation and builder ownership. */
export const HOOP_LEGACY_CREATION_RULES_VERSION = 'hoop-legacy-creation-v2';

/** Frame reference used only to translate body choices into physical trade-offs. */
const PHYSICAL_REFERENCE_HEIGHT_INCHES = 76;
const PHYSICAL_REFERENCE_LBS_PER_INCH = 2.6;
/** Maximum effective-rating change from body choices, per physical rating. */
const PHYSICAL_TRADEOFF_LIMIT = 8;

export type HoopLegacyRatingKey = keyof SimulationRatings;
export type HoopLegacyTendencyKey = keyof SimulationTendencies;

export type HoopLegacyBuildMode = 'rise' | 'lab' | 'origin-stories';

/** The Origin Story a build belongs to, as much as the builder needs to know. */
export interface HoopLegacyOriginStoryRef {
  readonly id: string;
  readonly version: number;
  readonly universeClassification: 'standard' | 'custom';
}

export type HoopLegacyBuildRules =
  | { readonly mode: 'rise' }
  | { readonly mode: 'lab' }
  | {
      readonly mode: 'origin-stories';
      /**
       * The selected story. When present, a standard story is eligible for
       * starting cap breakers and a custom story is not. When absent the
       * builder keeps its legacy behavior and grants no breakers.
       */
      readonly story?: HoopLegacyOriginStoryRef;
    };

export interface HoopLegacyCreationCostStep {
  /** Highest rating point charged at this step, inclusive. */
  readonly upTo: number;
  /** Budget points charged for each point in this band. */
  readonly costPerPoint: number;
}

export interface HoopLegacyCreationRules {
  readonly rulesVersion: typeof HOOP_LEGACY_CREATION_RULES_VERSION;
  /** Total creation points a standard or custom build may spend. */
  readonly budget: number;
  /** Ratings below the base are free; above it they cost budget points. */
  readonly ratingBase: number;
  readonly ratingMinimum: number;
  readonly ratingMaximum: number;
  readonly ageRange: readonly [number, number];
  /**
   * Broad legal height window for any position. Creation legality only: the
   * AI-generated draft class draws from `heightInchesByPosition`, so widening
   * this window never changes a seeded generated prospect.
   */
  readonly heightInchesAbsolute: readonly [number, number];
  /** Typical height window by position; scouting guidance, never a blocker. */
  readonly heightInchesByPosition: Readonly<Record<Position, readonly [number, number]>>;
  /** Typical weight window by height, in pounds per inch; advisory only. */
  readonly weightLbsPerInch: readonly [number, number];
  /** Broad legal weight window for any height. */
  readonly weightLbsAbsolute: readonly [number, number];
  readonly costSteps: readonly HoopLegacyCreationCostStep[];
}

export const HOOP_LEGACY_CREATION_RULES: HoopLegacyCreationRules = Object.freeze({
  rulesVersion: HOOP_LEGACY_CREATION_RULES_VERSION,
  budget: 800,
  ratingBase: 40,
  ratingMinimum: 25,
  ratingMaximum: 90,
  ageRange: [18, 23] as const,
  heightInchesAbsolute: [59, 90] as const,
  heightInchesByPosition: {
    PG: [70, 78] as const,
    SG: [72, 81] as const,
    SF: [74, 84] as const,
    PF: [76, 87] as const,
    C: [78, 90] as const,
  },
  weightLbsPerInch: [2, 3.3] as const,
  weightLbsAbsolute: [120, 400] as const,
  costSteps: [
    { upTo: 59, costPerPoint: 1 },
    { upTo: 69, costPerPoint: 2 },
    { upTo: 79, costPerPoint: 3 },
    { upTo: 89, costPerPoint: 4 },
    { upTo: 99, costPerPoint: 6 },
  ],
});

export interface HoopLegacyBuildInput {
  readonly displayName: string;
  readonly age: number;
  /** Primary position first; one or two playable positions are accepted. */
  readonly positions: readonly Position[];
  readonly heightInches: number;
  readonly weightLbs: number;
  readonly ratings: SimulationRatings;
  /** Optional broad-tendency edits on top of the derived profile. */
  readonly tendencies?: Partial<SimulationTendencies>;
  /** Omit to derive a stable id from the creation seed. */
  readonly playerId?: PlayerId;
  /**
   * V1.5 Rise background, age emphasis, standout tool, and cap breakers. Omit
   * for the legacy builder so existing callers and fixture records still work.
   */
  readonly rise?: HoopLegacyRiseInput;
  /**
   * V1.5 Origin Stories cap-breaker allocation. Present means the caller opted
   * into starting breakers, so an empty allocation is eligible with all slots
   * available. Omit to keep the legacy caller exactly as shipped; the frontend
   * connection is what turns this on.
   */
  readonly originStory?: HoopLegacyOriginStoryInput;
}

export interface HoopLegacyOriginStoryInput {
  /**
   * Cap breakers spent at creation, in input order. Repeats are legal and each
   * entry adds one point to that attribute's development cap only.
   */
  readonly capBreakers?: readonly HoopLegacyRatingKey[];
}

export type HoopLegacyBuildIssueCode =
  | 'name-empty'
  | 'age-out-of-range'
  | 'position-count'
  | 'position-unknown'
  | 'position-duplicate'
  | 'height-out-of-range'
  | 'weight-out-of-range'
  | 'rating-not-integer'
  | 'rating-out-of-range'
  | 'tendency-out-of-range'
  | 'budget-exceeded'
  /** A purchased point cannot raise the effective rating, so it is wasted. */
  | 'rating-cap-exceeded'
  | 'rating-wasted'
  | 'rise-background-unknown'
  | 'rise-age-outside-range'
  | 'rise-age-mismatch'
  | 'rise-standout-tool'
  | 'rise-breaker-count'
  | 'rise-breaker-attribute'
  | 'rise-breaker-at-ceiling'
  /** Only a standard Origin Story receives starting breakers. */
  | 'origin-story-breaker-ineligible'
  | 'origin-story-breaker-count'
  | 'origin-story-breaker-attribute'
  | 'origin-story-breaker-at-ceiling';

export interface HoopLegacyBuildIssue {
  readonly code: HoopLegacyBuildIssueCode;
  /** Field path the builder should point at, for example `ratings.threePoint`. */
  readonly field: string;
  readonly message: string;
}

export interface HoopLegacyBuildAbsoluteBounds {
  readonly heightInches: readonly [number, number];
  readonly weightLbs: readonly [number, number];
}

export interface HoopLegacyPhysicalFrame {
  readonly referenceHeightInches: number;
  readonly referenceWeightLbs: number;
  readonly heightOffsetInches: number;
  readonly weightOffsetLbs: number;
}

export type HoopLegacyPhysicalRatingKey = 'speed' | 'strength' | 'vertical';

export interface HoopLegacyPhysicalTradeoff {
  readonly rating: HoopLegacyPhysicalRatingKey;
  /** The rating the player bought with creation points. */
  readonly purchased: number;
  /** The rating the simulation, scouting, and draft actually use. */
  readonly effective: number;
  /** `effective - purchased`; never larger than the bounded trade-off limit. */
  readonly delta: number;
  readonly reason: string;
}

export type HoopLegacyBuildAdvisoryCode =
  | 'atypical-height'
  | 'atypical-weight'
  /** A purchased point above the effective ceiling would have no effect. */
  | 'wasted-allocation';

export interface HoopLegacyBuildAdvisory {
  readonly code: HoopLegacyBuildAdvisoryCode;
  readonly field: string;
  readonly message: string;
}

interface HoopLegacyBuildPreviewFields {
  readonly valid: boolean;
  readonly issues: readonly HoopLegacyBuildIssue[];
  readonly spent: number;
  /** Effective overall after body trade-offs, matching the created player. */
  readonly overall: number;
  readonly archetype: Archetype;
  readonly positions: readonly Position[];
  readonly ratingsCost: Readonly<Record<HoopLegacyRatingKey, number>>;
  /**
   * Budget pricing per rating, computed from the same cost rules as
   * `ratingsCost`: the cost of the next point and the highest entered value
   * the remaining budget can buy (the legal maximum when unrestricted).
   */
  readonly ratingPricing: Readonly<
    Record<HoopLegacyRatingKey, { readonly nextCost: number; readonly maxAffordable: number }>
  >;
  /** Per-attribute development cap; the global cap when no Rise input is given. */
  readonly ratingsCap: Readonly<Record<HoopLegacyRatingKey, number>>;
  /**
   * Legal value range per attribute, in the same units the builder enters and
   * `ratingsCap` is enforced on. `maximum` already accounts for the frame.
   */
  readonly ratingLimits: Readonly<
    Record<HoopLegacyRatingKey, { readonly minimum: number; readonly maximum: number }>
  >;
  /** The broad legal body bounds the builder should expose. */
  readonly absoluteBounds: HoopLegacyBuildAbsoluteBounds;
  /** Typical height window for the primary position; advisory only. */
  readonly advisoryHeightRange: readonly [number, number];
  /** Typical weight window for this height; advisory only. */
  readonly advisoryWeightRange: readonly [number, number];
  /** Kept as a compatibility alias for the advisory weight window. */
  readonly weightRange: readonly [number, number];
  /** Ratings exactly as purchased, before body trade-offs. */
  readonly purchasedRatings: SimulationRatings;
  /** Ratings the created prospect, scouting, and draft use. */
  readonly effectiveRatings: SimulationRatings;
  /** Exact effective-minus-purchased delta for every rating; zero when unaffected. */
  readonly ratingDeltas: Readonly<Record<HoopLegacyRatingKey, number>>;
  readonly physicalFrame: HoopLegacyPhysicalFrame;
  /** Nonzero body trade-offs with a plain-basketball explanation. */
  readonly physicalTradeoffs: readonly HoopLegacyPhysicalTradeoff[];
  /** Non-blocking size guidance; confirmation depends on `issues` only. */
  readonly advisories: readonly HoopLegacyBuildAdvisory[];
  readonly tendencies: SimulationTendencies;
  /** Present only when the build opts into the V1.5 Rise profile. */
  readonly rise: HoopLegacyRisePreview | null;
  /** Present only when the build opts into the V1.5 Origin Stories breakers. */
  readonly originStory: HoopLegacyOriginStoryPreview | null;
}

export interface HoopLegacyRisePreview {
  readonly rulesVersion: HoopLegacyRiseBackgroundProfile['rulesVersion'];
  readonly background: HoopLegacyRiseBackgroundProfile['background'];
  readonly backgroundLabel: string;
  readonly age: number;
  /** Share of remaining headroom a season of growth can reach. */
  readonly ageRunway: number;
  readonly evidence: HoopLegacyRiseBackgroundProfile['evidence'];
  readonly readinessNote: string;
  /**
   * Starting rating per attribute before the frame trade-off. The effective
   * starting profile is `effectiveBaseline`, which is what the preview, scouting,
   * and simulation use and what creation charges from.
   */
  readonly baselineRatings: SimulationRatings;
  /** Effective starting rating per attribute after the frame is applied once. */
  readonly effectiveBaseline: SimulationRatings;
  /** Current rating and cap for each attribute, for a single comparison table. */
  readonly attributes: readonly HoopLegacyRiseAttributeCap[];
  readonly standoutTool: HoopLegacyRatingKey;
  readonly growthFocus: HoopLegacyRatingKey;
  /** Breakers actually spent, in input order. */
  readonly capBreakers: readonly HoopLegacyRatingKey[];
  readonly capBreakersRemaining: number;
}

/**
 * Origin Stories starting breakers. Each standard story gets per-attribute
 * ceilings from its authored position, frame, starting ratings, and standout
 * skill; breakers raise individual caps by one point. Current ratings,
 * effective ratings, overall, tendencies, and budget never move.
 */
export interface HoopLegacyOriginStoryPreview {
  readonly rulesVersion: typeof HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.rulesVersion;
  readonly storyId: string | null;
  /** The authored skill the story's ceilings lean on; null when ineligible. */
  readonly standoutTool: HoopLegacyRatingKey | null;
  /** True only for a standard story; a custom story never receives breakers. */
  readonly eligible: boolean;
  /** The cap each attribute starts from before breakers. */
  readonly baseCaps: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Cap after breakers; the stored development cap that growth honors. */
  readonly caps: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Breakers actually spent, in input order. */
  readonly capBreakers: readonly HoopLegacyRatingKey[];
  readonly capBreakersAvailable: number;
  readonly capBreakersRemaining: number;
  readonly pointCost: number;
  readonly inputIssues: readonly HoopLegacyBuildIssue[];
}

export interface HoopLegacyBuildPreview extends HoopLegacyBuildPreviewFields {
  readonly budgetPolicy: 'standard';
  readonly budget: number;
  /** Budget left; negative values are possible only on an invalid preview. */
  readonly remaining: number;
}

export interface HoopLegacyUnrestrictedBuildPreview extends HoopLegacyBuildPreviewFields {
  readonly budgetPolicy: 'unrestricted';
  readonly budget: null;
  readonly remaining: null;
}

export class HoopLegacyBuildError extends Error {
  readonly issues: readonly HoopLegacyBuildIssue[];

  constructor(issues: readonly HoopLegacyBuildIssue[]) {
    super(
      `hoop legacy build is invalid: ${issues.map((issue) => `${issue.field} (${issue.code})`).join(', ')}`,
    );
    this.name = 'HoopLegacyBuildError';
    this.issues = issues;
  }
}

export interface HoopLegacyProspect {
  readonly prospectId: PlayerId;
  readonly player: SimulationPlayer;
  readonly age: number;
  readonly overall: number;
  /**
   * Hidden development ceiling used by draft AI and later progression. It is
   * never shown directly; scouting exposes an estimate range instead.
   */
  readonly truePotentialOverall: number;
  readonly archetype: Archetype;
  readonly seed: Seed;
  /**
   * Explicit builder-chosen primary position: the first position of the build
   * input, validated as a member of the canonical playable set above. The
   * playable set keeps canonical order, so without this fact a primary SG
   * with a PG secondary is indistinguishable from a PG primary after a save.
   * Absent only on prospects read from saves written before the fact existed;
   * readers then use the legacy fallback in `resolveHoopLegacyPrimaryPosition`.
   */
  readonly primaryPosition?: Position;
  /**
   * Per-attribute development caps from a V1.5 Rise build. Absent for legacy
   * builds and generated prospects, where the overall ceiling still governs.
   */
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Rise background, age, standout tool, and breakers, when the build carries them. */
  readonly riseProfile?: HoopLegacyRiseProfileFact;
  /**
   * Origin Stories starting breakers, when the build opted into them. Absent for
   * a legacy story build, a generated prospect, and every earlier save.
   */
  readonly originStoryProfile?: HoopLegacyOriginStoryProfileFact;
  /**
   * Permanent portrait assignment. Creation always sets it; it stays optional
   * here because prospects read from saves written before portraits shipped
   * have no recorded value. Use `assignedPortraitId` for a stable fallback.
   */
  readonly portraitId?: PortraitId;
}

export interface HoopLegacyBuildPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly build: HoopLegacyBuildInput;
}

/** Position weights used for the creation and draft overall estimate. */
const POSITION_RATING_WEIGHTS: Readonly<
  Record<Position, Readonly<Record<HoopLegacyRatingKey, number>>>
> = {
  PG: {
    insideScoring: 0.8,
    closeShot: 0.8,
    midrange: 1,
    threePoint: 1.2,
    freeThrow: 1,
    ballHandling: 1.3,
    passing: 1.1,
    offensiveIq: 1.1,
    offensiveRebound: 0.5,
    defensiveRebound: 0.6,
    perimeterDefense: 1,
    interiorDefense: 0.5,
    steal: 0.9,
    block: 0.4,
    defensiveIq: 1,
    speed: 1.2,
    strength: 0.7,
    vertical: 0.9,
  },
  SG: {
    insideScoring: 0.8,
    closeShot: 0.8,
    midrange: 1,
    threePoint: 1.25,
    freeThrow: 1,
    ballHandling: 1.2,
    passing: 1,
    offensiveIq: 1.1,
    offensiveRebound: 0.5,
    defensiveRebound: 0.6,
    perimeterDefense: 1.05,
    interiorDefense: 0.5,
    steal: 0.9,
    block: 0.4,
    defensiveIq: 1,
    speed: 1.2,
    strength: 0.75,
    vertical: 0.95,
  },
  SF: {
    insideScoring: 0.9,
    closeShot: 0.9,
    midrange: 1,
    threePoint: 1.15,
    freeThrow: 0.95,
    ballHandling: 1,
    passing: 0.95,
    offensiveIq: 1.05,
    offensiveRebound: 0.7,
    defensiveRebound: 0.8,
    perimeterDefense: 1.1,
    interiorDefense: 0.7,
    steal: 0.85,
    block: 0.55,
    defensiveIq: 1.05,
    speed: 1.1,
    strength: 0.9,
    vertical: 0.95,
  },
  PF: {
    insideScoring: 1.05,
    closeShot: 1,
    midrange: 0.9,
    threePoint: 0.95,
    freeThrow: 0.85,
    ballHandling: 0.8,
    passing: 0.8,
    offensiveIq: 1,
    offensiveRebound: 0.95,
    defensiveRebound: 1.05,
    perimeterDefense: 0.85,
    interiorDefense: 1.05,
    steal: 0.7,
    block: 0.8,
    defensiveIq: 1.05,
    speed: 0.95,
    strength: 1.1,
    vertical: 0.9,
  },
  C: {
    insideScoring: 1.1,
    closeShot: 1.05,
    midrange: 0.75,
    threePoint: 0.7,
    freeThrow: 0.8,
    ballHandling: 0.65,
    passing: 0.75,
    offensiveIq: 1,
    offensiveRebound: 1.1,
    defensiveRebound: 1.2,
    perimeterDefense: 0.7,
    interiorDefense: 1.25,
    steal: 0.6,
    block: 1.1,
    defensiveIq: 1.1,
    speed: 0.85,
    strength: 1.2,
    vertical: 0.95,
  },
};

const POSITION_SET = new Set<string>(POSITIONS);

function roundClamp(value: number, low: number, high: number): number {
  return Math.round(clamp(value, low, high));
}

function costPerPoint(rating: number): number {
  for (const step of HOOP_LEGACY_CREATION_RULES.costSteps) {
    if (rating <= step.upTo) return step.costPerPoint;
  }
  return (
    HOOP_LEGACY_CREATION_RULES.costSteps[HOOP_LEGACY_CREATION_RULES.costSteps.length - 1]
      ?.costPerPoint ?? 0
  );
}

/** Progressive budget cost of raising one rating from the free base. */
export function hoopLegacyRatingCost(value: number): number {
  const rules = HOOP_LEGACY_CREATION_RULES;
  const target = Math.round(
    clamp(value, rules.ratingMinimum, HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum),
  );
  let cost = 0;
  for (let rating = rules.ratingBase + 1; rating <= target; rating += 1) {
    cost += costPerPoint(rating);
  }
  return cost;
}

/** Budget cost of the next point above the current rating; zero at the cap. */
export function hoopLegacyRatingPointCost(currentValue: number): number {
  const rules = HOOP_LEGACY_CREATION_RULES;
  if (currentValue >= rules.ratingMaximum) return 0;
  const next = Math.round(currentValue) + 1;
  if (next <= rules.ratingBase) return 0;
  return costPerPoint(next);
}

/**
 * Every rating shares the global cap. The height parameter is retained for
 * callers written against the old physical cap, but it no longer changes the
 * result: body choices are expressed as effective-rating trade-offs instead.
 */
export function hoopLegacyRatingCap(_rating: HoopLegacyRatingKey, _heightInches?: number): number {
  void _rating;
  void _heightInches;
  return HOOP_LEGACY_CREATION_RULES.ratingMaximum;
}

/**
 * Typical weight range for a height. This is scouting guidance and generated
 * prospect distribution control, not a creation rule that can block a build.
 */
export function hoopLegacyWeightRange(heightInches: number): readonly [number, number] {
  const rules = HOOP_LEGACY_CREATION_RULES;
  const lower = Math.round(heightInches * rules.weightLbsPerInch[0]);
  const upper = Math.round(heightInches * rules.weightLbsPerInch[1]);
  return [Math.max(rules.weightLbsAbsolute[0], lower), Math.min(rules.weightLbsAbsolute[1], upper)];
}

interface PhysicalRatingDelta {
  readonly rating: HoopLegacyPhysicalRatingKey;
  readonly delta: number;
}

interface HoopLegacyPhysicalProfile {
  readonly frame: HoopLegacyPhysicalFrame;
  readonly deltas: Readonly<Record<HoopLegacyRatingKey, number>>;
  readonly tradeoffs: readonly {
    readonly rating: HoopLegacyPhysicalRatingKey;
    readonly delta: number;
  }[];
}

function physicalTradeoffReason(
  rating: HoopLegacyPhysicalRatingKey,
  delta: number,
  frame: HoopLegacyPhysicalFrame,
): string {
  const factors: string[] = [];
  if (rating === 'strength' || rating === 'speed') {
    if (frame.heightOffsetInches > 0) {
      factors.push(`${String(frame.heightOffsetInches)} in of length`);
    } else if (frame.heightOffsetInches < 0) {
      factors.push(`${String(-frame.heightOffsetInches)} in of shorter frame`);
    }
  }
  if (frame.weightOffsetLbs > 0) {
    factors.push(`${String(frame.weightOffsetLbs)} lb over the frame reference`);
  } else if (frame.weightOffsetLbs < 0) {
    factors.push(`${String(-frame.weightOffsetLbs)} lb under the frame reference`);
  }
  const verb = delta > 0 ? 'adds' : 'costs';
  return `${factors.join(' and ')} ${verb} ${String(Math.abs(delta))} ${rating}.`;
}

/**
 * Concrete body trade-offs. A tall or heavy frame keeps its legal ratings but
 * gains contact strength and interior leverage while giving up quickness or
 * lift. Lighter and shorter frames return less than the strength they give up,
 * so an extreme body cannot dominate the rating sheet for free.
 */
function hoopLegacyPhysicalProfile(
  heightInches: number,
  weightLbs: number,
): HoopLegacyPhysicalProfile {
  const referenceWeightLbs = Math.round(heightInches * PHYSICAL_REFERENCE_LBS_PER_INCH);
  const frame: HoopLegacyPhysicalFrame = {
    referenceHeightInches: PHYSICAL_REFERENCE_HEIGHT_INCHES,
    referenceWeightLbs,
    heightOffsetInches: heightInches - PHYSICAL_REFERENCE_HEIGHT_INCHES,
    weightOffsetLbs: weightLbs - referenceWeightLbs,
  };
  const contributions: PhysicalRatingDelta[] = [];
  const length = roundClamp(frame.heightOffsetInches * 0.45, -6, 6);
  if (length !== 0) {
    contributions.push({ rating: 'strength', delta: length });
    contributions.push({ rating: 'speed', delta: -length });
  }
  if (frame.weightOffsetLbs >= 0) {
    const mass = roundClamp(frame.weightOffsetLbs / 12, 0, 6);
    const pace = roundClamp(frame.weightOffsetLbs / 15, 0, 6);
    if (mass !== 0) {
      contributions.push({ rating: 'strength', delta: mass });
      contributions.push({ rating: 'vertical', delta: -mass });
    }
    if (pace !== 0) contributions.push({ rating: 'speed', delta: -pace });
  } else {
    const loss = roundClamp(-frame.weightOffsetLbs / 14, 0, 6);
    if (loss !== 0) {
      contributions.push({ rating: 'strength', delta: -loss });
      const gain = Math.floor(loss / 3);
      if (gain !== 0) {
        contributions.push({ rating: 'speed', delta: gain });
        contributions.push({ rating: 'vertical', delta: gain });
      }
    }
  }

  const totals = { speed: 0, strength: 0, vertical: 0 };
  for (const contribution of contributions) {
    totals[contribution.rating] += contribution.delta;
  }
  const deltas = {} as Record<HoopLegacyRatingKey, number>;
  for (const key of REQUIRED_RATING_KEYS) deltas[key] = 0;
  const tradeoffs: Array<{ rating: HoopLegacyPhysicalRatingKey; delta: number }> = [];
  for (const rating of ['strength', 'speed', 'vertical'] as const) {
    const delta = clamp(totals[rating], -PHYSICAL_TRADEOFF_LIMIT, PHYSICAL_TRADEOFF_LIMIT);
    deltas[rating] = delta;
    if (delta !== 0) tradeoffs.push({ rating, delta });
  }
  return { frame, deltas, tradeoffs };
}

function effectiveRatingsOf(
  purchased: SimulationRatings,
  deltas: Readonly<Record<HoopLegacyRatingKey, number>>,
  ceiling: number = HOOP_LEGACY_CREATION_RULES.ratingMaximum,
): SimulationRatings {
  const effective = {} as SimulationRatings;
  for (const key of REQUIRED_RATING_KEYS) {
    effective[key] = Math.round(clamp(purchased[key] + deltas[key], 1, ceiling));
  }
  return effective;
}

/** Plays one or two positions, deduplicated and sorted for the canonical shape. */
export function normalizeHoopLegacyPositions(positions: readonly Position[]): Position[] {
  return [...new Set(positions)].sort();
}

/**
 * The athlete's primary position for preference and advice reads. An explicit
 * saved primary wins when it is a member of the playable set. Saves written
 * before the primary was recorded have no reliably saved primary (the
 * canonical sort already discarded the builder's order), so they keep the
 * legacy fallback: the first canonical playable position, exactly the shipped
 * behavior. A one-position athlete resolves to that position either way.
 */
export function resolveHoopLegacyPrimaryPosition(
  positions: readonly Position[],
  primaryPosition?: Position,
): Position | undefined {
  if (primaryPosition !== undefined && positions.includes(primaryPosition)) {
    return primaryPosition;
  }
  return positions[0];
}

/** Position-weighted overall estimate; basketball rules still live in ratings. */
export function hoopLegacyOverallOf(
  ratings: SimulationRatings,
  positions: readonly Position[],
): number {
  const eligible = positions.filter((position) => POSITION_SET.has(position));
  const weightsFor = eligible.length > 0 ? eligible : (['SF'] as const);
  let weighted = 0;
  let totalWeight = 0;
  for (const key of REQUIRED_RATING_KEYS) {
    let weight = 0;
    for (const position of weightsFor) {
      weight += POSITION_RATING_WEIGHTS[position][key];
    }
    weight /= weightsFor.length;
    weighted += ratings[key] * weight;
    totalWeight += weight;
  }
  return roundClamp(weighted / Math.max(1, totalWeight), 0, 100);
}

/**
 * Broad tendencies are derived from the canonical ratings and positions, then
 * classified by the existing archetype owner. This keeps a custom build and a
 * generated prospect on the same basketball vocabulary.
 */
export function deriveHoopLegacyTendencies(
  ratings: SimulationRatings,
  positions: readonly Position[],
  overrides: Partial<SimulationTendencies> = {},
): SimulationTendencies {
  const primary = positions[0] ?? 'SF';
  const guard = primary === 'PG' || primary === 'SG';
  const wing = primary === 'SF';
  const big = primary === 'PF' || primary === 'C';
  const center = primary === 'C';
  const creation =
    (ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25) / 100;
  const usage = roundClamp(
    8 +
      creation * 20 +
      (guard ? 2 : 0) +
      (wing ? 1 : 0) -
      (big ? 3 : 0) +
      Math.max(0, creation - 0.65) * 80,
    10,
    34,
  );
  const threePointRate = roundClamp(
    (ratings.threePoint - 40) * 0.7 + (guard || wing ? 8 : 0),
    2,
    50,
  );
  const rimFrequency = roundClamp(
    ratings.insideScoring * 0.35 + (center ? 15 : big ? 8 : 0),
    10,
    60,
  );
  const passRate = roundClamp(ratings.passing * 0.16 - 2 + (primary === 'PG' ? 4 : 0), 4, 45);
  const derived: SimulationTendencies = {
    ...SIMULATION_TENDENCIES,
    usageRate: usage,
    passRate,
    shotRate: roundClamp(usage * 1.1 + 5, 10, 45),
    driveRate: roundClamp(((ratings.speed + ratings.ballHandling) / 2) * 0.2, 8, 35),
    postUpRate: roundClamp(ratings.insideScoring * (big ? 0.25 : 0.05), 2, 30),
    rimFrequency,
    shortMidFrequency: roundClamp(ratings.midrange * 0.2, 5, 30),
    longMidFrequency: roundClamp(ratings.midrange * 0.15, 5, 25),
    cornerThreeFrequency: roundClamp(threePointRate * 0.4, 0, 25),
    aboveBreakThreeFrequency: roundClamp(threePointRate * 0.6, 0, 35),
    threePointRate,
    freeThrowRate: roundClamp(ratings.insideScoring * 0.18 + ratings.strength * 0.05, 10, 35),
    turnoverRate: roundClamp(14 - ratings.ballHandling * 0.05 + usage * 0.08, 8, 22),
    isolationRate: roundClamp(usage * 0.45, 3, 25),
    pickAndRollBallHandlerRate: roundClamp(
      ratings.ballHandling * 0.25 + (primary === 'PG' ? 10 : 0),
      3,
      40,
    ),
    pickAndRollRollManRate: roundClamp(ratings.insideScoring * 0.25 + (center ? 12 : 0), 2, 35),
    spotUpRate: roundClamp(ratings.threePoint * 0.25, 3, 40),
    transitionRate: roundClamp(ratings.speed * 0.2, 5, 30),
    cutRate: roundClamp(((ratings.speed + ratings.insideScoring) / 2) * 0.15, 4, 30),
    foulRate: roundClamp((100 - ratings.defensiveIq) * 0.08 + 4, 2, 18),
    stealAttemptRate: roundClamp(ratings.steal * 0.12, 2, 20),
    blockAttemptRate: roundClamp(ratings.block * 0.12 + (center ? 4 : 0), 2, 20),
    crashOffensiveGlassRate: roundClamp(ratings.offensiveRebound * 0.2, 2, 30),
  };
  for (const [key, value] of Object.entries(overrides) as Array<
    [HoopLegacyTendencyKey, number | undefined]
  >) {
    if (value === undefined) continue;
    derived[key] = value;
  }
  return derived;
}

interface HoopLegacyRiseBuildPreview extends HoopLegacyRisePreview {
  readonly caps: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Effective starting rating per attribute after the frame is applied once. */
  readonly effectiveBaseline: SimulationRatings;
  readonly inputIssues: readonly {
    code: HoopLegacyBuildIssueCode;
    field: string;
    message: string;
  }[];
}

/** Maps a Rise input issue onto the builder's issue vocabulary. */
function riseIssueCodeOf(code: string): HoopLegacyBuildIssueCode {
  switch (code) {
    case 'age-outside-background-range':
      return 'rise-age-outside-range';
    case 'age-mismatch':
      return 'rise-age-mismatch';
    case 'standout-tool-unknown':
      return 'rise-standout-tool';
    case 'breaker-count':
      return 'rise-breaker-count';
    case 'breaker-attribute-unknown':
      return 'rise-breaker-attribute';
    case 'breaker-at-ceiling':
      return 'rise-breaker-at-ceiling';
    default:
      return 'rise-background-unknown';
  }
}

function buildRisePreview(input: {
  readonly input: HoopLegacyRiseInput;
  /** Authoritative starting age from the build; the Rise echo never overrides it. */
  readonly age: number;
  readonly positions: readonly Position[];
  readonly heightInches: number;
  readonly weightLbs: number;
}): HoopLegacyRiseBuildPreview {
  const resolved = resolveHoopLegacyRiseInput(input.input, input.positions, {
    age: input.age,
    heightInches: input.heightInches,
    weightLbs: input.weightLbs,
  });
  const profile = hoopLegacyRiseBackgroundProfile({
    background: resolved.profile.background,
    age: resolved.age,
    positions: input.positions,
    heightInches: input.heightInches,
    weightLbs: input.weightLbs,
    ...(input.input.standoutTool === undefined ? {} : { standoutTool: resolved.standoutTool }),
  });
  const caps = hoopLegacyRiseAttributeCaps(profile, resolved.capBreakers);
  const physical = hoopLegacyPhysicalProfile(input.heightInches, input.weightLbs);
  const effectiveBaseline = effectiveRatingsOf(
    profile.baselineRatings,
    physical.deltas,
    HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum,
  );
  const minimum = HOOP_LEGACY_CREATION_RULES.ratingMinimum;
  const ceiling = HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum;
  return {
    rulesVersion: profile.rulesVersion,
    background: profile.background,
    backgroundLabel: profile.backgroundLabel,
    age: resolved.age,
    ageRunway: profile.ageRunway,
    evidence: profile.evidence,
    readinessNote: profile.readinessNote,
    baselineRatings: profile.baselineRatings,
    attributes: REQUIRED_RATING_KEYS.map((rating) => ({
      rating,
      base: profile.attributeCaps[rating],
      cap: caps[rating],
      effective: effectiveBaseline[rating],
      minimum,
      maximum: roundClamp(caps[rating] - physical.deltas[rating], minimum, ceiling),
      aboveBase: profile.attributeCaps[rating] - HOOP_LEGACY_CREATION_RULES.ratingMaximum,
    })),
    standoutTool: resolved.standoutTool,
    growthFocus: profile.growthFocus,
    capBreakers: resolved.capBreakers,
    capBreakersRemaining: HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers - resolved.capBreakers.length,
    caps,
    effectiveBaseline,
    inputIssues: resolved.issues.map((issue) => ({
      code: riseIssueCodeOf(issue.code),
      field: issue.field,
      message: issue.message,
    })),
  };
}

/** Maps a shared allocation issue onto the Origin Stories issue vocabulary. */
function originStoryIssueCodeOf(code: string): HoopLegacyBuildIssueCode {
  switch (code) {
    case 'breaker-count':
      return 'origin-story-breaker-count';
    case 'breaker-attribute-unknown':
      return 'origin-story-breaker-attribute';
    case 'breaker-at-ceiling':
      return 'origin-story-breaker-at-ceiling';
    default:
      return 'origin-story-breaker-count';
  }
}

/**
 * Per-attribute Origin Stories ceilings from the resolved authored story. The
 * authored starting ratings, position, frame, and standout skill are the only
 * inputs; a draft cannot supply its own standout or cap data. Each cap admits
 * the authored effective rating and leaves at least the configured headroom.
 */
function originStoryCaps(
  authored: HoopLegacyOriginStoryPreset,
): Record<HoopLegacyRatingKey, number> {
  const build = authored.build;
  const physical = hoopLegacyPhysicalProfile(build.heightInches, build.weightLbs);
  const authoredEffective = effectiveRatingsOf(
    build.ratings,
    physical.deltas,
    HOOP_LEGACY_CREATION_RULES.ratingMaximum,
  );
  const computed = hoopLegacyAttributeCapsFor({
    anchorRatings: build.ratings,
    growthPoints: HOOP_LEGACY_ORIGIN_STORY_CAP_RULES.growthRunwayPoints,
    positions: build.positions,
    heightInches: build.heightInches,
    weightLbs: build.weightLbs,
    standoutTool: authored.standoutTool,
    standoutBonus: HOOP_LEGACY_ORIGIN_STORY_CAP_RULES.standoutBonusPoints,
    minimumHeadroom: HOOP_LEGACY_ORIGIN_STORY_CAP_RULES.minimumHeadroomPoints,
  });
  const caps = {} as Record<HoopLegacyRatingKey, number>;
  for (const rating of REQUIRED_RATING_KEYS) {
    caps[rating] = Math.max(
      computed[rating],
      Math.min(
        authoredEffective[rating] + HOOP_LEGACY_ORIGIN_STORY_CAP_RULES.minimumHeadroomPoints,
        HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.absoluteRatingMaximum,
      ),
    );
  }
  return caps;
}

/** Legacy per-attribute creation cap used when a build grants no story breakers. */
function originStoryBaseCaps(): Record<HoopLegacyRatingKey, number> {
  const caps = {} as Record<HoopLegacyRatingKey, number>;
  for (const key of REQUIRED_RATING_KEYS) caps[key] = hoopLegacyRatingCap(key);
  return caps;
}

function buildOriginStoryPreview(input: {
  readonly input: HoopLegacyOriginStoryInput;
  readonly mode: HoopLegacyBuildMode;
  readonly story: HoopLegacyOriginStoryRef | undefined;
  /** A Rise build keeps the Rise caps; the two systems never both apply. */
  readonly riseActive: boolean;
}): HoopLegacyOriginStoryPreview {
  const story = input.story;
  const requested = [...(input.input.capBreakers ?? [])];
  const legacyCaps = originStoryBaseCaps();

  let ineligibleMessage: string | null = null;
  let authored: HoopLegacyOriginStoryPreset | undefined;
  if (input.riseActive) {
    ineligibleMessage =
      'A Rise build already receives its own starting breakers; an Origin Story allocation cannot also apply.';
  } else if (input.mode === 'lab') {
    ineligibleMessage = 'The Lab does not receive starting cap breakers.';
  } else if (input.mode !== 'origin-stories' || story === undefined) {
    ineligibleMessage =
      'Origin Story cap breakers need the selected standard story; this build grants none.';
  } else if (story.universeClassification !== 'standard') {
    ineligibleMessage = `${story.id} is a custom story, so it does not receive starting cap breakers.`;
  } else {
    authored = findHoopLegacyOriginStory(story.id);
    if (authored === undefined) {
      ineligibleMessage = `${story.id} is not a shipped standard story, so it receives no starting cap breakers.`;
    } else if (authored.universeClassification !== 'standard') {
      ineligibleMessage = `${authored.id} is a custom story, so it does not receive starting cap breakers.`;
    }
  }

  if (ineligibleMessage !== null || authored === undefined) {
    // Opting in with nothing allocated is inert rather than an error; a real
    // allocation on an ineligible entry is rejected so no breaker is wasted.
    const issues: HoopLegacyBuildIssue[] =
      requested.length === 0
        ? []
        : [
            {
              code: 'origin-story-breaker-ineligible',
              field: HOOP_LEGACY_ORIGIN_STORY_CAP_BREAKER_RULES.field,
              message: ineligibleMessage ?? 'This build does not receive starting cap breakers.',
            },
          ];
    return {
      rulesVersion: HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.rulesVersion,
      storyId: story?.id ?? null,
      standoutTool: null,
      eligible: false,
      baseCaps: legacyCaps,
      caps: legacyCaps,
      capBreakers: [],
      capBreakersAvailable: 0,
      capBreakersRemaining: 0,
      pointCost: HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakerPoints,
      inputIssues: issues,
    };
  }

  const baseCaps = originStoryCaps(authored);
  const allocation = resolveHoopLegacyCapBreakers(
    requested,
    baseCaps,
    HOOP_LEGACY_ORIGIN_STORY_CAP_BREAKER_RULES,
  );
  const available = HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakers;
  return {
    rulesVersion: HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.rulesVersion,
    storyId: authored.id,
    standoutTool: authored.standoutTool,
    eligible: true,
    baseCaps,
    caps: allocation.caps,
    capBreakers: allocation.capBreakers,
    capBreakersAvailable: available,
    capBreakersRemaining: Math.max(0, available - allocation.capBreakers.length),
    pointCost: HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakerPoints,
    inputIssues: allocation.issues.map((issue) => ({
      code: originStoryIssueCodeOf(issue.code),
      field: issue.field,
      message: issue.message,
    })),
  };
}

function previewPlayer(
  ratings: SimulationRatings,
  tendencies: SimulationTendencies,
  positions: readonly Position[],
  heightInches: number,
  weightLbs: number,
): SimulationPlayer {
  return {
    playerId: playerIdSchema.parse('p-hl-build-preview'),
    displayName: 'Build Preview',
    positions: normalizeHoopLegacyPositions(positions.length > 0 ? positions : ['SF']),
    heightInches,
    weightLbs,
    ratings,
    tendencies,
  };
}

export function previewHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules & { readonly mode: 'lab' },
): HoopLegacyUnrestrictedBuildPreview;
export function previewHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules & { readonly mode: 'rise' | 'origin-stories' },
): HoopLegacyBuildPreview;
export function previewHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules,
): HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview;
export function previewHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules?: HoopLegacyBuildRules & { readonly mode: 'rise' | 'origin-stories' },
): HoopLegacyBuildPreview;
export function previewHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  buildRules: HoopLegacyBuildRules = { mode: 'rise' },
): HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview {
  const rules = HOOP_LEGACY_CREATION_RULES;
  const issues: HoopLegacyBuildIssue[] = [];
  const playablePositions = [...new Set(input.positions)];
  const normalizedPositions = normalizeHoopLegacyPositions(input.positions);
  const height = input.heightInches;
  const weight = input.weightLbs;

  if (input.displayName.trim().length === 0) {
    issues.push({ code: 'name-empty', field: 'displayName', message: 'Enter a player name.' });
  }
  if (
    !Number.isInteger(input.age) ||
    input.age < rules.ageRange[0] ||
    input.age > rules.ageRange[1]
  ) {
    issues.push({
      code: 'age-out-of-range',
      field: 'age',
      message: `Age must be a whole number from ${String(rules.ageRange[0])} to ${String(rules.ageRange[1])}.`,
    });
  }
  if (input.positions.length < 1 || input.positions.length > 2) {
    issues.push({
      code: 'position-count',
      field: 'positions',
      message: 'Choose one primary position and at most one secondary position.',
    });
  }
  for (const position of input.positions) {
    if (!POSITION_SET.has(position)) {
      issues.push({
        code: 'position-unknown',
        field: 'positions',
        message: `${position} is not a canonical position.`,
      });
    }
  }
  if (normalizedPositions.length !== input.positions.length) {
    issues.push({
      code: 'position-duplicate',
      field: 'positions',
      message: 'Choose each position only once.',
    });
  }

  if (!Number.isInteger(height)) {
    issues.push({
      code: 'height-out-of-range',
      field: 'heightInches',
      message: 'Height must be a whole number of inches.',
    });
  } else if (height < rules.heightInchesAbsolute[0] || height > rules.heightInchesAbsolute[1]) {
    issues.push({
      code: 'height-out-of-range',
      field: 'heightInches',
      message: `Height must be between ${String(rules.heightInchesAbsolute[0])} and ${String(rules.heightInchesAbsolute[1])} inches.`,
    });
  }

  if (!Number.isInteger(weight)) {
    issues.push({
      code: 'weight-out-of-range',
      field: 'weightLbs',
      message: 'Weight must be a whole number of pounds.',
    });
  } else if (weight < rules.weightLbsAbsolute[0] || weight > rules.weightLbsAbsolute[1]) {
    issues.push({
      code: 'weight-out-of-range',
      field: 'weightLbs',
      message: `Weight must be between ${String(rules.weightLbsAbsolute[0])} and ${String(rules.weightLbsAbsolute[1])} pounds.`,
    });
  }

  const modelHeight = Math.round(
    clamp(
      Number.isFinite(height) ? height : PHYSICAL_REFERENCE_HEIGHT_INCHES,
      rules.heightInchesAbsolute[0],
      rules.heightInchesAbsolute[1],
    ),
  );
  const modelWeight = Math.round(
    clamp(
      Number.isFinite(weight) ? weight : 200,
      rules.weightLbsAbsolute[0],
      rules.weightLbsAbsolute[1],
    ),
  );
  const physical = hoopLegacyPhysicalProfile(modelHeight, modelWeight);

  /**
   * V1.5 profile, when the build opts in. Its baseline is the path and age
   * starting profile with the frame applied exactly once, and it is the only
   * free reference: the initial effective profile always costs zero.
   */
  const rise =
    input.rise === undefined
      ? null
      : buildRisePreview({
          input: input.rise,
          age: input.age,
          positions: playablePositions,
          heightInches: modelHeight,
          weightLbs: modelWeight,
        });
  /**
   * V1.5 Origin Stories breakers, when the build opts in. A build that also
   * carries a Rise profile keeps the Rise caps, and every non-story entry is
   * ineligible, so the two starting-breaker systems never both write the same
   * attributes.
   */
  const originStory =
    input.originStory === undefined
      ? null
      : buildOriginStoryPreview({
          input: input.originStory,
          mode: buildRules.mode,
          story: buildRules.mode === 'origin-stories' ? buildRules.story : undefined,
          riseActive: input.rise !== undefined,
        });
  const effectiveCeiling =
    rise === null
      ? HOOP_LEGACY_CREATION_RULES.ratingMaximum
      : HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum;
  /**
   * A standard Origin Story carries per-attribute development ceilings even
   * though it keeps the shipped entered-rating ceiling. A custom or legacy
   * story entry has no story caps, so its behavior stays exactly as shipped.
   */
  const storyCapped = rise === null && originStory !== null && originStory.eligible;

  const purchasedRatings = { ...input.ratings };
  const effectiveRatings = effectiveRatingsOf(purchasedRatings, physical.deltas, effectiveCeiling);
  const ratingDeltas = {} as Record<HoopLegacyRatingKey, number>;
  /**
   * Effective value before the rating ceiling clamps it. Comparing this to the
   * clamped result is how a wasted top-up becomes visible to the builder.
   */
  const requestedEffective = {} as Record<HoopLegacyRatingKey, number>;
  for (const key of REQUIRED_RATING_KEYS) {
    ratingDeltas[key] = effectiveRatings[key] - purchasedRatings[key];
    requestedEffective[key] = purchasedRatings[key] + physical.deltas[key];
  }

  const ratingsCost = {} as Record<HoopLegacyRatingKey, number>;
  /** Per-attribute development cap: what growth may later reach. */
  const ratingsCap = {} as Record<HoopLegacyRatingKey, number>;
  /**
   * Highest rating the builder may enter at creation. Origin Stories breakers
   * are development caps only, so they never raise this entry ceiling.
   */
  const entryCap = {} as Record<HoopLegacyRatingKey, number>;
  /**
   * Legal range for the value the builder enters, in entered (pre-frame) terms.
   * The cap itself is canonical and effective: the entered maximum is the cap
   * less the frame trade-off, so `effective` always stays inside `cap`.
   */
  const ratingLimits = {} as Record<HoopLegacyRatingKey, { minimum: number; maximum: number }>;
  const wastedAllocations: HoopLegacyBuildAdvisory[] = [];
  let spent = 0;
  for (const key of REQUIRED_RATING_KEYS) {
    const value = input.ratings[key];
    const effectiveValue = effectiveRatings[key];
    const baseline = rise === null ? null : rise.effectiveBaseline[key];
    /**
     * A V1.5 Rise build is charged only for effective points above its own
     * starting profile, so the projected starting build is free and a frame
     * the path already supplies is never billed twice. Legacy builds keep their
     * shipped pricing exactly, so existing saves and presets do not move.
     */
    ratingsCost[key] =
      rise === null || baseline === null
        ? hoopLegacyRatingCost(value)
        : Math.max(0, hoopLegacyRatingCost(effectiveValue) - hoopLegacyRatingCost(baseline));
    ratingsCap[key] =
      rise !== null
        ? rise.caps[key]
        : originStory !== null
          ? originStory.caps[key]
          : hoopLegacyRatingCap(key);
    entryCap[key] = rise !== null ? ratingsCap[key] : hoopLegacyRatingCap(key);
    const frameDelta = physical.deltas[key];
    /**
     * Legacy legality is enforced on the entered rating, so its maximum is the
     * cap itself. A Rise or standard Origin Story cap is enforced on the
     * effective rating, so the entered maximum subtracts the frame trade-off
     * before comparing. A story keeps the shipped entry ceiling on top of its
     * own development cap, so a cap above that ceiling never raises what the
     * builder may enter today.
     */
    ratingLimits[key] = {
      minimum: rules.ratingMinimum,
      maximum:
        rise !== null
          ? roundClamp(ratingsCap[key] - frameDelta, rules.ratingMinimum, effectiveCeiling)
          : storyCapped
            ? ratingsCap[key] >= effectiveCeiling
              ? entryCap[key]
              : Math.min(entryCap[key], Math.max(rules.ratingMinimum, ratingsCap[key] - frameDelta))
            : entryCap[key],
    };
    spent += ratingsCost[key];
    if (!Number.isInteger(value)) {
      issues.push({
        code: 'rating-not-integer',
        field: `ratings.${key}`,
        message: 'Ratings must be whole numbers.',
      });
    } else {
      const hardCeiling =
        rise === null ? rules.ratingMaximum : HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum;
      if (value < rules.ratingMinimum || value > hardCeiling) {
        issues.push({
          code: 'rating-out-of-range',
          field: `ratings.${key}`,
          message: `Ratings must be between ${String(rules.ratingMinimum)} and ${String(hardCeiling)}.`,
        });
      } else if (rise === null && value > entryCap[key]) {
        issues.push({
          code: 'rating-cap-exceeded',
          field: `ratings.${key}`,
          message: `This build's current rating is above its ${String(entryCap[key])} cap.`,
        });
      } else if ((rise !== null || storyCapped) && effectiveValue > ratingsCap[key]) {
        // The cap is a development and simulation rule, so it is enforced on the
        // rating the simulation actually uses, not on the pre-frame input.
        const context =
          rise === null ? 'story, position, and frame' : 'background, position, and frame';
        const breakerHint =
          rise === null && originStory !== null && originStory.capBreakersRemaining > 0
            ? ', or spend a cap breaker to raise the cap.'
            : '.';
        issues.push({
          code: 'rating-cap-exceeded',
          field: `ratings.${key}`,
          message: `${key} would play at ${String(effectiveValue)} here, above its ${String(ratingsCap[key])} cap for this ${context}. Enter at most ${String(ratingLimits[key].maximum)}${breakerHint}`,
        });
      } else if (requestedEffective[key] > effectiveCeiling) {
        // Extra purchased points are clamped away by the rating ceiling, so the
        // build would charge for a value the player never gets. A V1.5 Rise
        // build rejects it; a legacy build keeps its shipped behavior and only
        // reports the waste, because rejecting it would break existing saves
        // and Origin Story presets that already include such a top-up.
        const waste = {
          field: `ratings.${key}`,
          message: `${key} cannot go above ${String(effectiveCeiling)} effective here; the last ${String(requestedEffective[key] - effectiveCeiling)} point(s) change nothing.`,
        };
        if (rise === null) {
          wastedAllocations.push({ code: 'wasted-allocation', ...waste });
        } else {
          issues.push({ code: 'rating-wasted', ...waste });
        }
      }
    }
  }
  const ratingPricing = {} as Record<
    HoopLegacyRatingKey,
    { nextCost: number; maxAffordable: number }
  >;
  for (const key of REQUIRED_RATING_KEYS) {
    const current = input.ratings[key];
    const limit = ratingLimits[key];
    const currentCost = ratingsCost[key];
    const baseline = rise === null ? null : rise.effectiveBaseline[key];
    const costAt = (candidate: number): number => {
      if (rise === null || baseline === null) return hoopLegacyRatingCost(candidate);
      const effective = Math.round(clamp(candidate + physical.deltas[key], 1, effectiveCeiling));
      return Math.max(0, hoopLegacyRatingCost(effective) - hoopLegacyRatingCost(baseline));
    };
    const nextCost = current >= limit.maximum ? 0 : Math.max(0, costAt(current + 1) - currentCost);
    let maxAffordable = current;
    if (buildRules.mode === 'lab') {
      maxAffordable = limit.maximum;
    } else {
      // Cost is monotonic in the rating, so bisect instead of sweeping every point.
      const remaining = rules.budget - spent;
      let low = current;
      let high = limit.maximum;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (costAt(mid) - currentCost <= remaining) low = mid;
        else high = mid - 1;
      }
      maxAffordable = low;
    }
    ratingPricing[key] = { nextCost, maxAffordable };
  }
  if (buildRules.mode !== 'lab' && spent > rules.budget) {
    issues.push({
      code: 'budget-exceeded',
      field: 'budget',
      message: `This build spends ${String(spent)} of ${String(rules.budget)} creation points.`,
    });
  }
  if (rise !== null) {
    for (const issue of rise.inputIssues) {
      issues.push({ code: issue.code, field: issue.field, message: issue.message });
    }
  }
  if (originStory !== null) {
    for (const issue of originStory.inputIssues) {
      issues.push({ code: issue.code, field: issue.field, message: issue.message });
    }
  }

  const physicalTradeoffs: HoopLegacyPhysicalTradeoff[] = physical.tradeoffs
    .map((tradeoff) => ({
      rating: tradeoff.rating,
      purchased: purchasedRatings[tradeoff.rating],
      effective: effectiveRatings[tradeoff.rating],
      delta: ratingDeltas[tradeoff.rating],
      reason: physicalTradeoffReason(
        tradeoff.rating,
        ratingDeltas[tradeoff.rating],
        physical.frame,
      ),
    }))
    .filter((tradeoff) => tradeoff.delta !== 0);

  const primaryPosition = playablePositions.find((position) => POSITION_SET.has(position)) ?? 'SF';
  const advisoryHeightRange = rules.heightInchesByPosition[primaryPosition];
  const advisoryWeightRange = hoopLegacyWeightRange(modelHeight);
  const advisories: HoopLegacyBuildAdvisory[] = [...wastedAllocations];
  if (
    Number.isInteger(height) &&
    (height < advisoryHeightRange[0] || height > advisoryHeightRange[1])
  ) {
    advisories.push({
      code: 'atypical-height',
      field: 'heightInches',
      message: `${primaryPosition} typically plays ${String(advisoryHeightRange[0])}–${String(advisoryHeightRange[1])} in. ${String(height)} in is allowed; the body trade-off is already reflected in the effective ratings.`,
    });
  }
  if (
    Number.isInteger(weight) &&
    (weight < advisoryWeightRange[0] || weight > advisoryWeightRange[1])
  ) {
    advisories.push({
      code: 'atypical-weight',
      field: 'weightLbs',
      message: `${String(modelHeight)} in typically carries ${String(advisoryWeightRange[0])}–${String(advisoryWeightRange[1])} lb. ${String(weight)} lb is allowed; the body trade-off is already reflected in the effective ratings.`,
    });
  }

  const tendencies = deriveHoopLegacyTendencies(
    effectiveRatings,
    playablePositions,
    input.tendencies ?? {},
  );
  for (const [key, value] of Object.entries(input.tendencies ?? {}) as Array<
    [string, number | undefined]
  >) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 100)) {
      issues.push({
        code: 'tendency-out-of-range',
        field: `tendencies.${key}`,
        message: 'Tendencies must be between 0 and 100.',
      });
    }
  }

  const player = previewPlayer(
    effectiveRatings,
    tendencies,
    normalizedPositions,
    modelHeight,
    modelWeight,
  );
  const preview = {
    valid: issues.length === 0,
    issues,
    spent,
    overall: hoopLegacyOverallOf(effectiveRatings, normalizedPositions),
    archetype: classifyArchetype(player),
    positions: normalizedPositions,
    ratingsCost,
    ratingPricing,
    ratingsCap,
    ratingLimits,
    absoluteBounds: {
      heightInches: rules.heightInchesAbsolute,
      weightLbs: rules.weightLbsAbsolute,
    },
    advisoryHeightRange,
    advisoryWeightRange,
    weightRange: advisoryWeightRange,
    purchasedRatings,
    effectiveRatings,
    ratingDeltas,
    physicalFrame: physical.frame,
    physicalTradeoffs,
    advisories,
    tendencies,
    rise,
    originStory,
  };
  return buildRules.mode === 'lab'
    ? { ...preview, budgetPolicy: 'unrestricted', budget: null, remaining: null }
    : {
        ...preview,
        budgetPolicy: 'standard',
        budget: rules.budget,
        remaining: rules.budget - spent,
      };
}

export function assertHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules & { readonly mode: 'lab' },
): HoopLegacyUnrestrictedBuildPreview;
export function assertHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules & { readonly mode: 'rise' | 'origin-stories' },
): HoopLegacyBuildPreview;
export function assertHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules,
): HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview;
export function assertHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules?: HoopLegacyBuildRules & { readonly mode: 'rise' | 'origin-stories' },
): HoopLegacyBuildPreview;
export function assertHoopLegacyBuild(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules = { mode: 'rise' },
): HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview {
  const preview = previewHoopLegacyBuild(input, rules);
  if (!preview.valid) throw new HoopLegacyBuildError(preview.issues);
  return preview;
}

/** Stable player/prospect id. The same seed and ordinal always return the same id. */
export function hoopLegacyProspectPlayerId(seed: Seed, ordinal: number): PlayerId {
  if (!Number.isInteger(ordinal) || ordinal < 0) {
    throw new Error(
      `hoop legacy: prospect ordinal must be a nonnegative integer (got ${String(ordinal)})`,
    );
  }
  const material = `${HOOP_LEGACY_CREATION_RULES_VERSION}:${seed}:prospect:${String(ordinal)}`;
  return playerIdSchema.parse(`p-hl-${hex32(fnv1a32(material))}`);
}

function prospectSeed(seed: Seed, ordinal: number): Seed {
  return hex32(fnv1a32(`${HOOP_LEGACY_CREATION_RULES_VERSION}:${seed}:scout:${String(ordinal)}`))
    .padEnd(16, '0')
    .slice(0, 16) as Seed;
}

function truePotentialOverall(
  overall: number,
  age: number,
  ratings: SimulationRatings,
  rng: Rng,
): number {
  const upsideByAge: Readonly<Record<number, readonly [number, number]>> = {
    18: [12, 22],
    19: [9, 18],
    20: [6, 14],
    21: [3, 10],
    22: [1, 7],
    23: [0, 4],
  };
  const range = upsideByAge[age] ?? [0, 5];
  const athleticism = (ratings.speed + ratings.vertical + ratings.strength) / 3;
  const mental = (ratings.offensiveIq + ratings.defensiveIq) / 2;
  const bonus = Math.round((athleticism - 60) * 0.08 + (mental - 60) * 0.12);
  return roundClamp(overall + rng.nextInt(range[0], range[1]) + bonus, overall, 99);
}

function assembleProspect(input: {
  readonly build: HoopLegacyBuildInput;
  readonly preview: HoopLegacyBuildPreviewFields;
  readonly seed: Seed;
  readonly playerId: PlayerId;
  readonly overall: number;
  readonly effectiveRatings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly portraitId?: PortraitId;
}): HoopLegacyProspect {
  const player = simulationPlayerSchema.parse({
    playerId: input.playerId,
    displayName: input.build.displayName,
    positions: normalizeHoopLegacyPositions(input.build.positions),
    heightInches: input.build.heightInches,
    weightLbs: input.build.weightLbs,
    ratings: input.effectiveRatings,
    tendencies: input.tendencies,
  });
  const scoutRng = createRng(prospectSeed(input.seed, fnv1a32(String(input.playerId))));
  /**
   * One authoritative starting age. A valid Rise build rejects any disagreement
   * between the build age and the Rise echo, so the resolved age and the build
   * age are the same number here; reading it once keeps preview, the draft fact,
   * and development on that single value.
   */
  const age = input.preview.rise?.age ?? input.build.age;
  return {
    prospectId: player.playerId,
    player,
    age,
    overall: input.overall,
    truePotentialOverall: truePotentialOverall(
      input.overall,
      age,
      input.effectiveRatings,
      scoutRng,
    ),
    archetype: classifyArchetype(player),
    seed: input.seed,
    // The build's first position is its explicit primary; the asserted preview
    // above guarantees it is a known, deduplicated playable position.
    ...(input.build.positions[0] === undefined ||
    !player.positions.includes(input.build.positions[0])
      ? {}
      : { primaryPosition: input.build.positions[0] }),
    portraitId: input.portraitId ?? portraitIdForPlayer(player.playerId),
    ...(input.preview.rise === null
      ? {}
      : {
          developmentCaps: input.preview.ratingsCap,
          riseProfile: riseProfileFactOf(input.preview.rise, input.preview.ratingsCap, age),
        }),
    ...(input.preview.rise !== null ||
    input.preview.originStory === null ||
    !input.preview.originStory.eligible
      ? {}
      : {
          developmentCaps: input.preview.ratingsCap,
          originStoryProfile: originStoryProfileFactOf(input.preview.originStory),
        }),
  };
}

/**
 * Persisted Rise facts. These are prospect and roster facts, never simulation
 * attributes: the effective ratings still drive preview, scouting, draft, and
 * play. Caps and breakers survive a reload so growth can honor them.
 */
export interface HoopLegacyRiseProfileFact {
  readonly rulesVersion: string;
  readonly background: HoopLegacyRiseBackgroundProfile['background'];
  readonly age: number;
  readonly standoutTool: HoopLegacyRatingKey;
  readonly capBreakers: readonly HoopLegacyRatingKey[];
  readonly developmentCaps: Readonly<Record<HoopLegacyRatingKey, number>>;
}

function riseProfileFactOf(
  rise: HoopLegacyRisePreview,
  caps: Readonly<Record<HoopLegacyRatingKey, number>>,
  age: number,
): HoopLegacyRiseProfileFact {
  return {
    rulesVersion: rise.rulesVersion,
    background: rise.background,
    age,
    standoutTool: rise.standoutTool,
    capBreakers: [...rise.capBreakers],
    developmentCaps: { ...caps },
  };
}

/**
 * Persisted Origin Stories breaker facts. Like the Rise facts, these describe
 * how a prospect was built; they never replace a simulation rating. The exact
 * allocation is kept so a reload can reproduce the same caps, and the caps
 * themselves are stored once in the sibling `developmentCaps` field.
 */
export interface HoopLegacyOriginStoryProfileFact {
  readonly rulesVersion: string;
  readonly storyId: string | null;
  /** One entry per allocation; repeats are legal and raised the same cap. */
  readonly capBreakers: readonly HoopLegacyRatingKey[];
}

function originStoryProfileFactOf(
  originStory: HoopLegacyOriginStoryPreview,
): HoopLegacyOriginStoryProfileFact {
  return {
    rulesVersion: originStory.rulesVersion,
    storyId: originStory.storyId,
    capBreakers: [...originStory.capBreakers],
  };
}

/**
 * Validates a builder (standard or custom) and converts it into the same
 * simulation player shape used by the league. Invalid builds throw with the
 * preview issues attached so the route can show them beside the offending field.
 *
 * `portraitId` records the face the player chose during creation. Without it the
 * identity derives its own stable assignment.
 */
export function createHoopLegacyProspect(input: {
  readonly build: HoopLegacyBuildInput;
  readonly seed: Seed;
  readonly ordinal?: number;
  readonly portraitId?: PortraitId;
  readonly buildRules?: HoopLegacyBuildRules;
}): HoopLegacyProspect {
  const preview = assertHoopLegacyBuild(input.build, input.buildRules ?? { mode: 'rise' });
  const ordinal = input.ordinal ?? 0;
  const playerId = input.build.playerId ?? hoopLegacyProspectPlayerId(input.seed, ordinal);
  return assembleProspect({
    build: input.build,
    preview,
    seed: input.seed,
    playerId,
    overall: preview.overall,
    effectiveRatings: preview.effectiveRatings,
    tendencies: preview.tendencies,
    ...(input.portraitId === undefined
      ? {}
      : { portraitId: portraitIdSchema.parse(input.portraitId) }),
  });
}

/** Affordable standard build. It shows the same validation path as a custom build. */
export const HOOP_LEGACY_STANDARD_PRESET: HoopLegacyBuildPreset = Object.freeze({
  id: 'balanced-combo-guard',
  label: 'Balanced combo guard',
  description:
    'A ready two-way guard with shooting touch and enough playmaking to run a bench unit.',
  build: {
    displayName: 'Your Prospect',
    age: 19,
    positions: ['PG', 'SG'] as const,
    heightInches: 76,
    weightLbs: 195,
    ratings: {
      insideScoring: 70,
      closeShot: 72,
      midrange: 74,
      threePoint: 80,
      freeThrow: 80,
      ballHandling: 78,
      passing: 72,
      offensiveIq: 74,
      offensiveRebound: 55,
      defensiveRebound: 58,
      perimeterDefense: 70,
      interiorDefense: 52,
      steal: 64,
      block: 45,
      defensiveIq: 68,
      speed: 80,
      strength: 64,
      vertical: 72,
    },
  },
});

/** A fresh copy so the builder can freely edit the preset. */
export function hoopLegacyStandardPresetBuild(
  overrides: Partial<HoopLegacyBuildInput> = {},
): HoopLegacyBuildInput {
  const preset = HOOP_LEGACY_STANDARD_PRESET.build;
  return {
    ...preset,
    positions: [...preset.positions],
    ...overrides,
    ratings: overrides.ratings === undefined ? { ...preset.ratings } : { ...overrides.ratings },
  };
}

const PROSPECT_FIRST_NAMES: readonly string[] = [
  'Amir',
  'Andre',
  'Caleb',
  'Cameron',
  'Dante',
  'Darius',
  'Devin',
  'Elias',
  'Emeka',
  'Evan',
  'Grant',
  'Isaiah',
  'Jalen',
  'Jamar',
  'Jared',
  'Jaxon',
  'Jordan',
  'Josiah',
  'Kai',
  'Keon',
  'Landon',
  'Malik',
  'Marcus',
  'Mateo',
  'Micah',
  'Nate',
  'Noah',
  'Omar',
  'Quentin',
  'Rafael',
  'Roman',
  'Silas',
  'Tariq',
  'Terrence',
  'Tobias',
  'Trevor',
  'Tyrese',
  'Victor',
  'Xavier',
  'Zion',
];

const PROSPECT_LAST_NAMES: readonly string[] = [
  'Adams',
  'Allen',
  'Baker',
  'Bennett',
  'Brooks',
  'Bryant',
  'Carter',
  'Chen',
  'Coleman',
  'Collins',
  'Diaz',
  'Ellis',
  'Foster',
  'Freeman',
  'Garcia',
  'Grant',
  'Hayes',
  'Henderson',
  'Hill',
  'Jackson',
  'Johnson',
  'Kim',
  'Lawson',
  'Lewis',
  'Mitchell',
  'Moore',
  'Nguyen',
  'Okafor',
  'Parker',
  'Reed',
  'Rivers',
  'Robinson',
  'Ross',
  'Russell',
  'Santos',
  'Simmons',
  'Taylor',
  'Thomas',
  'Walker',
  'Young',
];

const ARCHETYPE_WEIGHTS_BY_POSITION: Readonly<Record<Position, readonly Archetype[]>> = {
  PG: ['primaryCreator', 'secondaryCreator', 'floorSpacer', 'glue'],
  SG: ['secondaryCreator', 'floorSpacer', 'glue'],
  SF: ['secondaryCreator', 'floorSpacer', 'rimRunner', 'glue'],
  PF: ['rimRunner', 'postAnchor', 'floorSpacer', 'glue'],
  C: ['rimRunner', 'postAnchor', 'glue'],
};

const ARCHETYPE_RATING_DELTAS: Readonly<
  Record<Archetype, Readonly<Partial<Record<HoopLegacyRatingKey, number>>>>
> = {
  primaryCreator: {
    ballHandling: 14,
    passing: 12,
    offensiveIq: 8,
    threePoint: 4,
    midrange: 4,
    perimeterDefense: -6,
    interiorDefense: -10,
    block: -12,
    offensiveRebound: -10,
    defensiveRebound: -6,
    strength: -6,
  },
  secondaryCreator: {
    ballHandling: 8,
    passing: 8,
    threePoint: 6,
    midrange: 4,
    speed: 4,
  },
  floorSpacer: {
    threePoint: 18,
    freeThrow: 10,
    midrange: 6,
    ballHandling: -8,
    passing: -6,
    offensiveIq: -3,
    offensiveRebound: -8,
    defensiveRebound: -6,
    interiorDefense: -6,
  },
  rimRunner: {
    insideScoring: 12,
    closeShot: 10,
    vertical: 10,
    offensiveRebound: 8,
    defensiveRebound: 4,
    threePoint: -14,
    midrange: -8,
    freeThrow: -8,
    ballHandling: -6,
  },
  postAnchor: {
    insideScoring: 10,
    closeShot: 10,
    strength: 12,
    interiorDefense: 10,
    block: 8,
    defensiveRebound: 10,
    threePoint: -12,
    speed: -8,
    perimeterDefense: -6,
  },
  glue: {
    offensiveIq: 4,
    defensiveIq: 4,
    perimeterDefense: 3,
    interiorDefense: 3,
  },
};

const POSITION_RATING_DELTAS: Readonly<
  Record<Position, Readonly<Partial<Record<HoopLegacyRatingKey, number>>>>
> = {
  PG: { ballHandling: 4, passing: 4, speed: 4, strength: -4 },
  SG: { threePoint: 3, speed: 2 },
  SF: {},
  PF: { strength: 4, insideScoring: 3, speed: -3 },
  C: { interiorDefense: 5, strength: 5, speed: -4, threePoint: -5 },
};

function generatedProspectBuild(rng: Rng): { build: HoopLegacyBuildInput } {
  const position = rng.weightedPick(POSITIONS, [22, 22, 20, 18, 18]);
  const archetypes = ARCHETYPE_WEIGHTS_BY_POSITION[position];
  const archetype = rng.pick(archetypes);
  const age = rng.weightedPick([18, 19, 20, 21, 22, 23], [18, 24, 22, 16, 12, 8]);
  const heightRange = HOOP_LEGACY_CREATION_RULES.heightInchesByPosition[position];
  const heightInches = rng.nextInt(heightRange[0], heightRange[1]);
  const weightRange = hoopLegacyWeightRange(heightInches);
  const weightLbs = rng.nextInt(weightRange[0], weightRange[1]);
  const base = rng.nextInt(48, 74);
  const ratings = {} as SimulationRatings;
  for (const key of REQUIRED_RATING_KEYS) {
    const archetypeDelta = ARCHETYPE_RATING_DELTAS[archetype][key] ?? 0;
    const positionDelta = POSITION_RATING_DELTAS[position][key] ?? 0;
    ratings[key] = roundClamp(
      base + archetypeDelta + positionDelta + rng.nextInt(-5, 5),
      HOOP_LEGACY_CREATION_RULES.ratingMinimum,
      hoopLegacyRatingCap(key, heightInches),
    );
  }
  const first = rng.pick(PROSPECT_FIRST_NAMES);
  const last = rng.pick(PROSPECT_LAST_NAMES);
  const suffix = rng.nextInt(0, 3);
  const suffixText = suffix === 0 ? '' : suffix === 1 ? ' Jr.' : suffix === 2 ? ' II' : ' III';
  return {
    build: {
      displayName: `${first} ${last}${suffixText}`,
      age,
      positions: [position],
      heightInches,
      weightLbs,
      ratings,
    },
  };
}

/**
 * One deterministic generated prospect. This is the AI-side creation path; it
 * uses the canonical ratings, positions, tendencies, and archetype vocabulary
 * but is not required to fit the user's creation budget.
 */
export function generateHoopLegacyProspect(input: {
  readonly seed: Seed;
  readonly ordinal: number;
}): HoopLegacyProspect {
  const playerId = hoopLegacyProspectPlayerId(input.seed, input.ordinal);
  const rng = createRng(
    `${HOOP_LEGACY_CREATION_RULES_VERSION}:${input.seed}:generated:${String(input.ordinal)}`,
  );
  const { build } = generatedProspectBuild(rng);
  const physical = hoopLegacyPhysicalProfile(build.heightInches, build.weightLbs);
  const effectiveRatings = effectiveRatingsOf(build.ratings, physical.deltas);
  const tendencies = deriveHoopLegacyTendencies(effectiveRatings, build.positions);
  const player = simulationPlayerSchema.parse({
    playerId,
    displayName: build.displayName,
    positions: normalizeHoopLegacyPositions(build.positions),
    heightInches: build.heightInches,
    weightLbs: build.weightLbs,
    ratings: effectiveRatings,
    tendencies,
  });
  const overall = hoopLegacyOverallOf(effectiveRatings, build.positions);
  return {
    prospectId: playerId,
    player,
    age: build.age,
    overall,
    truePotentialOverall: truePotentialOverall(overall, build.age, effectiveRatings, rng),
    archetype: classifyArchetype(player),
    seed: input.seed,
    // A generated prospect has one playable position, which is its primary.
    ...(player.positions[0] === undefined ? {} : { primaryPosition: player.positions[0] }),
    portraitId: portraitIdForPlayer(playerId),
  };
}

/**
 * A deterministic draft class. Ordinals start at one so generated ids never
 * collide with the user's prospect at ordinal zero.
 */
export function generateHoopLegacyDraftClass(input: {
  readonly seed: Seed;
  readonly size: number;
}): readonly HoopLegacyProspect[] {
  if (!Number.isInteger(input.size) || input.size < 1) {
    throw new Error(
      `hoop legacy: draft class size must be a positive integer (got ${String(input.size)})`,
    );
  }
  const prospects: HoopLegacyProspect[] = [];
  for (let ordinal = 1; ordinal <= input.size; ordinal += 1) {
    prospects.push(generateHoopLegacyProspect({ seed: input.seed, ordinal }));
  }
  return prospects;
}

/** Stable ordering helper for deterministic draft boards and reports. */
export function compareHoopLegacyProspects(
  left: HoopLegacyProspect,
  right: HoopLegacyProspect,
): number {
  return compareStrings(left.prospectId, right.prospectId);
}
