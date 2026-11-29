import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  eraSimulationProfileSchema,
  franchiseIdSchema,
  fullCourtAvailabilitySchema,
  fullCourtDefensiveMatchupsSchema,
  fullCourtGameResultSchema,
  fullCourtOffensiveHierarchySchema,
  fullCourtRotationPlanInputSchema,
  fullCourtTacticsSchema,
  fullCourtTapeEventSchema,
  hoopLegacyCareerRoleSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  simulationPlayerSchema,
  type SeasonKey,
  type Seed,
} from '@hoop-rush/data-contracts';
import { HOOP_LEGACY_MODERN_ERA_ID } from '@hoop-rush/application/hoop-legacy';
import type {
  FullCourtGameResult,
  FullCourtTapeEvent,
  HoopLegacyApproach,
} from '@hoop-rush/engine';
import { z } from 'zod';

export const HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION = 1;

const HOOP_LEGACY_APPROACH_VALUES = [
  'scoring-load',
  'creation-load',
  'defensive-assignment',
] as const satisfies readonly HoopLegacyApproach[];

const controlledAthleteSchema = z
  .object({
    playerId: playerIdSchema,
    approach: z.enum(HOOP_LEGACY_APPROACH_VALUES),
    role: hoopLegacyCareerRoleSchema,
  })
  .strict();

const teamInputSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    roster: z.array(simulationPlayerSchema).min(5).max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM),
    availability: z
      .array(fullCourtAvailabilitySchema)
      .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)
      .optional(),
    activePlayerIds: z.array(playerIdSchema).min(5).max(12).optional(),
    rotation: fullCourtRotationPlanInputSchema.optional(),
    tactics: fullCourtTacticsSchema.optional(),
    hierarchy: fullCourtOffensiveHierarchySchema.optional(),
    defensiveMatchups: fullCourtDefensiveMatchupsSchema.optional(),
    controlledAthlete: controlledAthleteSchema.optional(),
  })
  .strict();

const fixtureInputSchema = z
  .object({
    schemaVersion: z.literal(1),
    runSeed: seedSchema,
    fixtureId: idSchema,
    gameNumber: z.number().int().min(1).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    dataVersion: z.string().min(1).max(64),
    profile: eraSimulationProfileSchema,
    home: teamInputSchema,
    away: teamInputSchema,
  })
  .strict();

const requestBase = z.object({
  schemaVersion: z.literal(HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION),
  requestId: z.string().min(1).max(64),
});

const fixtureRequestShape = requestBase.extend({
  seasonKey: seasonKeySchema,
  fixture: hoopLegacyScheduledFixtureSchema,
  input: fixtureInputSchema,
});

function refineFixtureRequest(
  request: z.infer<typeof fixtureRequestShape>,
  context: z.RefinementCtx,
): void {
  const { fixture, input } = request;
  if (input.profile.eraId !== HOOP_LEGACY_MODERN_ERA_ID) {
    context.addIssue({
      code: 'custom',
      path: ['input', 'profile', 'eraId'],
      message: `fixture worker requires the ${HOOP_LEGACY_MODERN_ERA_ID} profile`,
    });
  }
  if (!input.profile.seasons.includes(request.seasonKey)) {
    context.addIssue({
      code: 'custom',
      path: ['input', 'profile', 'seasons'],
      message: 'profile does not cover the universe season',
    });
  }
  if (
    input.fixtureId !== fixture.fixtureId ||
    input.gameNumber !== fixture.scheduleOrder + 1 ||
    input.home.teamId !== fixture.homeFranchiseId ||
    input.away.teamId !== fixture.awayFranchiseId ||
    input.home.teamId === input.away.teamId
  ) {
    context.addIssue({
      code: 'custom',
      message: 'fixture worker input does not match the scheduled fixture',
    });
  }
  const playerIds = new Set<string>();
  for (const player of [...input.home.roster, ...input.away.roster]) {
    if (playerIds.has(player.playerId)) {
      context.addIssue({
        code: 'custom',
        path: ['input'],
        message: `player ${player.playerId} appears more than once`,
      });
    }
    playerIds.add(player.playerId);
  }
}

