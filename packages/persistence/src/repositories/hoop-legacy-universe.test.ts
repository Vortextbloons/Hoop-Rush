import { afterEach, expect, test, vi } from 'bun:test';
import {
  CAP_RUSH_DIVISION_TEAMS,
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  MODERN_ROSTER_CONTRACT_METHOD_VERSION,
  MODERN_ROSTER_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  eraIdSchema,
  canonicalJson,
  commandIdSchema,
  hoopLegacyCareerSchema,
  hoopLegacyDevelopmentOfferSchema,
  hoopLegacyDevelopmentRecapSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameDecisionSchema,
  hoopLegacyPositionAssignmentCommitInputSchema,
  hoopLegacyPositionAssignmentReceiptSchema,
  hoopLegacyRotationAuditionCommitInputSchema,
  hoopLegacyRotationAuditionReceiptSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyOffseasonCommitInputSchema,
  hoopLegacySeasonEditionSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedDeclineCommitInputSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  seasonKeySchema,
  modernRosterSchema,
  simulationPlayerSchema,
  type HoopLegacyCareer,
  type HoopLegacyDraftFacts,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { buildEraSimulationProfile } from '@hoop-rush/test-fixtures';
import { deriveHoopLegacyPostseason, hoopLegacyOverallOf } from '@hoop-rush/engine';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import {
  hoopLegacyGameFactRecordSchema,
  hoopLegacySeasonRecordSchema,
  hoopLegacyUniverseRecordSchema,
} from '../schemas/hoop-legacy-record.ts';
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
  const playersFor = (franchiseId: string, points: number, fgm: number) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing test franchise roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm,
      fga: fgm + 3,
      tpm: 1,
      tpa: 3,
      ftm: 1,
      fta: 1,
    }));
  };
  const emptyHealth = (franchiseId: string) => ({
    version: 'full-court-health-v1' as const,
    teamId: franchiseId,
    throughDay: scheduleOrder,
    players: {},
  });
  return {
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder,
    seasonKey: universe.seasonKey,
    dayOffset: scheduleOrder,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: fixture.homeFranchiseId,
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: emptyHealth(fixture.homeFranchiseId),
      away: emptyHealth(fixture.awayFranchiseId),
    },
    injuries: [],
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
        periods: [22, 23, 22, 23],
      },
    },
    playerStats: {
      home: playersFor(fixture.homeFranchiseId, 20, 9),
      away: playersFor(fixture.awayFranchiseId, 18, 8),
    },
  };
}

function healthAfterFacts(
  facts: readonly {
    homeFranchiseId: string;
    awayFranchiseId: string;
    health: HoopLegacyGameFacts['health'];
  }[],
): Record<string, HoopLegacyGameFacts['health']['home']> {
  const health: Record<string, HoopLegacyGameFacts['health']['home']> = {};
  for (const factsEntry of facts) {
    health[factsEntry.homeFranchiseId] = factsEntry.health.home;
    health[factsEntry.awayFranchiseId] = factsEntry.health.away;
  }
  return health;
}

async function openRepository(label: string) {
  const db = new HoopRushDatabase(testDatabaseName(label));
  await db.open();
  return { db, repository: createHoopLegacyUniverseRepository(db) };
}

async function rejectionOf(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
  } catch (error) {
    return error;
  }
  throw new Error('expected the operation to reject');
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

    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing test franchise');
    const draft = makeCareerDraft({ drafted: true, franchiseId });
    const unsupportedDraft = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: universe.universeId,
      draftId: draft.draftId,
      draft,
    };
    await db.table('hoopLegacyDrafts').put(unsupportedDraft);
    await expect(repository.getDraft(universe.universeId, draft.draftId)).rejects.toMatchObject({
      name: 'SaveLoadError',
      kind: 'unsupported',
    });
    expect(await db.table('hoopLegacyDrafts').get([universe.universeId, draft.draftId])).toEqual(
      unsupportedDraft,
    );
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
    const controlledId = input.facts.playerStats.home[0]?.playerId;
    if (controlledId === undefined) throw new Error('Missing a boxed player');
    expect(await repository.listGameFactsForPlayer(universe.universeId, controlledId)).toEqual(
      await repository.listGameFacts(universe.universeId, 0, 10),
    );
    expect(await repository.listGameFactsForPlayer(universe.universeId, 'p-uninvolved')).toEqual(
      [],
    );
    await expect(
      repository.listGameFactsForPlayer(universe.universeId, controlledId, '1999-00'),
    ).rejects.toBeInstanceOf(RangeError);
  } finally {
    db.close();
  }
});

