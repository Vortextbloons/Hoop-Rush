import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacySeason,
  startHoopLegacyCareer,
  submitHoopLegacyPregameChoice,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

async function draftedCareer(universeId: string): Promise<{
  repository: MemoryHoopLegacySeasonRepository;
  dependencies: ReturnType<typeof createSeasonSimulators> & {
    repository: MemoryHoopLegacySeasonRepository;
  };
}> {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const repository = new MemoryHoopLegacySeasonRepository();
  await createHoopLegacyUniverse(
    {
      universeId,
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career`,
      build: hoopLegacyStandardPresetBuild({ displayName: 'Season Rookie' }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  return {
    repository,
    dependencies: { repository, ...createSeasonSimulators() },
  };
}

test('advances a bounded batch, persists a decision, applies the choice, and replays safely', async () => {
  const { repository, dependencies } = await draftedCareer('legacy-season-decision');
  const season = await openHoopLegacySeason({ universeId: 'legacy-season-decision' }, dependencies);
  if (season === null) throw new Error('missing season');

  const outcome = await advanceHoopLegacySeason(
    {
      universeId: season.universe.universeId,
      expectedRevision: season.universe.revision,
      expectedFixtureIndex: season.universe.nextFixtureIndex,
      commandId: 'legacy-season-batch-1',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (outcome.kind !== 'committed') throw new Error(`expected committed, got ${outcome.kind}`);
  expect(outcome.receipt.fixtureIds.length).toBeLessThanOrEqual(64);
  expect(outcome.regularSeasonGamesPlayed).toBe(outcome.receipt.fixtureIndexAfter);
  expect(outcome.pendingDecision).not.toBeNull();
  const decision = outcome.pendingDecision;
  if (decision === null) throw new Error('missing decision');
  if (decision.scheduleOrder === null) throw new Error('regular decision has no schedule order');
  expect(decision.scheduleOrder).toBe(outcome.universe.nextFixtureIndex);

  const decisionFixture = outcome.universe.fixtures[decision.scheduleOrder];
  if (decisionFixture === undefined) throw new Error('missing decision fixture');
  const context = createEngineContext();
  const scoringRequest = buildHoopLegacySeasonFixtureRequest({
    universe: outcome.universe,
    fixture: decisionFixture,
    approach: 'scoring-load',
  });
  const creationRequest = buildHoopLegacySeasonFixtureRequest({
    universe: outcome.universe,
    fixture: decisionFixture,
    approach: 'creation-load',
  });
  const scoringFacts = hoopLegacyGameFactsFromSimulation(
    scoringRequest,
    simulateHoopLegacyHealthFixture(scoringRequest.input, context, {
      dayOffset: scoringRequest.dayOffset,
    }),
  );
  const creationFacts = hoopLegacyGameFactsFromSimulation(
    creationRequest,
    simulateHoopLegacyHealthFixture(creationRequest.input, context, {
      dayOffset: creationRequest.dayOffset,
    }),
  );
  expect(scoringFacts).not.toEqual(creationFacts);

  const stored = await repository.openSeason(season.universe.universeId);
  expect(stored?.pendingDecision).toEqual(decision);

  const replay = await advanceHoopLegacySeason(
    {
      universeId: season.universe.universeId,
      expectedRevision: season.universe.revision,
      expectedFixtureIndex: season.universe.nextFixtureIndex,
      commandId: 'legacy-season-batch-1',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  expect(replay.kind).toBe('replayed');
  if (replay.kind !== 'replayed') throw new Error('expected replay');
  expect(replay.receipt).toEqual(outcome.receipt);
  expect(repository.facts.size).toBe(outcome.receipt.fixtureIds.length);

  const choice = await submitHoopLegacyPregameChoice(
    {
      universeId: season.universe.universeId,
      expectedRevision: outcome.universe.revision,
      commandId: 'legacy-season-choice-1',
      decisionId: decision.decisionId,
      approach: 'scoring-load',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  expect(choice.kind).toBe('committed');
  if (choice.kind !== 'committed') throw new Error('expected committed choice');
  expect(choice.receipt.applied.approach).toBe('scoring-load');
  expect(choice.receipt.applied.playerId).toBe(decision.playerId);
  expect(choice.receipt.applied.requestedMinutes).toBe(decision.role.minutesPerGame);
  expect(choice.universe.nextFixtureIndex).toBe(decision.scheduleOrder + 1);
  expect(choice.pendingDecision).toBeNull();

  const saved = repository.facts.get(decision.fixtureId);
  if (saved === undefined) throw new Error('missing chosen fixture facts');
  const side =
    saved.homeFranchiseId === decision.franchiseId
      ? saved.playerStats.home
      : saved.playerStats.away;
  const controlledLine = side.find((line) => line.playerId === decision.playerId);
  expect(controlledLine).toBeDefined();
  expect(controlledLine?.seconds).toBeGreaterThan(0);
  expect(controlledLine?.seconds).toBeLessThanOrEqual(48 * 60);

  const reopened = await openHoopLegacySeason(
    { universeId: season.universe.universeId },
    dependencies,
  );
  expect(reopened?.pendingDecision).toBeNull();
  expect(reopened?.regularSeasonGamesPlayed).toBe(decision.scheduleOrder + 1);

  const replayChoice = await submitHoopLegacyPregameChoice(
    {
      universeId: season.universe.universeId,
      expectedRevision: outcome.universe.revision,
      commandId: 'legacy-season-choice-1',
      decisionId: decision.decisionId,
      approach: 'scoring-load',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  expect(replayChoice.kind).toBe('replayed');
  if (replayChoice.kind !== 'replayed') throw new Error('expected replay');
  expect(replayChoice.receipt).toEqual(choice.receipt);

  const stale = await advanceHoopLegacySeason(
    {
      universeId: season.universe.universeId,
      expectedRevision: season.universe.revision,
      expectedFixtureIndex: season.universe.nextFixtureIndex,
      commandId: 'legacy-season-stale',
      maxFixtures: 8,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  expect(stale.kind).toBe('stale');
  expect(season.universe.nextFixtureIndex).toBeLessThan(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
});

test('produces the same fixture facts from a batch, a single request, and a watched recording', async () => {
  const { repository, dependencies } = await draftedCareer('legacy-season-parity');
  const season = await openHoopLegacySeason({ universeId: 'legacy-season-parity' }, dependencies);
  if (season === null) throw new Error('missing season');
  const fixture = season.universe.fixtures[0];
  const secondFixture = season.universe.fixtures[1];
  if (fixture === undefined || secondFixture === undefined) throw new Error('missing fixture');
  const request = buildHoopLegacySeasonFixtureRequest({
    universe: season.universe,
    fixture,
  });
  const context = createEngineContext();
  const single = hoopLegacyGameFactsFromSimulation(
    request,
    simulateHoopLegacyHealthFixture(request.input, context, { dayOffset: request.dayOffset }),
  );
  const recorded = hoopLegacyGameFactsFromSimulation(
    request,
    simulateRecordedHoopLegacyHealthFixture(request.input, context, {
      dayOffset: request.dayOffset,
    }),
  );
  const batch = await dependencies.simulateSeasonBatch({
    universeId: season.universe.universeId,
    seasonDigest: 'parity-digest',
    universe: season.universe,
    fixtures: [
      { fixture, approach: null },
      { fixture: secondFixture, approach: null },
    ],
  });
  const loneBatch = await dependencies.simulateSeasonBatch({
    universeId: season.universe.universeId,
    seasonDigest: 'parity-digest',
    universe: season.universe,
    fixtures: [{ fixture, approach: null }],
  });
  expect(batch[0]?.facts).toEqual(single);
  expect(batch[0]?.facts).toEqual(loneBatch[0]?.facts);
  expect(recorded).toEqual(single);
  expect(repository.facts.size).toBe(0);
});
