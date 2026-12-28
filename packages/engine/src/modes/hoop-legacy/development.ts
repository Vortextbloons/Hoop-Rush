import {
  REQUIRED_RATING_KEYS,
  type HoopLegacyCareerRole,
  type HoopLegacyDevelopmentFocus,
  type HoopLegacyDevelopmentPlan,
  type HoopLegacyPlayerTotals,
  type Seed,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { classifyArchetype, type Archetype } from '../../domain/archetypes.ts';
import { clamp } from '../../domain/math.ts';
import { createRng } from '../../sim/rng.ts';
import { hoopLegacyOverallOf, type HoopLegacyRatingKey } from './prospect.ts';

export type { HoopLegacyDevelopmentFocus, HoopLegacyDevelopmentPlan };

export interface HoopLegacyDevelopmentInput {
  readonly player: SimulationPlayer;
  readonly age: number;
  readonly role: HoopLegacyCareerRole | null;
  readonly seasonStats: HoopLegacyPlayerTotals;
  readonly seed: Seed;
  /** Hidden generated-player ceiling or a career-specific ceiling, when known. */
  readonly potentialOverall?: number;
  /**
   * V1.5 per-attribute development caps. When present, natural and manual
   * growth stop at each attribute's cap; absent records keep the legacy rule.
   */
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
  readonly controlledPlayer?: boolean;
  readonly teamWinRate?: number;
  readonly bankedDevelopmentPoints?: number;
  readonly developmentPlan?: HoopLegacyDevelopmentPlan | null;
  /**
   * V1.5 offseason plan effect. When present it owns the focused skills and
   * adds deliberate summer skill blocks on top of natural growth. Omitted keeps
   * the legacy development plan behavior.
   */
  readonly offseasonPlan?: {
    readonly focusSkills: readonly HoopLegacyRatingKey[];
    readonly trainingSessions: number;
    readonly growthMultiplier: number;
  } | null;
  readonly manualUpgrade?: {
    readonly focus: HoopLegacyDevelopmentFocus;
    /** Development-point budget to spend this offseason. */
    readonly points: number;
  };
}

export interface HoopLegacyRatingChange {
  readonly rating: HoopLegacyRatingKey;
  readonly before: number;
  readonly after: number;
}

export interface HoopLegacyDevelopmentResult {
  readonly player: SimulationPlayer;
  readonly age: number;
  readonly archetype: Archetype;
  readonly potentialOverall: number;
  readonly ratingChanges: readonly HoopLegacyRatingChange[];
  readonly developmentPointsEarned: number;
  readonly developmentPointsSpent: number;
  readonly developmentPointsRemaining: number;
}

const FOCUS_RATINGS: Readonly<
  Record<Exclude<HoopLegacyDevelopmentFocus, HoopLegacyRatingKey>, readonly HoopLegacyRatingKey[]>
> = {
  scoring: ['insideScoring', 'closeShot'],
  shooting: ['midrange', 'threePoint', 'freeThrow'],
  playmaking: ['ballHandling', 'passing', 'offensiveIq'],
  defense: ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'],
  rebounding: ['offensiveRebound', 'defensiveRebound'],
  athleticism: ['speed', 'vertical', 'strength'],
};

const ARCHETYPE_RATINGS: Readonly<Record<Archetype, readonly HoopLegacyRatingKey[]>> = {
  primaryCreator: ['ballHandling', 'passing', 'offensiveIq', 'midrange', 'freeThrow'],
  secondaryCreator: ['ballHandling', 'passing', 'offensiveIq', 'threePoint', 'closeShot'],
  floorSpacer: ['threePoint', 'freeThrow', 'offensiveIq', 'perimeterDefense', 'closeShot'],
  rimRunner: ['insideScoring', 'closeShot', 'offensiveRebound', 'speed', 'vertical', 'strength'],
  postAnchor: [
    'insideScoring',
    'interiorDefense',
    'defensiveRebound',
    'block',
    'defensiveIq',
    'strength',
  ],
  glue: ['passing', 'offensiveIq', 'defensiveIq', 'perimeterDefense', 'defensiveRebound', 'steal'],
};

const DEFENSE_RATINGS: readonly HoopLegacyRatingKey[] = [
  'perimeterDefense',
  'interiorDefense',
  'steal',
  'block',
  'defensiveIq',
];
const PLAYMAKING_RATINGS: readonly HoopLegacyRatingKey[] = [
  'ballHandling',
  'passing',
  'offensiveIq',
];
const SHOOTING_RATINGS: readonly HoopLegacyRatingKey[] = [
  'insideScoring',
  'closeShot',
  'midrange',
  'threePoint',
  'freeThrow',
];
const ATHLETIC_RATINGS: readonly HoopLegacyRatingKey[] = ['speed', 'vertical', 'strength'];

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function focusRatings(focus: HoopLegacyDevelopmentFocus): readonly HoopLegacyRatingKey[] {
  if (focus in FOCUS_RATINGS) {
    return FOCUS_RATINGS[focus as Exclude<HoopLegacyDevelopmentFocus, HoopLegacyRatingKey>];
  }
  return [focus as HoopLegacyRatingKey];
}

function per36(value: number, minutes: number): number {
  return minutes <= 0 ? 0 : (nonNegative(value) * 36) / minutes;
}

interface DevelopmentProfile {
  readonly minutesPerGame: number;
  readonly opportunity: number;
  readonly participation: number;
  readonly scoring: number;
  readonly playmaking: number;
  readonly defense: number;
  readonly rebounding: number;
  readonly performance: number;
}

function developmentProfile(
  role: HoopLegacyCareerRole | null,
  stats: HoopLegacyPlayerTotals,
): DevelopmentProfile {
  const games = nonNegative(stats.gamesPlayed);
  const totalMinutes = nonNegative(stats.seconds) / 60;
  const minutesPerGame = role?.minutesPerGame ?? (games > 0 ? totalMinutes / games : 0);
  const opportunity =
    Math.min(1, games / 55) *
    (0.25 + 0.75 * Math.min(1, minutesPerGame / 24)) *
    (role === null
      ? 0.85
      : role.assignment === 'starter'
        ? 1
        : role.assignment === 'rotation'
          ? 0.95
          : role.assignment === 'bench'
            ? 0.85
            : 0.7);
  const attempts = stats.fga + 0.44 * stats.fta;
  const efficiency = attempts > 0 ? clamp(stats.points / (2 * attempts), 0, 0.65) : 0;
  const scoring =
    Math.min(1, per36(stats.points, totalMinutes) / 25) * clamp((efficiency - 0.35) / 0.25, 0, 1);
  const playmaking =
    Math.min(1, per36(stats.assists, totalMinutes) / 8) *
    clamp((stats.assists + 1) / (2 * stats.turnovers + 1), 0.5, 1);
  const defense = Math.min(1, per36(stats.steals + stats.blocks, totalMinutes) / 2.6);
  const rebounding = Math.min(1, per36(stats.rebounds, totalMinutes) / 12);
  return {
    minutesPerGame,
    participation: Math.min(1, games / 55),
    opportunity,
    scoring,
    playmaking,
    defense,
    rebounding,
    performance: scoring * 0.25 + playmaking * 0.25 + defense * 0.3 + rebounding * 0.2,
  };
}

function potentialCeiling(
  player: SimulationPlayer,
  age: number,
  requestedPotential: number | undefined,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): number {
  const current = hoopLegacyOverallOf(player.ratings, player.positions);
  /**
   * When a Rise build records per-attribute caps, the overall the caps support
   * is the real ceiling. A recorded potential cannot block growth the caps
   * allow, and a lower cap set still limits growth through `canImprove`.
   */
  const capCeiling =
    caps === undefined
      ? null
      : hoopLegacyOverallOf(
          Object.fromEntries(
            REQUIRED_RATING_KEYS.map((key) => [key, caps[key] ?? player.ratings[key]]),
          ) as SimulationRatings,
          player.positions,
        );
  if (requestedPotential !== undefined && Number.isFinite(requestedPotential)) {
    const requested = Math.round(clamp(requestedPotential, current, 100));
    return capCeiling === null ? requested : Math.max(requested, Math.min(capCeiling, 100));
  }
  const inferredHeadroom = age <= 21 ? 12 : age <= 24 ? 8 : age <= 27 ? 4 : age <= 30 ? 2 : 0;
  const inferred = Math.min(100, current + inferredHeadroom);
  return capCeiling === null ? inferred : Math.max(inferred, Math.min(capCeiling, 100));
}

function growthEventCount(
  age: number,
  profile: DevelopmentProfile,
  rng: ReturnType<typeof createRng>,
  multiplier: number,
  teamWinRate: number | undefined,
): number {
  if (teamWinRate !== undefined && age <= 30) {
    const runway = age <= 21 ? 48 : age <= 24 ? 40 : age <= 28 ? 30 : 15;
    const impact = 0.55 + profile.performance * 0.7 + clamp(teamWinRate, 0, 1) * 0.2;
    const exposure = 0.4 * profile.participation + 0.6 * profile.opportunity;
    return Math.round(runway * exposure * impact * multiplier);
  }
  const ageFactor = age <= 21 ? 1.25 : age <= 24 ? 0.55 : age <= 28 ? 0.15 : 0;
  const expectedEvents = Math.max(
    0,
    (ageFactor * profile.opportunity + profile.performance * profile.opportunity * 0.8) *
      multiplier,
  );
  const wholeEvents = Math.floor(expectedEvents);
  const fractionalEvent = rng.chance(expectedEvents - wholeEvents) ? 1 : 0;
  return Math.min(2, wholeEvents + fractionalEvent);
}

function focusWeight(
  rating: HoopLegacyRatingKey,
  archetype: Archetype,
  profile: DevelopmentProfile,
  focused: readonly HoopLegacyRatingKey[],
): number {
  let weight = ARCHETYPE_RATINGS[archetype].includes(rating) ? 3 : 1;
  if (focused.includes(rating)) weight *= 3.5;
  if (DEFENSE_RATINGS.includes(rating)) weight += profile.defense * 2;
  if (PLAYMAKING_RATINGS.includes(rating)) weight += profile.playmaking * 1.5;
  if (SHOOTING_RATINGS.includes(rating)) weight += profile.scoring;
  if (rating === 'offensiveRebound' || rating === 'defensiveRebound') {
    weight += profile.rebounding;
  }
  if (ATHLETIC_RATINGS.includes(rating)) weight += profile.opportunity * 0.35;
  return weight;
}

function canImprove(
  ratings: SimulationRatings,
  rating: HoopLegacyRatingKey,
  positions: SimulationPlayer['positions'],
  potential: number,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): boolean {
  if (ratings[rating] >= 100) return false;
  const cap = caps?.[rating];
  if (cap !== undefined && ratings[rating] >= cap) return false;
  const nextRatings = { ...ratings, [rating]: ratings[rating] + 1 };
  return hoopLegacyOverallOf(nextRatings, positions) <= potential;
}

function incrementRating(
  ratings: SimulationRatings,
  rating: HoopLegacyRatingKey,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): SimulationRatings {
  const ceiling = caps?.[rating] ?? 100;
  return { ...ratings, [rating]: Math.min(ceiling, ratings[rating] + 1) };
}

function chooseRating(
  ratings: SimulationRatings,
  positions: SimulationPlayer['positions'],
  potential: number,
  archetype: Archetype,
  profile: DevelopmentProfile,
  focused: readonly HoopLegacyRatingKey[],
  rng: ReturnType<typeof createRng>,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): HoopLegacyRatingKey | null {
  const candidates = REQUIRED_RATING_KEYS.filter((rating) =>
    canImprove(ratings, rating, positions, potential, caps),
  );
  if (candidates.length === 0) return null;
  return rng.weightedPick(
    candidates,
    candidates.map((rating) => focusWeight(rating, archetype, profile, focused)),
  );
}

function applyNaturalGrowth(
  ratings: SimulationRatings,
  player: SimulationPlayer,
  age: number,
  potential: number,
  archetype: Archetype,
  profile: DevelopmentProfile,
  planned: readonly HoopLegacyRatingKey[],
  rng: ReturnType<typeof createRng>,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
  growthMultiplier: number,
  teamWinRate: number | undefined,
): SimulationRatings {
  let next = ratings;
  const events = growthEventCount(age, profile, rng, growthMultiplier, teamWinRate);
  for (let i = 0; i < events; i += 1) {
    const rating = chooseRating(
      next,
      player.positions,
      potential,
      archetype,
      profile,
      planned,
      rng,
      caps,
    );
    if (rating === null) break;
    next = incrementRating(next, rating, caps);
  }
  return next;
}

function physicalDeclineProbability(age: number): number {
  return clamp((age - 28) * 0.16, 0, 1);
}

function skillDeclineProbability(age: number): number {
  return clamp((age - 34) * 0.13, 0, 0.78);
}

function applyAging(
  ratings: SimulationRatings,
  age: number,
  rng: ReturnType<typeof createRng>,
): SimulationRatings {
  let next = ratings;
  const physicalProbability = physicalDeclineProbability(age);
  if (physicalProbability > 0) {
    for (const rating of ['speed', 'vertical'] as const) {
      if (rng.chance(physicalProbability)) {
        next = { ...next, [rating]: Math.max(0, next[rating] - 1) };
      }
    }
    const strengthProbability = clamp((age - 35) * 0.09, 0, 0.55);
    if (rng.chance(strengthProbability)) {
      next = { ...next, strength: Math.max(0, next.strength - 1) };
    }
  }
  if (rng.chance(skillDeclineProbability(age))) {
    const agingSkill = rng.pick([
      'ballHandling',
      'passing',
      'offensiveIq',
      'defensiveIq',
      'perimeterDefense',
      'midrange',
      'threePoint',
    ] as const);
    next = { ...next, [agingSkill]: Math.max(0, next[agingSkill] - 1) };
  }
  return next;
}

/**
 * Deliberate summer skill blocks. Unlike ordinary growth, these are limited to
 * the plan's targets so two plans on the same saved context diverge.
 */
function applyPlanTraining(
  ratings: SimulationRatings,
  player: SimulationPlayer,
  potential: number,
  archetype: Archetype,
  profile: DevelopmentProfile,
  plan: { readonly focusSkills: readonly HoopLegacyRatingKey[]; readonly trainingSessions: number },
  rng: ReturnType<typeof createRng>,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): SimulationRatings {
  let next = ratings;
  const sessions = Math.max(0, Math.min(4, Math.floor(plan.trainingSessions)));
  for (let i = 0; i < sessions; i += 1) {
    const candidates = plan.focusSkills.filter((rating) =>
      canImprove(next, rating, player.positions, potential, caps),
    );
    if (candidates.length === 0) break;
    const rating = rng.weightedPick(
      candidates,
      candidates.map((candidate) => focusWeight(candidate, archetype, profile, plan.focusSkills)),
    );
    next = incrementRating(next, rating, caps);
  }
  return next;
}

function manualPointCost(rating: number): number {
  return rating < 60 ? 1 : rating < 75 ? 2 : rating < 90 ? 3 : 4;
}

function earnedPoints(profile: DevelopmentProfile, gamesPlayed: number): number {
  if (gamesPlayed <= 0) return 0;
  return (
    1 +
    (gamesPlayed >= 20 && profile.opportunity >= 0.45 ? 1 : 0) +
    (gamesPlayed >= 30 && profile.performance >= 0.6 ? 1 : 0)
  );
}

function applyManualUpgrade(
  ratings: SimulationRatings,
  player: SimulationPlayer,
  potential: number,
  archetype: Archetype,
  profile: DevelopmentProfile,
  focus: HoopLegacyDevelopmentFocus,
  points: number,
  rng: ReturnType<typeof createRng>,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
): { readonly ratings: SimulationRatings; readonly spent: number } {
  let next = ratings;
  let remaining = points;
  let spent = 0;
  const focused = focusRatings(focus);
  const maxIterations = 12;
  for (let i = 0; i < maxIterations && remaining > 0; i += 1) {
    const candidates = focused.filter((rating) =>
      canImprove(next, rating, player.positions, potential, caps),
    );
    if (candidates.length === 0) break;
    const rating = rng.weightedPick(
      candidates,
      candidates.map((candidate) => focusWeight(candidate, archetype, profile, focused)),
    );
    const cost = manualPointCost(next[rating]);
    if (cost > remaining) break;
    next = incrementRating(next, rating, caps);
    remaining -= cost;
    spent += cost;
  }
  return { ratings: next, spent };
}

function nonNegativeInteger(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value ?? 0)) : 0;
}

