import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAP_BREAKER_RULES_VERSION,
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  canonicalJson,
  commandIdSchema,
  hoopLegacyBundleCommandSchema,
  hoopLegacyCapBreakerSpendCommitInputSchema,
  hoopLegacyCapBreakerSpendReceiptSchema,
  hoopLegacyCareerSchema,
  hoopLegacyEarnedCapBreakerCommitInputSchema,
  hoopLegacyEarnedCapBreakerReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  simulationPlayerSchema,
  type HoopLegacyCapBreakerGrant,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyEarnedCapBreakerGrant,
  hoopLegacyPlayerOverall,
  spendHoopLegacyCapBreaker,
} from '@hoop-rush/engine';
import { makeLibraryUniverse } from '../testing/hoop-legacy-library-fixtures.ts';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import { HoopRushDatabase } from './dexie.ts';
import { createHoopLegacyUniverseRepository } from './hoop-legacy-universe.ts';

afterEach(restoreIndexedDb);

const CREATED_AT = '2026-11-28T12:00:00.000Z';

function capsAt(base: number, threePoint: number): HoopLegacyDevelopmentCaps {
  return Object.fromEntries(
    Object.keys(SIMULATION_RATINGS).map((key) => [key, key === 'threePoint' ? threePoint : base]),
  ) as HoopLegacyDevelopmentCaps;
}

function cappedUniverse(input: {
  readonly universeId: string;
  readonly grant?: HoopLegacyCapBreakerGrant;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
}): HoopLegacyUniverse {
  const base = makeLibraryUniverse({ universeId: input.universeId });
  const franchiseId = base.pinnedRoster.franchises[0]?.franchiseId;
  if (franchiseId === undefined) throw new Error('missing franchise');
  const playerId = playerIdSchema.parse('p-cap-breaker-persisted');
  const playerVersionId = playerVersionIdSchema.parse(`pv-${'c'.repeat(32)}`);
  const personId = idSchema.parse(`person-${'d'.repeat(32)}`);
  const player = simulationPlayerSchema.parse({
    playerId,
    playerVersionId,
    displayName: 'Cap Breaker',
    positions: ['SG'],
    heightInches: 76,
    weightLbs: 195,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    overall: 70,
  });
  const career = hoopLegacyCareerSchema.parse({
    careerId: idSchema.parse('hl-career-cap-breaker'),
    controlledPlayerId: playerId,
    controlledPersonId: personId,
    controlledPlayerVersionId: playerVersionId,
    draftId: idSchema.parse('hl-draft-cap-breaker'),
    status: 'active',
    placement: { kind: 'drafted', pick: 1, round: 1, franchiseId },
    role: { assignment: 'rotation', minutesPerGame: 24 },
    pendingOffers: [],
    ...(input.grant === undefined ? {} : { capBreakerGrants: [input.grant] }),
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: CREATED_AT,
  });
  return hoopLegacyUniverseSchema.parse({
    ...base,
    league: {
      version: 1,
      additions: [
        {
          franchiseId,
          personId,
          player,
          source: 'draft',
          draftPick: 1,
          developmentCaps: input.developmentCaps ?? capsAt(90, 92),
        },
      ],
    },
    career,
  });
}

async function openRepository(name: string) {
  const db = new HoopRushDatabase(name);
  await db.open();
  return { db, repository: createHoopLegacyUniverseRepository(db) };
}

