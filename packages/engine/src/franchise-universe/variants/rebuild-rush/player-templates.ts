import type {
  Position,
  ProgressionTrajectory,
  RebuildRushPlayerTemplate,
  SimulationRatings,
  SimulationTendencies,
  UniverseBodyType,
  UniverseCharacterTier,
  UniverseWorkEthicTier,
} from '@hoop-rush/data-contracts';
import { POSITION_RATING_OFFSETS, POSITION_TENDENCY_BASE } from '../../../prospect-gen/profiles.ts';

type RatingKey = keyof SimulationRatings;
type TendencyKey = keyof SimulationTendencies;

export interface RebuildRushPlayerTemplateDefinition {
  readonly label: string;
  readonly archetypeDetail: string;
  readonly defaultOverall: number;
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly flatPotential: boolean;
  readonly potentialHeadroom: number;
  readonly trajectory: ProgressionTrajectory;
  readonly bodyType: UniverseBodyType;
  readonly workEthicTier: UniverseWorkEthicTier;
  readonly characterTier: UniverseCharacterTier;
  readonly strengths: readonly string[];
  readonly weaknesses: readonly string[];
  readonly swingSkill: string;
  readonly traits: readonly string[];
  readonly stamina: number;
  readonly durability: number;
  /** Ratings that define the archetype's intended weaknesses and must survive overall calibration. */
  readonly fixedRatingKeys?: readonly RatingKey[];
}

/**
 * Reusable fictional-player archetypes. Scenario definitions pick a template
 * and layer explicit rating/tendency overrides or an overallTarget on top.
 */