/**
 * V1.5 in-season development windows. They ride the existing meaningful-game
 * decision cadence instead of adding new simulation stops, so a season keeps
 * the same number of prompts or fewer.
 */
export const HOOP_LEGACY_IN_SEASON_DEVELOPMENT_GAME_NUMBERS = [21, 51] as const;

export function hoopLegacyIsInSeasonDevelopmentGame(controlledGameNumber: number): boolean {
  return HOOP_LEGACY_IN_SEASON_DEVELOPMENT_GAME_NUMBERS.includes(
    controlledGameNumber as (typeof HOOP_LEGACY_IN_SEASON_DEVELOPMENT_GAME_NUMBERS)[number],
  );
}

export interface HoopLegacyInSeasonDevelopmentOption {
  readonly rating: HoopLegacyRatingKey;
  readonly current: number;
  readonly cap: number;
  readonly headroom: number;
  readonly points: number;
}

export interface HoopLegacyInSeasonDevelopmentOffer {
  readonly available: boolean;
  readonly options: readonly HoopLegacyInSeasonDevelopmentOption[];
}

export interface HoopLegacyInSeasonDevelopmentOfferInput {
  readonly player: SimulationPlayer;
  readonly role: HoopLegacyCareerRole | null;
  readonly seasonStats: HoopLegacyPlayerTotals;
  /** False when the athlete is unavailable for the queued fixture. */
  readonly available: boolean;
  readonly seed: Seed;
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
}

