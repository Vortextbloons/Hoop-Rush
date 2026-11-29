import { afterEach, expect, test, vi } from 'bun:test';
import {
  CAP_RUSH_DIVISION_TEAMS,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  MODERN_ROSTER_CONTRACT_METHOD_VERSION,
  MODERN_ROSTER_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  eraIdSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyScheduledFixtureSchema,
  modernRosterSchema,
  hoopLegacyUniverseSchema,
  type HoopLegacyGameFacts,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { buildEraSimulationProfile } from '@hoop-rush/test-fixtures';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import { HoopRushDatabase } from './dexie.ts';
import { createHoopLegacyUniverseRepository } from './hoop-legacy-universe.ts';

afterEach(restoreIndexedDb);

const SEASON_KEY = '2025-26';
const SOURCE_HASH = 'a'.repeat(64);
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const FRANCHISE_IDS = Object.values(CAP_RUSH_DIVISION_TEAMS).flat();

function makeModernRoster(): ModernRoster {
  const franchises = FRANCHISE_IDS.map((franchiseId, franchiseIndex) => ({
    franchiseId,
    displayName: franchiseId,
    teamExternalId: String(franchiseIndex + 1),
    players: POSITIONS.map((position, playerIndex) => {
      const externalId = String(franchiseIndex * POSITIONS.length + playerIndex + 1);
      const sourceFields = ['roster'];
      const available = { status: 'available', kind: 'observed', sourceFields };
      const unavailable = { status: 'unavailable', kind: 'observed', sourceFields: [] };
      return {
        playerId: `p-${externalId}`,
        playerExternalId: externalId,
        franchiseId,
        firstName: 'Test',
        lastName: `Player${externalId}`,
        displayName: `Test Player ${externalId}`,
        positions: {
          primary: position,
          secondary: [],
          playable: [position],
          sourceLabels: [position],
          normalizationVersion: 'position-v4',
        },
        ratings: { ...SIMULATION_RATINGS },
        tendencies: { ...SIMULATION_TENDENCIES },
        heightInches: null,
        weightLbs: null,
        age: 25,
        birthDate: null,
        contract: {
          status: 'unavailable',
          value: null,
          methodVersion: MODERN_ROSTER_CONTRACT_METHOD_VERSION,
          sourceFields: ['contract'],
        },
        provenance: {
          rosterAssignment: { kind: 'observed', sourceFields },
          positions: available,
          ratings: Object.fromEntries(
            Object.keys(SIMULATION_RATINGS).map((key) => [
              key,
              {
                kind: 'observed',
                confidence: 'high',
                methodVersion: 'test-v1',
                sourceVersion: 'test-v1',
                sourceFields,
              },
            ]),
          ),
          tendencies: Object.fromEntries(
            Object.keys(SIMULATION_TENDENCIES).map((key) => [key, 'observed']),
          ),
          heightInches: unavailable,
          weightLbs: unavailable,
          age: available,
          birthDate: unavailable,
          contract: { status: 'unavailable', kind: 'observed', sourceFields: ['contract'] },
        },
      };
    }),
  }));
  return modernRosterSchema.parse({
    schemaVersion: 1,
    rosterVersion: MODERN_ROSTER_VERSION,
    dataVersion: 'modern-data-test-v1',
    ratingsVersion: 'modern-ratings-test-v1',
    positionNormalizationVersion: 'position-v4',
    source: {
      provider: 'nba_api',
      seasonKey: SEASON_KEY,
      snapshotAt: '2026-11-01T00:00:00.000Z',
      rawRosterHash: SOURCE_HASH,
    },
    franchises,
  });
}

function makeFixtures(): HoopLegacyUniverse['fixtures'] {
  const fixtures: HoopLegacyUniverse['fixtures'][number][] = [];
  for (let first = 0; first < FRANCHISE_IDS.length; first += 1) {
    for (let second = first + 1; second < FRANCHISE_IDS.length; second += 1) {
      const left = FRANCHISE_IDS[first];
      const right = FRANCHISE_IDS[second];
      if (left === undefined || right === undefined) throw new Error('Missing test franchise');
      const gap = Math.min(second - first, FRANCHISE_IDS.length - (second - first));
      const games = gap <= 6 ? 4 : 2;
      for (let gameIndex = 0; gameIndex < games; gameIndex += 1) {
        const scheduleOrder = fixtures.length;
        fixtures.push(
          hoopLegacyScheduledFixtureSchema.parse({
            fixtureId: `hl-fixture-${String(scheduleOrder).padStart(4, '0')}`,
            scheduleOrder,
            homeFranchiseId: gameIndex % 2 === 0 ? left : right,
            awayFranchiseId: gameIndex % 2 === 0 ? right : left,
          }),
        );
      }
    }
  }
  return fixtures;
}

function makeUniverse(universeId = 'legacy-universe-test'): HoopLegacyUniverse {
  const pinnedRoster = makeModernRoster();
  return hoopLegacyUniverseSchema.parse({
    schemaVersion: HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
    universeId,
    universeKind: 'standard',
    seasonKey: SEASON_KEY,
    source: {
      provider: pinnedRoster.source.provider,
      seasonKey: pinnedRoster.source.seasonKey,
      snapshotAt: pinnedRoster.source.snapshotAt,
      rawRosterHash: pinnedRoster.source.rawRosterHash,
      rosterVersion: pinnedRoster.rosterVersion,
      dataVersion: pinnedRoster.dataVersion,
      ratingsVersion: pinnedRoster.ratingsVersion,
      positionNormalizationVersion: pinnedRoster.positionNormalizationVersion,
    },
    rulesVersion: HOOP_LEGACY_RULES_VERSION,
    seed: '0123456789abcdef',
    revision: 0,
    nextFixtureIndex: 0,
    pinnedRoster,
    pinnedProfile: buildEraSimulationProfile({
      eraId: eraIdSchema.parse('2020s'),
      seasons: [SEASON_KEY],
    }),
    fixtures: makeFixtures(),
    createdAtIso: '2026-11-28T12:00:00.000Z',
  });
}

function makeGameFacts(universe: HoopLegacyUniverse, scheduleOrder: number): HoopLegacyGameFacts {
  const fixture = universe.fixtures[scheduleOrder];
  if (fixture === undefined) throw new Error('Missing test fixture');
  const playersFor = (franchiseId: string) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing test franchise roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points: index === 0 ? 20 : 10,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm: 4,
      fga: 8,
      tpm: 1,
      tpa: 3,
      ftm: 1,
      fta: 2,
    }));
  };
  return {
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder,
    seasonKey: universe.seasonKey,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: fixture.homeFranchiseId,
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: 100,
        possessions: 100,
        periods: [25, 25, 25, 25],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: 90,
        possessions: 99,
        periods: [20, 20, 25, 25],
      },
    },
    playerStats: {
      home: playersFor(fixture.homeFranchiseId),
      away: playersFor(fixture.awayFranchiseId),
    },
  };
}

