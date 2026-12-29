import {
  CAP_RUSH_GAME_COUNT,
  CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
  capRushWorkerMessageSchema,
  capRushWorkerRequestSchema,
  type CapRushLockedInputs,
  type CapRushPlayoffGamePlan,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  simulateCapRushGame,
  simulateCapRushLeagueSlot,
  simulateCapRushPlayoffGame,
} from '@hoop-rush/engine';
import * as worker from '../lib/workers/worker-protocol';
import { sleep } from '../lib/sleep';

const engineContext = createEngineContext();
const FAILURE_MESSAGE = 'unknown cap rush worker failure';
const cancelledRequests = new Set<string>();
const PROGRESS_INTERVAL_MS = 250;
const YIELD_INTERVAL_MS = 8;

/**
 * Locked inputs are immutable for a run and dominate the request payload
 * (~1 MB). The first request hydrates this cache; later requests reference the
 * run id and avoid re-validating the whole lock. A recreated worker starts
 * empty and hydrates again from the next payload.
 */
let hydratedLock: CapRushLockedInputs | null = null;

function hydrateLockedInputs(request: {
  readonly locked?: CapRushLockedInputs;
  readonly runId?: string;
}): CapRushLockedInputs | null {
  if (request.locked !== undefined) {
    hydratedLock = request.locked;
    return hydratedLock;
  }
  return hydratedLock?.runId === request.runId ? hydratedLock : null;
}

const post = worker.createParsedMessagePoster(capRushWorkerMessageSchema);
const postError = worker.createGameErrorPoster(
  capRushWorkerMessageSchema,
  CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
  'cap-rush-error',
);
const errorMessage = (error: unknown): string => worker.workerErrorMessage(error, FAILURE_MESSAGE);

function postComplete(
  requestId: string,
  gamesDelivered: number,
  cancelled: boolean,
  lastCursor: number,
): void {
  post({
    schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
    type: 'cap-rush-complete',
    requestId,
    gamesDelivered,
    cancelled,
    lastCursor,
  });
}

function postProgress(requestId: string, gamesCompleted: number, gamesTotal: number): void {
  post({
    schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
    type: 'cap-rush-progress',
    requestId,
    gamesCompleted,
    gamesTotal,
  });
}

function postLeagueSlot(
  requestId: string,
  locked: CapRushLockedInputs,
  slot: number,
  partition?: number,
  partitionCount?: number,
): boolean {
  let leagueGames;
  try {
    leagueGames = simulateCapRushLeagueSlot({
      locked,
      slot,
      context: engineContext,
      partition,
      partitionCount,
    });
  } catch (error) {
    postError(requestId, 'internal', errorMessage(error), slot);
    return false;
  }
  post({
    schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
    type: 'cap-rush-league-games',
    requestId,
    slot,
    leagueGames,
  });
  return true;
}