test('reads one player’s saved season boxes across an in-season team change', async () => {
  const { db, repository } = await openRepository('legacy-player-stints');
  try {
    const universe = makeUniverse('legacy-player-stints');
    await repository.create(universe);

    // Two scheduled games where the same athlete is credited, first for one
    // franchise and then for another, as a trade inside the season would leave
    // the saved boxes.
    const [firstFixture, secondFixture] = universe.fixtures;
    if (firstFixture === undefined || secondFixture === undefined) {
      throw new Error('Missing test fixtures');
    }
    const playerId = playerIdSchema.parse('p-traded-athlete');
    const boxedFor = (fixture: typeof firstFixture): HoopLegacyGameFacts => {
      const facts = makeGameFacts(universe, fixture.scheduleOrder);
      const home = facts.playerStats.home.map((line, index) =>
        index === 0 ? { ...line, playerId } : line,
      );
      return hoopLegacyGameFactsSchema.parse({
        ...facts,
        playerStats: { home, away: facts.playerStats.away },
      });
    };
    const firstBox = boxedFor(firstFixture);
    const secondBox = boxedFor(secondFixture);
    // The athlete moves from the first game's home side to the second game's
    // home side, so their earlier game belongs to a different franchise.
    expect(firstBox.homeFranchiseId).not.toBe(secondBox.homeFranchiseId);

    await db.transaction('rw', db.hoopLegacyGameFacts, async () => {
      for (const facts of [firstBox, secondBox]) {
        await db.hoopLegacyGameFacts.put({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: universe.universeId,
          seasonKey: facts.seasonKey,
          fixtureId: facts.fixtureId,
          scheduleOrder: facts.scheduleOrder,
          facts,
        });
      }
    });
    await db.hoopLegacyUniverses.put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: universe.universeId,
      universe: { ...universe, revision: 2, nextFixtureIndex: 2 },
    });

    const facts = await repository.listGameFactsForPlayer(universe.universeId, playerId);
    expect(facts.map((entry) => entry.fixtureId)).toEqual([
      firstBox.fixtureId,
      secondBox.fixtureId,
    ]);
    // A player who is not boxed in either game contributes nothing.
    expect(await repository.listGameFactsForPlayer(universe.universeId, 'p-unboxed')).toEqual([]);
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

const CAREER_PLAYER_ID = playerIdSchema.parse('p-career-rookie');
const CAREER_PERSON_ID = idSchema.parse(`person-${'a'.repeat(32)}`);
const CAREER_VERSION_ID = playerVersionIdSchema.parse(`pv-${'b'.repeat(32)}`);

function makeCareerProspect() {
  const player = simulationPlayerSchema.parse({
    playerId: CAREER_PLAYER_ID,
    playerVersionId: CAREER_VERSION_ID,
    displayName: 'Career Rookie',
    positions: ['SG'],
    heightInches: 76,
    weightLbs: 195,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    overall: 70,
  });
  return {
    prospectId: player.playerId,
    player,
    age: 20,
    overall: 70,
    truePotentialOverall: 82,
    archetype: 'glue' as const,
    seed: '0123456789abcdef',
  };
}

function makeCareerDraft(input: {
  readonly drafted: boolean;
  readonly franchiseId: string;
}): HoopLegacyDraftFacts {
  const prospect = makeCareerProspect();
  const offer = {
    franchiseId: input.franchiseId,
    prospectId: prospect.prospectId,
    contractKind: 'two-way' as const,
    teamFit: 72,
  };
  return hoopLegacyDraftFactsSchema.parse({
    factsVersion: HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
    rulesVersion: 'test-draft-v1',
    creationRulesVersion: 'test-creation-v1',
    draftId: 'hl-draft-career-test',
    seed: '0123456789abcdef',
    classSize: 1,
    order: [{ pick: 1, round: 1, franchiseId: input.franchiseId }],
    picks: input.drafted
      ? [
          {
            pick: 1,
            round: 1,
            franchiseId: input.franchiseId,
            prospectId: prospect.prospectId,
            readiness: 70,
            upside: 48,
            teamFit: 72,
            score: 70,
          },
        ]
      : [],
    prospects: [prospect],
    userProspectId: prospect.prospectId,
    userOutcome: input.drafted
      ? {
          kind: 'drafted',
          pick: 1,
          round: 1,
          franchiseId: input.franchiseId,
        }
      : { kind: 'undrafted' },
    undraftedOffers: input.drafted ? [] : [offer],
    scouting: {
      prospectId: prospect.prospectId,
      displayName: prospect.player.displayName,
      age: prospect.age,
      positions: ['SG'],
      heightInches: 76,
      weightLbs: 195,
      archetype: 'glue',
      overall: 70,
      potential: {
        low: 70,
        high: 82,
        confidence: 'medium',
        label: '70-82 OVR potential (estimate)',
      },
      draftRange: {
        lowPick: 1,
        highPick: 1,
        tier: 'first-round',
        confidence: 'medium',
        couldGoUndrafted: false,
        label: 'First-round range - picks 1-1 (estimate)',
      },
      strengths: [],
      weaknesses: [],
      estimateNote: 'Test estimate.',
    },
    signedFranchiseId: null,
    signedContractKind: null,
    signedAtIso: null,
  });
}

function makeCareerAddition(
  franchiseId: string,
  source: 'draft' | 'undrafted-signing',
  pick: number | null,
) {
  return {
    franchiseId,
    personId: CAREER_PERSON_ID,
    player: makeCareerProspect().player,
    source,
    draftPick: pick,
  };
}

function makeStartCareerCommitInput(input: {
  universe: HoopLegacyUniverse;
  draft: HoopLegacyDraftFacts;
  career: HoopLegacyCareer;
  additions: ReturnType<typeof makeCareerAddition>[];
  commandId: string;
}) {
  const franchiseId = input.draft.order[0]?.franchiseId;
  if (franchiseId === undefined) throw new Error('Missing draft franchise');
  const universe = hoopLegacyUniverseSchema.parse({
    ...input.universe,
    revision: input.universe.revision + 1,
    league: { version: 1, additions: input.additions },
    career: input.career,
  });
  return hoopLegacyStartCareerCommitInputSchema.parse({
    command: {
      universeId: input.universe.universeId,
      expectedRevision: input.universe.revision,
      commandId: input.commandId,
      build: {
        displayName: 'Career Rookie',
        age: 20,
        positions: ['SG'],
        heightInches: 76,
        weightLbs: 195,
        ratings: { ...SIMULATION_RATINGS },
      },
      startedAtIso: '2026-11-28T13:00:00.000Z',
    },
    universe,
    draft: input.draft,
  });
}

function draftedCareer(franchiseId: string): HoopLegacyCareer {
  return hoopLegacyCareerSchema.parse({
    careerId: 'hl-career-test',
    controlledPlayerId: CAREER_PLAYER_ID,
    controlledPersonId: CAREER_PERSON_ID,
    controlledPlayerVersionId: CAREER_VERSION_ID,
    draftId: 'hl-draft-career-test',
    status: 'active',
    placement: { kind: 'drafted', pick: 1, round: 1, franchiseId },
    role: { assignment: 'rotation', minutesPerGame: 18 },
    pendingOffers: [],
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: '2026-11-28T13:00:00.000Z',
  });
}

test('commits a drafted career entry with its draft record atomically and replays it', async () => {
  const { db, repository } = await openRepository('legacy-career-drafted');
  try {
    const universe = makeUniverse('legacy-career-drafted');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: true, franchiseId });
    const input = makeStartCareerCommitInput({
      universe,
      draft,
      career: draftedCareer(franchiseId),
      additions: [makeCareerAddition(franchiseId, 'draft', 1)],
      commandId: 'legacy-career-drafted-command',
    });

    const failedWrite = vi
      .spyOn(db.hoopLegacyCommands, 'put')
      .mockRejectedValueOnce(new Error('injected-career-write-failure'));
    await expect(repository.commitStartCareer(input)).rejects.toThrow(
      'injected-career-write-failure',
    );
    failedWrite.mockRestore();
    expect(await repository.open(universe.universeId)).toEqual(universe);
    expect(await db.hoopLegacyDrafts.count()).toBe(0);
    expect(await db.hoopLegacyCommands.count()).toBe(0);

    const committed = await repository.commitStartCareer(input);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      revisionBefore: 0,
      revisionAfter: 1,
      outcomeKind: 'drafted',
      placementFranchiseId: franchiseId,
    });
    expect(await repository.open(universe.universeId)).toMatchObject({
      revision: 1,
      career: { status: 'active' },
    });
    expect(await repository.getDraft(universe.universeId, draft.draftId)).toEqual(draft);
    expect(await repository.getCareerCommand(input.command.commandId)).toMatchObject({
      kind: 'start-career',
      command: input.command,
    });

    const replayed = await repository.commitStartCareer(input);
    expect(replayed).toEqual({ status: 'replayed', receipt: committed.receipt });
    expect(await db.hoopLegacyDrafts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(1);

    await expect(
      repository.commitStartCareer({
        ...input,
        command: {
          ...input.command,
          build: { ...input.command.build, displayName: 'Changed Career Rookie' },
        },
      }),
    ).rejects.toMatchObject({ name: 'SaveConflictError' });
    await expect(
      repository.commitStartCareer({
        ...input,
        command: {
          ...input.command,
          expectedRevision: 0,
          commandId: commandIdSchema.parse('legacy-career-stale-command'),
        },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
  } finally {
    db.close();
  }
});

test('returns replay, conflict, and stale outcomes before parsing the incoming universe record', async () => {
  const { db, repository } = await openRepository('legacy-command-precedence');
  try {
    const universe = makeUniverse('legacy-command-precedence');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: true, franchiseId });
    const input = makeStartCareerCommitInput({
      universe,
      draft,
      career: draftedCareer(franchiseId),
      additions: [makeCareerAddition(franchiseId, 'draft', 1)],
      commandId: 'legacy-career-precedence-command',
    });
    const parseUniverse = vi.spyOn(hoopLegacyUniverseRecordSchema, 'parse');
    try {
      const committed = await repository.commitStartCareer(input);
      expect(parseUniverse).toHaveBeenCalledTimes(1);
      parseUniverse.mockClear();
      expect(await repository.commitStartCareer(input)).toEqual({
        status: 'replayed',
        receipt: committed.receipt,
      });
      expect(parseUniverse).not.toHaveBeenCalled();

      parseUniverse.mockClear();
      await expect(
        repository.commitStartCareer({
          ...input,
          command: {
            ...input.command,
            build: { ...input.command.build, displayName: 'Changed Career Rookie' },
          },
        }),
      ).rejects.toMatchObject({ name: 'SaveConflictError' });
      expect(parseUniverse).not.toHaveBeenCalled();

      parseUniverse.mockClear();
      const stale = hoopLegacyStartCareerCommitInputSchema.parse({
        ...input,
        command: {
          ...input.command,
          commandId: commandIdSchema.parse('legacy-career-precedence-stale'),
          expectedRevision: 5,
        },
        universe: { ...input.universe, revision: 6 },
      });
      await expect(repository.commitStartCareer(stale)).rejects.toMatchObject({
        name: 'SaveStaleError',
      });
      expect(parseUniverse).not.toHaveBeenCalled();
    } finally {
      parseUniverse.mockRestore();
    }
  } finally {
    db.close();
  }
});

