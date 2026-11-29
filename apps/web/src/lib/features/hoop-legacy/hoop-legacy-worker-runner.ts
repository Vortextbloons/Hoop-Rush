import type { HoopLegacyGameFacts } from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureSimulator } from '@hoop-rush/application/hoop-legacy';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyWorkerMessage,
  type HoopLegacyWorkerRequest,
} from './hoop-legacy-worker-protocol.ts';

export interface HoopLegacyWorkerRunnerOptions {
  createWorker?: () => Worker;
  newRequestId?: () => string;
}

/** A fixture simulator that owns the worker it runs fixtures on. */
export type HoopLegacyWorkerRunner = HoopLegacyFixtureSimulator & {
  dispose(): void;
};

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/hoop-legacy-worker.ts', import.meta.url), {
    type: 'module',
  });
}

export function createHoopLegacyWorkerRunner(
  options: HoopLegacyWorkerRunnerOptions = {},
): HoopLegacyWorkerRunner {
  const transport = new StreamingWorkerRunner<HoopLegacyWorkerMessage>({
    createWorker: options.createWorker ?? defaultWorker,
    responseSchema: hoopLegacyWorkerMessageSchema,
    invalidMessage: 'the hoop legacy worker sent an unrecognised message',
    crashed: 'the hoop legacy worker crashed',
  });
  const nextRequestId = options.newRequestId ?? (() => newRequestId('hoop-legacy'));

  const simulateFixture: HoopLegacyFixtureSimulator = (input) => {
    const request: HoopLegacyWorkerRequest = hoopLegacyWorkerRequestSchema.parse({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-simulate-fixture',
      requestId: nextRequestId(),
      seasonKey: input.seasonKey,
      fixture: input.fixture,
      input: input.input,
    });
    if (transport.busy) throw new Error('a hoop legacy fixture is already running');
    return transport.run({
      request,
      requestId: request.requestId,
      concurrent: { kind: 'reject', message: 'a hoop legacy fixture is already running' },
      completeOf: (message): HoopLegacyGameFacts | null =>
        message.type === 'hoop-legacy-fixture-result' ? message.facts : null,
      errorOf: (message) =>
        message.type === 'hoop-legacy-error'
          ? new Error(`${message.code}: ${message.message}`)
          : null,
      drainOnError: false,
      handle: () => {},
    });
  };

  return Object.assign(simulateFixture, {
    dispose: () => {
      transport.dispose('the hoop legacy worker runner was disposed');
    },
  });
}
