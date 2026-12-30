import type {
  EraSimulationProfile,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';
import {
  REWRITE_WORKER_WIRE_SCHEMA_VERSION,
  rewriteWorkerMessageSchema,
  type RewriteProgress,
  type RewriteWorkerMessage,
} from './rewrite-worker-protocol.js';

export interface RewriteWorkerRunnerOptions {
  createWorker?: () => Worker;
  newRequestId?: () => string;
}

export interface RewriteWorkerRunner {
  simulateRegular(
    state: RewriteRunState,
    scenario: RewriteScenario,
    profile: EraSimulationProfile,
    count: number,
    onProgress?: (progress: RewriteProgress) => void,
  ): Promise<RewriteRunState>;
  simulatePlayoff(
    state: RewriteRunState,
    scenario: RewriteScenario,
    profile: EraSimulationProfile,
    onProgress?: (progress: RewriteProgress) => void,
  ): Promise<RewriteRunState>;
  cancel(): void;
  dispose(): void;
}

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/rewrite-worker.ts', import.meta.url), {
    type: 'module',
  });
}

export function createRewriteWorkerRunner(
  options: RewriteWorkerRunnerOptions = {},
): RewriteWorkerRunner {
  const nextRequestId = options.newRequestId ?? (() => newRequestId('rewrite'));
  const transport = new StreamingWorkerRunner<RewriteWorkerMessage>({
    createWorker: options.createWorker ?? defaultWorker,
    responseSchema: rewriteWorkerMessageSchema,
    invalidMessage: 'the rewrite worker sent an unrecognised message',
    crashed: 'the rewrite worker crashed',
  });

  async function runJob(
    request: Record<string, unknown>,
    onProgress?: (progress: RewriteProgress) => void,
  ): Promise<RewriteRunState> {
    if (transport.busy) {
      throw new Error('a rewrite simulation is already running');
    }
    const requestId = nextRequestId();
    return transport.run<RewriteRunState>({
      request: { ...request, requestId },
      requestId,
      concurrent: { kind: 'reject', message: 'a rewrite simulation is already running' },
      completeOf: (message) => (message.type === 'rewrite-simulated' ? message.state : null),
      errorOf: (message) =>
        message.type === 'rewrite-error' ? new Error(`${message.code}: ${message.message}`) : null,
      drainOnError: true,
      cancelRequest: {
        schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
        type: 'rewrite-cancel',
        requestId,
      },
      handle: (message) => {
        if (message.type !== 'rewrite-progress') return;
        onProgress?.({
          completed: message.completed,
          total: message.total,
          ...(message.latest === undefined ? {} : { latest: message.latest }),
        });
      },
    });
  }

  return {
    simulateRegular(state, scenario, profile, count, onProgress) {
      return runJob(
        {
          schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
          type: 'rewrite-simulate-regular',
          state,
          scenario,
          profile,
          count,
        },
        onProgress,
      );
    },
    simulatePlayoff(state, scenario, profile, onProgress) {
      return runJob(
        {
          schemaVersion: REWRITE_WORKER_WIRE_SCHEMA_VERSION,
          type: 'rewrite-simulate-playoff',
          state,
          scenario,
          profile,
        },
        onProgress,
      );
    },
    cancel() {
      transport.cancel();
    },
    dispose() {
      transport.dispose('rewrite worker runner disposed');
    },
  };
}
