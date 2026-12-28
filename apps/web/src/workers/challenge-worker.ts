import {
  createEngineContext,
  createGameInput,
  createGameBatchSimulator,
  type EngineContext,
} from '@hoop-rush/engine';
import type { GameResult } from '@hoop-rush/data-contracts';
import { workerMessageSchema, workerRequestSchema } from '@hoop-rush/data-contracts';
import * as worker from '../lib/workers/worker-protocol';
const CHALLENGE_GAMES_PER_RUN = 82;
const BATCH_SIZE = 8;
const YIELD_INTERVAL_MS = 8;
let currentRequestId: string | null = null;
let requestToken = 0;
const post = worker.createMessagePoster(workerMessageSchema);
const postError = worker.createSimpleErrorPoster(workerMessageSchema, 1, 'error');
worker.listenForWorkerRequests(
  workerRequestSchema,
  (request) => {
    if (request.type === 'cancel') {
      if (request.requestId === currentRequestId) {
        requestToken += 1;
      }
      return;
    }
    currentRequestId = request.requestId;
    requestToken += 1;
    const token = requestToken;
    const context: EngineContext = createEngineContext({
      engineVersion: request.engineVersion,
    });
    void (async () => {
      const simulate = createGameBatchSimulator(context);
      let delivered = 0;
      const yieldDue = worker.createWorkerYield(YIELD_INTERVAL_MS);
      try {
        for (
          let gameNumber = request.startGameNumber;
          gameNumber <= CHALLENGE_GAMES_PER_RUN && token === requestToken;
          gameNumber += BATCH_SIZE
        ) {
          const results: GameResult[] = [];
          const last = Math.min(gameNumber + BATCH_SIZE - 1, CHALLENGE_GAMES_PER_RUN);
          for (let n = gameNumber; n <= last; n += 1) {
            results.push(simulate(createGameInput(request.run, request.profile, n)));
            delivered += 1;
          }
          if (token !== requestToken) break;
          post({
            schemaVersion: 1,
            type: 'results',
            requestId: request.requestId,
            fromGameNumber: gameNumber,
            results,
          });
          const pause = yieldDue();
          if (pause !== null) await pause;
        }
        if (token === requestToken) {
          post({
            schemaVersion: 1,
            type: 'complete',
            requestId: request.requestId,
            gamesDelivered: delivered,
            cancelled: false,
          });
        }
      } catch (error) {
        postError(request.requestId, worker.workerErrorMessage(error));
      }
    })();
  },
  () => {
    postError(currentRequestId ?? 'unknown', 'worker received an invalid request');
  },
);
export {};
