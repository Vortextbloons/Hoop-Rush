import {
  createEngineContext,
  prepareFullCourtPlayoffAiGame,
  simulateFullCourtAiGames,
  simulateFullCourtPlayoffGame,
  simulateFullCourtSeasonSlot,
  simulateFullCourtTrainingCamp,
  simulateFullCourtUserSlot,
  type FullCourtPlayoffLock,
  type FullCourtSeasonLock,
} from '@hoop-rush/engine';
import {
  FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
  fullCourtWorkerMessageSchema,
  fullCourtWorkerRequestSchema,
  type FullCourtWorkerPlayoffPayload,
  type FullCourtWorkerSeasonLock,
} from '../lib/features/full-court/full-court-worker-protocol';
import * as worker from '../lib/workers/worker-protocol';

const engineContext = createEngineContext();
const FAILURE_MESSAGE = 'unknown full court worker failure';

// Locked inputs are immutable and dominate the payload: hydrate once per run/digest.
const seasonLocks = new worker.LockCache<FullCourtSeasonLock>();
const playoffLocks = new worker.LockCache<FullCourtPlayoffLock>();

const post = worker.createParsedMessagePoster(fullCourtWorkerMessageSchema);
const postError = worker.createErrorPoster(
  fullCourtWorkerMessageSchema,
  FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
  'type',
  'full-court-error',
  { fallback: FAILURE_MESSAGE },
);

const seasonMissing = 'the worker has not hydrated this run; send the locked season again';

function seasonLockFor(input: {
  readonly runId: string;
  readonly lockDigest: string;
  readonly lock?: FullCourtWorkerSeasonLock;
}): FullCourtSeasonLock {
  return seasonLocks.require(`${input.runId}:${input.lockDigest}`, input.lock, seasonMissing);
}

function playoffLockFor(input: {
  readonly runId: string;
  readonly lockDigest: string;
  readonly playoffLock?: FullCourtWorkerPlayoffPayload;
}): FullCourtPlayoffLock {
  const payload = input.playoffLock;
  if (payload === undefined) {
    return playoffLocks.require(
      `${input.runId}:${input.lockDigest}`,
      undefined,
      'the worker has not hydrated this run; send the locked playoff inputs again',
    );
  }
  const seasonLock =
    payload.seasonLock ??
    seasonLockFor({ runId: input.runId, lockDigest: payload.seasonLockDigest });
  // The runner marks the season hydrated after a playoff bootstrap too.
  seasonLocks.set(`${input.runId}:${payload.seasonLockDigest}`, seasonLock);
  const lock: FullCourtPlayoffLock = {
    digest: payload.digest,
    seasonLock,
    standings: payload.standings,
    initialHealth: payload.initialHealth,
    regularScores: payload.regularScores,
    firstGameDay: payload.firstGameDay,
  };
  playoffLocks.set(`${input.runId}:${payload.digest}`, lock);
  return lock;
}

worker.listenForWorkerRequests(
  fullCourtWorkerRequestSchema,
  (request) => {
    const reply = (type: string, fields: Record<string, unknown>): void => {
      post({
        schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: request.requestId,
        ...fields,
      });
    };
    try {
      if (request.type === 'full-court-simulate-slot') {
        const lock = seasonLockFor(request);
        const outcome = simulateFullCourtSeasonSlot(
          lock,
          request.checkpoint,
          engineContext,
          request.options,
        );
        reply('full-court-slot-result', { outcome });
        return;
      }
      if (request.type === 'full-court-simulate-user-slot') {
        const lock = seasonLockFor(request);
        const outcome = simulateFullCourtUserSlot(
          lock,
          request.checkpoint,
          engineContext,
          request.options,
        );
        reply('full-court-user-slot-result', { outcome });
        return;
      }
      if (request.type === 'full-court-simulate-ai-games') {
        const lock = seasonLockFor(request);
        const chunk = simulateFullCourtAiGames(
          lock,
          request.checkpoint,
          request.gameIds,
          engineContext,
        );
        reply('full-court-ai-games-result', { chunk });
        return;
      }
      if (request.type === 'full-court-simulate-practice') {
        const lock = seasonLockFor(request);
        const report = simulateFullCourtTrainingCamp(
          lock.season,
          {
            seed: request.seed,
            opponentTeamId: request.opponentTeamId,
            ...(request.options ?? {}),
          },
          engineContext,
        );
        reply('full-court-practice-result', { report });
        return;
      }
      const lock = playoffLockFor(request);
      if (request.aiOffset !== undefined) {
        const result = prepareFullCourtPlayoffAiGame(
          lock,
          request.checkpoint,
          engineContext,
          request.aiOffset,
        );
        reply('full-court-prepared-game-result', { result });
        return;
      }
      const outcome = simulateFullCourtPlayoffGame(
        lock,
        request.checkpoint,
        engineContext,
        request.options,
      );
      reply('full-court-game-result', { outcome });
    } catch (error) {
      postError(
        request.requestId,
        error instanceof worker.LockMissingError ? 'lock-missing' : 'internal',
        error,
      );
    }
  },
  () => {
    postError('unknown', 'internal', 'unrecognised full court worker request');
  },
);
