import {
  foldHoopLegacyHealth,
  hoopLegacyAppliedApproachOf,
  hoopLegacyFixtureSideHealth,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyPlayoffGameFactsFromSimulation,
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  type HoopLegacyFixtureSimulationRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
  type FullCourtGameResult,
  type FullCourtTapeEvent,
  type HoopLegacyAnyHealthOutcome,
  type HoopLegacyHealthRecordedOutcome,
} from '@hoop-rush/engine';
import type {
  FullCourtHealthProfileSet,
  FullCourtTeamHealth,
  HoopLegacyTeamHealthMap,
  HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyHealthProfilesKey,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyFixturePlayback,
  type HoopLegacyWorkerErrorMessage,
  type HoopLegacyWorkerRequest,
} from '../lib/features/hoop-legacy/hoop-legacy-worker-protocol';

const engineContext = createEngineContext();

let hydrated: { universeId: string; digest: string; universe: HoopLegacyUniverse } | null = null;
let hydratedProfiles: { key: string; profiles: FullCourtHealthProfileSet } | null = null;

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
  readonly simulation: {
    readonly seed: HoopLegacyFixturePlayback['seed'];
    readonly result: FullCourtGameResult;
    readonly tape: readonly FullCourtTapeEvent[];
  };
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

function profilesFor(request: {
  readonly injuryProfiles?: FullCourtHealthProfileSet;
  readonly healthProfilesKey?: string;
}): FullCourtHealthProfileSet | undefined {
  if (request.injuryProfiles !== undefined) {
    const key = hoopLegacyHealthProfilesKey(request.injuryProfiles);
    if (request.healthProfilesKey !== undefined && request.healthProfilesKey !== key) {
      throw new Error('the hoop legacy request supplied mismatched health profiles');
    }
    hydratedProfiles = { key, profiles: request.injuryProfiles };
    return request.injuryProfiles;
  }
  if (request.healthProfilesKey === undefined) return undefined;
  if (hydratedProfiles?.key !== request.healthProfilesKey) {
    throw new Error('the hoop legacy worker does not have those health profiles loaded');
  }
  return hydratedProfiles.profiles;
}

function healthOptionsOf(
  request: {
    readonly dayOffset: number;
    readonly health?: HoopLegacyTeamHealthMap;
    readonly futureGameDays?: {
      readonly home?: readonly number[];
      readonly away?: readonly number[];
    };
    readonly injuryProfiles?: FullCourtHealthProfileSet;
    readonly healthProfilesKey?: string;
  },
  fixture: { readonly homeFranchiseId: string; readonly awayFranchiseId: string },
): {
  readonly dayOffset: number;
  readonly health?: {
    readonly home?: FullCourtTeamHealth;
    readonly away?: FullCourtTeamHealth;
  };
  readonly futureGameDays?: {
    readonly home?: readonly number[];
    readonly away?: readonly number[];
  };
  readonly injuryProfiles?: FullCourtHealthProfileSet;
} {
  const injuryProfiles = profilesFor(request);
  return {
    dayOffset: request.dayOffset,
    ...(request.health === undefined
      ? {}
      : { health: hoopLegacyFixtureSideHealth(request.health, fixture) }),
    ...(request.futureGameDays === undefined ? {} : { futureGameDays: request.futureGameDays }),
    ...(injuryProfiles === undefined ? {} : { injuryProfiles }),
  };
}