test('commits an undrafted signing with the roster assignment and draft history atomically', async () => {
  const { db, repository } = await openRepository('legacy-career-signed');
  try {
    const universe = makeUniverse('legacy-career-signed');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: false, franchiseId });
    const unsignedCareer: HoopLegacyCareer = {
      ...draftedCareer(franchiseId),
      status: 'awaiting-signing',
      placement: null,
      role: null,
      pendingOffers: draft.undraftedOffers,
    };
    const start = makeStartCareerCommitInput({
      universe,
      draft,
      career: unsignedCareer,
      additions: [],
      commandId: 'legacy-career-undrafted-command',
    });
    await repository.commitStartCareer(start);

    const signedDraft = hoopLegacyDraftFactsSchema.parse({
      ...start.draft,
      signedFranchiseId: franchiseId,
      signedContractKind: 'two-way',
      signedAtIso: '2026-11-28T14:00:00.000Z',
    });
    const activeCareer = hoopLegacyCareerSchema.parse({
      ...unsignedCareer,
      status: 'active',
      placement: { kind: 'signed', franchiseId, contractKind: 'two-way' },
      role: { assignment: 'bench', minutesPerGame: 10 },
      pendingOffers: [],
    });
    const signedUniverse = hoopLegacyUniverseSchema.parse({
      ...start.universe,
      revision: 2,
      league: {
        version: 1,
        additions: [makeCareerAddition(franchiseId, 'undrafted-signing', null)],
      },
      career: activeCareer,
    });
    const signing = hoopLegacyUndraftedSigningCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 1,
        commandId: 'legacy-career-sign-command',
        draftId: draft.draftId,
        franchiseId,
        contractKind: 'two-way',
        signedAtIso: '2026-11-28T14:00:00.000Z',
      },
      universe: signedUniverse,
      draft: signedDraft,
    });

    const committed = await repository.commitUndraftedSigning(signing);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      revisionBefore: 1,
      revisionAfter: 2,
      franchiseId,
      contractKind: 'two-way',
    });
    expect(await repository.open(universe.universeId)).toMatchObject({
      revision: 2,
      career: { status: 'active' },
    });
    expect(await repository.getDraft(universe.universeId, draft.draftId)).toMatchObject({
      signedFranchiseId: franchiseId,
      signedContractKind: 'two-way',
    });
    const reopened = await repository.open(universe.universeId);
    expect(reopened?.league?.version === 1 ? reopened.league.additions : []).toHaveLength(1);

    expect(await repository.commitUndraftedSigning(signing)).toEqual({
      status: 'replayed',
      receipt: committed.receipt,
    });
    await expect(
      repository.commitUndraftedSigning({
        ...signing,
        universe: { ...signedUniverse, revision: 1 },
        command: {
          ...signing.command,
          expectedRevision: 0,
          commandId: commandIdSchema.parse('legacy-sign-stale'),
        },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
    expect(await db.hoopLegacyDrafts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(2);
  } finally {
    db.close();
  }
});

test('commits an undrafted decline into free agency and replays it once', async () => {
  const { db, repository } = await openRepository('legacy-career-declined');
  try {
    const universe = makeUniverse('legacy-career-declined');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: false, franchiseId });
    const unsignedCareer: HoopLegacyCareer = {
      ...draftedCareer(franchiseId),
      status: 'awaiting-signing',
      placement: null,
      role: null,
      pendingOffers: draft.undraftedOffers,
    };
    const start = makeStartCareerCommitInput({
      universe,
      draft,
      career: unsignedCareer,
      additions: [],
      commandId: 'legacy-career-decline-start',
    });
    await repository.commitStartCareer(start);

    let playerIndex = 0;
    const teams = start.universe.pinnedRoster.franchises.map((franchise) => ({
      franchiseId: franchise.franchiseId,
      roster: franchise.players.map((player) => {
        const index = playerIndex;
        playerIndex += 1;
        return {
          player: {
            playerId: player.playerId,
            playerVersionId: playerVersionIdSchema.parse(
              `pv-${index.toString(16).padStart(32, '0')}`,
            ),
            displayName: player.displayName,
            positions: player.positions.playable,
            heightInches: player.heightInches,
            weightLbs: player.weightLbs,
            ratings: { ...player.ratings },
            tendencies: { ...player.tendencies },
          },
          personId: idSchema.parse(`person-${index.toString(16).padStart(32, '0')}`),
          age: player.age,
          contract: { yearsRemaining: 1, annualSalary: 1_000_000 },
          potentialOverall: null,
          availability: { playerId: player.playerId, available: true },
          development: { bankedPoints: 0, plan: null },
        };
      }),
    }));
    const prospect = makeCareerProspect();
    const freeAgentCareer = hoopLegacyCareerSchema.parse({
      ...unsignedCareer,
      status: 'free-agent',
      pendingOffers: [],
      freeAgentOffers: [],
    });
    const declinedUniverse = hoopLegacyUniverseSchema.parse({
      ...start.universe,
      revision: 2,
      league: {
        version: 2,
        teams,
        freeAgents: [
          {
            player: prospect.player,
            personId: CAREER_PERSON_ID,
            age: prospect.age,
            contract: { yearsRemaining: 0, annualSalary: 1_000_000 },
            potentialOverall: prospect.truePotentialOverall,
            availability: { playerId: CAREER_PLAYER_ID, available: true },
            development: { bankedPoints: 0, plan: null },
          },
        ],
      },
      career: freeAgentCareer,
    });
    const decline = hoopLegacyUndraftedDeclineCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 1,
        commandId: 'legacy-career-decline-command',
        draftId: draft.draftId,
        declinedAtIso: '2026-11-28T15:00:00.000Z',
      },
      universe: declinedUniverse,
      receipt: {
        commandId: 'legacy-career-decline-command',
        universeId: universe.universeId,
        revisionBefore: 1,
        revisionAfter: 2,
        draftId: draft.draftId,
        careerId: unsignedCareer.careerId,
        controlledPlayerId: CAREER_PLAYER_ID,
        declinedAtIso: '2026-11-28T15:00:00.000Z',
      },
    });

    const committed = await repository.commitUndraftedDecline(decline);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      revisionBefore: 1,
      revisionAfter: 2,
      controlledPlayerId: CAREER_PLAYER_ID,
    });
    expect(await repository.open(universe.universeId)).toMatchObject({
      revision: 2,
      career: { status: 'free-agent' },
    });
    expect(await repository.getDraft(universe.universeId, draft.draftId)).toEqual(draft);
    expect(await repository.getCareerCommand(decline.command.commandId)).toMatchObject({
      kind: 'undrafted-decline',
      command: decline.command,
    });
    const reopened = await repository.open(universe.universeId);
    expect(reopened?.league?.version).toBe(2);
    if (reopened?.league?.version === 2) {
      expect(reopened.league.freeAgents).toHaveLength(1);
      expect(reopened.league.freeAgents[0]?.personId).toBe(CAREER_PERSON_ID);
    }

    expect(await repository.commitUndraftedDecline(decline)).toEqual({
      status: 'replayed',
      receipt: committed.receipt,
    });
    await expect(
      repository.commitUndraftedDecline({
        ...decline,
        universe: { ...declinedUniverse, revision: 1 },
        command: {
          ...decline.command,
          expectedRevision: 0,
          commandId: commandIdSchema.parse('legacy-decline-stale'),
        },
        receipt: {
          ...decline.receipt,
          commandId: commandIdSchema.parse('legacy-decline-stale'),
          revisionBefore: 0,
          revisionAfter: 1,
        },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
    expect(await db.hoopLegacyDrafts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(2);
  } finally {
    db.close();
  }
});

test.each([0, 2])('commits and reopens a %i-game season batch', async (fixtureCount) => {
  const { db, repository } = await openRepository('legacy-season-batch');
  try {
    const universe = makeUniverse('legacy-season-commit');
    await repository.create(universe);
    const initialSeason = hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'regular-season',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T13:00:00.000Z',
    });
    const fixture = universe.fixtures[fixtureCount];
    if (fixture === undefined) throw new Error('Missing decision fixture');
    const homeFranchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === fixture.homeFranchiseId,
    );
    const controlled = homeFranchise?.players[0];
    if (controlled === undefined) throw new Error('Missing controlled player');
    const decision = hoopLegacyPregameDecisionSchema.parse({
      schemaVersion: 1,
      decisionId: 'hl-decision-test',
      kind: 'pregame-approach',
      phase: 'regular-season',
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      fixtureId: fixture.fixtureId,
      homeFranchiseId: fixture.homeFranchiseId,
      awayFranchiseId: fixture.awayFranchiseId,
      scheduleOrder: fixture.scheduleOrder,
      round: null,
      seriesSlot: null,
      gameOrdinal: null,
      franchiseId: fixture.homeFranchiseId,
      opponentFranchiseId: fixture.awayFranchiseId,
      side: 'home',
      playerId: controlled.playerId,
      role: { assignment: 'starter', minutesPerGame: 30 },
      options: ['scoring-load', 'creation-load', 'defensive-assignment'],
      createdAtIso: '2026-11-28T13:00:00.000Z',
    });
    const facts = Array.from({ length: fixtureCount }, (_, index) =>
      makeGameFacts(universe, index),
    );
    const revisionAfter = Math.max(1, fixtureCount);
    const batchInput = hoopLegacySeasonBatchCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 0,
        expectedFixtureIndex: 0,
        commandId: 'legacy-season-batch',
        maxFixtures: 2,
        committedAtIso: '2026-11-28T13:00:00.000Z',
      },
      universe: { ...universe, revision: revisionAfter, nextFixtureIndex: fixtureCount },
      checkpoint: {
        ...initialSeason,
        pendingDecision: decision,
        health: healthAfterFacts(facts),
        updatedAtIso: '2026-11-28T13:00:00.000Z',
      },
      facts,
    });
    const committed = await repository.commitSeasonBatch(batchInput);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      revisionBefore: 0,
      revisionAfter,
      fixtureIndexBefore: 0,
      fixtureIndexAfter: fixtureCount,
      pendingDecisionId: decision.decisionId,
    });
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      pendingDecision: { decisionId: decision.decisionId },
    });
    const [opener] = universe.fixtures;
    if (opener === undefined) throw new Error('Missing season opener');
    expect(await repository.getGameFacts(universe.universeId, opener.fixtureId)).toEqual(
      facts[0] ?? null,
    );
    expect(await repository.commitSeasonBatch(batchInput)).toEqual({
      status: 'replayed',
      receipt: committed.receipt,
    });
    await expect(
      repository.commitSeasonBatch({
        ...batchInput,
        command: {
          ...batchInput.command,
          commandId: commandIdSchema.parse('legacy-season-stale'),
        },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });

    const choiceFacts = makeGameFacts(universe, fixtureCount);
    const choiceInput = hoopLegacyPregameChoiceCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: revisionAfter,
        commandId: 'legacy-season-choice',
        decisionId: decision.decisionId,
        approach: 'scoring-load',
        committedAtIso: '2026-11-28T13:05:00.000Z',
      },
      universe: { ...universe, revision: revisionAfter + 1, nextFixtureIndex: fixtureCount + 1 },
      checkpoint: {
        ...initialSeason,
        pendingDecision: null,
        health: {
          ...healthAfterFacts(facts),
          ...healthAfterFacts([choiceFacts]),
        },
        updatedAtIso: '2026-11-28T13:05:00.000Z',
      },
      decision,
      facts: choiceFacts,
      applied: {
        playerId: controlled.playerId,
        approach: 'scoring-load',
        applied: true,
        note: 'applied',
        requestedMinutes: 30,
        assignedOpponentPlayerId: null,
      },
    });
    const choice = await repository.commitPregameChoice(choiceInput);
    expect(choice.status).toBe('committed');
    expect(choice.receipt).toMatchObject({
      decisionId: decision.decisionId,
      fixtureId: choiceFacts.fixtureId,
      approach: 'scoring-load',
      applied: { applied: true },
    });
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      pendingDecision: null,
    });
    expect(await repository.getGameFacts(universe.universeId, choiceFacts.fixtureId)).toEqual(
      choiceFacts,
    );
    expect(await repository.getSeasonCommand('legacy-season-choice')).toMatchObject({
      kind: 'pregame-choice',
      command: { decisionId: decision.decisionId },
    });
    const choiceRow = await db.hoopLegacyCommands.get(
      commandIdSchema.parse('legacy-season-choice'),
    );
    expect(choiceRow).toMatchObject({
      kind: 'pregame-choice',
      input: choiceInput.command,
    });
    expect(Object.hasOwn(choiceRow ?? {}, 'universe')).toBe(false);
    const alteredChoice = hoopLegacyPregameChoiceCommitInputSchema.parse({
      ...choiceInput,
      applied: { ...choiceInput.applied, requestedMinutes: 31 },
    });
    expect(await rejectionOf(repository.commitPregameChoice(alteredChoice))).toMatchObject({
      name: 'SaveConflictError',
    });
  } finally {
    db.close();
  }
});

