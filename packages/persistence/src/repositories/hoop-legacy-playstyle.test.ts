import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  hoopLegacyBundleCommandSchema,
  hoopLegacyCareerSchema,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPlaystyleReceiptSchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  simulationPlayerSchema,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import { hoopLegacyPlayerOverall } from '@hoop-rush/engine';
import { makeLibraryUniverse } from '../testing/hoop-legacy-library-fixtures.ts';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import { HoopRushDatabase } from './dexie.ts';
import { createHoopLegacyUniverseRepository } from './hoop-legacy-universe.ts';

afterEach(restoreIndexedDb);

const CREATED_AT = '2026-11-28T12:00:00.000Z';

function playstyleUniverse(label: string): HoopLegacyUniverse {
  const base = makeLibraryUniverse({ universeId: label });
  const franchiseId = base.pinnedRoster.franchises[0]?.franchiseId;
  if (franchiseId === undefined) throw new Error('missing franchise');
  const playerId = playerIdSchema.parse('p-playstyle-persisted');
  const playerVersionId = playerVersionIdSchema.parse(`pv-${'e'.repeat(32)}`);
  const personId = idSchema.parse(`person-${'f'.repeat(32)}`);
  const player = simulationPlayerSchema.parse({
    playerId,
    playerVersionId,
    displayName: 'Playstyle',
    positions: ['SG'],
    heightInches: 76,
    weightLbs: 195,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    overall: 70,
  });
  const career = hoopLegacyCareerSchema.parse({
    careerId: idSchema.parse('hl-career-playstyle'),
    controlledPlayerId: playerId,
    controlledPersonId: personId,
    controlledPlayerVersionId: playerVersionId,
    draftId: idSchema.parse('hl-draft-playstyle'),
    status: 'active',
    placement: { kind: 'drafted', pick: 1, round: 1, franchiseId },
    role: { assignment: 'rotation', minutesPerGame: 24 },
    pendingOffers: [],
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: CREATED_AT,
  });
  return {
    ...base,
    league: {
      version: 1,
      additions: [
        { franchiseId, personId, player, source: 'draft', draftPick: 1 },
        {
          franchiseId,
          personId: idSchema.parse(`person-${'a'.repeat(32)}`),
          player: simulationPlayerSchema.parse({
            ...player,
            playerId: playerIdSchema.parse('p-playstyle-teammate'),
            displayName: 'Teammate',
          }),
          source: 'draft',
          draftPick: 2,
        },
      ],
    },
    career,
  };
}

function controlledOf(universe: HoopLegacyUniverse) {
  const league = universe.league;
  if (league?.version !== 1) throw new Error('expected the first-season overlay');
  return league.additions.find(
    (addition) => addition.player.playerId === universe.career?.controlledPlayerId,
  );
}

async function openRepository(name: string) {
  const db = new HoopRushDatabase(name);
  await db.open();
  return { db, repository: createHoopLegacyUniverseRepository(db) };
}

