import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_TEAM_COUNT,
  capRushLeagueGameIdSchema,
  capRushPlayoffGamePlanSchema,
  fullCourtLeagueGameSchema,
  fullCourtPerkRuntimeSchema,
  fullCourtPlayoffCheckpointSchema,
  fullCourtPlayoffScoreSchema,
  fullCourtPracticeReportSchema,
  fullCourtSeasonAiCheckpointSchema,
  fullCourtSeasonCheckpointSchema,
  fullCourtSeasonLockSchema,
  fullCourtSeasonScoreSchema,
  fullCourtSeasonSlotOptionsSchema,
  fullCourtStandingsSchema,
  fullCourtTeamHealthSchema,
  fullCourtTrainingCampOptionsSchema,
  idSchema,
  seedSchema,
  type FullCourtPlayoffCheckpoint,
  type FullCourtSeasonCheckpoint,
  type Seed,
} from '@hoop-rush/data-contracts';
import type {
  FullCourtAiGameChunk,
  FullCourtPlayoffGameOutcome,
  FullCourtPlayoffLock,
  FullCourtSeasonLock,
  FullCourtSeasonSlotOptions,
  FullCourtSeasonSlotOutcome,
  FullCourtTrainingCampOptions,
  FullCourtUserSlotOutcome,
  prepareFullCourtPlayoffAiGame,
} from '@hoop-rush/engine';
import { z } from 'zod';

export const FULL_COURT_WORKER_WIRE_SCHEMA_VERSION = 1;

const SLOT_GAMES = NBA_TEAM_COUNT / 2;
const LEAGUE_GAMES = (NBA_TEAM_COUNT * NBA_REGULAR_SEASON_GAMES_PER_TEAM) / 2;

const sideSchema = z.enum(['home', 'away']);
const sidesSchema = z.array(sideSchema).min(1).max(2);
const boundedString64Schema = z.string().min(1).max(64);
const sideHealthSchema = z.object({
  home: fullCourtTeamHealthSchema,
  away: fullCourtTeamHealthSchema,
});
const healthByTeamSchema = z.record(boundedString64Schema, fullCourtTeamHealthSchema);

/**
 * The first playoff request carries the playoff inputs plus the locked season
 * when the worker has not hydrated it yet. Later requests reference the cached
 * copies by run and digest so the large rosters and schedule are not cloned
 * again for every game.
 */
export const fullCourtWorkerPlayoffPayloadSchema = z.object({
  digest: seedSchema,
  seasonLockDigest: seedSchema,
  seasonLock: fullCourtSeasonLockSchema.optional(),
  standings: fullCourtStandingsSchema,
  initialHealth: z.record(z.string().min(1), fullCourtTeamHealthSchema),
  regularScores: z.array(fullCourtSeasonScoreSchema).length(LEAGUE_GAMES),
  firstGameDay: z.number().int().nonnegative(),
});
export type FullCourtWorkerPlayoffPayload = z.infer<typeof fullCourtWorkerPlayoffPayloadSchema>;
export type FullCourtWorkerSeasonLock = z.infer<typeof fullCourtSeasonLockSchema>;

const fullCourtPlayoffFixtureSchema = capRushPlayoffGamePlanSchema.extend({
  gameId: z.string().min(1).max(128),
  dayOffset: z.number().int().nonnegative(),
});

function isRestConflict(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  return outcome.kind === 'rest-conflict' && sidesSchema.safeParse(outcome.sides).success;
}

/**
 * Engine game outputs are large and have no data-contract schema yet. Validate
 * the resumable health and the envelope discriminants here; the engine audit
 * already checked accounting in the worker.
 */
function isGameHealthOutcome(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  if (outcome.kind === 'rest-conflict') return isRestConflict(outcome);
  if (outcome.kind === 'forfeit') {
    return (
      sidesSchema.safeParse(outcome.sides).success &&
      (outcome.winner === null || outcome.winner === 'home' || outcome.winner === 'away') &&
      sideHealthSchema.safeParse(outcome.health).success
    );
  }
  if (outcome.kind !== 'played') return false;
  if (!sideHealthSchema.safeParse(outcome.health).success) return false;
  if (!Array.isArray(outcome.injuries)) return false;
  if (outcome.tape !== null && !Array.isArray(outcome.tape)) return false;
  const result = outcome.result;
  if (typeof result !== 'object' || result === null) return false;
  const game = result as Record<string, unknown>;
  return (
    game.schemaVersion === 1 &&
    typeof game.home === 'object' &&
    game.home !== null &&
    typeof game.away === 'object' &&
    game.away !== null
  );
}

