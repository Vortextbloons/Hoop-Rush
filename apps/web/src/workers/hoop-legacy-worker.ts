import {
  hoopLegacyGameFactsFromSimulation,
  type HoopLegacyFixtureSimulationRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyFixture,
  simulateRecordedHoopLegacyFixture,
  type HoopLegacyRecordedFixtureResult,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyFixturePlayback,
  type HoopLegacyWorkerErrorMessage,
} from '../lib/features/hoop-legacy/hoop-legacy-worker-protocol';

const engineContext = createEngineContext();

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

function playbackOf(
  request: HoopLegacyFixtureSimulationRequest,
  simulation: HoopLegacyRecordedFixtureResult,
): HoopLegacyFixturePlayback {
  const { fixture, seasonKey } = request;
  return {
    fixtureId: fixture.fixtureId,
    seasonKey,
    gameNumber: fixture.scheduleOrder + 1,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    seed: simulation.seed,
    result: simulation.result,
    tape: simulation.tape,
  };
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
      playback: playbackOf(request, simulation),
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