function developmentEvidence(rating: HoopLegacyRatingKey, profile: DevelopmentProfile): number {
  if (DEFENSE_RATINGS.includes(rating)) return profile.defense;
  if (PLAYMAKING_RATINGS.includes(rating)) return profile.playmaking;
  if (SHOOTING_RATINGS.includes(rating)) return profile.scoring;
  if (rating === 'offensiveRebound' || rating === 'defensiveRebound') return profile.rebounding;
  return profile.opportunity;
}

function inSeasonOptionWeight(
  rating: HoopLegacyRatingKey,
  archetype: Archetype,
  profile: DevelopmentProfile,
  role: HoopLegacyCareerRole | null,
  available: boolean,
): number {
  if (!available && ATHLETIC_RATINGS.includes(rating)) return 0;
  let weight = ARCHETYPE_RATINGS[archetype].includes(rating) ? 3 : 1;
  weight += developmentEvidence(rating, profile) * 1.5;
  if (role !== null) weight += role.assignment === 'starter' ? 0.8 : 0.4;
  return weight;
}

function inSeasonOptionPoints(
  profile: DevelopmentProfile,
  role: HoopLegacyCareerRole | null,
  rating: HoopLegacyRatingKey,
  available: boolean,
  headroom: number,
): number {
  const evidence = developmentEvidence(rating, profile);
  const roleBonus = role?.assignment === 'starter' ? 1 : 0;
  const requested = 2 + Math.round(evidence * 2) + roleBonus - (available ? 0 : 1);
  return Math.min(headroom, Math.max(1, Math.min(6, requested)));
}

