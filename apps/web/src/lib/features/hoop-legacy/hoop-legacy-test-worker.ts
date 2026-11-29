import {
  buildHoopLegacySeasonFixtureRequest,
  foldHoopLegacyHealth,
  hoopLegacyAppliedApproachOf,
  hoopLegacyFixtureSideHealth,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyPlayoffGameFactsFromSimulation,
  type HoopLegacyFixtureSimulationRequest,
  type HoopLegacyPlayoffFixtureSimulationRequest,
  type HoopLegacySeasonBatchSimulationRequest,
  type HoopLegacySeasonBatchFixtureResult,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
  type HoopLegacyAnyHealthOutcome,
} from '@hoop-rush/engine';
import type { HoopLegacyWorkerRunner } from './hoop-legacy-worker-runner.js';

export interface EngineHoopLegacyWorker extends HoopLegacyWorkerRunner {
  readonly simulatedFixtures: number;
  readonly simulatedBatches: number;
  readonly watchedFixtures: number;
  readonly watchedPlayoffFixtures: number;
}

function outcomeOf(
  request: HoopLegacyFixtureSimulationRequest | HoopLegacyPlayoffFixtureSimulationRequest,
  context: ReturnType<typeof createEngineContext>,
  record: boolean,
): HoopLegacyAnyHealthOutcome {
  const options = {
    dayOffset: request.dayOffset,
    ...(request.health === undefined
      ? {}
      : { health: hoopLegacyFixtureSideHealth(request.health, request.fixture) }),
    ...(request.futureGameDays === undefined ? {} : { futureGameDays: request.futureGameDays }),
    ...(request.injuryProfiles === undefined ? {} : { injuryProfiles: request.injuryProfiles }),
  };
  return record
    ? simulateRecordedHoopLegacyHealthFixture(request.input, context, options)
    : simulateHoopLegacyHealthFixture(request.input, context, options);
}

/** A deterministic, engine-backed stand-in for the Hoop Legacy worker. */
export function createEngineHoopLegacyWorker(): EngineHoopLegacyWorker {
  const context = createEngineContext();
  let simulatedFixtures = 0;
  let simulatedBatches = 0;
  let watchedFixtures = 0;
  let watchedPlayoffFixtures = 0;

  const simulateFixture = (request: HoopLegacyFixtureSimulationRequest) => {
    simulatedFixtures += 1;
    return Promise.resolve(
      hoopLegacyGameFactsFromSimulation(request, outcomeOf(request, context, false)),
    );
  };

  const simulateWatchedFixture = (request: HoopLegacyFixtureSimulationRequest) => {
    watchedFixtures += 1;
    const outcome = outcomeOf(request, context, true);
    if (outcome.kind === 'forfeit') {
      throw new Error('the watched fixture is a forfeit and has no recorded game to replay');
    }
    return Promise.resolve({
      facts: hoopLegacyGameFactsFromSimulation(request, outcome),
      playback: {
        fixtureId: request.fixture.fixtureId,
        seasonKey: request.seasonKey,
        gameNumber: request.fixture.scheduleOrder + 1,
        homeFranchiseId: request.fixture.homeFranchiseId,
        awayFranchiseId: request.fixture.awayFranchiseId,
        seed: outcome.seed,
        result: outcome.result,
        tape: 'tape' in outcome ? outcome.tape : [],
      },
    });
  };

  const simulateSeasonBatch = (
    request: HoopLegacySeasonBatchSimulationRequest,
  ): Promise<readonly HoopLegacySeasonBatchFixtureResult[]> => {
    simulatedBatches += 1;
    let health = request.health ?? {};
    const results: HoopLegacySeasonBatchFixtureResult[] = [];
    for (const entry of request.fixtures) {
      const fixtureRequest = buildHoopLegacySeasonFixtureRequest({
        universe: request.universe,
        fixture: entry.fixture,
        approach: entry.approach ?? null,
        health,
        ...(request.injuryProfiles === undefined ? {} : { injuryProfiles: request.injuryProfiles }),
      });
      const outcome = outcomeOf(fixtureRequest, context, false);
      const facts = hoopLegacyGameFactsFromSimulation(fixtureRequest, outcome);
      health = foldHoopLegacyHealth(health, [facts]);
      results.push({
        facts,
        approach: outcome.kind === 'played' ? hoopLegacyAppliedApproachOf(outcome) : null,
      });
    }
    return Promise.resolve(results);
  };

  const simulatePlayoffFixture = (request: HoopLegacyPlayoffFixtureSimulationRequest) => {
    simulatedFixtures += 1;
    return Promise.resolve(
      hoopLegacyPlayoffGameFactsFromSimulation(request, outcomeOf(request, context, false)),
    );
  };

  const simulateWatchedPlayoffFixture = (request: HoopLegacyPlayoffFixtureSimulationRequest) => {
    watchedPlayoffFixtures += 1;
    const outcome = outcomeOf(request, context, true);
    if (outcome.kind === 'forfeit') {
      throw new Error('the watched playoff game is a forfeit and has no recorded game to replay');
    }
    return Promise.resolve({
      facts: hoopLegacyPlayoffGameFactsFromSimulation(request, outcome),
      playback: {
        fixtureId: request.plan.gameId,
        seasonKey: request.seasonKey,
        gameNumber: request.input.gameNumber,
        homeFranchiseId: request.plan.homeTeamId,
        awayFranchiseId: request.plan.awayTeamId,
        seed: outcome.seed,
        result: outcome.result,
        tape: 'tape' in outcome ? outcome.tape : [],
      },
    });
  };

  const runner = simulateFixture as EngineHoopLegacyWorker;
  Object.assign(runner, {
    simulateWatchedFixture,
    simulateSeasonBatch,
    simulatePlayoffFixture,
    simulateWatchedPlayoffFixture,
    dispose: () => undefined,
  });
  Object.defineProperties(runner, {
    simulatedFixtures: { get: () => simulatedFixtures },
    simulatedBatches: { get: () => simulatedBatches },
    watchedFixtures: { get: () => watchedFixtures },
    watchedPlayoffFixtures: { get: () => watchedPlayoffFixtures },
  });
  return runner;
}