test('commits an in-season skill block with its live ratings and overall atomically', async () => {
  const { db, repository } = await openRepository('legacy-in-season-development');
  try {
    const base = makeUniverse('legacy-in-season-development');
    const fixture = base.fixtures[0];
    if (fixture === undefined) throw new Error('Missing development fixture');
    const franchiseId = fixture.homeFranchiseId;
    const addition = makeCareerAddition(franchiseId, 'draft', 1);
    const universe = hoopLegacyUniverseSchema.parse({
      ...base,
      career: draftedCareer(franchiseId),
      league: { version: 1, additions: [addition] },
    });
    await repository.create(universe);
    const rating = 'threePoint' as const;
    const before = addition.player.ratings[rating];
    const points = 2;
    const after = before + points;
    const overallBefore =
      addition.player.overall ??
      hoopLegacyOverallOf(addition.player.ratings, addition.player.positions);
    const overallAfter = hoopLegacyOverallOf(
      { ...addition.player.ratings, [rating]: after },
      addition.player.positions,
    );
    const offer = hoopLegacyDevelopmentOfferSchema.parse({
      offerId: 'hl-development-test',
      playerId: CAREER_PLAYER_ID,
      franchiseId,
      seasonKey: universe.seasonKey,
      fixtureId: fixture.fixtureId,
      scheduleOrder: fixture.scheduleOrder,
      gameNumber: 21,
      available: true,
      options: [{ rating, current: before, cap: after, headroom: points, points }],
      createdAtIso: '2026-11-28T13:00:00.000Z',
    });
    const recap = hoopLegacyDevelopmentRecapSchema.parse({
      offerId: offer.offerId,
      playerId: offer.playerId,
      rating,
      before,
      after,
      cap: after,
      points,
      overallBefore,
      overallAfter,
      applied: true,
      reason: 'applied',
      scheduleOrder: fixture.scheduleOrder,
      committedAtIso: '2026-11-28T13:05:00.000Z',
    });
    const decision = hoopLegacyPregameDecisionSchema.parse({
      schemaVersion: 1,
      decisionId: 'hl-decision-development',
      kind: 'pregame-approach',
      phase: 'regular-season',
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      fixtureId: fixture.fixtureId,
      homeFranchiseId: fixture.homeFranchiseId,
      awayFranchiseId: fixture.awayFranchiseId,
      scheduleOrder: fixture.scheduleOrder,
      round: null,
      seriesSlot: null,
      gameOrdinal: null,
      franchiseId,
      opponentFranchiseId: fixture.awayFranchiseId,
      side: 'home',
      playerId: CAREER_PLAYER_ID,
      role: { assignment: 'rotation', minutesPerGame: 18 },
      options: ['scoring-load', 'creation-load', 'defensive-assignment'],
      createdAtIso: '2026-11-28T13:00:00.000Z',
    });
    const initialSeason = hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'regular-season',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T13:00:00.000Z',
    });
    const queued = await repository.commitSeasonBatch(
      hoopLegacySeasonBatchCommitInputSchema.parse({
        command: {
          universeId: universe.universeId,
          expectedRevision: 0,
          expectedFixtureIndex: 0,
          commandId: 'legacy-development-queue',
          maxFixtures: 1,
          committedAtIso: '2026-11-28T13:00:00.000Z',
        },
        universe: { ...universe, revision: 1, nextFixtureIndex: 0 },
        checkpoint: {
          ...initialSeason,
          pendingDecision: decision,
          pendingDevelopment: offer,
        },
        facts: [],
      }),
    );
    expect(queued.status).toBe('committed');
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      pendingDevelopment: { offerId: offer.offerId },
    });

    const facts = makeGameFacts(universe, 0);
    const nextPlayer = {
      ...addition.player,
      ratings: { ...addition.player.ratings, [rating]: after },
      overall: overallAfter,
    };
    const choice = await repository.commitPregameChoice(
      hoopLegacyPregameChoiceCommitInputSchema.parse({
        command: {
          universeId: universe.universeId,
          expectedRevision: 1,
          commandId: 'legacy-development-choice',
          decisionId: decision.decisionId,
          approach: 'scoring-load',
          development: { offerId: offer.offerId, rating },
          committedAtIso: '2026-11-28T13:05:00.000Z',
        },
        universe: {
          ...universe,
          revision: 2,
          nextFixtureIndex: 1,
          league: {
            version: 1,
            additions: [{ ...addition, player: nextPlayer }],
          },
        },
        checkpoint: {
          ...initialSeason,
          pendingDecision: null,
          pendingDevelopment: null,
          lastDevelopment: recap,
          health: healthAfterFacts([facts]),
          updatedAtIso: '2026-11-28T13:05:00.000Z',
        },
        decision,
        facts,
        applied: {
          playerId: CAREER_PLAYER_ID,
          approach: 'scoring-load',
          applied: true,
          note: 'applied',
          requestedMinutes: 18,
          assignedOpponentPlayerId: null,
        },
        development: { offer, outcome: recap },
      }),
    );
    expect(choice.status).toBe('committed');
    expect(choice.receipt.development).toEqual(recap);
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      pendingDevelopment: null,
      lastDevelopment: { overallAfter },
    });
    expect((await repository.open(universe.universeId))?.league).toMatchObject({
      version: 1,
      additions: [{ player: { ratings: { [rating]: after }, overall: overallAfter } }],
    });
  } finally {
    db.close();
  }
});