export const REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY: Readonly<Record<RebuildRushPlayerTemplate, RebuildRushPlayerTemplateDefinition>> = {
  'tryout-bum': {
    label: 'Open Tryout Legend',
    archetypeDetail: 'Open-tryout survivor',
    defaultOverall: 20,
    ratingDelta: {},
    tendencyDelta: {
      usageRate: -12,
      passRate: -18,
      shotRate: -10,
      driveRate: -14,
      postUpRate: -4,
      threePointRate: -16,
      freeThrowRate: -10,
      turnoverRate: 14,
      isolationRate: -6,
      pickAndRollBallHandlerRate: -10,
      pickAndRollRollManRate: -6,
      spotUpRate: -10,
      transitionRate: -10,
      cutRate: -8,
      foulRate: 12,
      stealAttemptRate: -8,
      blockAttemptRate: -8,
      crashOffensiveGlassRate: -8,
    },
    flatPotential: true,
    potentialHeadroom: 0,
    trajectory: 'Steady',
    bodyType: 'compact',
    workEthicTier: 'low',
    characterTier: 'immature',
    strengths: ['Shows up on time', 'Owns a whistle'],
    weaknesses: ['Basketball', 'Everything else'],
    swingSkill: 'Remembering which hoop is theirs',
    traits: ['raw', 'needs-structure'],
    stamina: 45,
    durability: 45,
  },
  'aging-max-veteran': {
    label: 'Max-Contract Veteran',
    archetypeDetail: 'Aging max scorer',
    defaultOverall: 77,
    ratingDelta: {
      insideScoring: 4,
      midrange: 5,
      threePoint: 2,
      freeThrow: 4,
      ballHandling: 2,
      passing: 2,
      offensiveIq: 5,
      defensiveIq: 1,
      perimeterDefense: -3,
      interiorDefense: -2,
      speed: -7,
      strength: 2,
      vertical: -6,
    },
    tendencyDelta: { usageRate: 9, isolationRate: 8, postUpRate: 4, transitionRate: -4 },
    flatPotential: true,
    potentialHeadroom: 0,
    trajectory: 'Steady',
    bodyType: 'stocky',
    workEthicTier: 'steady',
    characterTier: 'competitive',
    strengths: ['Shot creation', 'Veteran scorer'],
    weaknesses: ['Defense', 'Father Time'],
    swingSkill: 'Passing out of doubles',
    traits: ['polished', 'alpha-mentality'],
    stamina: 50,
    durability: 48,
  },
  'aging-overpaid-starter': {
    label: 'Overpaid Starter',
    archetypeDetail: 'Declining starter',
    defaultOverall: 72,
    ratingDelta: {
      insideScoring: 2,
      midrange: 3,
      threePoint: 1,
      offensiveIq: 3,
      perimeterDefense: -1,
      interiorDefense: 1,
      speed: -5,
      strength: 3,
      vertical: -4,
    },
    tendencyDelta: { usageRate: 4, postUpRate: 3, transitionRate: -3 },
    flatPotential: true,
    potentialHeadroom: 0,
    trajectory: 'Steady',
    bodyType: 'powerful',
    workEthicTier: 'steady',
    characterTier: 'professional',
    strengths: ['Wing size', 'Catch-and-shoot'],
    weaknesses: ['Foot speed', 'Contract'],
    swingSkill: 'Switching onto guards',
    traits: ['polished'],
    stamina: 52,
    durability: 50,
  },
  'aging-overpaid-role-player': {
    label: 'Overpaid Role Player',
    archetypeDetail: 'Overpaid connector',
    defaultOverall: 65,
    ratingDelta: { threePoint: 3, midrange: 1, offensiveIq: 2, perimeterDefense: 1, speed: -4, vertical: -3 },
    tendencyDelta: { usageRate: -3, spotUpRate: 5, transitionRate: -2 },
    flatPotential: true,
    potentialHeadroom: 0,
    trajectory: 'Steady',
    bodyType: 'balanced',
    workEthicTier: 'steady',
    characterTier: 'quiet',
    strengths: ['Corner threes', 'Veteran spacing'],
    weaknesses: ['Athleticism', 'Role vs. salary'],
    swingSkill: 'Second-unit creation',
    traits: ['coach-favorite'],
    stamina: 52,
    durability: 50,
  },
  'young-rotation-flyer': {
    label: 'Young Rotation Flyer',
    archetypeDetail: 'Athletic young wing',
    defaultOverall: 62,
    ratingDelta: { threePoint: 2, perimeterDefense: 2, steal: 3, speed: 4, vertical: 4 },
    tendencyDelta: { transitionRate: 6, cutRate: 4, threePointRate: 3 },
    flatPotential: false,
    potentialHeadroom: 8,
    trajectory: 'Prodigy',
    bodyType: 'lanky',
    workEthicTier: 'driven',
    characterTier: 'competitive',
    strengths: ['Transition burst', 'Defensive motor'],
    weaknesses: ['Handle', 'Half-court reads'],
    swingSkill: 'Pull-up three',
    traits: ['early-bloomer', 'two-way-motor'],
    stamina: 58,
    durability: 55,
  },
  'young-minimum-flyer': {
    label: 'Minimum-Salary Flyer',
    archetypeDetail: 'Summer-league lottery ticket',
    defaultOverall: 55,
    ratingDelta: { speed: 3, vertical: 3, steal: 2, perimeterDefense: 1 },
    tendencyDelta: { transitionRate: 4, threePointRate: 2 },
    flatPotential: false,
    potentialHeadroom: 10,
    trajectory: 'Late Bloomer',
    bodyType: 'compact',
    workEthicTier: 'inconsistent',
    characterTier: 'quiet',
    strengths: ['Cheap energy', 'Open-floor athlete'],
    weaknesses: ['Skill level', 'Consistency'],
    swingSkill: 'Spot-up jumper',
    traits: ['raw', 'streaky'],
    stamina: 55,
    durability: 52,
  },
  'undersized-star': {
    label: 'Undersized Superstar',
    archetypeDetail: 'Elite small guard',
    defaultOverall: 86,
    ratingDelta: {
      insideScoring: 7,
      closeShot: 8,
      midrange: 8,
      threePoint: 9,
      freeThrow: 8,
      ballHandling: 12,
      passing: 8,
      offensiveIq: 9,
      perimeterDefense: 2,
      interiorDefense: -45,
      offensiveRebound: -55,
      defensiveRebound: -55,
      block: -60,
      speed: 9,
      vertical: 2,
      strength: -38,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'strength'],
    tendencyDelta: {
      usageRate: 11,
      shotRate: 8,
      driveRate: 6,
      threePointRate: 8,
      isolationRate: 8,
      pickAndRollBallHandlerRate: 10,
      passRate: 4,
    },
    flatPotential: true,
    potentialHeadroom: 2,
    trajectory: 'Steady',
    bodyType: 'compact',
    workEthicTier: 'relentless',
    characterTier: 'leader',
    strengths: ['Shot creation', 'Three-level scoring'],
    weaknesses: ['Interior defense', 'Rebounding'],
    swingSkill: 'Playoff-level rim pressure',
    traits: ['alpha-mentality', 'gym-rat', 'coach-favorite'],
    stamina: 62,
    durability: 55,
  },
  'undersized-sniper': {
    label: 'Undersized Sniper',
    archetypeDetail: 'Small-ball sharpshooter',
    defaultOverall: 82,
    ratingDelta: {
      threePoint: 14,
      midrange: 8,
      freeThrow: 10,
      ballHandling: 5,
      offensiveIq: 5,
      perimeterDefense: 1,
      interiorDefense: -50,
      offensiveRebound: -55,
      defensiveRebound: -55,
      block: -60,
      speed: 5,
      vertical: 1,
      strength: -36,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'strength'],
    tendencyDelta: { threePointRate: 16, spotUpRate: 12, usageRate: 6, passRate: 2 },
    flatPotential: true,
    potentialHeadroom: 1,
    trajectory: 'Steady',
    bodyType: 'compact',
    workEthicTier: 'driven',
    characterTier: 'competitive',
    strengths: ['Movement shooting', 'Quick trigger'],
    weaknesses: ['Size', 'Rim protection'],
    swingSkill: 'On-ball defense',
    traits: ['streaky', 'film-junkie'],
    stamina: 60,
    durability: 54,
  },
  'undersized-creator': {
    label: 'Undersized Creator',
    archetypeDetail: 'Small transition guard',
    defaultOverall: 79,
    ratingDelta: {
      insideScoring: 4,
      closeShot: 6,
      threePoint: 4,
      freeThrow: 4,
      ballHandling: 10,
      passing: 9,
      offensiveIq: 6,
      perimeterDefense: 1,
      interiorDefense: -48,
      offensiveRebound: -55,
      defensiveRebound: -55,
      block: -60,
      speed: 10,
      vertical: 3,
      strength: -38,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'strength'],
    tendencyDelta: { transitionRate: 14, driveRate: 10, passRate: 7, usageRate: 5 },
    flatPotential: true,
    potentialHeadroom: 2,
    trajectory: 'Steady',
    bodyType: 'compact',
    workEthicTier: 'driven',
    characterTier: 'competitive',
    strengths: ['Open-floor speed', 'Finish at the rim'],
    weaknesses: ['Half-court defense', 'Size'],
    swingSkill: 'Pull-up three',
    traits: ['two-way-motor', 'playoff-riser'],
    stamina: 60,
    durability: 55,
  },
  'undersized-chaser': {
    label: 'Undersized Chaser',
    archetypeDetail: 'Small ball-handler',
    defaultOverall: 76,
    ratingDelta: {
      threePoint: 4,
      midrange: 4,
      ballHandling: 12,
      passing: 10,
      offensiveIq: 5,
      perimeterDefense: 2,
      steal: 4,
      interiorDefense: -48,
      offensiveRebound: -55,
      defensiveRebound: -55,
      block: -60,
      speed: 7,
      strength: -38,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'strength'],
    tendencyDelta: { passRate: 10, pickAndRollBallHandlerRate: 10, driveRate: 6 },
    flatPotential: true,
    potentialHeadroom: 2,
    trajectory: 'Steady',
    bodyType: 'compact',
    workEthicTier: 'steady',
    characterTier: 'quiet',
    strengths: ['Tight handle', 'Pick-and-roll passing'],
    weaknesses: ['Interior defense', 'Rebounding'],
    swingSkill: 'Three-point consistency',
    traits: ['film-junkie'],
    stamina: 58,
    durability: 55,
  },
  'undersized-forward': {
    label: 'Undersized Forward',
    archetypeDetail: 'Small-ball four',
    defaultOverall: 70,
    ratingDelta: {
      insideScoring: 3,
      closeShot: 4,
      threePoint: 3,
      ballHandling: 2,
      passing: 2,
      offensiveIq: 3,
      offensiveRebound: -35,
      defensiveRebound: -38,
      perimeterDefense: 2,
      interiorDefense: -40,
      block: -44,
      speed: 3,
      strength: -20,
      vertical: 2,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'strength'],
    tendencyDelta: { cutRate: 6, transitionRate: 4, crashOffensiveGlassRate: 2 },
    flatPotential: false,
    potentialHeadroom: 4,
    trajectory: 'Steady',
    bodyType: 'balanced',
    workEthicTier: 'steady',
    characterTier: 'competitive',
    strengths: ['Switchable energy', 'Smart cuts'],
    weaknesses: ['Interior size', 'Glass work'],
    swingSkill: 'Corner three',
    traits: ['locker-room-glue'],
    stamina: 58,
    durability: 54,
  },
  'undersized-big': {
    label: 'Undersized Emergency Big',
    archetypeDetail: 'Small-ball center',
    defaultOverall: 73,
    ratingDelta: {
      insideScoring: 4,
      closeShot: 5,
      midrange: 1,
      threePoint: 2,
      freeThrow: 1,
      ballHandling: -2,
      passing: 1,
      offensiveIq: 2,
      offensiveRebound: -42,
      defensiveRebound: -45,
      perimeterDefense: 1,
      interiorDefense: -45,
      block: -48,
      defensiveIq: 1,
      speed: 1,
      strength: 0,
      vertical: 1,
    },
    fixedRatingKeys: ['interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound'],
    tendencyDelta: { postUpRate: 4, cutRate: 5, crashOffensiveGlassRate: 4 },
    flatPotential: true,
    potentialHeadroom: 1,
    trajectory: 'Steady',
    bodyType: 'stocky',
    workEthicTier: 'steady',
    characterTier: 'professional',
    strengths: ['Screening', 'Low-post craft'],
    weaknesses: ['Rim protection', 'Rebounding'],
    swingSkill: 'Short-roll passing',
    traits: ['coach-favorite', 'polished'],
    stamina: 58,
    durability: 54,
  },
};