function isResolvedGameOutcome(value: unknown): boolean {
  return isGameHealthOutcome(value) && !isRestConflict(value);
}

function isDecisionOutcome(outcome: Record<string, unknown>, fixtureSchema: z.ZodType): boolean {
  return (
    (outcome.reason === 'rest-conflict' || outcome.reason === 'confirm-forfeit') &&
    fixtureSchema.safeParse(outcome.fixture).success
  );
}

const seasonSlotOutcomeSchema = z.custom<FullCourtSeasonSlotOutcome>((value) => {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  if (outcome.kind === 'season-complete') return true;
  if (outcome.kind === 'decision') {
    return isDecisionOutcome(outcome, fullCourtLeagueGameSchema);
  }
  if (outcome.kind !== 'simulated') return false;
  return (
    fullCourtSeasonCheckpointSchema.safeParse(outcome.checkpoint).success &&
    z.array(fullCourtSeasonScoreSchema).length(SLOT_GAMES).safeParse(outcome.scores).success &&
    isResolvedGameOutcome(outcome.userGame)
  );
}, 'invalid full court season slot outcome');

const playoffGameOutcomeSchema = z.custom<FullCourtPlayoffGameOutcome>((value) => {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  if (outcome.kind === 'playoffs-complete') return true;
  if (outcome.kind === 'decision') {
    return isDecisionOutcome(outcome, fullCourtPlayoffFixtureSchema);
  }
  if (outcome.kind !== 'simulated') return false;
  return (
    fullCourtPlayoffCheckpointSchema.safeParse(outcome.checkpoint).success &&
    isResolvedGameOutcome(outcome.game)
  );
}, 'invalid full court playoff outcome');

const userSlotOutcomeSchema = z.custom<FullCourtUserSlotOutcome>((value) => {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  if (outcome.kind === 'season-complete') return true;
  if (outcome.kind === 'decision') {
    return isDecisionOutcome(outcome, fullCourtLeagueGameSchema);
  }
  if (outcome.kind !== 'user-ready') return false;
  return (
    typeof outcome.slot === 'number' &&
    typeof outcome.userGameId === 'string' &&
    fullCourtSeasonScoreSchema.safeParse(outcome.userScore).success &&
    healthByTeamSchema.safeParse(outcome.healthByTeam).success &&
    (outcome.perkRuntime === undefined ||
      fullCourtPerkRuntimeSchema.safeParse(outcome.perkRuntime).success) &&
    isResolvedGameOutcome(outcome.userGame)
  );
}, 'invalid full court user slot outcome');

const aiGameChunkSchema = z.custom<FullCourtAiGameChunk>((value) => {
  if (typeof value !== 'object' || value === null) return false;
  const chunk = value as Record<string, unknown>;
  return (
    z.array(fullCourtSeasonScoreSchema).min(1).max(SLOT_GAMES).safeParse(chunk.scores).success &&
    healthByTeamSchema.safeParse(chunk.healthByTeam).success
  );
}, 'invalid full court AI game chunk');