test('validates v2 in-season development only for rostered athletes and rejects free-agent-only or missing athletes', async () => {
  const { db, repository } = await openRepository('legacy-in-season-development-v2');
  try {
    const scenarios = [
      { label: 'rostered', placement: 'rostered', stale: false },
      { label: 'free-agent', placement: 'free-agent', stale: false },
      { label: 'free-agent-stale', placement: 'free-agent', stale: true },
      { label: 'missing', placement: 'missing', stale: false },
    ] as const;

    for (const scenario of scenarios) {
      const universeId = `legacy-development-v2-${scenario.label}`;
      const base = makeUniverse(universeId);
      const fixture = base.fixtures[0];
      if (fixture === undefined) throw new Error('Missing development fixture');
      const franchiseId = fixture.homeFranchiseId;
      const leagueBase = canonicalLeagueOf(base);
      const teamIndex = leagueBase.teams.findIndex((team) => team.franchiseId === franchiseId);
      const team = leagueBase.teams[teamIndex];
      if (team === undefined) throw new Error('Missing development team');
      const target = team.roster[0];
      if (target === undefined) throw new Error('Missing development target');
      const targetPlayerId = playerIdSchema.parse(target.player.playerId);
      const controlledState = {
        player: makeCareerProspect().player,
        personId: CAREER_PERSON_ID,
        age: 20,
        contract: { yearsRemaining: 2, annualSalary: 1_000_000 },
        potentialOverall: 82,
        availability: { playerId: CAREER_PLAYER_ID, available: true },
        development: { bankedPoints: 0, plan: null },
      };
      const teams = leagueBase.teams.map((candidate, index) => {
        if (index !== teamIndex) return candidate;
        const roster = candidate.roster.filter(
          (state) =>
            scenario.placement === 'rostered' || state.player.playerId !== target.player.playerId,
        );
        return { ...candidate, roster: [...roster, controlledState] };
      });
      const freeAgents = scenario.placement === 'free-agent' ? [target] : [];
      const universe = hoopLegacyUniverseSchema.parse({
        ...base,
        career: draftedCareer(franchiseId),
        league: { version: 2, teams, freeAgents },
      });
      await repository.create(universe);
      const rating = 'threePoint' as const;
      const before = target.player.ratings[rating];
      const current = scenario.stale ? before + 1 : before;
      const cap = current + 4;
      const after = current + 2;
      const points = 2;
      const overallBefore = hoopLegacyOverallOf(target.player.ratings, target.player.positions);
      const overallAfter = hoopLegacyOverallOf(
        { ...target.player.ratings, [rating]: after },
        target.player.positions,
      );
      const offer = hoopLegacyDevelopmentOfferSchema.parse({
        offerId: idSchema.parse(`hl-development-${scenario.label}`),
        playerId: targetPlayerId,
        franchiseId,
        seasonKey: universe.seasonKey,
        fixtureId: fixture.fixtureId,
        scheduleOrder: fixture.scheduleOrder,
        gameNumber: 21,
        available: true,
        options: [{ rating, current, cap, headroom: cap - current, points }],
        createdAtIso: '2026-11-28T13:00:00.000Z',
      });
      const recap = hoopLegacyDevelopmentRecapSchema.parse({
        offerId: offer.offerId,
        playerId: offer.playerId,
        rating,
        before: current,
        after,
        cap,
        points,
        overallBefore,
        overallAfter,
        applied: true,
        reason: 'applied',
        scheduleOrder: fixture.scheduleOrder,
        committedAtIso: '2026-11-28T13:05:00.000Z',
      });
      const decision = hoopLegacyPregameDecisionSchema.parse({
        schemaVersion: 1,
        decisionId: idSchema.parse(`hl-decision-${scenario.label}`),
        kind: 'pregame-approach',
        phase: 'regular-season',
        universeId,
        seasonKey: universe.seasonKey,
        fixtureId: fixture.fixtureId,
        homeFranchiseId: fixture.homeFranchiseId,
        awayFranchiseId: fixture.awayFranchiseId,
        scheduleOrder: fixture.scheduleOrder,
        round: null,
        seriesSlot: null,
        gameOrdinal: null,
        franchiseId,
        opponentFranchiseId: fixture.awayFranchiseId,
        side: 'home',
        playerId: targetPlayerId,
        role: { assignment: 'rotation', minutesPerGame: 18 },
        options: ['scoring-load', 'creation-load', 'defensive-assignment'],
        createdAtIso: '2026-11-28T13:00:00.000Z',
      });
      const initialSeason = hoopLegacySeasonCheckpointSchema.parse({
        schemaVersion: 1,
        universeId,
        seasonKey: universe.seasonKey,
        stage: 'regular-season',
        pendingDecision: null,
        playoffGamesPlayed: 0,
        championFranchiseId: null,
        runnerUpFranchiseId: null,
        summaryId: null,
        completedAtIso: null,
        updatedAtIso: '2026-11-28T13:00:00.000Z',
      });
      const queued = await repository.commitSeasonBatch(
        hoopLegacySeasonBatchCommitInputSchema.parse({
          command: {
            universeId,
            expectedRevision: 0,
            expectedFixtureIndex: 0,
            commandId: idSchema.parse(`legacy-development-queue-${scenario.label}`),
            maxFixtures: 1,
            committedAtIso: '2026-11-28T13:00:00.000Z',
          },
          universe: { ...universe, revision: 1, nextFixtureIndex: 0 },
          checkpoint: {
            ...initialSeason,
            pendingDecision: decision,
            pendingDevelopment: offer,
          },
          facts: [],
        }),
      );
      expect(queued.status).toBe('committed');

      const facts = makeGameFacts(universe, 0);
      const nextPlayer = {
        ...target.player,
        ratings: { ...target.player.ratings, [rating]: after },
        overall: overallAfter,
      };
      const currentLeague = universe.league;
      if (currentLeague?.version !== 2) throw new Error('expected a canonical v2 league');
      const nextTeams = currentLeague.teams.map((candidate, index) =>
        scenario.placement === 'rostered' && index === teamIndex
          ? {
              ...candidate,
              roster: candidate.roster.map((state) =>
                state.player.playerId === targetPlayerId ? { ...state, player: nextPlayer } : state,
              ),
            }
          : candidate,
      );
      const nextFreeAgents =
        scenario.placement === 'free-agent'
          ? currentLeague.freeAgents.map((state) =>
              state.player.playerId === targetPlayerId ? { ...state, player: nextPlayer } : state,
            )
          : currentLeague.freeAgents;
      const choiceInput = hoopLegacyPregameChoiceCommitInputSchema.parse({
        command: {
          universeId,
          expectedRevision: 1,
          commandId: idSchema.parse(`legacy-development-choice-${scenario.label}`),
          decisionId: decision.decisionId,
          approach: 'scoring-load',
          development: { offerId: offer.offerId, rating },
          committedAtIso: '2026-11-28T13:05:00.000Z',
        },
        universe: {
          ...universe,
          revision: 2,
          nextFixtureIndex: 1,
          league: { ...currentLeague, teams: nextTeams, freeAgents: nextFreeAgents },
        },
        checkpoint: {
          ...initialSeason,
          pendingDecision: null,
          pendingDevelopment: null,
          lastDevelopment: recap,
          health: healthAfterFacts([facts]),
          updatedAtIso: '2026-11-28T13:05:00.000Z',
        },
        decision,
        facts,
        applied: {
          playerId: targetPlayerId,
          approach: 'scoring-load',
          applied: true,
          note: 'applied',
          requestedMinutes: 18,
          assignedOpponentPlayerId: null,
        },
        development: { offer, outcome: recap },
      });

      if (scenario.placement === 'rostered') {
        const choice = await repository.commitPregameChoice(choiceInput);
        expect(choice.status).toBe('committed');
        expect(choice.receipt.development).toEqual(recap);
        const saved = await repository.open(universeId);
        const savedLeague = saved?.league;
        if (savedLeague?.version !== 2) throw new Error('expected a saved v2 league');
        const savedTeam = savedLeague.teams[teamIndex];
        const savedTarget = savedTeam?.roster.find(
          (state) => state.player.playerId === targetPlayerId,
        );
        expect(savedTarget?.player.ratings[rating]).toBe(after);
        expect(savedTarget?.player.overall).toBe(overallAfter);
        expect(savedLeague.freeAgents).toEqual([]);
      } else {
        const error = await rejectionOf(repository.commitPregameChoice(choiceInput));
        expect(error).toMatchObject({
          name: 'SaveConflictError',
          message: 'Hoop Legacy development lost its controlled athlete',
        });
        const saved = await repository.open(universeId);
        expect(saved?.revision).toBe(1);
        if (scenario.placement === 'free-agent') {
          const savedLeague = saved?.league;
          if (savedLeague?.version !== 2) throw new Error('expected a saved v2 league');
          const savedFreeAgent = savedLeague.freeAgents.find(
            (state) => state.player.playerId === targetPlayerId,
          );
          expect(savedFreeAgent?.player.ratings[rating]).toBe(before);
        }
      }
    }
  } finally {
    db.close();
  }
});

test('stores compact season batch commands and rejects a reused command with altered facts', async () => {
  const { db, repository } = await openRepository('legacy-compact-season-command');
  try {
    const universe = makeUniverse('legacy-compact-season-command');
    await repository.create(universe);
    const initialSeason = hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'regular-season',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T13:00:00.000Z',
    });
    const firstFact = makeGameFacts(universe, 0);
    const secondFact = makeGameFacts(universe, 1);
    const facts = [firstFact, secondFact];
    const batchInput = hoopLegacySeasonBatchCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 0,
        expectedFixtureIndex: 0,
        commandId: 'legacy-compact-season-batch',
        maxFixtures: 2,
        committedAtIso: '2026-11-28T13:00:00.000Z',
      },
      universe: { ...universe, revision: 2, nextFixtureIndex: 2 },
      checkpoint: {
        ...initialSeason,
        health: healthAfterFacts(facts),
        updatedAtIso: '2026-11-28T13:00:00.000Z',
      },
      facts,
    });
    const committed = await repository.commitSeasonBatch(batchInput);
    expect(committed.status).toBe('committed');

    const stored = await db.hoopLegacyCommands.get(batchInput.command.commandId);
    if (stored === undefined) throw new Error('Missing stored season command');
    expect(stored).toMatchObject({
      kind: 'season-batch',
      input: batchInput.command,
    });
    expect(Object.hasOwn(stored, 'universe')).toBe(false);
    expect(Object.hasOwn(stored, 'facts')).toBe(false);
    const storedBytes = canonicalJson(stored).length;
    expect(storedBytes).toBeLessThan(canonicalJson(batchInput).length / 10);
    expect(storedBytes).toBeLessThan(2_048);

    const altered = hoopLegacySeasonBatchCommitInputSchema.parse({
      ...batchInput,
      facts: [
        {
          ...firstFact,
          teamStats: {
            ...firstFact.teamStats,
            home: { ...firstFact.teamStats.home, possessions: 101 },
          },
        },
        secondFact,
      ],
    });
    expect(await rejectionOf(repository.commitSeasonBatch(altered))).toMatchObject({
      name: 'SaveConflictError',
    });
    expect(await repository.getSeasonCommand(batchInput.command.commandId)).toMatchObject({
      kind: 'season-batch',
      command: batchInput.command,
    });
    expect(await db.hoopLegacyCommands.count()).toBe(1);

    await db.table('hoopLegacyCommands').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      commandId: batchInput.command.commandId,
      universeId: universe.universeId,
      kind: 'season-batch',
      input: batchInput,
      receipt: committed.receipt,
    });
    const legacyStored = await db.hoopLegacyCommands.get(batchInput.command.commandId);
    expect(await repository.commitSeasonBatch(batchInput)).toEqual({
      status: 'replayed',
      receipt: committed.receipt,
    });
    expect(await repository.getSeasonCommand(batchInput.command.commandId)).toMatchObject({
      kind: 'season-batch',
      command: batchInput.command,
    });
    expect(await db.hoopLegacyCommands.get(batchInput.command.commandId)).toEqual(legacyStored);
  } finally {
    db.close();
  }
});

