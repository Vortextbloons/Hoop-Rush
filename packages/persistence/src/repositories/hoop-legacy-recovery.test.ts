import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  commandIdSchema,
  hoopLegacyBundleCommandSchema,
  hoopLegacyCareerSchema,
  hoopLegacyUnsignedRecoveryCommitInputSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  seasonDigestHex,
  simulationPlayerSchema,
  type HoopLegacyPlayerState,
  type HoopLegacyUniverse,
  type Position,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyFreeAgentOffers,
  evaluateHoopLegacyUnsignedTryout,
  hoopLegacyUnsignedRecoveryOffers,
} from '@hoop-rush/engine';
import { makeLibraryUniverse } from '../testing/hoop-legacy-library-fixtures.ts';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import { HoopRushDatabase } from './dexie.ts';
import { createHoopLegacyUniverseRepository } from './hoop-legacy-universe.ts';

afterEach(restoreIndexedDb);

const CREATED_AT = '2026-11-28T12:00:00.000Z';

function playerStateOf(input: {
  readonly playerId: string;
  readonly displayName: string;
  readonly position: Position;
  readonly rating: number;
}): HoopLegacyPlayerState {
  const playerId = playerIdSchema.parse(input.playerId);
  const ratings = Object.fromEntries(
    Object.keys(SIMULATION_RATINGS).map((key) => [key, input.rating]),
  );
  const player = simulationPlayerSchema.parse({
    playerId,
    playerVersionId: playerVersionIdSchema.parse(
      `pv-${seasonDigestHex(`test-player-version:${input.playerId}`).slice(0, 32)}`,
    ),
    displayName: input.displayName,
    positions: [input.position],
    heightInches: 78,
    weightLbs: 205,
    ratings,
    tendencies: { ...SIMULATION_TENDENCIES },
    overall: input.rating,
  });
  return {
    player,
    personId: idSchema.parse(
      `person-${seasonDigestHex(`test-person:${input.playerId}`).slice(0, 32)}`,
    ),
    age: 27,
    contract: { yearsRemaining: 1, annualSalary: 2_000_000 },
    potentialOverall: null,
    availability: { playerId, available: true },
    development: { bankedPoints: 0, plan: null },
  };
}

function unsignedUniverse(universeId: string): HoopLegacyUniverse {
  const base = makeLibraryUniverse({ universeId });
  const teams = base.pinnedRoster.franchises.map((franchise, franchiseIndex) => ({
    franchiseId: franchise.franchiseId,
    roster: franchise.players.map((player, playerIndex) =>
      playerStateOf({
        playerId: `p-${String(franchiseIndex)}-${String(playerIndex)}`,
        displayName: player.displayName,
        position: player.positions.primary,
        rating: 70,
      }),
    ),
  }));
  const controlled = playerStateOf({
    playerId: 'p-unsigned-recovery',
    displayName: 'Unsigned Recovery',
    position: 'SF',
    rating: 58,
  });
  const career = hoopLegacyCareerSchema.parse({
    careerId: idSchema.parse('hl-career-recovery'),
    controlledPlayerId: controlled.player.playerId,
    controlledPersonId: controlled.personId,
    controlledPlayerVersionId: controlled.player.playerVersionId,
    draftId: idSchema.parse('hl-draft-recovery'),
    status: 'free-agent',
    placement: null,
    role: null,
    pendingOffers: [],
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: CREATED_AT,
  });
  return hoopLegacyUniverseSchema.parse({
    ...base,
    league: { version: 2, teams, freeAgents: [controlled] },
    career,
  });
}

async function openRepository(name: string) {
  const db = new HoopRushDatabase(name);
  await db.open();
  return { db, repository: createHoopLegacyUniverseRepository(db) };
}