const fullCourtWorkerBase = z.object({
  schemaVersion: z.literal(FULL_COURT_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedString64Schema,
});

interface RunReference {
  readonly runId: string;
  readonly lockDigest: string;
}

interface CheckpointReference extends RunReference {
  readonly checkpoint: {
    readonly runId: string;
    readonly lockDigest: string;
  };
}

interface SeasonLockReference {
  readonly lock?: {
    readonly digest: string;
    readonly season: { readonly runId: string };
  };
}

interface GameReference extends CheckpointReference {
  readonly playoffLock?: {
    readonly digest: string;
    readonly seasonLockDigest: string;
    readonly seasonLock?: {
      readonly digest: string;
      readonly season: { readonly runId: string };
    };
  };
}

function refineCheckpointReference(request: CheckpointReference, context: z.RefinementCtx): void {
  if (request.checkpoint.runId !== request.runId) {
    context.addIssue({ code: 'custom', message: 'checkpoint run does not match the request' });
  }
  if (request.checkpoint.lockDigest !== request.lockDigest) {
    context.addIssue({ code: 'custom', message: 'checkpoint lock does not match the request' });
  }
}

function refineSeasonLockReference(
  request: RunReference & SeasonLockReference,
  context: z.RefinementCtx,
  scope = 'request',
): void {
  if (request.lock === undefined) return;
  if (request.lock.season.runId !== request.runId) {
    context.addIssue({
      code: 'custom',
      message: `locked season run does not match the ${scope}`,
    });
  }
  if (request.lock.digest !== request.lockDigest) {
    context.addIssue({
      code: 'custom',
      message: `locked season digest does not match the ${scope}`,
    });
  }
}

function refineSeasonRequest(
  request: CheckpointReference & SeasonLockReference,
  context: z.RefinementCtx,
): void {
  refineCheckpointReference(request, context);
  refineSeasonLockReference(request, context);
}

function refinePracticeRequest(
  request: RunReference & SeasonLockReference,
  context: z.RefinementCtx,
): void {
  refineSeasonLockReference(request, context, 'practice request');
}

function refineGameRequest(request: GameReference, context: z.RefinementCtx): void {
  refineCheckpointReference(request, context);
  const payload = request.playoffLock;
  if (payload === undefined) return;
  if (payload.digest !== request.lockDigest) {
    context.addIssue({ code: 'custom', message: 'playoff lock does not match the request' });
  }
  if (payload.seasonLock !== undefined) {
    if (payload.seasonLock.season.runId !== request.runId) {
      context.addIssue({
        code: 'custom',
        message: 'locked season run does not match the request',
      });
    }
    if (payload.seasonLock.digest !== payload.seasonLockDigest) {
      context.addIssue({
        code: 'custom',
        message: 'locked season digest does not match the playoff inputs',
      });
    }
  }
}

const runReferenceShape = {
  runId: idSchema,
  lockDigest: seedSchema,
};
const seasonLockReferenceShape = {
  ...runReferenceShape,
  lock: fullCourtSeasonLockSchema.optional(),
};
const seasonSlotRequestShape = {
  ...seasonLockReferenceShape,
  checkpoint: fullCourtSeasonCheckpointSchema,
  options: fullCourtSeasonSlotOptionsSchema.optional(),
};

export const fullCourtWorkerSlotRequestSchema = fullCourtWorkerBase
  .extend({
    type: z.literal('full-court-simulate-slot'),
    ...seasonSlotRequestShape,
  })
  .superRefine(refineSeasonRequest);

export const fullCourtWorkerPracticeRequestSchema = fullCourtWorkerBase
  .extend({
    type: z.literal('full-court-simulate-practice'),
    ...seasonLockReferenceShape,
    seed: seedSchema,
    opponentTeamId: boundedString64Schema,
    options: fullCourtTrainingCampOptionsSchema.optional(),
  })
  .superRefine(refinePracticeRequest);

export const fullCourtWorkerGameRequestSchema = fullCourtWorkerBase
  .extend({
    type: z.literal('full-court-simulate-game'),
    ...runReferenceShape,
    playoffLock: fullCourtWorkerPlayoffPayloadSchema.optional(),
    checkpoint: fullCourtPlayoffCheckpointSchema,
    aiOffset: z.number().int().min(1).max(7).optional(),
    options: fullCourtSeasonSlotOptionsSchema.optional(),
  })
  .superRefine(refineGameRequest);

export const fullCourtWorkerUserSlotRequestSchema = fullCourtWorkerBase
  .extend({
    type: z.literal('full-court-simulate-user-slot'),
    ...seasonSlotRequestShape,
  })
  .superRefine(refineSeasonRequest);

export const fullCourtWorkerAiGamesRequestSchema = fullCourtWorkerBase
  .extend({
    type: z.literal('full-court-simulate-ai-games'),
    ...seasonLockReferenceShape,
    checkpoint: fullCourtSeasonAiCheckpointSchema,
    gameIds: z.array(capRushLeagueGameIdSchema).min(1).max(SLOT_GAMES),
  })
  .superRefine(refineSeasonRequest);

export const fullCourtWorkerRequestSchema = z.discriminatedUnion('type', [
  fullCourtWorkerSlotRequestSchema,
  fullCourtWorkerUserSlotRequestSchema,
  fullCourtWorkerAiGamesRequestSchema,
  fullCourtWorkerGameRequestSchema,
  fullCourtWorkerPracticeRequestSchema,
]);

export const fullCourtWorkerSlotResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-slot-result'),
  outcome: seasonSlotOutcomeSchema,
});

