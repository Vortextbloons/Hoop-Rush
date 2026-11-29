import {
  hoopLegacyAppliedApproachOf,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyPlayoffGameFactsFromSimulation,
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  type HoopLegacyFixtureSimulationRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyFixture,
  simulateRecordedHoopLegacyFixture,
  type HoopLegacyRecordedFixtureResult,
} from '@hoop-rush/engine';
import type { HoopLegacyUniverse } from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyFixturePlayback,
  type HoopLegacyWorkerErrorMessage,
  type HoopLegacyWorkerRequest,
} from '../lib/features/hoop-legacy/hoop-legacy-worker-protocol';

const engineContext = createEngineContext();

let hydrated: { universeId: string; digest: string; universe: HoopLegacyUniverse } | null = null;

function post(message: unknown): void {
  self.postMessage(hoopLegacyWorkerMessageSchema.parse(message));
}

function postError(
  requestId: string,
  code: HoopLegacyWorkerErrorMessage['code'],
  error: unknown,
): void {
  post({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-error',
    requestId,
    code,
    message: (error instanceof Error ? error.message : 'unknown hoop legacy worker failure').slice(
      0,
      512,
    ),
  });
}

function playbackOf(input: {
  readonly fixtureId: string;
  readonly seasonKey: HoopLegacyFixtureSimulationRequest['seasonKey'];
  readonly gameNumber: number;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
  readonly simulation: HoopLegacyRecordedFixtureResult;
}): HoopLegacyFixturePlayback {
  return {
    fixtureId: input.fixtureId,
    seasonKey: input.seasonKey,
    gameNumber: input.gameNumber,
    homeFranchiseId: input.homeFranchiseId,
    awayFranchiseId: input.awayFranchiseId,
    seed: input.simulation.seed,
    result: input.simulation.result,
    tape: input.simulation.tape,
  };
}

function universeFor(request: {
  readonly universeId: string;
  readonly seasonDigest: string;
  readonly universe?: HoopLegacyUniverse;
}): HoopLegacyUniverse {
  if (request.universe !== undefined) {
    if (request.universe.universeId !== request.universeId) {
      throw new Error('the hoop legacy request names a different universe');
    }
    hydrated = {
      universeId: request.universeId,
      digest: request.seasonDigest,
      universe: request.universe,
    };
    return request.universe;
  }
  if (
    hydrated !== null &&
    hydrated.universeId === request.universeId &&
    hydrated.digest === request.seasonDigest
  ) {
    return hydrated.universe;
  }
  throw new Error('the hoop legacy worker does not have that season loaded');
}

function simulateFast(request: HoopLegacyFixtureSimulationRequest, requestId: string): void {
  let simulation: ReturnType<typeof simulateHoopLegacyFixture>;
  try {
    simulation = simulateHoopLegacyFixture(request.input, engineContext);
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  try {
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-fixture-result',
      requestId,
      facts: hoopLegacyGameFactsFromSimulation(request, simulation),
    });
  } catch (error) {
    postError(requestId, 'invalid-result', error);
  }
}

function simulateWatched(request: HoopLegacyFixtureSimulationRequest, requestId: string): void {
  let simulation: HoopLegacyRecordedFixtureResult;
  try {
    simulation = simulateRecordedHoopLegacyFixture(request.input, engineContext);
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  try {
    const facts = hoopLegacyGameFactsFromSimulation(request, simulation);
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-watched-fixture-result',
      requestId,
      facts,
      playback: playbackOf({
        fixtureId: request.fixture.fixtureId,
        seasonKey: request.seasonKey,
        gameNumber: request.fixture.scheduleOrder + 1,
        homeFranchiseId: request.fixture.homeFranchiseId,
        awayFranchiseId: request.fixture.awayFranchiseId,
        simulation,
      }),
    });
  } catch (error) {
    postError(requestId, 'invalid-result', error);
  }
}

function simulateSeasonBatch(
  request: Extract<HoopLegacyWorkerRequest, { type: 'hoop-legacy-simulate-season-batch' }>,
  requestId: string,
): void {
  try {
    const universe = universeFor(request);
    const results = request.fixtures.map((entry) => {
      const fixtureRequest = buildHoopLegacySeasonFixtureRequest({
        universe,
        fixture: entry.fixture,
        approach: entry.approach ?? null,
      });
      const simulation = simulateHoopLegacyFixture(fixtureRequest.input, engineContext);
      return {
        facts: hoopLegacyGameFactsFromSimulation(fixtureRequest, simulation),
        approach: hoopLegacyAppliedApproachOf(simulation),
      };
    });
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-season-batch-result',
      requestId,
      results,
    });
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
  }
}

function simulatePlayoff(
  request: Extract<
    HoopLegacyWorkerRequest,
    {
      type: 'hoop-legacy-simulate-playoff-fixture' | 'hoop-legacy-simulate-watched-playoff-fixture';
    }
  >,
  requestId: string,
): void {
  const watched = request.type === 'hoop-legacy-simulate-watched-playoff-fixture';
  let simulation: ReturnType<typeof simulateHoopLegacyFixture> | HoopLegacyRecordedFixtureResult;
  let fixtureRequest: ReturnType<typeof buildHoopLegacyPlayoffFixtureRequest>;
  try {
    const universe = universeFor(request);
    fixtureRequest = buildHoopLegacyPlayoffFixtureRequest({
      universe,
      plan: request.plan,
      approach: request.approach ?? null,
    });
    simulation = watched
      ? simulateRecordedHoopLegacyFixture(fixtureRequest.input, engineContext)
      : simulateHoopLegacyFixture(fixtureRequest.input, engineContext);
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  try {
    const facts = hoopLegacyPlayoffGameFactsFromSimulation(fixtureRequest, simulation);
    if (!watched) {
      post({
        schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
        type: 'hoop-legacy-playoff-fixture-result',
        requestId,
        facts,
      });
      return;
    }
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-watched-playoff-fixture-result',
      requestId,
      facts,
      playback: playbackOf({
        fixtureId: fixtureRequest.plan.gameId,
        seasonKey: fixtureRequest.seasonKey,
        gameNumber: fixtureRequest.input.gameNumber,
        homeFranchiseId: fixtureRequest.plan.homeTeamId,
        awayFranchiseId: fixtureRequest.plan.awayTeamId,
        simulation: simulation as HoopLegacyRecordedFixtureResult,
      }),
    });
  } catch (error) {
    postError(requestId, 'invalid-result', error);
  }
}

self.onmessage = (event: MessageEvent<unknown>): void => {
  const parsed = hoopLegacyWorkerRequestSchema.safeParse(event.data);
  if (!parsed.success) {
    postError('unknown', 'invalid-request', 'unrecognised hoop legacy worker request');
    return;
  }
  const request = parsed.data;
  if (request.type === 'hoop-legacy-simulate-season-batch') {
    simulateSeasonBatch(request, request.requestId);
    return;
  }
  if (
    request.type === 'hoop-legacy-simulate-playoff-fixture' ||
    request.type === 'hoop-legacy-simulate-watched-playoff-fixture'
  ) {
    simulatePlayoff(request, request.requestId);
    return;
  }
  const simulationRequest: HoopLegacyFixtureSimulationRequest = {
    seasonKey: request.seasonKey,
    fixture: request.fixture,
    input: request.input,
  };
  if (request.type === 'hoop-legacy-simulate-watched-fixture') {
    simulateWatched(simulationRequest, request.requestId);
    return;
  }
  simulateFast(simulationRequest, request.requestId);
};