async function openRepository(label: string) {
  const db = new HoopRushDatabase(testDatabaseName(label));
  await db.open();
  return { db, repository: createHoopLegacyUniverseRepository(db) };
}

test('opens only the current save schema and leaves rejected records and unrelated data intact', async () => {
  const { db, repository } = await openRepository('legacy-unsupported');
  try {
    const unsupportedUniverse = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-old-universe',
      universe: {},
    };
    await db.table('hoopLegacyUniverses').put(unsupportedUniverse);
    await db.table('profileSelection').put({
      id: 'selected',
      saveSchemaVersion: 1,
      profileId: 'unrelated-profile',
    });
    await expect(repository.open('legacy-old-universe')).rejects.toMatchObject({
      name: 'SaveLoadError',
      kind: 'unsupported',
    });
    expect(await db.table('hoopLegacyUniverses').get('legacy-old-universe')).toEqual(
      unsupportedUniverse,
    );

    const universe = makeUniverse('legacy-old-game-facts');
    await repository.create(universe);
    const facts = makeGameFacts(universe, 0);
    const unsupportedFacts = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: universe.universeId,
      fixtureId: facts.fixtureId,
      scheduleOrder: facts.scheduleOrder,
      facts,
    };
    await db.table('hoopLegacyGameFacts').put(unsupportedFacts);
    await expect(
      repository.getGameFacts(universe.universeId, facts.fixtureId),
    ).rejects.toMatchObject({
      name: 'SaveLoadError',
      kind: 'unsupported',
    });
    expect(
      await db.table('hoopLegacyGameFacts').get([universe.universeId, facts.fixtureId]),
    ).toEqual(unsupportedFacts);
    expect(await db.table('profileSelection').get('selected')).toEqual({
      id: 'selected',
      saveSchemaVersion: 1,
      profileId: 'unrelated-profile',
    });
  } finally {
    db.close();
  }
});