export const fullCourtWorkerGameResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-game-result'),
  outcome: playoffGameOutcomeSchema,
});

type PreparedPlayoffGame = ReturnType<typeof prepareFullCourtPlayoffAiGame>;
const fullCourtWorkerPreparedGameResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-prepared-game-result'),
  result: z.object({
    score: fullCourtPlayoffScoreSchema,
    game: z.custom<PreparedPlayoffGame['game']>(isResolvedGameOutcome),
  }),
});

export const fullCourtWorkerPracticeResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-practice-result'),
  report: fullCourtPracticeReportSchema,
});

export const fullCourtWorkerErrorSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-error'),
  code: z.enum(['lock-missing', 'internal']),
  message: z.string().min(1).max(512),
});
export type FullCourtWorkerErrorMessage = z.infer<typeof fullCourtWorkerErrorSchema>;

export const fullCourtWorkerUserSlotResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-user-slot-result'),
  outcome: userSlotOutcomeSchema,
});

export const fullCourtWorkerAiGamesResultSchema = fullCourtWorkerBase.extend({
  type: z.literal('full-court-ai-games-result'),
  chunk: aiGameChunkSchema,
});

export const fullCourtWorkerMessageSchema = z.discriminatedUnion('type', [
  fullCourtWorkerSlotResultSchema,
  fullCourtWorkerUserSlotResultSchema,
  fullCourtWorkerAiGamesResultSchema,
  fullCourtWorkerGameResultSchema,
  fullCourtWorkerPreparedGameResultSchema,
  fullCourtWorkerPracticeResultSchema,
  fullCourtWorkerErrorSchema,
]);
export type FullCourtWorkerMessage = z.infer<typeof fullCourtWorkerMessageSchema>;

interface FullCourtWorkerBaseRequestInput {
  readonly schemaVersion: typeof FULL_COURT_WORKER_WIRE_SCHEMA_VERSION;
  readonly requestId: string;
  readonly runId: string;
  readonly lockDigest: Seed;
}

interface FullCourtWorkerSeasonRequestInput extends FullCourtWorkerBaseRequestInput {
  readonly lock?: FullCourtSeasonLock;
}

interface FullCourtWorkerCheckpointRequestInput extends FullCourtWorkerSeasonRequestInput {
  readonly checkpoint: FullCourtSeasonCheckpoint;
  readonly options?: FullCourtSeasonSlotOptions;
}

export interface FullCourtWorkerSlotRequestInput extends FullCourtWorkerCheckpointRequestInput {
  readonly type: 'full-court-simulate-slot';
}

export type FullCourtWorkerPlayoffPayloadInput = Omit<FullCourtPlayoffLock, 'seasonLock'> & {
  readonly seasonLockDigest: Seed;
  readonly seasonLock?: FullCourtSeasonLock;
};

export interface FullCourtWorkerGameRequestInput extends FullCourtWorkerBaseRequestInput {
  readonly type: 'full-court-simulate-game';
  readonly playoffLock?: FullCourtWorkerPlayoffPayloadInput;
  readonly checkpoint: FullCourtPlayoffCheckpoint;
  readonly aiOffset?: number;
  readonly options?: FullCourtSeasonSlotOptions;
}

export interface FullCourtWorkerPracticeRequestInput extends FullCourtWorkerSeasonRequestInput {
  readonly type: 'full-court-simulate-practice';
  readonly seed: Seed;
  readonly opponentTeamId: string;
  readonly options?: FullCourtTrainingCampOptions;
}

export interface FullCourtWorkerUserSlotRequestInput extends FullCourtWorkerCheckpointRequestInput {
  readonly type: 'full-court-simulate-user-slot';
}

export interface FullCourtWorkerAiGamesRequestInput extends FullCourtWorkerSeasonRequestInput {
  readonly type: 'full-court-simulate-ai-games';
  readonly checkpoint: FullCourtSeasonCheckpoint;
  readonly gameIds: readonly string[];
}

export type FullCourtWorkerRequestInput =
  | FullCourtWorkerSlotRequestInput
  | FullCourtWorkerUserSlotRequestInput
  | FullCourtWorkerAiGamesRequestInput
  | FullCourtWorkerGameRequestInput
  | FullCourtWorkerPracticeRequestInput;
