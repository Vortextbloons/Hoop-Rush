import type { HoopLegacyGameFacts } from '@hoop-rush/data-contracts';
import type {
  HoopLegacyFixtureSimulationRequest,
  HoopLegacyFixtureSimulator,
} from '@hoop-rush/application/hoop-legacy';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyFixturePlayback,
  type HoopLegacyWorkerMessage,
  type HoopLegacyWorkerRequest,
} from './hoop-legacy-worker-protocol.ts';

export type { HoopLegacyFixturePlayback };

export interface HoopLegacyWorkerRunnerOptions {
  createWorker?: () => Worker;
  newRequestId?: () => string;
}

/** The durable facts plus the transient tape a watched fixture replays. */
export interface HoopLegacyWatchedFixtureResult {
  readonly facts: HoopLegacyGameFacts;
  readonly playback: HoopLegacyFixturePlayback;
}

/** A watched fixture simulator that returns the recorded game for playback. */
export type HoopLegacyWatchedFixtureSimulator = (
  request: HoopLegacyFixtureSimulationRequest,
) => Promise<HoopLegacyWatchedFixtureResult>;

/** A fixture simulator that owns the worker it runs fixtures on. */
export type HoopLegacyWorkerRunner = HoopLegacyFixtureSimulator & {
  /** Records the same game the fast path would produce and returns its tape. */
  simulateWatchedFixture: HoopLegacyWatchedFixtureSimulator;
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
  const busy = 'a hoop legacy fixture is already running';

  function requestOf(
    type: HoopLegacyWorkerRequest['type'],
    input: HoopLegacyFixtureSimulationRequest,
  ): HoopLegacyWorkerRequest {
    return hoopLegacyWorkerRequestSchema.parse({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type,
      requestId: nextRequestId(),
      seasonKey: input.seasonKey,
      fixture: input.fixture,
      input: input.input,
    });
  }

  function run<T>(
    request: HoopLegacyWorkerRequest,
    completeOf: (message: HoopLegacyWorkerMessage) => T | null,
  ): Promise<T> {
    if (transport.busy) throw new Error(busy);
    return transport.run({
      request,
      requestId: request.requestId,
      concurrent: { kind: 'reject', message: busy },
      completeOf,
      errorOf: (message) =>
        message.type === 'hoop-legacy-error'
          ? new Error(`${message.code}: ${message.message}`)
          : null,
      drainOnError: false,
      handle: () => {},
    });
  }

  const simulateFixture: HoopLegacyFixtureSimulator = (input) =>
    run(requestOf('hoop-legacy-simulate-fixture', input), (message) =>
      message.type === 'hoop-legacy-fixture-result' ? message.facts : null,
    );

  const simulateWatchedFixture: HoopLegacyWatchedFixtureSimulator = (input) =>
    run(requestOf('hoop-legacy-simulate-watched-fixture', input), (message) =>
      message.type === 'hoop-legacy-watched-fixture-result'
        ? { facts: message.facts, playback: message.playback }
        : null,
    );

  return Object.assign(simulateFixture, {
    simulateWatchedFixture,
    dispose: () => {
      transport.dispose('the hoop legacy worker runner was disposed');
    },
  });
}
