import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  eraSimulationProfileSchema,
  franchiseIdSchema,
  fullCourtAvailabilitySchema,
  fullCourtDefensiveMatchupsSchema,
  fullCourtGameResultSchema,
  fullCourtHealthProfileSetSchema,
  fullCourtOffensiveHierarchySchema,
  fullCourtRotationPlanInputSchema,
  fullCourtTacticsSchema,
  fullCourtTapeEventSchema,
  hoopLegacyAppliedApproachSchema,
  hoopLegacyApproachSchema,
  hoopLegacyCareerRoleSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacyTeamHealthMapSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  simulationPlayerSchema,
  type SeasonKey,
  type Seed,
} from '@hoop-rush/data-contracts';
import { requireHoopLegacyEraProfile } from '@hoop-rush/application/hoop-legacy';
import type {
  FullCourtGameResult,
  FullCourtTapeEvent,
  HoopLegacyApproach,
} from '@hoop-rush/engine';
import { z } from 'zod';

export const HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION = 1;

/** Stable identity for a packaged health profile set, so it crosses once. */
export function hoopLegacyHealthProfilesKey(profiles: {
  readonly version: string;
  readonly catalogHash: string;
  readonly evidenceHash: string;
}): string {
  return `${profiles.version}:${profiles.catalogHash}:${profiles.evidenceHash}`;
}

const futureGameDaysSchema = z
  .object({
    home: z.array(z.number().int().nonnegative()).optional(),
    away: z.array(z.number().int().nonnegative()).optional(),
  })
  .strict();

const healthRequestFields = {
  health: hoopLegacyTeamHealthMapSchema.optional(),
  futureGameDays: futureGameDaysSchema.optional(),
  injuryProfiles: fullCourtHealthProfileSetSchema.optional(),
  healthProfilesKey: z.string().min(1).max(160).optional(),
};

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
  dayOffset: z.number().int().nonnegative(),
  ...healthRequestFields,
});

function refineFixtureRequest(
  request: z.infer<typeof fixtureRequestShape>,
  context: z.RefinementCtx,
): void {
  const { fixture, input } = request;
  try {
    requireHoopLegacyEraProfile({ seasonKey: request.seasonKey }, input.profile);
  } catch (error) {
    context.addIssue({
      code: 'custom',
      path: ['input', 'profile'],
      message: error instanceof Error ? error.message : 'profile is not valid for this season',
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

const seasonBatchEntrySchema = z
  .object({
    fixture: hoopLegacyScheduledFixtureSchema,
    approach: hoopLegacyApproachSchema.nullable().optional(),
  })
  .strict();

const seasonBatchRequestSchema = requestBase.extend({
  type: z.literal('hoop-legacy-simulate-season-batch'),
  universeId: idSchema,
  seasonDigest: z.string().min(1).max(64),
  universe: hoopLegacyUniverseSchema.optional(),
  fixtures: z.array(seasonBatchEntrySchema).min(1).max(64),
  health: hoopLegacyTeamHealthMapSchema.optional(),
  injuryProfiles: fullCourtHealthProfileSetSchema.optional(),
  healthProfilesKey: z.string().min(1).max(160).optional(),
});

const playoffPlanSchema = z
  .object({
    seriesId: z.string().min(1).max(64),
    round: z.number().int().min(1).max(4),
    seriesSlot: z.number().int().min(0).max(7),
    gameOrdinal: z.number().int().min(1).max(7),
    gameId: idSchema,
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    homeSeed: z.number().int().min(1).max(15),
    awaySeed: z.number().int().min(1).max(15),
    userSide: z.enum(['home', 'away']).nullable(),
    isFinals: z.boolean(),
    seed: seedSchema,
  })
  .strict()
  .superRefine((plan, context) => {
    if (plan.homeTeamId === plan.awayTeamId) {
      context.addIssue({
        code: 'custom',
        path: ['awayTeamId'],
        message: 'a playoff fixture needs two distinct franchises',
      });
    }
    if (plan.isFinals !== (plan.round === 4)) {
      context.addIssue({
        code: 'custom',
        path: ['isFinals'],
        message: 'only the fourth round is the Finals',
      });
    }
  });

const playoffFixtureRequestShape = requestBase.extend({
  universeId: idSchema,
  seasonDigest: z.string().min(1).max(64),
  universe: hoopLegacyUniverseSchema.optional(),
  plan: playoffPlanSchema,
  approach: hoopLegacyApproachSchema.nullable().optional(),
  playoffGameIndex: z.number().int().nonnegative(),
  dayOffset: z.number().int().nonnegative(),
  ...healthRequestFields,
});

const seasonBatchResultSchema = z
  .array(
    z
      .object({
        facts: hoopLegacyGameFactsSchema,
        approach: hoopLegacyAppliedApproachSchema.nullable(),
      })
      .strict(),
  )
  .min(1)
  .max(64);

export const hoopLegacyWorkerRequestSchema = z
  .discriminatedUnion('type', [
    fixtureRequestSchema.extend({ type: z.literal('hoop-legacy-simulate-fixture') }),
    fixtureRequestSchema.extend({ type: z.literal('hoop-legacy-simulate-watched-fixture') }),
    seasonBatchRequestSchema,
    playoffFixtureRequestShape.extend({
      type: z.literal('hoop-legacy-simulate-playoff-fixture'),
    }),
    playoffFixtureRequestShape.extend({
      type: z.literal('hoop-legacy-simulate-watched-playoff-fixture'),
    }),
  ])
  .superRefine((request, context) => {
    if (
      request.injuryProfiles !== undefined &&
      request.healthProfilesKey !== hoopLegacyHealthProfilesKey(request.injuryProfiles)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['healthProfilesKey'],
        message: 'the health profile key does not match the supplied profiles',
      });
    }
    if (
      request.type === 'hoop-legacy-simulate-fixture' ||
      request.type === 'hoop-legacy-simulate-watched-fixture'
    ) {
      refineFixtureRequest(request, context);
      return;
    }
    const fixtures =
      request.type === 'hoop-legacy-simulate-season-batch'
        ? request.fixtures.map((entry) => entry.fixture)
        : [];
    for (const [index, fixture] of fixtures.entries()) {
      if (fixture.scheduleOrder + 1 > HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures', index],
          message: 'a season batch fixture is outside the regular season',
        });
      }
    }
  });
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
        type: z.literal('hoop-legacy-season-batch-result'),
        results: seasonBatchResultSchema,
      })
      .strict(),
    requestBase
      .extend({
        type: z.literal('hoop-legacy-playoff-fixture-result'),
        facts: hoopLegacyPlayoffGameFactsSchema,
      })
      .strict(),
    requestBase
      .extend({
        type: z.literal('hoop-legacy-watched-playoff-fixture-result'),
        facts: hoopLegacyPlayoffGameFactsSchema,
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
export type HoopLegacyWorkerSeasonBatchResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-season-batch-result' }
>;
export type HoopLegacyWorkerPlayoffFixtureResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-playoff-fixture-result' }
>;
export type HoopLegacyWorkerWatchedPlayoffFixtureResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-watched-playoff-fixture-result' }
>;
export type HoopLegacyWorkerErrorMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-error' }
>;
export type HoopLegacyPlayoffPlan = z.infer<typeof playoffPlanSchema>;
