import {
  hoopLegacyGameFactsFromSimulation,
  type HoopLegacyFixtureSimulationRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyFixture,
  type HoopLegacyFixtureResult,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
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
  let simulation: HoopLegacyFixtureResult;
  try {
    simulation = simulateHoopLegacyFixture(request.input, engineContext);
  } catch (error) {
    postError(request.requestId, 'simulation-failed', error);
    return;
  }
  try {
    const facts = hoopLegacyGameFactsFromSimulation(simulationRequest, simulation);
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-fixture-result',
      requestId: request.requestId,
      facts,
    });
  } catch (error) {
    postError(request.requestId, 'invalid-result', error);
  }
};