async function simulate(
  request: {
    requestId: string;
    locked: Parameters<typeof simulateCapRushGame>[0]['locked'];
    startGame: number;
    count: number;
    includeTape?: boolean;
    leagueOnly?: boolean;
    partition?: number;
    partitionCount?: number;
    backfillLeagueFrom?: number;
    backfillLeagueTo?: number;
  },
  signal: { cancelled: boolean },
): Promise<void> {
  const lastGame = Math.min(request.startGame + request.count - 1, request.locked.schedule.length);
  let delivered = 0;
  let lastCursor = request.startGame - 1;
  const progressDue = worker.createWorkerProgress(PROGRESS_INTERVAL_MS, Date.now());

  const backfillFrom =
    request.backfillLeagueFrom === undefined ? null : Math.max(1, request.backfillLeagueFrom);
  const backfillTo =
    request.backfillLeagueTo === undefined
      ? null
      : Math.min(CAP_RUSH_GAME_COUNT, request.backfillLeagueTo);
  const hasBackfill = backfillFrom !== null && backfillTo !== null;
  const deferBackfill = hasBackfill && request.includeTape === true && request.count === 1;

  const runBackfill = async (): Promise<'ok' | 'cancelled' | 'failed'> => {
    if (backfillFrom === null || backfillTo === null) return 'ok';
    const yieldDue = worker.createWorkerYield(YIELD_INTERVAL_MS);
    for (let slot = backfillFrom; slot <= backfillTo; slot += 1) {
      if (signal.cancelled || cancelledRequests.has(request.requestId)) return 'cancelled';
      if (
        !postLeagueSlot(
          request.requestId,
          request.locked,
          slot,
          request.partition,
          request.partitionCount,
        )
      )
        return 'failed';
      if (progressDue()) postProgress(request.requestId, slot, backfillTo);
      const pause = yieldDue();
      if (pause !== null) await pause;
    }
    return 'ok';
  };

  if (hasBackfill && !deferBackfill) {
    const backfill = await runBackfill();
    if (backfill === 'failed') return;
    if (backfill === 'cancelled') {
      cancelledRequests.delete(request.requestId);
      postComplete(request.requestId, delivered, true, lastCursor);
      return;
    }
  }

  if (request.leagueOnly === true) {
    if (request.locked.leagueSchedule === undefined) {
      postError(request.requestId, 'internal', 'this run has no league schedule', null);
      return;
    }
    const to = Math.min(request.startGame + request.count - 1, CAP_RUSH_GAME_COUNT);
    const yieldDue = worker.createWorkerYield(YIELD_INTERVAL_MS);
    for (let slot = request.startGame; slot <= to; slot += 1) {
      if (signal.cancelled || cancelledRequests.has(request.requestId)) {
        cancelledRequests.delete(request.requestId);
        postComplete(request.requestId, delivered, true, lastCursor);
        return;
      }
      if (
        !postLeagueSlot(
          request.requestId,
          request.locked,
          slot,
          request.partition,
          request.partitionCount,
        )
      )
        return;
      delivered += 1;
      lastCursor = slot;
      if (progressDue()) postProgress(request.requestId, slot, to);
      const pause = yieldDue();
      if (pause !== null) await pause;
    }
    postComplete(request.requestId, delivered, false, lastCursor);
    return;
  }

  for (let gameNumber = request.startGame; gameNumber <= lastGame; gameNumber += 1) {
    if (signal.cancelled || cancelledRequests.has(request.requestId)) {
      cancelledRequests.delete(request.requestId);
      postComplete(request.requestId, delivered, true, lastCursor);
      return;
    }

    const wantTape = request.includeTape === true && request.count === 1;
    let simulation;
    try {
      simulation = simulateCapRushGame({
        locked: request.locked,
        gameNumber,
        context: engineContext,
        includeTape: wantTape,
      });
    } catch (error) {
      postError(request.requestId, 'internal', errorMessage(error), gameNumber);
      return;
    }

    if (simulation.summary.gameNumber !== gameNumber) {
      postError(request.requestId, 'stale-job', 'worker produced an out-of-order game', gameNumber);
      return;
    }
    if (!simulation.audit.ok) {
      const first = simulation.audit.findings[0];
      postError(
        request.requestId,
        'audit-failure',
        first === undefined ? 'game audit failed' : `${first.code}: ${first.message}`,
        gameNumber,
      );
      return;
    }

    let leagueGames;
    if (!request.includeTape && request.locked.leagueSchedule !== undefined) {
      try {
        leagueGames = simulateCapRushLeagueSlot({
          locked: request.locked,
          slot: gameNumber,
          partition: request.partition,
          partitionCount: request.partitionCount,
          context: engineContext,
        });
      } catch (error) {
        postError(request.requestId, 'internal', errorMessage(error), gameNumber);
        return;
      }
    }

    post({
      schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
      type: 'cap-rush-game',
      requestId: request.requestId,
      cursor: gameNumber,
      inputDigest: simulation.summary.inputDigest,
      resultDigest: simulation.summary.resultDigest,
      isolations: simulation.facts.filter((fact) => fact.kind === 'isolation').length,
      strikes: simulation.facts.filter((fact) => fact.kind === 'strike').length,
      summary: simulation.summary,
      audit: simulation.audit,
      result: simulation.result,
      ...(leagueGames === undefined ? {} : { leagueGames }),
      ...(wantTape
        ? { playback: { input: simulation.input, tape: simulation.tape, facts: simulation.facts } }
        : {}),
    });
    delivered += 1;
    lastCursor = gameNumber;

    if (deferBackfill && gameNumber === request.startGame) {
      const backfill = await runBackfill();
      if (backfill === 'failed') return;
      if (backfill === 'cancelled') {
        cancelledRequests.delete(request.requestId);
        postComplete(request.requestId, delivered, true, lastCursor);
        return;
      }
    }

    if (leagueGames === undefined && request.locked.leagueSchedule !== undefined) {
      if (
        !postLeagueSlot(
          request.requestId,
          request.locked,
          gameNumber,
          request.partition,
          request.partitionCount,
        )
      )
        return;
    }

    if (progressDue()) {
      postProgress(request.requestId, gameNumber, lastGame);
      await sleep(0);
    }
  }

  postComplete(request.requestId, delivered, false, lastCursor);
}