function makePlayoffFacts(
  universe: HoopLegacyUniverse,
  plan: {
    readonly gameId: string;
    readonly round: number;
    readonly seriesSlot: number;
    readonly gameOrdinal: number;
    readonly homeTeamId: string;
    readonly awayTeamId: string;
  },
): HoopLegacyPlayoffGameFacts {
  const playersFor = (franchiseId: string, points: number, fgm: number) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing playoff franchise roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm,
      fga: fgm + 3,
      tpm: 1,
      tpa: 3,
      ftm: 1,
      fta: 1,
    }));
  };
  const emptyHealth = (franchiseId: string) => ({
    version: 'full-court-health-v1' as const,
    teamId: franchiseId,
    throughDay: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    players: {},
  });
  return hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
    gameId: plan.gameId,
    seasonKey: universe.seasonKey,
    round: plan.round,
    seriesSlot: plan.seriesSlot,
    gameOrdinal: plan.gameOrdinal,
    homeFranchiseId: plan.homeTeamId,
    awayFranchiseId: plan.awayTeamId,
    winnerFranchiseId: plan.homeTeamId,
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    dayOffset: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: emptyHealth(plan.homeTeamId),
      away: emptyHealth(plan.awayTeamId),
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: plan.homeTeamId,
        points: 100,
        possessions: 100,
        periods: [25, 25, 25, 25],
      },
      away: {
        franchiseId: plan.awayTeamId,
        points: 90,
        possessions: 99,
        periods: [20, 20, 25, 25],
      },
    },
    playerStats: {
      home: playersFor(plan.homeTeamId, 20, 9),
      away: playersFor(plan.awayTeamId, 18, 8),
    },
    approach: null,
  });
}

test('commits a playoff game and advances the postseason cursor', async () => {
  const { db, repository } = await openRepository('legacy-playoff-batch');
  try {
    const universe = makeUniverse('legacy-playoff-commit');
    await repository.create(universe);
    const regularFacts = universe.fixtures.map((_, index) => makeGameFacts(universe, index));
    const playoffSeason = hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'postseason',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T15:00:00.000Z',
    });
    await db.transaction(
      'rw',
      [db.hoopLegacyUniverses, db.hoopLegacyGameFacts, db.hoopLegacySeasons],
      async () => {
        await db.hoopLegacyGameFacts.bulkPut(
          regularFacts.map((facts) =>
            hoopLegacyGameFactRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId: universe.universeId,
              seasonKey: facts.seasonKey,
              fixtureId: facts.fixtureId,
              scheduleOrder: facts.scheduleOrder,
              facts,
            }),
          ),
        );
        await db.hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: universe.universeId,
            universe: {
              ...universe,
              revision: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
              nextFixtureIndex: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
            },
          }),
        );
        await db.hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: universe.universeId,
            checkpoint: playoffSeason,
          }),
        );
      },
    );
    const postseason = deriveHoopLegacyPostseason({
      field: universe.pinnedRoster.franchises.map((franchise) => ({
        teamId: franchise.franchiseId,
        displayName: franchise.displayName,
      })),
      regularSeasonGames: regularFacts,
      playoffGames: [],
      runSeed: universe.seed,
    });
    const plan = postseason.nextFixture;
    if (plan === null) throw new Error('Missing first playoff game');
    const facts = makePlayoffFacts(universe, plan);
    const nextUniverse = {
      ...universe,
      revision: HOOP_LEGACY_SEASON_FIXTURE_COUNT + 1,
      nextFixtureIndex: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    };
    const input = hoopLegacyPlayoffBatchCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
        expectedPlayoffGames: 0,
        commandId: 'legacy-playoff-commit-1',
        maxGames: 1,
        committedAtIso: '2026-11-28T15:05:00.000Z',
      },
      universe: nextUniverse,
      checkpoint: {
        ...playoffSeason,
        playoffGamesPlayed: 1,
        health: healthAfterFacts([facts]),
        updatedAtIso: '2026-11-28T15:05:00.000Z',
      },
      facts: [facts],
      summary: null,
    });
    const committed = await repository.commitPlayoffBatch(input);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      playoffGamesBefore: 0,
      playoffGamesAfter: 1,
      gameIds: [facts.gameId],
      stage: 'postseason',
    });
    expect(await repository.listPlayoffGames(universe.universeId)).toEqual([facts]);
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      playoffGamesPlayed: 1,
    });
    expect(await repository.commitPlayoffBatch(input)).toEqual({
      status: 'replayed',
      receipt: committed.receipt,
    });
    const playoffRow = await db.hoopLegacyCommands.get(
      commandIdSchema.parse('legacy-playoff-commit-1'),
    );
    expect(playoffRow).toMatchObject({ kind: 'playoff-batch', input: input.command });
    expect(Object.hasOwn(playoffRow ?? {}, 'universe')).toBe(false);
    const alteredPlayoff = hoopLegacyPlayoffBatchCommitInputSchema.parse({
      ...input,
      facts: [
        {
          ...facts,
          teamStats: {
            ...facts.teamStats,
            home: { ...facts.teamStats.home, possessions: 101 },
          },
        },
      ],
    });
    expect(await rejectionOf(repository.commitPlayoffBatch(alteredPlayoff))).toMatchObject({
      name: 'SaveConflictError',
    });
  } finally {
    db.close();
  }
});

const ZERO_TOTALS = {
  gamesPlayed: 0,
  gamesStarted: 0,
  seconds: 0,
  points: 0,
  rebounds: 0,
  offRebounds: 0,
  defRebounds: 0,
  assists: 0,
  steals: 0,
  blocks: 0,
  turnovers: 0,
  fouls: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  fta: 0,
} as const;

function canonicalLeagueOf(universe: HoopLegacyUniverse) {
  return {
    version: 2 as const,
    teams: universe.pinnedRoster.franchises.map((franchise) => ({
      franchiseId: franchise.franchiseId,
      roster: franchise.players.map((player) => ({
        player: {
          playerId: player.playerId,
          displayName: player.displayName,
          positions: player.positions.playable,
          heightInches: player.heightInches,
          weightLbs: player.weightLbs,
          ratings: player.ratings,
          tendencies: player.tendencies,
        },
        personId: idSchema.parse(`person-${player.playerId}`),
        age: player.age,
        contract: {
          yearsRemaining: player.contract.value?.yearsRemaining ?? 1,
          annualSalary: player.contract.value?.salaryByYear[0] ?? 1_000_000,
        },
        potentialOverall: null,
        availability: { playerId: player.playerId, available: true },
        development: { bankedPoints: 0, plan: null },
      })),
    })),
    freeAgents: [],
  };
}

function makeSummaryOf(universe: HoopLegacyUniverse, championIndex = 0) {
  const franchises = universe.pinnedRoster.franchises;
  const rows = franchises.map((franchise, index) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    conference: index < 15 ? ('west' as const) : ('east' as const),
    division: (['atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest'] as const)[
      index % 6
    ] as 'atlantic' | 'central' | 'southeast' | 'northwest' | 'pacific' | 'southwest',
    wins: 41,
    losses: 41,
    conferenceWins: 20,
    conferenceLosses: 20,
    pointsFor: 9000,
    pointsAgainst: 9000,
    pointDifferential: 0,
    seed: (index % 15) + 1,
    qualified: index % 15 < 8,
  }));
  const west = rows.slice(0, 15);
  const east = rows.slice(15);
  const champion = franchises[championIndex];
  const runnerUp = franchises[(championIndex + 15) % franchises.length];
  if (champion === undefined || runnerUp === undefined) throw new Error('missing summary teams');
  return hoopLegacySeasonSummarySchema.parse({
    schemaVersion: 1,
    summaryId: `summary-${universe.seasonKey}`,
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    completedAtIso: '2026-11-28T15:00:00.000Z',
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
    standings: {
      west,
      east,
      qualifiedTeamIds: [...west.slice(0, 8), ...east.slice(0, 8)].map((row) => row.teamId),
    },
    awards: {
      schemaVersion: 1,
      mvp: null,
      defensivePlayerOfTheYear: null,
      sixthManOfTheYear: null,
      scoringChampion: null,
      finalsMvp: null,
      allLeagueFirst: [],
      allLeagueSecond: [],
      leaders: {
        scoring: [],
        rebounding: [],
        assists: [],
        steals: [],
        blocks: [],
        threes: [],
      },
    },
    controlledPlayer: null,
    teamRecord: null,
  });
}

