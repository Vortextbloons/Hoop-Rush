import { createEngineContext, createLeagueSimulation } from '@hoop-rush/engine';
import { leagueWorkerMessageSchema, leagueWorkerRequestSchema } from '@hoop-rush/data-contracts';
import * as worker from '../lib/workers/worker-protocol';
import { sleep } from '../lib/sleep';

const CHUNK_GAMES = 256;
let currentRequestId: string | null = null;
let requestToken = 0;

const post = worker.createMessagePoster(leagueWorkerMessageSchema);
const postError = worker.createSimpleErrorPoster(leagueWorkerMessageSchema, 1, 'error');

worker.listenForWorkerRequests(
  leagueWorkerRequestSchema,
  (request) => {
    if (request.type === 'cancel') {
      if (request.requestId === currentRequestId) requestToken += 1;
      return;
    }
    currentRequestId = request.requestId;
    requestToken += 1;
    const token = requestToken;
    void (async () => {
      try {
        const context = createEngineContext();
        const simulation = createLeagueSimulation(
          { seed: request.seed, bracket: request.bracket, profile: request.profile },
          context,
        );
        post({
          schemaVersion: 1,
          type: 'progress',
          requestId: request.requestId,
          gamesDone: simulation.gamesDone,
          gamesTotal: simulation.gamesTotal,
        });
        while (simulation.gamesDone < simulation.gamesTotal && token === requestToken) {
          simulation.advance(CHUNK_GAMES);
          post({
            schemaVersion: 1,
            type: 'progress',
            requestId: request.requestId,
            gamesDone: simulation.gamesDone,
            gamesTotal: simulation.gamesTotal,
          });
          await sleep(0);
        }
        if (token !== requestToken) return;
        post({
          schemaVersion: 1,
          type: 'result',
          requestId: request.requestId,
          record: simulation.finish(),
        });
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