/**
 * Builds one contextual in-season skill offer from the athlete's role,
 * committed evidence, health, and per-attribute caps. Already-capped skills are
 * never offered, and the promised points never exceed remaining headroom.
 */
export function hoopLegacyInSeasonDevelopmentOffer(
  input: HoopLegacyInSeasonDevelopmentOfferInput,
): HoopLegacyInSeasonDevelopmentOffer | null {
  const archetype = classifyArchetype(input.player);
  const profile = developmentProfile(input.role, input.seasonStats);
  const rng = createRng(input.seed);
  const remaining = new Set<HoopLegacyRatingKey>();
  for (const rating of REQUIRED_RATING_KEYS) {
    const current = input.player.ratings[rating];
    const cap = Math.min(100, input.developmentCaps?.[rating] ?? 100);
    if (current < cap) remaining.add(rating);
  }
  if (remaining.size === 0) return null;

  const options: HoopLegacyInSeasonDevelopmentOption[] = [];
  const optionCount = Math.min(3, remaining.size);
  for (let index = 0; index < optionCount; index += 1) {
    const candidates = [...remaining];
    const weights = candidates.map((rating) =>
      inSeasonOptionWeight(rating, archetype, profile, input.role, input.available),
    );
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total <= 0) break;
    const chosen = rng.weightedPick(candidates, weights);
    remaining.delete(chosen);
    const current = input.player.ratings[chosen];
    const cap = Math.min(100, input.developmentCaps?.[chosen] ?? 100);
    const headroom = Math.max(0, cap - current);
    options.push({
      rating: chosen,
      current,
      cap,
      headroom,
      points: inSeasonOptionPoints(profile, input.role, chosen, input.available, headroom),
    });
  }
  return options.length === 0 ? null : { available: input.available, options };
}

