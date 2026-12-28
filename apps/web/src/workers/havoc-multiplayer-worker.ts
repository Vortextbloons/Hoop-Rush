import {
  HAVOC_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
  havocMultiplayerWorkerRequestSchema,
  havocMultiplayerWorkerResponseSchema,
  type HavocMultiplayerWorkerGameOutput,
} from '@hoop-rush/data-contracts';
import {
  auditHavocBattleGame,
  createEngineContext,
  havocBattleGameInputDigest,
  havocBattleGameResultDigest,
  havocBattleGameTapeDigest,
  simulateHavocBattleGame,
} from '@hoop-rush/engine';
import * as worker from '../lib/workers/worker-protocol';

let currentRequestId: string | null = null;
let requestToken = 0;

const post = worker.createMessagePoster(havocMultiplayerWorkerResponseSchema);
const postError = worker.createKindErrorPoster(
  havocMultiplayerWorkerResponseSchema,
  HAVOC_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
  'havoc-multiplayer-error',
);

worker.listenForWorkerRequests(
  havocMultiplayerWorkerRequestSchema,
  (request) => {
    currentRequestId = request.requestId;
    requestToken += 1;
    const token = requestToken;
    (() => {
      try {
        const context = createEngineContext();
        const { result, tape } = simulateHavocBattleGame(request.input, context);
        const audit = auditHavocBattleGame(request.input, result, tape);
        if (!audit.ok) {
          if (token !== requestToken) return;
          postError(
            request.requestId,
            'audit-failure',
            audit.findings.map((finding) => `${finding.code}: ${finding.message}`).join('; '),
          );
          return;
        }
        const output: HavocMultiplayerWorkerGameOutput = {
          result,
          tape,
          inputDigest: havocBattleGameInputDigest(request.input),
          resultDigest: havocBattleGameResultDigest(result),
          tapeDigest: havocBattleGameTapeDigest(tape),
        };
        if (token !== requestToken) return;
        post({
          schemaVersion: HAVOC_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
          kind: 'havoc-multiplayer-game',
          requestId: request.requestId,
          output,
        });
      } catch (error) {
        if (token !== requestToken) return;
        const message = worker.workerErrorMessage(error);
        postError(request.requestId, 'simulation-failed', worker.normalizeSimulationError(message));
      }
    })();
  },
  () => {
    postError(
      currentRequestId ?? 'unknown',
      'invalid-request',
      'havoc multiplayer worker received an invalid request',
    );
  },
);

export {};
