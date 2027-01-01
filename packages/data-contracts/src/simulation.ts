import { z } from 'zod';
import { playerIdSchema, seedSchema } from './ids.ts';
import { positionUnionSchema } from './positions.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { ratingProfileSchema } from './ratings-model.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { THREE_POINT_RECONSTRUCTION_VERSION } from './versions.ts';
/**
 * The original 18 ratings. Battle/Havoc's Wasm ABI encodes exactly these
 * fields in this order, so new basketball-specific ratings are appended below
 * as extended ratings instead of changing the battle layout.
 */
export const CORE_RATING_KEYS = [
  'insideScoring',
  'closeShot',
  'midrange',
  'threePoint',
  'freeThrow',
  'ballHandling',
  'passing',
  'offensiveIq',
  'offensiveRebound',
  'defensiveRebound',
  'perimeterDefense',
  'interiorDefense',
  'steal',
  'block',
  'defensiveIq',
  'speed',
  'strength',
  'vertical',
] as const;
export type CoreRatingKey = (typeof CORE_RATING_KEYS)[number];

/**
 * Meaningful basketball splits layered over the core ratings: shot context,
 * finishing package, playmaking detail, defensive role detail, and
 * rebounding/movement. Every extended key falls back to the core rating it
 * refines when absent (older saves and existing catalog data), so parsing old
 * data leaves core simulation behavior unchanged.
 */
export const EXTENDED_RATING_KEYS = [
  'catchAndShootThree',
  'pullUpThree',
  'cornerThree',
  'shotSelection',
  'drivingLayup',
  'drivingDunk',
  'contactFinishing',
  'postScoring',
  'passAccuracy',
  'courtVision',
  'ballSecurity',
  'dribbleCreation',
  'onBallContainment',
  'screenNavigation',
  'perimeterContest',
  'postDefense',
  'rimProtection',
  'helpDefense',
  'onBallStripping',
  'passingLaneAnticipation',
  'boxOut',
  'lateralQuickness',
  'acceleration',
] as const;
export type ExtendedRatingKey = (typeof EXTENDED_RATING_KEYS)[number];

/** Core rating each extended rating is split from (legacy fallback owner). */
export const EXTENDED_RATING_SOURCE: Readonly<Record<ExtendedRatingKey, CoreRatingKey>> = {
  catchAndShootThree: 'threePoint',
  pullUpThree: 'threePoint',
  cornerThree: 'threePoint',
  shotSelection: 'offensiveIq',
  drivingLayup: 'insideScoring',
  drivingDunk: 'insideScoring',
  contactFinishing: 'insideScoring',
  postScoring: 'insideScoring',
  passAccuracy: 'passing',
  courtVision: 'passing',
  ballSecurity: 'ballHandling',
  dribbleCreation: 'ballHandling',
  onBallContainment: 'perimeterDefense',
  screenNavigation: 'perimeterDefense',
  perimeterContest: 'perimeterDefense',
  postDefense: 'interiorDefense',
  rimProtection: 'interiorDefense',
  helpDefense: 'defensiveIq',
  onBallStripping: 'steal',
  passingLaneAnticipation: 'steal',
  boxOut: 'defensiveRebound',
  lateralQuickness: 'speed',
  acceleration: 'speed',
};

export const REQUIRED_RATING_KEYS = [...CORE_RATING_KEYS, ...EXTENDED_RATING_KEYS] as const;

const ratingValueSchema = z.number().int().min(0).max(100);
const coreRatingShape = {
  insideScoring: ratingValueSchema,
  closeShot: ratingValueSchema,
  midrange: ratingValueSchema,
  threePoint: ratingValueSchema,
  freeThrow: ratingValueSchema,
  ballHandling: ratingValueSchema,
  passing: ratingValueSchema,
  offensiveIq: ratingValueSchema,
  offensiveRebound: ratingValueSchema,
  defensiveRebound: ratingValueSchema,
  perimeterDefense: ratingValueSchema,
  interiorDefense: ratingValueSchema,
  steal: ratingValueSchema,
  block: ratingValueSchema,
  defensiveIq: ratingValueSchema,
  speed: ratingValueSchema,
  strength: ratingValueSchema,
  vertical: ratingValueSchema,
} as const;
const extendedRatingShape = {
  catchAndShootThree: ratingValueSchema.optional(),
  pullUpThree: ratingValueSchema.optional(),
  cornerThree: ratingValueSchema.optional(),
  shotSelection: ratingValueSchema.optional(),
  drivingLayup: ratingValueSchema.optional(),
  drivingDunk: ratingValueSchema.optional(),
  contactFinishing: ratingValueSchema.optional(),
  postScoring: ratingValueSchema.optional(),
  passAccuracy: ratingValueSchema.optional(),
  courtVision: ratingValueSchema.optional(),
  ballSecurity: ratingValueSchema.optional(),
  dribbleCreation: ratingValueSchema.optional(),
  onBallContainment: ratingValueSchema.optional(),
  screenNavigation: ratingValueSchema.optional(),
  perimeterContest: ratingValueSchema.optional(),
  postDefense: ratingValueSchema.optional(),
  rimProtection: ratingValueSchema.optional(),
  helpDefense: ratingValueSchema.optional(),
  onBallStripping: ratingValueSchema.optional(),
  passingLaneAnticipation: ratingValueSchema.optional(),
  boxOut: ratingValueSchema.optional(),
  lateralQuickness: ratingValueSchema.optional(),
  acceleration: ratingValueSchema.optional(),
} as const;