test('reopens a universe with its pinned roster, source, seed, and schedule', async () => {
  const dbName = testDatabaseName('legacy-reopen');
  const firstDb = new HoopRushDatabase(dbName);
  await firstDb.open();
  const universe = makeUniverse();
  try {
    await createHoopLegacyUniverseRepository(firstDb).create(universe);
  } finally {
    firstDb.close();
  }

  const reopenedDb = new HoopRushDatabase(dbName);
  await reopenedDb.open();
  try {
    const reopened = await createHoopLegacyUniverseRepository(reopenedDb).open(universe.universeId);
    expect(reopened).toEqual(universe);
    expect(String(reopened?.pinnedRoster.source.rawRosterHash)).toBe(SOURCE_HASH);
    expect(reopened?.pinnedProfile).toEqual(universe.pinnedProfile);
    expect(reopened?.fixtures).toHaveLength(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
  } finally {
    reopenedDb.close();
  }
});

test('commits a fixture atomically with the cursor, revision, and receipt', async () => {
  const { db, repository } = await openRepository('legacy-atomic-commit');
  try {
    const universe = makeUniverse();
    await repository.create(universe);
    const input = hoopLegacyFixtureCommitInputSchema.parse({
      universeId: universe.universeId,
      expectedRevision: 0,
      commandId: 'legacy-game-command-0',
      facts: makeGameFacts(universe, 0),
    });
    const failedWrite = vi
      .spyOn(db.hoopLegacyCommands, 'put')
      .mockRejectedValueOnce(new Error('injected-receipt-write-failure'));
    await expect(repository.commitFixture(input)).rejects.toThrow('injected-receipt-write-failure');
    failedWrite.mockRestore();
    expect(await repository.open(universe.universeId)).toEqual(universe);
    expect(await db.hoopLegacyGameFacts.count()).toBe(0);
    expect(await db.hoopLegacyCommands.count()).toBe(0);

    const committed = await repository.commitFixture(input);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      commandId: input.commandId,
      universeId: universe.universeId,
      fixtureId: input.facts.fixtureId,
      scheduleOrder: 0,
      revisionBefore: 0,
      revisionAfter: 1,
      nextFixtureIndex: 1,
    });
    expect(await repository.open(universe.universeId)).toMatchObject({
      revision: 1,
      nextFixtureIndex: 1,
    });
    expect(await repository.getGameFacts(universe.universeId, input.facts.fixtureId)).toEqual(
      input.facts,
    );
    expect(await repository.listGameFacts(universe.universeId, 0, 10)).toEqual([input.facts]);
    expect(await db.hoopLegacyCommands.count()).toBe(1);

    const secondUniverse = await repository.open(universe.universeId);
    if (secondUniverse === null) throw new Error('Missing reopened universe');
    const secondInput = hoopLegacyFixtureCommitInputSchema.parse({
      universeId: universe.universeId,
      expectedRevision: 1,
      commandId: 'legacy-game-command-1',
      facts: makeGameFacts(secondUniverse, 1),
    });
    const second = await repository.commitFixture(secondInput);
    expect(second.status).toBe('committed');
    expect(second.receipt).toMatchObject({
      revisionBefore: 1,
      revisionAfter: 2,
      nextFixtureIndex: 2,
    });
    expect(await repository.listGameFacts(universe.universeId, 0, 10)).toHaveLength(2);
  } finally {
    db.close();
  }
});

test('returns the stored receipt on an identical replay and rejects changed or stale commits', async () => {
  const { db, repository } = await openRepository('legacy-replay');
  try {
    const universe = makeUniverse();
    await repository.create(universe);
    const input = hoopLegacyFixtureCommitInputSchema.parse({
      universeId: universe.universeId,
      expectedRevision: 0,
      commandId: 'legacy-replay-command',
      facts: makeGameFacts(universe, 0),
    });
    const first = await repository.commitFixture(input);
    expect(await repository.commitFixture(input)).toEqual({
      status: 'replayed',
      receipt: first.receipt,
    });

    const changed = hoopLegacyFixtureCommitInputSchema.parse({
      ...input,
      facts: {
        ...input.facts,
        homePoints: 101,
        teamStats: {
          ...input.facts.teamStats,
          home: { ...input.facts.teamStats.home, points: 101 },
        },
      },
    });
    await expect(repository.commitFixture(changed)).rejects.toMatchObject({
      name: 'SaveConflictError',
    });
    await expect(
      repository.commitFixture(
        hoopLegacyFixtureCommitInputSchema.parse({
          ...input,
          expectedRevision: 0,
          commandId: 'legacy-stale-command',
          facts: makeGameFacts(universe, 1),
        }),
      ),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
    expect(await repository.open(universe.universeId)).toMatchObject({
      revision: 1,
      nextFixtureIndex: 1,
    });
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(1);
  } finally {
    db.close();
  }
});