export interface HoopLegacyDevelopmentBlockInput {
  readonly player: SimulationPlayer;
  readonly rating: HoopLegacyRatingKey;
  /** Requested points; clamped to the saved cap and the 100 rating ceiling. */
  readonly points: number;
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
}

export interface HoopLegacyDevelopmentBlockResult {
  readonly player: SimulationPlayer;
  readonly rating: HoopLegacyRatingKey;
  readonly before: number;
  readonly after: number;
  readonly cap: number;
  readonly points: number;
  readonly overallBefore: number;
  readonly overallAfter: number;
  readonly applied: boolean;
  readonly reason: 'applied' | 'capped';
}

/**
 * Commits one skill block through the single overall rule. Both the controlled
 * athlete and AI players use this when a committed rating change needs its
 * live overall, so the rating and overall can never disagree.
 */
export function applyHoopLegacyDevelopmentBlock(
  input: HoopLegacyDevelopmentBlockInput,
): HoopLegacyDevelopmentBlockResult {
  const before = input.player.ratings[input.rating];
  const cap = Math.min(100, input.developmentCaps?.[input.rating] ?? 100);
  const overallBefore = hoopLegacyOverallOf(input.player.ratings, input.player.positions);
  const requested = Math.max(0, Math.floor(Number.isFinite(input.points) ? input.points : 0));
  const after = Math.min(cap, before + requested);
  if (after <= before) {
    return {
      player: input.player,
      rating: input.rating,
      before,
      after: before,
      cap,
      points: 0,
      overallBefore,
      overallAfter: overallBefore,
      applied: false,
      reason: 'capped',
    };
  }
  const ratings: SimulationRatings = { ...input.player.ratings, [input.rating]: after };
  const overallAfter = hoopLegacyOverallOf(ratings, input.player.positions);
  return {
    player: { ...input.player, ratings, overall: overallAfter },
    rating: input.rating,
    before,
    after,
    cap,
    points: after - before,
    overallBefore,
    overallAfter,
    applied: true,
    reason: 'applied',
  };
}

