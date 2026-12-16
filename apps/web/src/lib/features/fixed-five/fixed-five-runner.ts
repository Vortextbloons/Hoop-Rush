import {
  FIXED_FIVE_WORKER_WIRE_VERSION,
  fixedFiveWorkerMessageSchema,
  fixedFiveWorkerRequestSchema,
  idSchema,
  type EraSimulationProfile,
  type FixedFiveWorkerMessage,
  type FixedFiveWorkerRequest,
  type FixedFiveWorkerTeam,
  type OpponentBracket,
  type OpponentBracketCore,
  type Seed,
} from '@hoop-rush/data-contracts';
import type { FixedFiveVerificationInput } from '@hoop-rush/engine';
import type { FixedFiveRunnerEvent } from '@hoop-rush/application/fixed-five';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';
export type { FixedFiveRunnerEvent } from '@hoop-rush/application/fixed-five';

export interface FixedFiveRunnerOptions {
  createWorker?: () => Worker;
}

/** Internal rejection reasons for runs replaced or stopped by this runner. */
const SUPERSEDED_MESSAGE = 'the fixed-five run was superseded';
const DISPOSED_MESSAGE = 'the fixed-five runner was disposed';

const INVALID_MESSAGE = 'fixed-five worker returned an invalid message';
const CRASHED_MESSAGE = 'the fixed-five worker crashed';

function isStopped(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === SUPERSEDED_MESSAGE || error.message === DISPOSED_MESSAGE)
  );
}

export class FixedFiveRunner {
  private readonly transport: StreamingWorkerRunner<FixedFiveWorkerMessage>;

  constructor(
    private readonly onEvent: (event: FixedFiveRunnerEvent) => void,
    options: FixedFiveRunnerOptions = {},
  ) {
    this.transport = new StreamingWorkerRunner({
      createWorker:
        options.createWorker ??
        (() =>
          new Worker(new URL('../../../workers/fixed-five-worker.ts', import.meta.url), {
            type: 'module',
          })),
      responseSchema: fixedFiveWorkerMessageSchema,
      invalidMessage: INVALID_MESSAGE,
      crashed: CRASHED_MESSAGE,
      // Each run historically used a fresh worker: superseding, cancelling,
      // and completing all replaced it.
      reuseWorker: false,
    });
  }

  runShared82(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracketCore;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
    startGameNumber?: number;
    recordH2H?: boolean;
  }): void {
    this.start(
      {
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-shared-82',
        requestId: newRequestId(),
        rootSeed: input.rootSeed,
        p1Team: input.p1Team,
        p2Team: input.p2Team,
        bracket: input.bracket,
        profile: input.profile,
        dataVersion: input.dataVersion,
        engineVersion: input.engineVersion,
        startGameNumber: input.startGameNumber ?? 1,
        recordH2H: input.recordH2H ?? false,
      },
      (message) => (message.type === 'fixed-five-complete' ? message : null),
    );
  }

  runDuel(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void {
    this.start(
      {
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-duel',
        requestId: newRequestId(),
        rootSeed: input.rootSeed,
        p1Team: input.p1Team,
        p2Team: input.p2Team,
        profile: input.profile,
        dataVersion: input.dataVersion,
        engineVersion: input.engineVersion,
      },
      (message) => (message.type === 'fixed-five-complete' ? message : null),
    );
  }

  runDuelGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void {
    this.start(
      {
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-duel-game',
        requestId: newRequestId(),
        roomId: idSchema.parse(input.roomId),
        gameNumber: input.gameNumber,
        rootSeed: input.rootSeed,
        p1Team: input.p1Team,
        p2Team: input.p2Team,
        profile: input.profile,
        dataVersion: input.dataVersion,
        engineVersion: input.engineVersion,
      },
      (message) => (message.type === 'fixed-five-duel-game' ? message : null),
    );
  }

  runShared82H2HGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracket;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void {
    this.start(
      {
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-shared82-h2h-game',
        requestId: newRequestId(),
        roomId: idSchema.parse(input.roomId),
        gameNumber: input.gameNumber,
        rootSeed: input.rootSeed,
        p1Team: input.p1Team,
        p2Team: input.p2Team,
        bracket: input.bracket,
        profile: input.profile,
        dataVersion: input.dataVersion,
        engineVersion: input.engineVersion,
      },
      (message) => (message.type === 'fixed-five-shared82-h2h-game' ? message : null),
    );
  }

  verify(input: FixedFiveVerificationInput): void {
    this.start(
      fixedFiveWorkerRequestSchema.parse({
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-verify',
        requestId: newRequestId(),
        roomId: input.roomId,
        competition: input.competition,
        rootSeed: input.rootSeed,
        versions: input.versions,
        challenge: input.challenge,
        acceptedCommands: [...input.acceptedCommands],
        lineups: input.lineups,
        result: input.result,
        resultDigest: input.resultDigest,
        bracket: input.bracket,
        profile: input.profile,
        dataVersion: input.dataVersion,
      }),
      (message) =>
        message.type === 'fixed-five-verified' || message.type === 'fixed-five-verification-failed'
          ? message
          : null,
    );
  }

  cancel(): void {
    // Post the cooperative cancel for the active run, then stop its worker
    // without emitting an event, as the bespoke runner did.
    this.transport.cancel();
    this.transport.dispose(DISPOSED_MESSAGE);
  }

  dispose(): void {
    this.transport.dispose(DISPOSED_MESSAGE);
  }

  private start(
    request: FixedFiveWorkerRequest,
    completeOf: (message: FixedFiveWorkerMessage) => FixedFiveWorkerMessage | null,
  ): void {
    // A new run first cancels the previous one on the wire, as before.
    this.transport.cancel();
    const parsed = fixedFiveWorkerRequestSchema.parse(request);
    void this.transport
      .run({
        request: parsed,
        requestId: parsed.requestId,
        concurrent: { kind: 'supersede', message: SUPERSEDED_MESSAGE },
        completeOf,
        errorOf: (message) =>
          message.type === 'fixed-five-error' ? new Error(message.message) : null,
        drainOnError: false,
        cancelRequest: fixedFiveWorkerRequestSchema.parse({
          schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
          type: 'fixed-five-cancel',
          requestId: parsed.requestId,
        }),
        handle: (message) => {
          this.dispatch(message);
        },
      })
      .then(
        (message) => {
          this.dispatch(message);
        },
        (error: unknown) => {
          if (isStopped(error)) return;
          this.onEvent({
            kind: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
        },
      );
  }

  private dispatch(message: FixedFiveWorkerMessage): void {
    if (message.type === 'fixed-five-progress') {
      this.onEvent({
        kind: 'progress',
        completedGames: message.completedGames,
        totalGames: message.totalGames,
      });
    } else if (message.type === 'fixed-five-results') {
      this.onEvent({ kind: 'results', entries: message.entries });
    } else if (message.type === 'fixed-five-duel-game') {
      this.onEvent({ kind: 'duel-game', output: message.output });
    } else if (message.type === 'fixed-five-shared82-h2h-game') {
      this.onEvent({ kind: 'shared82-h2h-game', output: message.output });
    } else if (message.type === 'fixed-five-complete') {
      this.onEvent({ kind: 'complete', gamesDelivered: message.gamesDelivered });
    } else if (message.type === 'fixed-five-verified') {
      this.onEvent({ kind: 'verified', receipt: message.receipt });
    } else if (message.type === 'fixed-five-verification-failed') {
      this.onEvent({ kind: 'verification-failed', failures: message.failures });
    } else {
      this.onEvent({ kind: 'error', message: message.message });
    }
  }
}
