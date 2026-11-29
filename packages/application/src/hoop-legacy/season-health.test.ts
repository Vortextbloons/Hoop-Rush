import { expect, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_PROFILE_VERSION,
  eraSimulationProfileSchema,
  fullCourtHealthProfileSetSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type FullCourtHealthProfileSet,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
  type HoopLegacyHealthResult,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyFixtureSideHealth,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyRebaseOpeningHealth,
  hoopLegacyLiveRosterPlayers,
  openHoopLegacySeason,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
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

function injuryProfiles(playerVersionId: string): FullCourtHealthProfileSet {
  return fullCourtHealthProfileSetSchema.parse({
    version: FULL_COURT_HEALTH_PROFILE_VERSION,
    catalogHash: 'a'.repeat(64),
    evidenceHash: 'b'.repeat(64),
    cohorts: {
      'health-test': { observedAppearances: 1_000, durationCounts: [1, 0, 0, 0] },
    },
    players: {
      [playerVersionId]: {
        cohortId: 'health-test',
        episodesPer10kAppearances: 100_000,
        playerEvidence: { source: 'population' },
      },
    },
  });
}

function played(
  outcome: ReturnType<typeof simulateHoopLegacyHealthFixture>,
): HoopLegacyHealthResult {
  if (outcome.kind !== 'played') throw new Error('Expected a played fixture');
  return outcome;
}

test('persists a seeded injury, keeps the player out for its calendar, and returns them', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const universeId = 'legacy-season-health';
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
  let season = await openHoopLegacySeason(
    { universeId },
    { repository, ...createSeasonSimulators() },
  );
  if (season === null) throw new Error('missing season');
  const opener = season.universe.fixtures[0];
  if (opener === undefined) throw new Error('missing opener');
  const target = hoopLegacyLiveRosterPlayers(season.universe, opener.homeFranchiseId)[0];
  if (target?.playerVersionId === undefined) throw new Error('missing health test player');
  const profiles = injuryProfiles(target.playerVersionId);
  const dependencies = {
    repository,
    ...createSeasonSimulators(),
    injuryProfiles: profiles,
  };

  const first = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: season.universe.revision,
      expectedFixtureIndex: season.universe.nextFixtureIndex,
      commandId: 'legacy-health-opener',
      maxFixtures: 1,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (first.kind !== 'committed') throw new Error('expected a committed opener');
  season = first;
  const openerFacts = repository.facts.get(opener.fixtureId);
  if (openerFacts === undefined) throw new Error('missing opener facts');
  expect(openerFacts.outcome).toBe('played');
  const injury = openerFacts.injuries.find((event) => event.playerId === target.playerId);
  if (injury === undefined) throw new Error('expected a seeded injury');
  expect(injury.onsetDay).toBe(openerFacts.dayOffset);
  expect(injury.gamesMissed).toBe(1);

  const nextTeamFixture = season.universe.fixtures.find(
    (fixture) =>
      fixture.scheduleOrder > opener.scheduleOrder &&
      (fixture.homeFranchiseId === opener.homeFranchiseId ||
        fixture.awayFranchiseId === opener.homeFranchiseId),
  );
  if (nextTeamFixture === undefined) throw new Error('missing next team fixture');
  expect(openerFacts.health.home.players[target.playerId]?.availableFromDay).toBe(
    injury.availableFromDay,
  );

  const reloaded = await openHoopLegacySeason({ universeId }, dependencies);
  expect(
    reloaded?.health?.[opener.homeFranchiseId]?.players[target.playerId]?.availableFromDay,
  ).toBe(injury.availableFromDay);

  const parityRequest = buildHoopLegacySeasonFixtureRequest({
    universe: season.universe,
    fixture: nextTeamFixture,
    health: reloaded?.health ?? {},
    injuryProfiles: profiles,
  });
  const teamGameGap = parityRequest.dayOffset - openerFacts.dayOffset;
  expect(teamGameGap === 2 || teamGameGap === 3).toBe(true);
  expect(injury.availableFromDay).toBe(parityRequest.dayOffset + 1);
  const legacyOpeningFacts = {
    ...openerFacts,
    health: {
      ...openerFacts.health,
      home: {
        ...openerFacts.health.home,
        players: {
          ...openerFacts.health.home.players,
          [target.playerId]: {
            ...openerFacts.health.home.players[target.playerId],
            availableFromDay: nextTeamFixture.scheduleOrder + 1,
          },
        },
      },
    },
  };
  const legacyOpeningHealth = hoopLegacyRebaseOpeningHealth({
    universe: season.universe,
    health: {
      [opener.homeFranchiseId]: legacyOpeningFacts.health.home,
      [opener.awayFranchiseId]: legacyOpeningFacts.health.away,
    },
    openingFacts: legacyOpeningFacts,
  });
  expect(
    legacyOpeningHealth[opener.homeFranchiseId]?.players[target.playerId]?.availableFromDay,
  ).toBe(parityRequest.dayOffset + 1);
  const context = createEngineContext();
  const healthOptions = {
    dayOffset: parityRequest.dayOffset,
    ...(parityRequest.health === undefined
      ? {}
      : { health: hoopLegacyFixtureSideHealth(parityRequest.health, parityRequest.fixture) }),
    ...(parityRequest.futureGameDays === undefined
      ? {}
      : { futureGameDays: parityRequest.futureGameDays }),
    injuryProfiles: profiles,
  };
  const fast = played(simulateHoopLegacyHealthFixture(parityRequest.input, context, healthOptions));
  const recorded = played(
    simulateRecordedHoopLegacyHealthFixture(parityRequest.input, context, healthOptions),
  );
  expect(recorded.result).toEqual(fast.result);
  expect(recorded.health).toEqual(fast.health);
  expect(recorded.injuries).toEqual(fast.injuries);
  const fastFacts = hoopLegacyGameFactsFromSimulation(parityRequest, fast);
  const recordedFacts = hoopLegacyGameFactsFromSimulation(parityRequest, recorded);
  expect(recordedFacts).toEqual(fastFacts);
  const batch = await dependencies.simulateSeasonBatch({
    universeId,
    seasonDigest: 'legacy-health-parity',
    universe: season.universe,
    fixtures: [{ fixture: nextTeamFixture, approach: null }],
    health: reloaded?.health ?? {},
    injuryProfiles: profiles,
  });
  expect(batch[0]?.facts).toEqual(fastFacts);

  while (season.universe.nextFixtureIndex <= nextTeamFixture.scheduleOrder) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `legacy-health-miss-${String(season.universe.nextFixtureIndex)}`,
        maxFixtures: 1,
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (outcome.kind !== 'committed') throw new Error('expected committed health progress');
    season = outcome;
  }
  const missedFacts = repository.facts.get(nextTeamFixture.fixtureId);
  if (missedFacts === undefined) throw new Error('missing missed facts');
  expect(missedFacts.playerStats.home.map((line) => line.playerId)).not.toContain(target.playerId);
  expect(missedFacts.playerStats.away.map((line) => line.playerId)).not.toContain(target.playerId);

  const nextAfterReturn = season.universe.fixtures.find(
    (fixture) =>
      fixture.scheduleOrder > nextTeamFixture.scheduleOrder &&
      (fixture.homeFranchiseId === opener.homeFranchiseId ||
        fixture.awayFranchiseId === opener.homeFranchiseId),
  );
  if (nextAfterReturn === undefined) throw new Error('missing return fixture');
  while (season.universe.nextFixtureIndex <= nextAfterReturn.scheduleOrder) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `legacy-health-return-${String(season.universe.nextFixtureIndex)}`,
        maxFixtures: 1,
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (outcome.kind !== 'committed') throw new Error('expected committed return progress');
    season = outcome;
  }
  const returnFacts = repository.facts.get(nextAfterReturn.fixtureId);
  if (returnFacts === undefined) throw new Error('missing return facts');
  expect(
    [...returnFacts.playerStats.home, ...returnFacts.playerStats.away].map((line) => line.playerId),
  ).toContain(target.playerId);
});