export function developHoopLegacyPlayer(
  input: HoopLegacyDevelopmentInput,
): HoopLegacyDevelopmentResult {
  const age = Math.round(clamp(input.age, 0, 99));
  const archetype = classifyArchetype(input.player);
  const profile = developmentProfile(input.role, input.seasonStats);
  const potential = potentialCeiling(
    input.player,
    age,
    input.potentialOverall,
    input.developmentCaps,
  );
  const rng = createRng(input.seed);
  const controlled = input.controlledPlayer === true;
  const planFocus = controlled ? input.offseasonPlan?.focusSkills : undefined;
  const naturalFocus =
    planFocus !== undefined
      ? planFocus
      : controlled && input.developmentPlan != null
        ? focusRatings(input.developmentPlan.focus)
        : [];
  const growthMultiplier = controlled ? (input.offseasonPlan?.growthMultiplier ?? 1) : 1;
  let ratings = applyNaturalGrowth(
    input.player.ratings,
    input.player,
    age,
    potential,
    archetype,
    profile,
    naturalFocus,
    rng,
    input.developmentCaps,
    growthMultiplier,
    controlled ? (input.teamWinRate ?? 0.5) : undefined,
  );
  ratings = applyAging(ratings, age, rng);
  if (controlled && input.offseasonPlan != null) {
    ratings = applyPlanTraining(
      ratings,
      input.player,
      potential,
      archetype,
      profile,
      input.offseasonPlan,
      rng,
      input.developmentCaps,
    );
  }

  const pointsEarned = controlled ? earnedPoints(profile, input.seasonStats.gamesPlayed) : 0;
  const banked = controlled ? nonNegativeInteger(input.bankedDevelopmentPoints) + pointsEarned : 0;
  const requestedSpend = controlled ? nonNegativeInteger(input.manualUpgrade?.points) : 0;
  const budget = Math.min(banked, requestedSpend, 12);
  let pointsSpent = 0;
  if (input.manualUpgrade !== undefined && budget > 0 && controlled) {
    const upgrade = applyManualUpgrade(
      ratings,
      input.player,
      potential,
      archetype,
      profile,
      input.manualUpgrade.focus,
      budget,
      rng,
      input.developmentCaps,
    );
    ratings = upgrade.ratings;
    pointsSpent = upgrade.spent;
  }

  const ratingChanges = REQUIRED_RATING_KEYS.flatMap((rating) => {
    const before = input.player.ratings[rating];
    const after = ratings[rating];
    return before === after ? [] : [{ rating, before, after }];
  });
  const nextOverall = hoopLegacyOverallOf(ratings, input.player.positions);
  const player = { ...input.player, ratings, overall: nextOverall };
  return {
    player,
    age: Math.min(99, age + 1),
    archetype: classifyArchetype(player),
    potentialOverall: potential,
    ratingChanges,
    developmentPointsEarned: pointsEarned,
    developmentPointsSpent: pointsSpent,
    developmentPointsRemaining: banked - pointsSpent,
  };
}