const fixtureRequestSchema = fixtureRequestShape.strict();

export const hoopLegacyWorkerRequestSchema = z
  .discriminatedUnion('type', [
    fixtureRequestSchema.extend({ type: z.literal('hoop-legacy-simulate-fixture') }),
    fixtureRequestSchema.extend({ type: z.literal('hoop-legacy-simulate-watched-fixture') }),
  ])
  .superRefine(refineFixtureRequest);
export type HoopLegacyWorkerRequest = z.infer<typeof hoopLegacyWorkerRequestSchema>;

/**
 * Identity plus the recorded game a watched fixture replays. The tape is
 * transient: only `facts` are ever committed to the save.
 */
export interface HoopLegacyFixturePlayback {
  readonly fixtureId: string;
  readonly seasonKey: SeasonKey;
  readonly gameNumber: number;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
  readonly seed: Seed;
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[];
}

export const hoopLegacyFixturePlaybackSchema: z.ZodType<HoopLegacyFixturePlayback> = z
  .object({
    fixtureId: idSchema,
    seasonKey: seasonKeySchema,
    gameNumber: z.number().int().min(1).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
    seed: seedSchema,
    result: fullCourtGameResultSchema,
    tape: z.array(fullCourtTapeEventSchema).min(1),
  })
  .strict()
  .superRefine((playback, context) => {
    if (
      playback.result.gameNumber !== playback.gameNumber ||
      playback.result.seed !== playback.seed ||
      playback.result.home.teamId !== playback.homeFranchiseId ||
      playback.result.away.teamId !== playback.awayFranchiseId ||
      playback.homeFranchiseId === playback.awayFranchiseId
    ) {
      context.addIssue({
        code: 'custom',
        message: 'playback result does not match the fixture identity',
      });
    }
  });

export const hoopLegacyWorkerMessageSchema = z
  .discriminatedUnion('type', [
    requestBase
      .extend({
        type: z.literal('hoop-legacy-fixture-result'),
        facts: hoopLegacyGameFactsSchema,
      })
      .strict(),
    requestBase
      .extend({
        type: z.literal('hoop-legacy-watched-fixture-result'),
        facts: hoopLegacyGameFactsSchema,
        playback: hoopLegacyFixturePlaybackSchema,
      })
      .strict(),
    requestBase
      .extend({
        type: z.literal('hoop-legacy-error'),
        code: z.enum(['invalid-request', 'simulation-failed', 'invalid-result']),
        message: z.string().min(1).max(512),
      })
      .strict(),
  ])
  .superRefine((message, context) => {
    if (message.type !== 'hoop-legacy-watched-fixture-result') return;
    const { facts, playback } = message;
    if (
      facts.fixtureId !== playback.fixtureId ||
      facts.seasonKey !== playback.seasonKey ||
      facts.scheduleOrder + 1 !== playback.gameNumber ||
      facts.homeFranchiseId !== playback.homeFranchiseId ||
      facts.awayFranchiseId !== playback.awayFranchiseId ||
      facts.homePoints !== playback.result.home.box.points ||
      facts.awayPoints !== playback.result.away.box.points
    ) {
      context.addIssue({
        code: 'custom',
        path: ['facts'],
        message: 'watched fixture facts do not match the recorded playback',
      });
    }
  });
export type HoopLegacyWorkerMessage = z.infer<typeof hoopLegacyWorkerMessageSchema>;
export type HoopLegacyWorkerFixtureResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-fixture-result' }
>;
export type HoopLegacyWorkerWatchedFixtureResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-watched-fixture-result' }
>;
export type HoopLegacyWorkerErrorMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-error' }
>;
