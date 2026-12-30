import {
  advanceRewritePlayoffs,
  advanceRewriteRegular,
  createEngineContext,
} from '@hoop-rush/engine';
import {
  createCodedErrorPoster,
  createParsedMessagePoster,
  createWorkerYield,
  listenForWorkerRequests,
} from '../lib/workers/worker-protocol';
import {
  REWRITE_WORKER_WIRE_SCHEMA_VERSION,
  rewriteWorkerMessageSchema,
  rewriteWorkerRequestSchema,
  type RewriteWorkerRegularRequest,
} from '../lib/features/rewrite/rewrite-worker-protocol';

const engineContext = createEngineContext();
const FAILURE_MESSAGE = 'unknown rewrite worker failure';
const YIELD_INTERVAL_MS = 8;
const cancelledRequests = new Set<string>();

const post = createParsedMessagePoster(rewriteWorkerMessageSchema);
const postError = createCodedErrorPoster(
  rewriteWorkerMessageSchema,
  REWRITE_WORKER_WIRE_SCHEMA_VERSION,
  'rewrite-error',
  FAILURE_MESSAGE,
);

async function simulateRegular(request: RewriteWorkerRegularRequest): Promise<void> {
  let current = request.state;
  const total = Math.min(request.count, Math.max(0, 82 - current.completedRegularSlots));
  const yieldIfDue = createWorkerYield(YIELD_INTERVAL_MS);
  for (let completed = 1; completed <= total; completed += 1) {
    if (cancelledRequests.has(request.requestId)) {
      cancelledRequests.delete(request.requestId);
      postError(request.requestId, 'cancelled', 'rewrite simulation cancelled');
      return;
    }
    const gamesBefore = current.games.length;
    const slot = current.completedRegularSlots + 1;
    current = advanceRewriteRegular(
      current,
      request.scenario,
      request.profile,
      engineContext,
      1,
    ).state;
    const userGame = current.games
      .slice(gamesBefore)
      .find(
        (game) =>
          game.homeTeamId === request.scenario.teamId ||
          game.awayTeamId === request.scenario.teamId,
      );
    const userHome = userGame?.homeTeamId === request.scenario.teamId;
    const opponentTeamId =
      userGame === undefined ? null : userHome ? userGame.awayTeamId : userGame.homeTeamId;
    const opponent = request.scenario.teams.find((team) => team.teamId === opponentTeamId);
    post({
      schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
      type: 'rewrite-progress',
      requestId: request.requestId,
      completed,
      total,
      ...(userGame === undefined || opponent === undefined
        ? {}
        : {
            latest: {
              slot,
              userGameId: userGame.gameId,
              opponentAbbreviation: opponent.abbreviation,
              userPoints: userHome ? userGame.homePoints : userGame.awayPoints,
              opponentPoints: userHome ? userGame.awayPoints : userGame.homePoints,
              won: userHome
                ? userGame.homePoints > userGame.awayPoints
                : userGame.awayPoints > userGame.homePoints,
            },
          }),
    });
    const pause = yieldIfDue();
    if (pause !== null) await pause;
  }
  cancelledRequests.delete(request.requestId);
  post({
    schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
    type: 'rewrite-simulated',
    requestId: request.requestId,
    state: current,
  });
}

listenForWorkerRequests(
  rewriteWorkerRequestSchema,
  (request) => {
    if (request.type === 'rewrite-cancel') {
      cancelledRequests.add(request.requestId);
      return;
    }
    if (request.type === 'rewrite-simulate-regular') {
      void simulateRegular(request).catch((error: unknown) => {
        postError(request.requestId, 'internal', error);
      });
      return;
    }
    try {
      if (cancelledRequests.has(request.requestId)) {
        cancelledRequests.delete(request.requestId);
        postError(request.requestId, 'cancelled', 'rewrite simulation cancelled');
        return;
      }
      const next = advanceRewritePlayoffs(
        request.state,
        request.scenario,
        request.profile,
        engineContext,
      ).state;
      post({
        schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
        type: 'rewrite-simulated',
        requestId: request.requestId,
        state: next,
      });
    } catch (error) {
      postError(request.requestId, 'internal', error);
    }
  },
  () => {
    postError('unknown', 'internal', 'unrecognised rewrite worker request');
  },
);
