import type {
  HoopLegacyPlayoffGameFacts,
  HoopLegacySeasonSummary,
  HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyFixtureSimulationRequest,
  HoopLegacyFixtureSimulator,
  HoopLegacyPlayoffFixtureSimulationRequest,
  HoopLegacyPlayoffFixtureSimulator,
  HoopLegacySeasonBatchSimulationRequest,
  HoopLegacySeasonBatchSimulator,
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
  readonly facts: Awaited<ReturnType<HoopLegacyFixtureSimulator>>;
  readonly playback: HoopLegacyFixturePlayback;
}

/** A watched fixture simulator that returns the recorded game for playback. */
export type HoopLegacyWatchedFixtureSimulator = (
  request: HoopLegacyFixtureSimulationRequest,
) => Promise<HoopLegacyWatchedFixtureResult>;

/** A watched playoff fixture simulator that returns the recorded game for playback. */
export type HoopLegacyWatchedPlayoffFixtureSimulator = (
  request: HoopLegacyPlayoffFixtureSimulationRequest,
) => Promise<{
  readonly facts: HoopLegacyPlayoffGameFacts;
  readonly playback: HoopLegacyFixturePlayback;
}>;

/** A fixture simulator that owns the worker it runs fixtures on. */
export type HoopLegacyWorkerRunner = HoopLegacyFixtureSimulator & {
  /** Records the same game the fast path would produce and returns its tape. */
  simulateWatchedFixture: HoopLegacyWatchedFixtureSimulator;
  simulateSeasonBatch: HoopLegacySeasonBatchSimulator;
  simulatePlayoffFixture: HoopLegacyPlayoffFixtureSimulator;
  simulateWatchedPlayoffFixture: HoopLegacyWatchedPlayoffFixtureSimulator;
  dispose(): void;
};

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/hoop-legacy-worker.ts', import.meta.url), {
    type: 'module',
  });
}

interface HydratedSeason {
  readonly universeId: string;
  readonly digest: string;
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
  let hydrated: HydratedSeason | null = null;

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

  function includeUniverse(
    universeId: string,
    seasonDigest: string,
    universe: HoopLegacyUniverse,
  ): HoopLegacyUniverse | undefined {
    return hydrated?.universeId === universeId && hydrated.digest === seasonDigest
      ? undefined
      : universe;
  }

  function hydrate(universeId: string, digest: string): void {
    hydrated = { universeId, digest };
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

  const simulateSeasonBatch: HoopLegacySeasonBatchSimulator = (input) => {
    const universe = includeUniverse(input.universeId, input.seasonDigest, input.universe);
    const request = hoopLegacyWorkerRequestSchema.parse({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-simulate-season-batch',
      requestId: nextRequestId(),
      universeId: input.universeId,
      seasonDigest: input.seasonDigest,
      ...(universe === undefined ? {} : { universe }),
      fixtures: input.fixtures.map((entry) => ({
        fixture: entry.fixture,
        ...(entry.approach === undefined ? {} : { approach: entry.approach }),
      })),
    });
    return run(request, (message) => {
      if (message.type !== 'hoop-legacy-season-batch-result') return null;
      if (message.results.length !== input.fixtures.length) {
        throw new Error('the hoop legacy worker returned the wrong season batch size');
      }
      return message.results;
    }).then((results) => {
      hydrate(input.universeId, input.seasonDigest);
      return results;
    });
  };

  function playoffRequest(
    type: 'hoop-legacy-simulate-playoff-fixture' | 'hoop-legacy-simulate-watched-playoff-fixture',
    input: HoopLegacyPlayoffFixtureSimulationRequest,
  ): HoopLegacyWorkerRequest {
    const universe = includeUniverse(input.universeId, input.seasonDigest, input.universe);
    return hoopLegacyWorkerRequestSchema.parse({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type,
      requestId: nextRequestId(),
      universeId: input.universeId,
      seasonDigest: input.seasonDigest,
      ...(universe === undefined ? {} : { universe }),
      plan: input.plan,
      ...(input.approach === undefined ? {} : { approach: input.approach }),
    });
  }

  const simulatePlayoffFixture: HoopLegacyPlayoffFixtureSimulator = (input) =>
    run(playoffRequest('hoop-legacy-simulate-playoff-fixture', input), (message) =>
      message.type === 'hoop-legacy-playoff-fixture-result' ? message.facts : null,
    ).then((facts) => {
      hydrate(input.universeId, input.seasonDigest);
      return facts;
    });

  const simulateWatchedPlayoffFixture: HoopLegacyWatchedPlayoffFixtureSimulator = (input) =>
    run(playoffRequest('hoop-legacy-simulate-watched-playoff-fixture', input), (message) =>
      message.type === 'hoop-legacy-watched-playoff-fixture-result'
        ? { facts: message.facts, playback: message.playback }
        : null,
    ).then((result) => {
      hydrate(input.universeId, input.seasonDigest);
      return result;
    });

  return Object.assign(simulateFixture, {
    simulateWatchedFixture,
    simulateSeasonBatch,
    simulatePlayoffFixture,
    simulateWatchedPlayoffFixture,
    dispose: () => {
      hydrated = null;
      transport.dispose('the hoop legacy worker runner was disposed');
    },
  });
}