function makeOffseasonCommitForTest(
  universe: HoopLegacyUniverse,
  summary: ReturnType<typeof makeSummaryOf>,
) {
  const firstTeam = universe.pinnedRoster.franchises[0];
  const firstPlayer = firstTeam?.players[0];
  if (firstTeam === undefined || firstPlayer === undefined) throw new Error('missing roster');
  const edition = hoopLegacySeasonEditionSchema.parse({
    schemaVersion: 1,
    editionId: `edition-${universe.seasonKey}`,
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    seasonNumber: 1,
    nextSeasonKey: '2026-27',
    completedAtIso: '2026-11-28T15:00:00.000Z',
    summaryId: summary.summaryId,
    championFranchiseId: summary.championFranchiseId,
    runnerUpFranchiseId: summary.runnerUpFranchiseId,
    editions: [
      {
        seasonKey: universe.seasonKey,
        franchiseId: firstTeam.franchiseId,
        playerId: firstPlayer.playerId,
        personId: idSchema.parse(`person-${firstPlayer.playerId}`),
        age: firstPlayer.age,
        overall: 70,
        ratings: firstPlayer.ratings,
        regularSeason: ZERO_TOTALS,
      },
    ],
    moves: [],
    rookies: [],
    retirements: [],
    freeAgentIds: [],
  });
  const nextUniverse: HoopLegacyUniverse = hoopLegacyUniverseSchema.parse({
    ...universe,
    seasonKey: seasonKeySchema.parse('2026-27'),
    seasonNumber: 2,
    revision: universe.revision + 1,
    nextFixtureIndex: 0,
    league: canonicalLeagueOf(universe),
    fixtures: universe.fixtures.map((fixture) => ({
      ...fixture,
      fixtureId: idSchema.parse(`${fixture.fixtureId}-next`),
    })),
  });
  const checkpoint = hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId: universe.universeId,
    seasonKey: '2026-27',
    stage: 'regular-season',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: null,
    runnerUpFranchiseId: null,
    summaryId: null,
    completedAtIso: null,
    updatedAtIso: '2026-11-28T15:00:00.000Z',
  });
  const command = {
    schemaVersion: 1 as const,
    universeId: universe.universeId,
    expectedRevision: universe.revision,
    expectedSeasonKey: universe.seasonKey,
    commandId: 'legacy-offseason-commit-1',
    committedAtIso: '2026-11-28T15:00:00.000Z',
    career: null,
    trades: [],
    waivers: [],
  };
  return hoopLegacyOffseasonCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    checkpoint,
    edition,
  });
}

test('commits one offseason atomically and keeps earlier season facts readable', async () => {
  const { db, repository } = await openRepository('legacy-offseason-commit');
  try {
    const created = makeUniverse('legacy-offseason-commit');
    const universe = {
      ...created,
      revision: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
      nextFixtureIndex: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    };
    await repository.create(created);
    const summary = makeSummaryOf(universe);
    const seasonCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'complete',
      pendingDecision: null,
      playoffGamesPlayed: 1,
      championFranchiseId: summary.championFranchiseId,
      runnerUpFranchiseId: summary.runnerUpFranchiseId,
      summaryId: summary.summaryId,
      completedAtIso: '2026-11-28T15:00:00.000Z',
      updatedAtIso: '2026-11-28T15:00:00.000Z',
    });
    const firstFacts = makeGameFacts(universe, 0);
    await db.transaction(
      'rw',
      [
        db.hoopLegacyUniverses,
        db.hoopLegacyGameFacts,
        db.hoopLegacySeasons,
        db.hoopLegacySeasonSummaries,
      ],
      async () => {
        await db.hoopLegacyGameFacts.put(
          hoopLegacyGameFactRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: universe.universeId,
            seasonKey: firstFacts.seasonKey,
            fixtureId: firstFacts.fixtureId,
            scheduleOrder: firstFacts.scheduleOrder,
            facts: firstFacts,
          }),
        );
        await db.hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: universe.universeId,
            universe,
          }),
        );
        await db.hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: universe.universeId,
            checkpoint: seasonCheckpoint,
          }),
        );
        await db.hoopLegacySeasonSummaries.put({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: universe.universeId,
          seasonKey: summary.seasonKey,
          summaryId: summary.summaryId,
          summary,
        });
      },
    );
    const input = makeOffseasonCommitForTest(universe, summary);
    const failedSeasonWrite = vi
      .spyOn(db.hoopLegacySeasons, 'put')
      .mockRejectedValueOnce(new Error('injected-offseason-season-failure'));
    await expect(repository.commitOffseason(input)).rejects.toThrow(
      'injected-offseason-season-failure',
    );
    failedSeasonWrite.mockRestore();
    expect(await repository.open(universe.universeId)).toEqual(universe);
    expect(await repository.openSeason(universe.universeId)).toEqual(seasonCheckpoint);
    expect(await repository.getSeasonEdition(universe.universeId, universe.seasonKey)).toBeNull();
    expect(await db.hoopLegacySeasonEditions.count()).toBe(0);
    expect(await db.hoopLegacyCommands.count()).toBe(0);

    const writes: string[] = [];
    const editionPut = db.hoopLegacySeasonEditions.put.bind(db.hoopLegacySeasonEditions);
    const universePut = db.hoopLegacyUniverses.put.bind(db.hoopLegacyUniverses);
    const seasonPut = db.hoopLegacySeasons.put.bind(db.hoopLegacySeasons);
    const commandPut = db.hoopLegacyCommands.put.bind(db.hoopLegacyCommands);
    const writeSpies = [
      vi.spyOn(db.hoopLegacySeasonEditions, 'put').mockImplementation((row, key) => {
        writes.push('edition');
        return key === undefined ? editionPut(row) : editionPut(row, key);
      }),
      vi.spyOn(db.hoopLegacyUniverses, 'put').mockImplementation((row, key) => {
        writes.push('universe');
        return key === undefined ? universePut(row) : universePut(row, key);
      }),
      vi.spyOn(db.hoopLegacySeasons, 'put').mockImplementation((row, key) => {
        writes.push('season');
        return key === undefined ? seasonPut(row) : seasonPut(row, key);
      }),
      vi.spyOn(db.hoopLegacyCommands, 'put').mockImplementation((row, key) => {
        writes.push('command');
        return key === undefined ? commandPut(row) : commandPut(row, key);
      }),
    ];
    try {
      const committed = await repository.commitOffseason(input);
      expect(writes).toEqual(['edition', 'universe', 'season', 'command']);
      expect(committed.status).toBe('committed');
      expect(committed.receipt).toMatchObject({
        completedSeasonKey: universe.seasonKey,
        nextSeasonKey: '2026-27',
        revisionBefore: universe.revision,
        revisionAfter: universe.revision + 1,
      });
      expect(await repository.commitOffseason(input)).toEqual({
        status: 'replayed',
        receipt: committed.receipt,
      });
    } finally {
      for (const spy of writeSpies) spy.mockRestore();
    }
    expect(await repository.getSeasonEdition(universe.universeId, universe.seasonKey)).toEqual(
      input.edition,
    );
    expect(await repository.listSeasonEditions(universe.universeId)).toHaveLength(1);
    expect(String((await repository.open(universe.universeId))?.seasonKey)).toBe('2026-27');
    expect((await repository.open(universe.universeId))?.nextFixtureIndex).toBe(0);
    expect(await repository.listGameFacts(universe.universeId, 0, 10, universe.seasonKey)).toEqual([
      firstFacts,
    ]);
    expect(await repository.getGameFacts(universe.universeId, firstFacts.fixtureId)).toEqual(
      firstFacts,
    );
    expect(String((await repository.openSeason(universe.universeId))?.seasonKey)).toBe('2026-27');
  } finally {
    db.close();
  }
});

