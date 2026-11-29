import { afterEach, expect, test, vi } from 'bun:test';
import {
  CAP_RUSH_DIVISION_TEAMS,
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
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
  commandIdSchema,
  hoopLegacyCareerSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameDecisionSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  modernRosterSchema,
  simulationPlayerSchema,
  hoopLegacyUniverseSchema,
  type HoopLegacyCareer,
  type HoopLegacyDraftFacts,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { buildEraSimulationProfile } from '@hoop-rush/test-fixtures';
import { deriveHoopLegacyPostseason } from '@hoop-rush/engine';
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
        periods: [22, 23, 22, 23],
      },
    },
    playerStats: {
      home: playersFor(fixture.homeFranchiseId, 20, 9),
      away: playersFor(fixture.awayFranchiseId, 18, 8),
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
    expect((await repository.open(universe.universeId))?.league?.additions).toHaveLength(1);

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

test('commits a season batch and its pending pregame choice atomically', async () => {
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
    const fixture = universe.fixtures[2];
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
    const facts = [makeGameFacts(universe, 0), makeGameFacts(universe, 1)];
    const batchInput = hoopLegacySeasonBatchCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 0,
        expectedFixtureIndex: 0,
        commandId: 'legacy-season-batch',
        maxFixtures: 2,
        committedAtIso: '2026-11-28T13:00:00.000Z',
      },
      universe: { ...universe, revision: 2, nextFixtureIndex: 2 },
      checkpoint: {
        ...initialSeason,
        pendingDecision: decision,
        updatedAtIso: '2026-11-28T13:00:00.000Z',
      },
      facts,
    });
    const committed = await repository.commitSeasonBatch(batchInput);
    expect(committed.status).toBe('committed');
    expect(committed.receipt).toMatchObject({
      revisionBefore: 0,
      revisionAfter: 2,
      fixtureIndexBefore: 0,
      fixtureIndexAfter: 2,
      pendingDecisionId: decision.decisionId,
    });
    expect(await repository.openSeason(universe.universeId)).toMatchObject({
      pendingDecision: { decisionId: decision.decisionId },
    });
    const firstFact = facts[0];
    if (firstFact === undefined) throw new Error('Missing first batch fact');
    expect(await repository.getGameFacts(universe.universeId, firstFact.fixtureId)).toEqual(
      firstFact,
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

    const choiceFacts = makeGameFacts(universe, 2);
    const choiceInput = hoopLegacyPregameChoiceCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: 2,
        commandId: 'legacy-season-choice',
        decisionId: decision.decisionId,
        approach: 'scoring-load',
        committedAtIso: '2026-11-28T13:05:00.000Z',
      },
      universe: { ...universe, revision: 3, nextFixtureIndex: 3 },
      checkpoint: {
        ...initialSeason,
        pendingDecision: null,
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
  const playersFor = (franchiseId: string, points: number) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing playoff franchise roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points: index === 0 ? points - 40 : 10,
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
  return hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: 1,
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
      home: playersFor(plan.homeTeamId, 100),
      away: playersFor(plan.awayTeamId, 90),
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
  } finally {
    db.close();
  }
});