test('persists one playstyle update across a close and reopen, replaying the same command', async () => {
  const label = 'legacy-playstyle-persisted';
  const dbName = testDatabaseName(label);
  const universe = playstyleUniverse(label);
  const career = universe.career;
  if (career === null || career === undefined) throw new Error('missing career');
  const beforeAddition = controlledOf(universe);
  if (beforeAddition === undefined) throw new Error('missing controlled addition');
  const receipt = hoopLegacyPlaystyleReceiptSchema.parse({
    commandId: 'playstyle-persisted-update',
    universeId: universe.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    tendenciesBefore: {
      shotRate: SIMULATION_TENDENCIES.shotRate,
      passRate: SIMULATION_TENDENCIES.passRate,
    },
    tendenciesAfter: { shotRate: 40, passRate: 5 },
    overall: hoopLegacyPlayerOverall(beforeAddition.player),
    committedAtIso: CREATED_AT,
  });
  const league = universe.league;
  if (league?.version !== 1) throw new Error('expected the first-season overlay');
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
    league: {
      ...league,
      additions: league.additions.map((addition) =>
        addition.player.playerId === career.controlledPlayerId
          ? {
              ...addition,
              player: {
                ...addition.player,
                tendencies: { ...addition.player.tendencies, shotRate: 40, passRate: 5 },
              },
            }
          : addition,
      ),
    },
  };
  const input = hoopLegacyPlaystyleCommitInputSchema.parse({
    command: {
      universeId: universe.universeId,
      expectedRevision: universe.revision,
      commandId: receipt.commandId,
      tendencies: { shotRate: 40, passRate: 5 },
      committedAtIso: CREATED_AT,
    },
    universe: nextUniverse,
    receipt,
  });

  let { db, repository } = await openRepository(dbName);
  try {
    await repository.create(universe);
    expect(await repository.commitPlaystyle(input)).toEqual({
      status: 'committed',
      receipt,
    });
    expect(
      hoopLegacyBundleCommandSchema.parse({
        commandId: receipt.commandId,
        universeId: universe.universeId,
        kind: 'playstyle',
        input: input.command,
        receipt,
      }).kind,
    ).toBe('playstyle');
    expect(await repository.commitPlaystyle(input)).toEqual({
      status: 'replayed',
      receipt,
    });
    expect((await repository.getCareerCommand(receipt.commandId))?.kind).toBe('playstyle');
    db.close();

    ({ db, repository } = await openRepository(dbName));
    const reopened = await repository.open(universe.universeId);
    if (reopened === null) throw new Error('missing reopened universe');
    expect(reopened.revision).toBe(nextUniverse.revision);
    expect(reopened.career).toEqual(universe.career);
    const afterAddition = controlledOf(reopened);
    expect(afterAddition?.player.tendencies.shotRate).toBe(40);
    expect(afterAddition?.player.tendencies.passRate).toBe(5);
    expect(afterAddition?.player.tendencies.threePointRate).toBe(
      SIMULATION_TENDENCIES.threePointRate,
    );
    expect(afterAddition?.player.ratings).toEqual(beforeAddition.player.ratings);
    expect(afterAddition === undefined ? null : hoopLegacyPlayerOverall(afterAddition.player)).toBe(
      hoopLegacyPlayerOverall(beforeAddition.player),
    );
    const teammate =
      reopened.league?.version === 1
        ? reopened.league.additions.find(
            (addition) => addition.player.playerId === 'p-playstyle-teammate',
          )
        : undefined;
    expect(teammate?.player.tendencies).toEqual(SIMULATION_TENDENCIES);

    // A follow-up universe that also moves a rating is not a playstyle update.
    const tamperedLeague = reopened.league;
    if (tamperedLeague?.version !== 1) throw new Error('expected the first-season overlay');
    const tamperedUniverse: HoopLegacyUniverse = {
      ...reopened,
      revision: reopened.revision + 1,
      league: {
        ...tamperedLeague,
        additions: tamperedLeague.additions.map((addition) =>
          addition.player.playerId === career.controlledPlayerId
            ? {
                ...addition,
                player: {
                  ...addition.player,
                  ratings: { ...addition.player.ratings, threePoint: 99 },
                  tendencies: { ...addition.player.tendencies, shotRate: 41 },
                },
              }
            : addition,
        ),
      },
    };
    const tampered = await (async () => {
      try {
        return await repository.commitPlaystyle(
          hoopLegacyPlaystyleCommitInputSchema.parse({
            command: {
              universeId: reopened.universeId,
              expectedRevision: reopened.revision,
              commandId: 'playstyle-tampered-update',
              tendencies: { shotRate: 41 },
              committedAtIso: CREATED_AT,
            },
            universe: tamperedUniverse,
            receipt: hoopLegacyPlaystyleReceiptSchema.parse({
              commandId: 'playstyle-tampered-update',
              universeId: reopened.universeId,
              revisionBefore: reopened.revision,
              revisionAfter: reopened.revision + 1,
              draftId: career.draftId,
              careerId: career.careerId,
              controlledPlayerId: career.controlledPlayerId,
              tendenciesBefore: { shotRate: 40 },
              tendenciesAfter: { shotRate: 41 },
              overall: hoopLegacyPlayerOverall(beforeAddition.player),
              committedAtIso: CREATED_AT,
            }),
          }),
        );
      } catch (error) {
        return error;
      }
    })();
    expect(tampered).toBeInstanceOf(Error);
    expect((await repository.open(universe.universeId))?.revision).toBe(nextUniverse.revision);
    expect(
      controlledOf(
        await repository.open(universe.universeId).then((row) => row as HoopLegacyUniverse),
      )?.player.tendencies.shotRate,
    ).toBe(40);
  } finally {
    db.close();
  }
});