test('persists an earned grant, then one spend across a close and reopen', async () => {
  const label = 'legacy-cap-breaker-persisted';
  const dbName = testDatabaseName(label);
  const universe = cappedUniverse({ universeId: label, developmentCaps: capsAt(90, 92) });
  let { db, repository } = await openRepository(dbName);
  try {
    await repository.create(universe);
    const career = universe.career;
    if (career === null || career === undefined) throw new Error('missing career');
    const grant = createHoopLegacyEarnedCapBreakerGrant({
      universeId: universe.universeId,
      careerId: career.careerId,
      seasonKey: universe.seasonKey,
      activity: 'perimeter-defense',
      label: 'Perimeter defense: 1.5 steals per game.',
      grantedAtIso: CREATED_AT,
    });
    const earnedReceipt = hoopLegacyEarnedCapBreakerReceiptSchema.parse({
      commandId: commandIdSchema.parse('earned-cap-breaker-persisted'),
      universeId: universe.universeId,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      draftId: career.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      seasonKey: universe.seasonKey,
      grantId: grant.grantId,
      activity: grant.source.kind === 'earned' ? grant.source.activity : 'perimeter-defense',
      label: grant.label,
    });
    const earnedUniverse: HoopLegacyUniverse = {
      ...universe,
      revision: universe.revision + 1,
      career: {
        ...career,
        capBreakerGrants: [grant],
      },
    };
    const earnedInput = hoopLegacyEarnedCapBreakerCommitInputSchema.parse({
      command: {
        universeId: universe.universeId,
        expectedRevision: universe.revision,
        commandId: earnedReceipt.commandId,
        seasonKey: universe.seasonKey,
        committedAtIso: CREATED_AT,
      },
      universe: earnedUniverse,
      receipt: earnedReceipt,
    });
    expect(await repository.commitEarnedCapBreaker(earnedInput)).toEqual({
      status: 'committed',
      receipt: earnedReceipt,
    });
    expect(
      hoopLegacyBundleCommandSchema.parse({
        commandId: earnedReceipt.commandId,
        universeId: universe.universeId,
        kind: 'earned-cap-breaker',
        input: earnedInput.command,
        receipt: earnedReceipt,
      }).kind,
    ).toBe('earned-cap-breaker');
    db.close();

    ({ db, repository } = await openRepository(dbName));
    const reopened = await repository.open(universe.universeId);
    expect(reopened?.career?.capBreakerGrants).toHaveLength(1);
    expect(reopened?.career?.capBreakerGrants?.[0]?.spent).toBeNull();

    const currentCareer = reopened?.career;
    if (reopened === null || currentCareer === null || currentCareer === undefined) {
      throw new Error('missing reopened career');
    }
    const addition =
      reopened.league?.version === 1
        ? reopened.league.additions.find(
            (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
          )
        : undefined;
    if (addition === undefined || addition.developmentCaps === undefined) {
      throw new Error('missing capped addition');
    }
    const beforeOverall = hoopLegacyPlayerOverall(addition.player);
    const beforeRating = addition.player.ratings.threePoint;
    const spend = spendHoopLegacyCapBreaker({
      player: { player: addition.player, developmentCaps: addition.developmentCaps },
      grants: currentCareer.capBreakerGrants ?? [],
      grantId: grant.grantId,
      rating: 'threePoint',
      atIso: CREATED_AT,
      commandId: commandIdSchema.parse('cap-breaker-spend-persisted'),
      revisionAfter: reopened.revision + 1,
    });
    if (!spend.ok) throw new Error('expected a spendable grant');
    const spendReceipt = hoopLegacyCapBreakerSpendReceiptSchema.parse({
      commandId: commandIdSchema.parse('cap-breaker-spend-persisted'),
      universeId: reopened.universeId,
      revisionBefore: reopened.revision,
      revisionAfter: reopened.revision + 1,
      draftId: currentCareer.draftId,
      careerId: currentCareer.careerId,
      controlledPlayerId: currentCareer.controlledPlayerId,
      seasonKey: reopened.seasonKey,
      grantId: grant.grantId,
      rating: 'threePoint',
      capBefore: spend.capBefore,
      capAfter: spend.capAfter,
      current: spend.current,
      overall: spend.overall,
    });
    const currentLeague = reopened.league;
    if (currentLeague === undefined || currentLeague.version !== 1) {
      throw new Error('expected the first-season overlay');
    }
    const nextUniverse: HoopLegacyUniverse = {
      ...reopened,
      revision: reopened.revision + 1,
      career: {
        ...currentCareer,
        capBreakerGrants: (currentCareer.capBreakerGrants ?? []).map((candidate) =>
          candidate.grantId === grant.grantId ? spend.grant : candidate,
        ),
      },
      league: {
        ...currentLeague,
        additions: currentLeague.additions.map((candidate) =>
          candidate.player.playerId === currentCareer.controlledPlayerId
            ? { ...candidate, developmentCaps: spend.developmentCaps }
            : candidate,
        ),
      },
    };
    const spendInput = hoopLegacyCapBreakerSpendCommitInputSchema.parse({
      command: {
        universeId: reopened.universeId,
        expectedRevision: reopened.revision,
        commandId: spendReceipt.commandId,
        grantId: grant.grantId,
        rating: 'threePoint',
        committedAtIso: CREATED_AT,
      },
      universe: nextUniverse,
      receipt: spendReceipt,
    });
    expect(await repository.commitCapBreakerSpend(spendInput)).toEqual({
      status: 'committed',
      receipt: spendReceipt,
    });
    expect(
      hoopLegacyBundleCommandSchema.parse({
        commandId: spendReceipt.commandId,
        universeId: reopened.universeId,
        kind: 'cap-breaker-spend',
        input: spendInput.command,
        receipt: spendReceipt,
      }).kind,
    ).toBe('cap-breaker-spend');
    expect(await repository.commitCapBreakerSpend(spendInput)).toEqual({
      status: 'replayed',
      receipt: spendReceipt,
    });
    db.close();

    ({ db, repository } = await openRepository(dbName));
    const after = await repository.open(universe.universeId);
    expect(after?.revision).toBe(nextUniverse.revision);
    const afterCareer = after?.career;
    const afterAddition =
      after?.league?.version === 1
        ? after.league.additions.find(
            (candidate) => candidate.player.playerId === afterCareer?.controlledPlayerId,
          )
        : undefined;
    expect(afterAddition?.developmentCaps?.threePoint).toBe(93);
    expect(afterAddition?.player.ratings.threePoint).toBe(beforeRating);
    expect(afterAddition === undefined ? null : hoopLegacyPlayerOverall(afterAddition.player)).toBe(
      beforeOverall,
    );
    expect(afterCareer?.capBreakerGrants?.[0]?.spent).toEqual({
      rating: 'threePoint',
      atIso: CREATED_AT,
      commandId: spendReceipt.commandId,
      revisionAfter: nextUniverse.revision,
      capBefore: 92,
      capAfter: 93,
    });

    const duplicate = await (async () => {
      try {
        return await repository.commitCapBreakerSpend(
          hoopLegacyCapBreakerSpendCommitInputSchema.parse({
            ...spendInput,
            command: {
              ...spendInput.command,
              commandId: 'cap-breaker-spend-duplicate',
              expectedRevision: nextUniverse.revision,
            },
            universe: { ...nextUniverse, revision: nextUniverse.revision + 1 },
          }),
        );
      } catch (error) {
        return error;
      }
    })();
    expect(duplicate).toBeInstanceOf(Error);
    expect((await repository.open(universe.universeId))?.revision).toBe(nextUniverse.revision);
  } finally {
    db.close();
  }
});

test('refuses to spend at the 99 ceiling without writing or consuming the grant', async () => {
  const label = 'legacy-cap-breaker-ceiling';
  const dbName = testDatabaseName(label);
  const grant: HoopLegacyCapBreakerGrant = {
    grantId: idSchema.parse('hl-cap-breaker-ceiling-grant'),
    source: {
      kind: 'earned',
      seasonKey: makeLibraryUniverse({ universeId: label }).seasonKey,
      activity: 'perimeter-defense',
    },
    label: 'Ceiling test',
    grantedAtIso: CREATED_AT,
    spent: null,
  };
  const universe = cappedUniverse({
    universeId: label,
    grant,
    developmentCaps: capsAt(90, 99),
  });
  const { db, repository } = await openRepository(dbName);
  try {
    await repository.create(universe);
    const career = universe.career;
    if (career === null || career === undefined) throw new Error('missing career');
    const addition =
      universe.league?.version === 1
        ? universe.league.additions.find(
            (candidate) => candidate.player.playerId === career.controlledPlayerId,
          )
        : undefined;
    if (addition === undefined || addition.developmentCaps === undefined) {
      throw new Error('missing capped addition');
    }
    const spend = spendHoopLegacyCapBreaker({
      player: { player: addition.player, developmentCaps: addition.developmentCaps },
      grants: [grant],
      grantId: grant.grantId,
      rating: 'threePoint',
      atIso: CREATED_AT,
      commandId: commandIdSchema.parse('cap-breaker-ceiling-spend'),
      revisionAfter: universe.revision + 1,
    });
    expect(spend).toEqual({ ok: false, reason: 'at-ceiling' });
    const attempted = await (async () => {
      try {
        return await repository.commitCapBreakerSpend(
          hoopLegacyCapBreakerSpendCommitInputSchema.parse({
            command: {
              universeId: universe.universeId,
              expectedRevision: universe.revision,
              commandId: 'cap-breaker-ceiling-spend',
              grantId: grant.grantId,
              rating: 'threePoint',
              committedAtIso: CREATED_AT,
            },
            universe,
            receipt: {
              commandId: 'cap-breaker-ceiling-spend',
              universeId: universe.universeId,
              revisionBefore: universe.revision,
              revisionAfter: universe.revision + 1,
              draftId: career.draftId,
              careerId: career.careerId,
              controlledPlayerId: career.controlledPlayerId,
              seasonKey: universe.seasonKey,
              grantId: grant.grantId,
              rating: 'threePoint',
              capBefore: 98,
              capAfter: 99,
              current: addition.player.ratings.threePoint,
              overall: hoopLegacyPlayerOverall(addition.player),
            },
          }),
        );
      } catch (error) {
        return error;
      }
    })();
    expect(attempted).toBeInstanceOf(Error);
    expect(canonicalJson((await repository.open(universe.universeId))?.career)).toBe(
      canonicalJson(universe.career),
    );
    expect((await repository.open(universe.universeId))?.revision).toBe(universe.revision);
  } finally {
    db.close();
  }
});

test('the cap-breaker rules version is stable for save compatibility', () => {
  expect(HOOP_LEGACY_CAP_BREAKER_RULES_VERSION).toBe('hoop-legacy-cap-breakers-v1');
  expect(HOOP_LEGACY_SAVE_SCHEMA_VERSION).toBeGreaterThan(0);
});