export function templateRatings(
  template: RebuildRushPlayerTemplate,
  position: Position,
  overrides?: Readonly<Partial<Record<RatingKey, number>>>,
): SimulationRatings {
  const definition = REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY[template];
  // Positional offsets are authored over the core ratings; the loop below
  // only visits keys the offsets object actually carries.
  const offsets = POSITION_RATING_OFFSETS[position] as Readonly<Partial<Record<RatingKey, number>>>;
  const raw: Record<string, number> = {};
  for (const key of Object.keys(offsets) as RatingKey[]) {
    // Explicit content overrides are absolute ratings; everything else is
    // shaped from the template's target/position offsets. The open-tryout
    // template sits on the schema floor (20) with no positional bonus.
    const override = overrides?.[key];
    const value =
      override !== undefined
        ? override
        : template === 'tryout-bum'
          ? 20
          : definition.defaultOverall + (offsets[key] ?? 0) + (definition.ratingDelta[key] ?? 0);
    raw[key] = Math.round(Math.max(20, Math.min(99, value)));
  }
  return raw as unknown as SimulationRatings;
}

export function templateTendencies(
  template: RebuildRushPlayerTemplate,
  position: Position,
  overrides?: Readonly<Partial<Record<TendencyKey, number>>>,
): SimulationTendencies {
  const definition = REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY[template];
  const base = POSITION_TENDENCY_BASE[position];
  const raw: Record<string, number> = {};
  for (const key of Object.keys(base) as TendencyKey[]) {
    const override = overrides?.[key];
    const delta = definition.tendencyDelta[key] ?? 0;
    const value = override !== undefined ? override : base[key] + delta;
    raw[key] = Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
  }
  return raw as unknown as SimulationTendencies;
}

export function ratingKeysOf(): readonly RatingKey[] {
  return Object.keys(POSITION_RATING_OFFSETS.PG) as RatingKey[];
}
