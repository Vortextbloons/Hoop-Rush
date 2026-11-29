import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  eraSimulationProfileSchema,
  franchiseIdSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  idSchema,
  seasonKeySchema,
  seedSchema,
  simulationPlayerSchema,
} from '@hoop-rush/data-contracts';
import { HOOP_LEGACY_MODERN_ERA_ID } from '@hoop-rush/application/hoop-legacy';
import { z } from 'zod';

export const HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION = 1;

const teamInputSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    roster: z.array(simulationPlayerSchema).min(5).max(20),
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

export const hoopLegacyWorkerRequestSchema = requestBase
  .extend({
    type: z.literal('hoop-legacy-simulate-fixture'),
    seasonKey: seasonKeySchema,
    fixture: hoopLegacyScheduledFixtureSchema,
    input: fixtureInputSchema,
  })
  .strict()
  .superRefine((request, context) => {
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
  });
export type HoopLegacyWorkerRequest = z.infer<typeof hoopLegacyWorkerRequestSchema>;

export const hoopLegacyWorkerMessageSchema = z.discriminatedUnion('type', [
  requestBase
    .extend({
      type: z.literal('hoop-legacy-fixture-result'),
      facts: hoopLegacyGameFactsSchema,
    })
    .strict(),
  requestBase
    .extend({
      type: z.literal('hoop-legacy-error'),
      code: z.enum(['invalid-request', 'simulation-failed', 'invalid-result']),
      message: z.string().min(1).max(512),
    })
    .strict(),
]);
export type HoopLegacyWorkerMessage = z.infer<typeof hoopLegacyWorkerMessageSchema>;
export type HoopLegacyWorkerFixtureResultMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-fixture-result' }
>;
export type HoopLegacyWorkerErrorMessage = Extract<
  HoopLegacyWorkerMessage,
  { type: 'hoop-legacy-error' }
>;