export type SimulationRatings = Record<CoreRatingKey, number> & Record<ExtendedRatingKey, number>;
type SimulationRatingsInputShape = { [K in CoreRatingKey]: number } & Partial<{ [K in ExtendedRatingKey]: number }>;

/**
 * Input schema for persisted/imported ratings. Core fields are required; any
 * missing extended field is split from its source core rating. Use this
 * schema directly (not `.partial()`) when validating fragments.
 */
export const simulationRatingsInputSchema = z.object({ ...coreRatingShape, ...extendedRatingShape }).strict();

export function expandSimulationRatings(input: SimulationRatingsInputShape): SimulationRatings {
  const expanded: Record<string, number> = { ...input };
  for (const key of EXTENDED_RATING_KEYS) {
    if (expanded[key] === undefined) {
      expanded[key] = input[EXTENDED_RATING_SOURCE[key]];
    }
  }
  return expanded as SimulationRatings;
}

export const simulationRatingsSchema = simulationRatingsInputSchema.transform((input) =>
  expandSimulationRatings(input as SimulationRatingsInputShape),
);
export const REQUIRED_TENDENCY_KEYS = [
  'usageRate',
  'passRate',
  'shotRate',
  'driveRate',
  'postUpRate',
  'rimFrequency',
  'shortMidFrequency',
  'longMidFrequency',
  'cornerThreeFrequency',
  'aboveBreakThreeFrequency',
  'threePointRate',
  'freeThrowRate',
  'turnoverRate',
  'isolationRate',
  'pickAndRollBallHandlerRate',
  'pickAndRollRollManRate',
  'spotUpRate',
  'transitionRate',
  'cutRate',
  'foulRate',
  'stealAttemptRate',
  'blockAttemptRate',
  'crashOffensiveGlassRate',
] as const;
export const simulationTendenciesSchema = z
  .object({
    usageRate: z.number().min(0).max(100),
    passRate: z.number().min(0).max(100),
    shotRate: z.number().min(0).max(100),
    driveRate: z.number().min(0).max(100),
    postUpRate: z.number().min(0).max(100),
    rimFrequency: z.number().min(0).max(100),
    shortMidFrequency: z.number().min(0).max(100),
    longMidFrequency: z.number().min(0).max(100),
    cornerThreeFrequency: z.number().min(0).max(100),
    aboveBreakThreeFrequency: z.number().min(0).max(100),
    threePointRate: z.number().min(0).max(100),
    freeThrowRate: z.number().min(0).max(100),
    turnoverRate: z.number().min(0).max(100),
    isolationRate: z.number().min(0).max(100),
    pickAndRollBallHandlerRate: z.number().min(0).max(100),
    pickAndRollRollManRate: z.number().min(0).max(100),
    spotUpRate: z.number().min(0).max(100),
    transitionRate: z.number().min(0).max(100),
    cutRate: z.number().min(0).max(100),
    foulRate: z.number().min(0).max(100),
    stealAttemptRate: z.number().min(0).max(100),
    blockAttemptRate: z.number().min(0).max(100),
    crashOffensiveGlassRate: z.number().min(0).max(100),
  })
  .strict();
