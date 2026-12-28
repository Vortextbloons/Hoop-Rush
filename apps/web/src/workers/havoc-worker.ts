import {
  HAVOC_WORKER_WIRE_SCHEMA_VERSION,
  havocLockedInputDigest,
  havocNextGameBatchSize,
  havocWorkerMessageSchema,
  havocWorkerRequestSchema,
  type HavocWorkerGameResult,
  type HavocWorkerSimulateRequest,
  type HavocWorkerTapeRequest,
} from '@hoop-rush/data-contracts';
import {
  buildHavocGameInput,
  createEngineContext,
  havocGameResultDigest,
  havocGameSummaryOf,
  havocGameTapeDigest,
  simulateAuditedHavocGame,
  simulateAuditedHavocSummaryGame,
} from '@hoop-rush/engine';
import * as worker from '../lib/workers/worker-protocol';

const engineContext = createEngineContext();
const FAILURE_MESSAGE = 'unknown havoc worker failure';
const cancelledRequests = new Set<string>();
const PROGRESS_INTERVAL_MS = 250;
const YIELD_INTERVAL_MS = 8;

const post = worker.createParsedMessagePoster(havocWorkerMessageSchema);
const postError = worker.createGameErrorPoster(
  havocWorkerMessageSchema,
  HAVOC_WORKER_WIRE_SCHEMA_VERSION,
  'havoc-error',
);
const errorMessage = (error: unknown): string => worker.workerErrorMessage(error, FAILURE_MESSAGE);

function assertRequestDigest(
  request: HavocWorkerTapeRequest | HavocWorkerSimulateRequest,
): boolean {
  if (havocLockedInputDigest(request.locked) === request.inputDigest) return true;
  postError(
    request.requestId,
    'invariant-failure',
    'the locked inputs do not match the request digest',
    request.type === 'havoc-tape' ? request.gameNumber : null,
  );
  return false;
}

// eslint-disable-next-line @typescript-eslint/require-await -- the body is synchronous engine work with promise-returning callers
async function runTape(request: HavocWorkerTapeRequest): Promise<void> {
  if (!assertRequestDigest(request)) return;
  try {
    const input = buildHavocGameInput({
      locked: request.locked,
      gameNumber: request.gameNumber,
      variant: request.variant,
    });
    const { result, tape, audit } = simulateAuditedHavocGame(input, engineContext);
    if (!audit.ok) {
      postError(
        request.requestId,
        'audit-failure',
        audit.findings.map((finding) => `${finding.code}: ${finding.message}`).join('; '),
        request.gameNumber,
      );
      return;
    }
    const resultDigest = havocGameResultDigest(result);
    post({
      schemaVersion: HAVOC_WORKER_WIRE_SCHEMA_VERSION,
      type: 'havoc-tape',
      requestId: request.requestId,
      variant: request.variant,
      gameNumber: request.gameNumber,
      inputDigest: result.inputDigest,
      resultDigest,
      tapeDigest: havocGameTapeDigest(tape),
      summary: havocGameSummaryOf(result, resultDigest),
      result,
      tape,
    });
  } catch (error) {
    postError(request.requestId, 'internal', errorMessage(error), request.gameNumber);
  }
}

async function runSimulation(request: HavocWorkerSimulateRequest): Promise<void> {
  if (!assertRequestDigest(request)) return;
  let delivered = 0;
  const progressDue = worker.createWorkerProgress(PROGRESS_INTERVAL_MS);
  const yieldDue = worker.createWorkerYield(YIELD_INTERVAL_MS);
  try {
    let offset = 0;
    while (offset < request.count) {
      if (cancelledRequests.has(request.requestId)) break;
      const target = havocNextGameBatchSize(request.count - offset);
      const batch: HavocWorkerGameResult[] = [];
      while (batch.length < target) {
        if (cancelledRequests.has(request.requestId)) break;
        const gameNumber = request.cursor + offset + 1;
        const input = buildHavocGameInput({
          locked: request.locked,
          gameNumber,
          variant: request.variant,
        });
        const { result, audit } = simulateAuditedHavocSummaryGame(input, engineContext);
        if (!audit.ok) {
          postError(
            request.requestId,
            'audit-failure',
            audit.findings.map((finding) => `${finding.code}: ${finding.message}`).join('; '),
            gameNumber,
          );
          return;
        }
        const resultDigest = havocGameResultDigest(result);
        batch.push({
          variant: request.variant,
          cursor: gameNumber,
          inputDigest: result.inputDigest,
          resultDigest,
          summary: havocGameSummaryOf(result, resultDigest),
          result,
        });
        offset += 1;
        const pause = yieldDue();
        if (pause !== null) await pause;
      }
      if (batch.length !== target || cancelledRequests.has(request.requestId)) break;
      post({
        schemaVersion: HAVOC_WORKER_WIRE_SCHEMA_VERSION,
        type: 'havoc-game-batch',
        requestId: request.requestId,
        variant: request.variant,
        games: batch,
      });
      delivered += batch.length;
      if (progressDue()) {
        post({
          schemaVersion: HAVOC_WORKER_WIRE_SCHEMA_VERSION,
          type: 'havoc-progress',
          requestId: request.requestId,
          variant: request.variant,
          gamesCompleted: delivered,
          gamesTotal: request.count,
        });
      }
    }
    post({
      schemaVersion: HAVOC_WORKER_WIRE_SCHEMA_VERSION,
      type: 'havoc-complete',
      requestId: request.requestId,
      variant: request.variant,
      gamesDelivered: delivered,
      cancelled: cancelledRequests.has(request.requestId),
      lastCursor: request.cursor + delivered,
    });
  } catch (error) {
    postError(request.requestId, 'internal', errorMessage(error), null);
  } finally {
    cancelledRequests.delete(request.requestId);
  }
}

worker.listenForWorkerRequests(havocWorkerRequestSchema, (request) => {
  switch (request.type) {
    case 'havoc-cancel':
      cancelledRequests.add(request.requestId);
      return;
    case 'havoc-tape':
      void runTape(request);
      return;
    case 'havoc-simulate':
      void runSimulation(request);
      return;
  }
});