function simulateFast(request: HoopLegacyFixtureSimulationRequest, requestId: string): void {
  let outcome: HoopLegacyAnyHealthOutcome;
  try {
    outcome = simulateHoopLegacyHealthFixture(
      request.input,
      engineContext,
      healthOptionsOf(request, request.fixture),
    );
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  try {
    post({
      schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
      type: 'hoop-legacy-fixture-result',
      requestId,
      facts: hoopLegacyGameFactsFromSimulation(request, outcome),
    });
  } catch (error) {
    postError(requestId, 'invalid-result', error);
  }
}

function simulateWatched(request: HoopLegacyFixtureSimulationRequest, requestId: string): void {
  let outcome: ReturnType<typeof simulateRecordedHoopLegacyHealthFixture>;
  try {
    outcome = simulateRecordedHoopLegacyHealthFixture(
      request.input,
      engineContext,
      healthOptionsOf(request, request.fixture),
    );
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  if (outcome.kind === 'forfeit') {
    postError(
      requestId,
      'simulation-failed',
      new Error('the watched fixture is a forfeit and has no recorded game to replay'),
    );
    return;
  }
  try {
    const facts = hoopLegacyGameFactsFromSimulation(request, outcome);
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
        simulation: outcome,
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
    const injuryProfiles = profilesFor(request);
    let health: HoopLegacyTeamHealthMap = { ...(request.health ?? {}) };
    const results = request.fixtures.map((entry) => {
      const fixtureRequest = buildHoopLegacySeasonFixtureRequest({
        universe,
        fixture: entry.fixture,
        approach: entry.approach ?? null,
        health,
        ...(injuryProfiles === undefined ? {} : { injuryProfiles }),
      });
      const outcome = simulateHoopLegacyHealthFixture(
        fixtureRequest.input,
        engineContext,
        healthOptionsOf(
          {
            dayOffset: fixtureRequest.dayOffset,
            health,
            ...(fixtureRequest.futureGameDays === undefined
              ? {}
              : { futureGameDays: fixtureRequest.futureGameDays }),
            ...(injuryProfiles === undefined ? {} : { injuryProfiles }),
          },
          fixtureRequest.fixture,
        ),
      );
      const facts = hoopLegacyGameFactsFromSimulation(fixtureRequest, outcome);
      health = foldHoopLegacyHealth(health, [facts]);
      return {
        facts,
        approach: outcome.kind === 'played' ? hoopLegacyAppliedApproachOf(outcome) : null,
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
  let outcome: HoopLegacyAnyHealthOutcome;
  let recorded: HoopLegacyHealthRecordedOutcome | null = null;
  let fixtureRequest: ReturnType<typeof buildHoopLegacyPlayoffFixtureRequest>;
  try {
    const universe = universeFor(request);
    const injuryProfiles = profilesFor(request);
    fixtureRequest = buildHoopLegacyPlayoffFixtureRequest({
      universe,
      plan: request.plan,
      approach: request.approach ?? null,
      playoffGameIndex: request.playoffGameIndex,
      health: request.health ?? {},
      ...(injuryProfiles === undefined ? {} : { injuryProfiles }),
    });
    const healthRequest = {
      ...request,
      futureGameDays: request.futureGameDays ?? fixtureRequest.futureGameDays,
    };
    if (watched) {
      recorded = simulateRecordedHoopLegacyHealthFixture(
        fixtureRequest.input,
        engineContext,
        healthOptionsOf(healthRequest, fixtureRequest.fixture),
      );
      outcome = recorded;
    } else {
      outcome = simulateHoopLegacyHealthFixture(
        fixtureRequest.input,
        engineContext,
        healthOptionsOf(healthRequest, fixtureRequest.fixture),
      );
    }
  } catch (error) {
    postError(requestId, 'simulation-failed', error);
    return;
  }
  try {
    const facts = hoopLegacyPlayoffGameFactsFromSimulation(fixtureRequest, outcome);
    if (!watched) {
      post({
        schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
        type: 'hoop-legacy-playoff-fixture-result',
        requestId,
        facts,
      });
      return;
    }
    if (recorded === null || recorded.kind === 'forfeit') {
      postError(
        requestId,
        'simulation-failed',
        new Error('the watched playoff game is a forfeit and has no recorded game to replay'),
      );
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
        simulation: recorded,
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
    dayOffset: request.dayOffset,
    ...(request.health === undefined ? {} : { health: request.health }),
    ...(request.futureGameDays === undefined ? {} : { futureGameDays: request.futureGameDays }),
    ...(request.injuryProfiles === undefined ? {} : { injuryProfiles: request.injuryProfiles }),
  };
  if (request.type === 'hoop-legacy-simulate-watched-fixture') {
    simulateWatched(simulationRequest, request.requestId);
    return;
  }
  simulateFast(simulationRequest, request.requestId);
};