async function simulatePlayoffs(
  request: {
    requestId: string;
    locked: CapRushLockedInputs;
    games: CapRushPlayoffGamePlan[];
    includeTape?: boolean;
  },
  signal: { cancelled: boolean },
): Promise<void> {
  let delivered = 0;
  const yieldDue = worker.createWorkerYield(YIELD_INTERVAL_MS);
  const postPlayoffsComplete = (cancelled: boolean): void => {
    post({
      schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
      type: 'cap-rush-playoffs-complete',
      requestId: request.requestId,
      gamesDelivered: delivered,
      cancelled,
    });
  };
  for (const plan of request.games) {
    if (signal.cancelled || cancelledRequests.has(request.requestId)) {
      cancelledRequests.delete(request.requestId);
      postPlayoffsComplete(true);
      return;
    }
    const wantTape = request.includeTape === true && request.games.length === 1;
    let simulation;
    try {
      simulation = simulateCapRushPlayoffGame({
        locked: request.locked,
        plan,
        context: engineContext,
        includeTape: wantTape,
      });
    } catch (error) {
      postError(request.requestId, 'internal', errorMessage(error), null);
      return;
    }
    if (!simulation.game.audit.ok) {
      const first = simulation.game.audit.findings[0];
      postError(
        request.requestId,
        'audit-failure',
        first === undefined ? 'playoff game audit failed' : `${first.code}: ${first.message}`,
        null,
      );
      return;
    }
    post({
      schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
      type: 'cap-rush-playoff-game',
      requestId: request.requestId,
      game: simulation.game,
      ...(wantTape && simulation.game.summary.userSide !== null
        ? {
            playback: {
              input: simulation.battleInput,
              tape: simulation.tape,
              facts: simulation.facts,
            },
          }
        : {}),
    });
    delivered += 1;
    const pause = yieldDue();
    if (pause !== null) await pause;
  }
  postPlayoffsComplete(false);
}

worker.listenForWorkerRequests(
  capRushWorkerRequestSchema,
  (request) => {
    switch (request.type) {
      case 'cap-rush-cancel':
        cancelledRequests.add(request.requestId);
        return;
      case 'cap-rush-simulate': {
        const locked = hydrateLockedInputs(request);
        if (locked === null) {
          postError(
            request.requestId,
            'lock-missing',
            'the worker has not hydrated this run; send the locked inputs again',
            null,
          );
          return;
        }
        const signal = { cancelled: false };
        void simulate({ ...request, locked }, signal).catch((error: unknown) => {
          postError(request.requestId, 'internal', errorMessage(error), null);
        });
        return;
      }
      case 'cap-rush-playoffs': {
        const locked = hydrateLockedInputs(request);
        if (locked === null) {
          postError(
            request.requestId,
            'lock-missing',
            'the worker has not hydrated this run; send the locked inputs again',
            null,
          );
          return;
        }
        const signal = { cancelled: false };
        void simulatePlayoffs({ ...request, locked }, signal).catch((error: unknown) => {
          postError(request.requestId, 'internal', errorMessage(error), null);
        });
        return;
      }
    }
  },
  () => {
    postError('unknown', 'internal', 'unrecognised cap rush worker request', null);
  },
);
