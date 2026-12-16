import { z } from 'zod';
import { workerMessageSchema, workerRequestSchema } from '@hoop-rush/data-contracts';
import type {
  ChallengeJobEvents,
  ChallengeJobPort,
  ChallengeJobSimulationInput,
} from '@hoop-rush/application/challenge';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';

type WorkerMessage = z.infer<typeof workerMessageSchema>;

export interface ChallengeWorkerJobOptions {
  createWorker?: () => Worker;
}

/** Internal rejection reasons for simulations replaced or stopped by this job. */
const SUPERSEDED_MESSAGE = 'the challenge simulation was superseded';
const CANCELLED_MESSAGE = 'the challenge simulation was cancelled';

function isStopped(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === SUPERSEDED_MESSAGE || error.message === CANCELLED_MESSAGE)
  );
}

export class ChallengeWorkerJob implements ChallengeJobPort {
  private readonly transport: StreamingWorkerRunner<WorkerMessage>;
  private requestId: string | null = null;

  constructor(options: ChallengeWorkerJobOptions = {}) {
    this.transport = new StreamingWorkerRunner({
      createWorker:
        options.createWorker ??
        (() =>
          new Worker(new URL('../../../workers/challenge-worker.ts', import.meta.url), {
            type: 'module',
          })),
      responseSchema: workerMessageSchema,
      invalidMessage: 'the simulation worker returned an invalid message',
      crashed: 'the simulation worker crashed',
      // The job historically reused one worker (and one request id) across
      // simulations until cancelled, so reuse stays enabled here.
    });
  }

  startSimulation(input: ChallengeJobSimulationInput, events: ChallengeJobEvents): void {
    const requestId = (this.requestId ??= newRequestId());
    void this.transport
      .run({
        request: workerRequestSchema.parse({
          schemaVersion: 1,
          type: 'simulate',
          requestId,
          run: { ...input.run, games: [] },
          startGameNumber: input.startGameNumber,
          profile: input.profile,
          engineVersion: input.run.versions.engineVersion,
        }),
        requestId,
        concurrent: { kind: 'supersede', message: SUPERSEDED_MESSAGE },
        completeOf: (message) => (message.type === 'complete' ? message : null),
        errorOf: (message) => (message.type === 'error' ? new Error(message.message) : null),
        drainOnError: false,
        handle: (message) => {
          if (message.type === 'results') events.onResults(message.results);
        },
      })
      .then(
        () => {},
        (error: unknown) => {
          if (isStopped(error)) return;
          events.onError(error instanceof Error ? error.message : String(error));
        },
      );
  }

  cancel(): void {
    this.requestId = null;
    this.transport.dispose(CANCELLED_MESSAGE);
  }

  dispose(): void {
    this.cancel();
  }
}