export type SimulationTendencies = z.infer<typeof simulationTendenciesSchema>;
export const simulationAnchorsSchema = z.object({
  gamesPlayed: z.number().int().nonnegative(),
  minutesPerGame: z.number().min(0).max(60),
  pointsPerGame: z.number().nonnegative(),
  fieldGoalAttemptsPerGame: z.number().nonnegative().optional(),
  reboundsPerGame: z.number().nonnegative(),
  offensiveReboundsPerGame: z.number().nonnegative(),
  defensiveReboundsPerGame: z.number().nonnegative(),
  assistsPerGame: z.number().nonnegative(),
  stealsPerGame: z.number().nonnegative(),
  blocksPerGame: z.number().nonnegative(),
  turnoversPerGame: z.number().nonnegative(),
  fieldGoalPct: z.number().min(0).max(1),
  threePointPct: z.number().min(0).max(1).nullable(),
  freeThrowPct: z.number().min(0).max(1),
  threePointAttemptRate: z.number().min(0).max(1).nullable(),
  freeThrowAttemptRate: z.number().min(0).max(1),
  threePointPctShrunk: z.number().min(0).max(1).nullable().optional(),
  freeThrowPctShrunk: z.number().min(0).max(1).nullable().optional(),
  threePointPctPrior: z.number().min(0).max(1).nullable().optional(),
  freeThrowPctPrior: z.number().min(0).max(1).nullable().optional(),
  rateShrinkAttempts: z.number().int().nonnegative().optional(),
});
export type SimulationAnchors = z.infer<typeof simulationAnchorsSchema>;
export const offensiveLoadSchema = z.object({
  attemptsPer36: z.number().min(0).max(120),
  observedAttemptsPer36: z.number().min(0).max(120).optional(),
  source: z.enum(['observed-attempts', 'derived-attempts', 'tendency']),
  confidence: z.number().min(0).max(1),
});
export const reconstructedThreePointProfileSchema = z.object({
  modelVersion: z.literal(THREE_POINT_RECONSTRUCTION_VERSION),
  accuracyConservative: z.number().min(0).max(1),
  accuracyMean: z.number().min(0).max(1),
  accuracyStdDev: z.number().min(0).max(0.5),
  attemptRateConservative: z.number().min(0).max(1),
  attemptRateMean: z.number().min(0).max(1),
  attemptRateStdDev: z.number().min(0).max(0.5),
  confidence: z.literal('high').or(z.literal('medium')).or(z.literal('low')),
  floor: z.number().min(0).max(1),
  zoneFloors: z.object({ cornerThree: z.number().min(0).max(1), aboveBreakThree: z.number().min(0).max(1) }),
  evidence: z.object({ missingFeatures: z.number().int().nonnegative(), sourceFields: z.array(z.string().min(1).max(64)) }),
});
export type ReconstructedThreePointProfile = z.infer<typeof reconstructedThreePointProfileSchema>;
export const simulationPlayerSchema = z.object({
  playerId: playerIdSchema,
  playerVersionId: playerVersionIdSchema.optional(),
  displayName: z.string().min(1).max(96),
  positions: positionUnionSchema,
  heightInches: z.number().int().min(59).max(96).nullable(),
  weightLbs: z.number().int().min(120).max(400).nullable(),
  ratings: simulationRatingsSchema,
  tendencies: simulationTendenciesSchema,
  anchors: simulationAnchorsSchema.optional(),
  offensiveLoad: offensiveLoadSchema.optional(),
  reconstructedThreePoint: reconstructedThreePointProfileSchema.optional(),
  overall: z.number().int().min(0).max(100).optional(),
  ratingProfile: ratingProfileSchema.optional(),
});
export type SimulationPlayer = z.infer<typeof simulationPlayerSchema>;
export const simulationTeamSchema = z.object({
  teamId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(96),
  players: z.array(simulationPlayerSchema).length(5),
});
export type SimulationTeam = z.infer<typeof simulationTeamSchema>;
export const gameSimulationInputSchema = z.object({
  schemaVersion: z.literal(2),
  seed: seedSchema,
  gameNumber: z.number().int().min(1).max(82),
  dataVersion: z.string().min(1).max(64),
  profile: eraSimulationProfileSchema,
  home: simulationTeamSchema,
  away: simulationTeamSchema,
});
export type GameSimulationInput = z.infer<typeof gameSimulationInputSchema>;
export const SIMULATION_RATINGS: SimulationRatings = expandSimulationRatings({
  insideScoring: 78,
  closeShot: 70,
  midrange: 68,
  threePoint: 65,
  freeThrow: 74,
  ballHandling: 70,
  passing: 70,
  offensiveIq: 70,
  offensiveRebound: 60,
  defensiveRebound: 65,
  perimeterDefense: 62,
  interiorDefense: 62,
  steal: 60,
  block: 60,
  defensiveIq: 62,
  speed: 70,
  strength: 65,
  vertical: 66,
});
export const SIMULATION_TENDENCIES: SimulationTendencies = {
  usageRate: 20,
  passRate: 30,
  shotRate: 25,
  driveRate: 18,
  postUpRate: 5,
  rimFrequency: 30,
  shortMidFrequency: 20,
  longMidFrequency: 14,
  cornerThreeFrequency: 8,
  aboveBreakThreeFrequency: 12,
  threePointRate: 20,
  freeThrowRate: 22,
  turnoverRate: 12,
  isolationRate: 10,
  pickAndRollBallHandlerRate: 25,
  pickAndRollRollManRate: 10,
  spotUpRate: 20,
  transitionRate: 15,
  cutRate: 10,
  foulRate: 2,
  stealAttemptRate: 8,
  blockAttemptRate: 10,
  crashOffensiveGlassRate: 12,
};