test('persists one tryout across a close and reopen, and replays it once', async () => {
  const label = 'legacy-recovery-persisted';
  const dbName = testDatabaseName(label);
  const universe = unsignedUniverse(label);
  const league = universe.league;
  const career = universe.career;
  if (league?.version !== 2 || career === null || career === undefined) {
    throw new Error('missing unsigned fixture');
  }
  const state = league.freeAgents[0];
  const target = league.teams[1];
  if (state === undefined || target === undefined) throw new Error('missing fixture team');
  const focusRating = 'threePoint' as const;
  const result = evaluateHoopLegacyUnsignedTryout({
    seed: universe.seed,
    seasonKey: universe.seasonKey,
    player: { player: state.player, age: state.age },
    team: {
      franchiseId: target.franchiseId,
      roster: target.roster.map((candidate) => ({ player: candidate.player, age: candidate.age })),
    },
    focusRating,
  });
  const attemptId = idSchema.parse(
    `hl-recovery-${seasonDigestHex(
      `hoop-legacy-unsigned-recovery-v1\u0000${universe.universeId}\u0000recovery-persisted`,
    )}`,
  );
  const attempt = {
    attemptId,
    commandId: commandIdSchema.parse('recovery-persisted'),
    seasonKey: universe.seasonKey,
    franchiseId: target.franchiseId,
    focusRating,
    outcome: result.outcome,
    fit: result.fit,
    evidenceScore: result.evidenceScore,
    bar: result.bar,
    ratingBefore: result.ratingBefore,
    ratingAfter: result.ratingAfter,
    cap: result.cap,
    overallBefore: result.overallBefore,
    overallAfter: result.overallAfter,
    offerId: result.offer?.offerId ?? null,
    reason: result.reason,
    committedAtIso: CREATED_AT,
  };
  const receipt = hoopLegacyUnsignedRecoveryReceiptSchema.parse({
    commandId: attempt.commandId,
    universeId: universe.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    seasonKey: universe.seasonKey,
    attemptId,
    franchiseId: target.franchiseId,
    focusRating,
    outcome: result.outcome,
    offerId: result.offer?.offerId ?? null,
    ratingBefore: result.ratingBefore,
    ratingAfter: result.ratingAfter,
    cap: result.cap,
    overallBefore: result.overallBefore,
    overallAfter: result.overallAfter,
    committedAtIso: CREATED_AT,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
    league: {
      ...league,
      freeAgents: [
        {
          ...state,
          player: {
            ...state.player,
            ratings: { ...state.player.ratings, threePoint: result.ratingAfter },
            overall: result.overallAfter,
          },
        },
      ],
    },
    career: {
      ...career,
      freeAgentOffers: hoopLegacyUnsignedRecoveryOffers({
        currentOffers: createHoopLegacyFreeAgentOffers({
          seed: universe.seed,
          seasonKey: universe.seasonKey,
          player: { player: state.player, age: state.age },
          teams: league.teams.map((candidate) => ({
            franchiseId: candidate.franchiseId,
            roster: candidate.roster.map((player) => ({
              player: player.player,
              age: player.age,
            })),
          })),
        }),
        franchiseId: target.franchiseId,
        offer: result.offer,
      }).map((offer) => ({ ...offer, role: { ...offer.role } })),
      unsignedRecoveryAttempts: [attempt],
    },
  };
  const input = hoopLegacyUnsignedRecoveryCommitInputSchema.parse({
    command: {
      universeId: universe.universeId,
      expectedRevision: universe.revision,
      commandId: attempt.commandId,
      franchiseId: target.franchiseId,
      focusRating,
      committedAtIso: CREATED_AT,
    },
    universe: hoopLegacyUniverseSchema.parse(nextUniverse),
    receipt,
  });
  expect(
    hoopLegacyBundleCommandSchema.parse({
      commandId: attempt.commandId,
      universeId: universe.universeId,
      kind: 'unsigned-recovery',
      input: input.command,
      receipt,
    }).kind,
  ).toBe('unsigned-recovery');

  let { db, repository } = await openRepository(dbName);
  try {
    await repository.create(universe);
    expect(await repository.commitUnsignedRecovery(input)).toEqual({
      status: 'committed',
      receipt,
    });
    expect(await repository.commitUnsignedRecovery(input)).toEqual({
      status: 'replayed',
      receipt,
    });
    db.close();

    ({ db, repository } = await openRepository(dbName));
    const reopened = await repository.open(universe.universeId);
    expect(reopened?.revision).toBe(universe.revision + 1);
    expect(reopened?.career?.unsignedRecoveryAttempts).toHaveLength(1);
    expect(reopened?.career?.unsignedRecoveryAttempts?.[0]?.attemptId).toBe(attemptId);
    const reopenedLeague = reopened?.league;
    if (reopenedLeague?.version !== 2) throw new Error('missing canonical league');
    expect(reopenedLeague.freeAgents[0]?.player.ratings.threePoint).toBe(result.ratingAfter);
    const lookup = await repository.getCareerCommand('recovery-persisted');
    expect(lookup?.kind).toBe('unsigned-recovery');
  } finally {
    db.close();
  }
});