test('stores a rotation audition command and reopens it after a fresh repository instance', async () => {
  const { db, repository } = await openRepository('legacy-career-audition');
  try {
    const universe = makeUniverse('legacy-career-audition');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: true, franchiseId });
    const start = makeStartCareerCommitInput({
      universe,
      draft,
      career: draftedCareer(franchiseId),
      additions: [makeCareerAddition(franchiseId, 'draft', 1)],
      commandId: 'legacy-career-audition-start',
    });
    await repository.commitStartCareer(start);
    const baselineRole = { assignment: 'bench' as const, minutesPerGame: 10 };
    const trialRole = { assignment: 'rotation' as const, minutesPerGame: 14 };
    const investment = {
      tier: 'first-round' as const,
      contractSecurity: 'partial' as const,
      evaluationRunwayGames: 16,
      developmentPriority: 72,
    };
    const audition = {
      auditionId: 'hl-audition-persistence',
      seasonKey: start.universe.seasonKey,
      status: 'active' as const,
      opening: 'thin-depth' as const,
      openingReason: 'No healthy guard is ahead of you.',
      evaluation: ['ball-security', 'shot-creation'] as const,
      competitorPlayerIds: [playerIdSchema.parse('p-2')],
      baselineRole,
      trialRole,
      startedAtFixtureIndex: 0,
      startedAtIso: '2026-11-28T14:00:00.000Z',
      reviewAfterGames: 3,
      extensionsUsed: 0,
      maxExtensions: 1,
      evaluationRunwayGames: investment.evaluationRunwayGames,
      reviewedThroughFixtureIndex: null,
      history: [
        {
          action: 'start' as const,
          atFixtureIndex: 0,
          atIso: '2026-11-28T14:00:00.000Z',
          gamesObserved: 0,
          roleAfter: trialRole,
          reason: 'No healthy guard is ahead of you.',
        },
      ],
      outcome: null,
    };
    const career = hoopLegacyCareerSchema.parse({
      ...draftedCareer(franchiseId),
      role: trialRole,
      investment,
      rotationAudition: audition,
    });
    const nextUniverse = hoopLegacyUniverseSchema.parse({
      ...start.universe,
      revision: start.universe.revision + 1,
      career,
    });
    const receipt = hoopLegacyRotationAuditionReceiptSchema.parse({
      commandId: 'legacy-career-audition-command',
      universeId: universe.universeId,
      revisionBefore: start.universe.revision,
      revisionAfter: nextUniverse.revision,
      draftId: career.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      seasonKey: start.universe.seasonKey,
      action: 'start',
      auditionId: audition.auditionId,
      decision: null,
      roleBefore: baselineRole,
      roleAfter: trialRole,
      gamesObserved: 0,
      reason: audition.openingReason,
    });
    const input = hoopLegacyRotationAuditionCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: start.universe.revision,
        commandId: 'legacy-career-audition-command',
        seasonKey: start.universe.seasonKey,
        action: 'start',
        decision: null,
        committedAtIso: '2026-11-28T14:00:00.000Z',
      },
      universe: nextUniverse,
      receipt,
    });

    const committed = await repository.commitRotationAudition(input);
    expect(committed).toEqual({ status: 'committed', receipt });
    expect(await repository.commitRotationAudition(input)).toEqual({
      status: 'replayed',
      receipt,
    });
    const reopenedRepository = createHoopLegacyUniverseRepository(db);
    const reopened = await reopenedRepository.open(universe.universeId);
    expect(reopened?.career?.rotationAudition).toMatchObject({
      auditionId: audition.auditionId,
      status: 'active',
    });
    expect(reopened?.career?.role).toEqual(trialRole);
    expect(await reopenedRepository.getCareerCommand(input.command.commandId)).toMatchObject({
      kind: 'rotation-audition',
      command: input.command,
      receipt,
    });
    await expect(
      repository.commitRotationAudition({
        ...input,
        command: { ...input.command, commandId: commandIdSchema.parse('legacy-audition-stale') },
        receipt: { ...input.receipt, commandId: commandIdSchema.parse('legacy-audition-stale') },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
    expect(await db.hoopLegacyCommands.count()).toBe(2);
  } finally {
    db.close();
  }
});

test('stores a position assignment response and reopens it after a fresh repository instance', async () => {
  const { db, repository } = await openRepository('legacy-career-position');
  try {
    const universe = makeUniverse('legacy-career-position');
    await repository.create(universe);
    const franchiseId = FRANCHISE_IDS[0];
    if (franchiseId === undefined) throw new Error('Missing franchise');
    const draft = makeCareerDraft({ drafted: true, franchiseId });
    const start = makeStartCareerCommitInput({
      universe,
      draft,
      career: draftedCareer(franchiseId),
      additions: [makeCareerAddition(franchiseId, 'draft', 1)],
      commandId: 'legacy-career-position-start',
    });
    await repository.commitStartCareer(start);
    const fixture = start.universe.fixtures[0];
    if (fixture === undefined) throw new Error('Missing fixture');
    const roleBefore = { assignment: 'bench' as const, minutesPerGame: 10 };
    const roleAfter = { assignment: 'rotation' as const, minutesPerGame: 14 };
    const offerId = idSchema.parse('hl-position-persistence');
    const offer = {
      offerId,
      universeId: universe.universeId,
      seasonKey: start.universe.seasonKey,
      fixtureId: fixture.fixtureId,
      scheduleOrder: fixture.scheduleOrder,
      playerId: playerIdSchema.parse(CAREER_PLAYER_ID),
      franchiseId,
      opponentFranchiseId: fixture.awayFranchiseId,
      preferredPosition: 'PG' as const,
      assignedPosition: 'SG' as const,
      need: 'thin-rotation' as const,
      reason: 'Only one healthy guard is behind the rotation.',
      tradeOff: 'Covering SG leaves the preferred PG role.',
      roleBefore,
      ahead: [],
      options: [
        {
          response: 'accept-minutes' as const,
          label: 'Accept the minutes',
          summary: 'Cover SG and take the minutes.',
          tradeOff: 'You leave the preferred PG role.',
          role: roleAfter,
          assignedPosition: 'SG' as const,
        },
        {
          response: 'request-other-role' as const,
          label: 'Ask for a different role',
          summary: 'Ask to stay at PG.',
          tradeOff: 'The SG minutes go elsewhere.',
          role: roleBefore,
          assignedPosition: null,
        },
        {
          response: 'prefer-position' as const,
          label: 'Stay at PG',
          summary: 'Stay at the preferred spot.',
          tradeOff: 'Your role may shrink.',
          role: { assignment: 'bench' as const, minutesPerGame: 8 },
          assignedPosition: null,
        },
      ],
      createdAtIso: '2026-11-28T14:00:00.000Z',
    };
    const assignment = {
      assignmentId: offerId,
      offer,
      response: 'accept-minutes' as const,
      coachResponse: 'You start at SG next game.',
      assignedPosition: 'SG' as const,
      roleBefore,
      roleAfter,
      startedAtScheduleOrder: fixture.scheduleOrder,
      throughScheduleOrder: fixture.scheduleOrder + 2,
      committedAtIso: '2026-11-28T14:00:00.000Z',
    };
    const career = hoopLegacyCareerSchema.parse({
      ...draftedCareer(franchiseId),
      role: roleAfter,
      positionAssignment: assignment,
    });
    const nextUniverse = hoopLegacyUniverseSchema.parse({
      ...start.universe,
      revision: start.universe.revision + 1,
      career,
    });
    const receipt = hoopLegacyPositionAssignmentReceiptSchema.parse({
      commandId: 'legacy-career-position-command',
      universeId: universe.universeId,
      revisionBefore: start.universe.revision,
      revisionAfter: nextUniverse.revision,
      draftId: career.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      seasonKey: start.universe.seasonKey,
      offerId,
      response: 'accept-minutes',
      positionBefore: 'PG',
      positionAfter: 'SG',
      roleBefore,
      roleAfter,
      throughScheduleOrder: fixture.scheduleOrder + 2,
      coachResponse: assignment.coachResponse,
    });
    const input = hoopLegacyPositionAssignmentCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: start.universe.revision,
        commandId: 'legacy-career-position-command',
        seasonKey: start.universe.seasonKey,
        offerId,
        response: 'accept-minutes',
        committedAtIso: '2026-11-28T14:00:00.000Z',
      },
      universe: nextUniverse,
      receipt,
    });

    const committed = await repository.commitPositionAssignment(input);
    expect(committed).toEqual({ status: 'committed', receipt });
    expect(await repository.commitPositionAssignment(input)).toEqual({
      status: 'replayed',
      receipt,
    });
    const reopenedRepository = createHoopLegacyUniverseRepository(db);
    const reopened = await reopenedRepository.open(universe.universeId);
    expect(reopened?.career?.positionAssignment).toMatchObject({
      assignmentId: offerId,
      response: 'accept-minutes',
      assignedPosition: 'SG',
    });
    expect(reopened?.career?.role).toEqual(roleAfter);
    expect(await reopenedRepository.getCareerCommand(input.command.commandId)).toMatchObject({
      kind: 'position-assignment',
      command: input.command,
      receipt,
    });
    await expect(
      repository.commitPositionAssignment({
        ...input,
        command: {
          ...input.command,
          commandId: commandIdSchema.parse('legacy-position-stale'),
        },
        receipt: { ...input.receipt, commandId: commandIdSchema.parse('legacy-position-stale') },
      }),
    ).rejects.toMatchObject({ name: 'SaveStaleError' });
    expect(await db.hoopLegacyCommands.count()).toBe(2);
  } finally {
    db.close();
  }
});
