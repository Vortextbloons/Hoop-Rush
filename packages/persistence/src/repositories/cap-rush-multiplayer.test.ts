import { afterEach, describe, expect, test, vi } from 'bun:test';
import {
  CAP_RUSH_MULTIPLAYER_MARKET_VERSION,
  CAP_RUSH_MULTIPLAYER_PRICING_VERSION,
  CAP_RUSH_MULTIPLAYER_REPORT_VERSION,
  CAP_RUSH_MULTIPLAYER_RULES_VERSION,
  CAP_RUSH_MULTIPLAYER_SCHEMA_VERSION,
  CAP_RUSH_MULTIPLAYER_SEED_DERIVATION_VERSION,
  CAP_RUSH_MULTIPLAYER_VERSION,
  capRushMultiplayerReportSchema,
  capRushMultiplayerRoomSnapshotSchema,
  capRushMultiplayerVersionLocksSchema,
  commandIdSchema,
  idSchema,
  seedSchema,
  type CapRushMultiplayerCommand,
  type CapRushMultiplayerCommandReceipt,
  type CapRushMultiplayerSettings,
} from '@hoop-rush/data-contracts';
import { createCapRushMultiplayerState } from '@hoop-rush/engine';
import type { StoredCapRushMultiplayerActiveRow } from '../schemas/cap-rush-multiplayer-record.ts';
import {
  DexieCapRushMultiplayerRepository,
  CapRushMultiplayerLoadError,
} from './cap-rush-multiplayer.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
  TestDatabase,
} from '../testing/repo-test-support.ts';

const ROOM = idSchema.parse('crm-test');
const ROOT = seedSchema.parse('abc123def4567890');
const AT = '2026-11-01T00:00:00.000Z';

function settings(): CapRushMultiplayerSettings {
  return {
    schemaVersion: CAP_RUSH_MULTIPLAYER_SCHEMA_VERSION,
    variant: 'clash',
    versionLocks: capRushMultiplayerVersionLocksSchema.parse({
      schemaVersion: CAP_RUSH_MULTIPLAYER_SCHEMA_VERSION,
      multiplayerVersion: CAP_RUSH_MULTIPLAYER_VERSION,
      rulesVersion: CAP_RUSH_MULTIPLAYER_RULES_VERSION,
      marketVersion: CAP_RUSH_MULTIPLAYER_MARKET_VERSION,
      pricingVersion: CAP_RUSH_MULTIPLAYER_PRICING_VERSION,
      seedDerivationVersion: CAP_RUSH_MULTIPLAYER_SEED_DERIVATION_VERSION,
      engineVersion: 'test-engine-v1',
      profileVersion: 'test-profile-v1',
      dataVersion: 'data-v1',
      catalogVersion: 'catalog-v1',
      catalogHash: 'a'.repeat(64),
      bracketHash: 'b'.repeat(64),
      profileHash: 'c'.repeat(64),
    }),
  };
}

function snapshot(revision: number) {
  return capRushMultiplayerRoomSnapshotSchema.parse({
    roomId: ROOM,
    code: '1234',
    codeActive: true,
    settings: settings(),
    phase: 'lobby',
    revision,
    commandCount: revision,
    members: [
      {
        participantId: 'p1',
        displayName: 'Host',
        online: true,
        ready: true,
        lastSeenAt: AT,
      },
      {
        participantId: 'p2',
        displayName: 'Guest',
        online: true,
        ready: true,
        lastSeenAt: AT,
      },
    ],
    rootSeed: ROOT,
    state: createCapRushMultiplayerState(ROOT),
    deadline: null,
    resultDigest: null,
    confirmedDigest: null,
    successorRoomId: null,
    expiresAt: AT,
    createdAt: AT,
  });
}

function command(): CapRushMultiplayerCommand {
  return {
    schemaVersion: CAP_RUSH_MULTIPLAYER_SCHEMA_VERSION,
    roomId: ROOM,
    commandId: commandIdSchema.parse('crm-cmd-1'),
    ordinal: 0,
    actorParticipantId: 'p1',
    expectedRevision: 0,
    acceptedAtIso: AT,
    payload: { kind: 'ready', ready: true },
  };
}

function receipt(): CapRushMultiplayerCommandReceipt {
  return {
    roomId: ROOM,
    commandId: commandIdSchema.parse('crm-cmd-1'),
    ordinal: 0,
    accepted: true,
    rejectionCode: null,
    revision: 1,
  };
}

function report() {
  const pick = (index: number) => ({
    pickOrdinal: index,
    slot: (['PG', 'SG', 'SF', 'PF', 'C'] as const)[index] ?? 'PG',
    cardId: `crc-${index.toString(16).padStart(32, '0')}`,
    bucket: 'rotation' as const,
    playerId: `p-cap-${String(index)}`,
    playerVersionId: `pv-${(index + 1).toString(16).padStart(32, '0')}`,
    salaryDollars: 1_000_000,
  });
  const seat = (seatId: 'p1' | 'p2') => ({
    seat: seatId,
    franchiseId: `franchise-${seatId}`,
    displayName: seatId === 'p1' ? 'Host' : 'Guest',
    wins: 1,
    losses: 0,
    pointsFor: 100,
    pointsAgainst: 90,
    payrollDollars: 5_000_000,
    payrollStatus: 'under-cap' as const,
    spinSpendDollars: 0,
    winsPerMillion: 1,
    outcome: { status: 'pending' as const, round: null },
    roster: [0, 1, 2, 3, 4].map(pick),
  });
  return capRushMultiplayerReportSchema.parse({
    version: CAP_RUSH_MULTIPLAYER_REPORT_VERSION,
    schemaVersion: CAP_RUSH_MULTIPLAYER_SCHEMA_VERSION,
    roomId: ROOM,
    rootSeed: ROOT,
    variant: 'clash',
    championTeamId: 'franchise-p1',
    seats: { p1: seat('p1'), p2: seat('p2') },
    finalsMvp: null,
    completedAtIso: AT,
  });
}

describe('cap rush multiplayer persistence', () => {
  afterEach(() => {
    restoreIndexedDb();
  });

  test('saves an active checkpoint, dedupes commands, and clears the room', async () => {
    resetIndexedDb();
    const db = new TestDatabase(testDatabaseName('cap-rush-mp'));
    const repository = new DexieCapRushMultiplayerRepository(db);
    try {
      const state = createCapRushMultiplayerState(ROOT);
      await repository.saveCheckpoint({
        snapshot: { ...snapshot(1), state },
        state,
        commands: [command()],
        receipts: [receipt()],
        games: [],
        updatedAtIso: AT,
      });
      const stored = await db.capRushMultiplayerActive.get(ROOM);
      expect(stored?.snapshot.state).toBe(stored?.state);
      const active = await repository.loadActive(ROOM);
      expect(active).not.toBeNull();
      expect(active?.state.phase).toBe('lobby');
      expect(active?.commandCursor).toBe(1);
      expect(await repository.loadCommands(ROOM)).toHaveLength(1);

      await repository.saveCheckpoint({
        snapshot: snapshot(1),
        state: createCapRushMultiplayerState(ROOT),
        commands: [command()],
        receipts: [receipt()],
        games: [],
        updatedAtIso: AT,
      });
      expect(await repository.loadCommands(ROOM)).toHaveLength(1);

      await repository.saveCheckpoint({
        snapshot: snapshot(0),
        state: createCapRushMultiplayerState(ROOT),
        commands: [],
        receipts: [],
        games: [],
        updatedAtIso: AT,
      });
      expect((await repository.loadActive(ROOM))?.snapshot.revision).toBe(1);
    } finally {
      db.close();
    }
  });

  test('rejects a record saved with another schema version', async () => {
    resetIndexedDb();
    const db = new TestDatabase(testDatabaseName('cap-rush-mp'));
    const repository = new DexieCapRushMultiplayerRepository(db);
    try {
      await db.capRushMultiplayerActive.put({
        saveSchemaVersion: 99,
        roomId: ROOM,
        snapshot: snapshot(1),
        state: createCapRushMultiplayerState(ROOT),
        commandCursor: 1,
        updatedAtIso: AT,
      } as unknown as StoredCapRushMultiplayerActiveRow);
      await expect(repository.loadActive(ROOM)).rejects.toBeInstanceOf(CapRushMultiplayerLoadError);
    } finally {
      db.close();
    }
  });

  test('rolls back and then repeats room completion without duplicate history', async () => {
    resetIndexedDb();
    const db = new TestDatabase(testDatabaseName('cap-rush-mp-complete'));
    const repository = new DexieCapRushMultiplayerRepository(db);
    try {
      const state = createCapRushMultiplayerState(ROOT);
      await repository.saveCheckpoint({
        snapshot: { ...snapshot(1), state },
        state,
        commands: [command()],
        receipts: [receipt()],
        games: [],
        updatedAtIso: AT,
      });
      const input = { snapshot: snapshot(1), report: report(), completedAtIso: AT };
      const spy = vi.spyOn(db.capRushMultiplayerHistory, 'put').mockImplementation(() => {
        throw new Error('injected-cap-rush-multiplayer-write-failure');
      });
      await expect(repository.complete(input)).rejects.toThrow(
        'injected-cap-rush-multiplayer-write-failure',
      );
      spy.mockRestore();
      expect(await repository.loadActive(ROOM)).not.toBeNull();
      expect(await repository.loadCommands(ROOM)).toHaveLength(1);
      expect(await repository.listHistory()).toEqual([]);
      expect(await db.capRushMultiplayerCompleted.get(ROOM)).toBeUndefined();

      await repository.complete(input);
      expect(await repository.loadActive(ROOM)).toBeNull();
      expect(await repository.loadCommands(ROOM)).toEqual([]);
      expect(await repository.listHistory()).toHaveLength(1);
      expect((await repository.listHistory())[0]?.recordId).toBe(`cap-rush-mp-${ROOM}`);
      expect((await db.capRushMultiplayerCompleted.get(ROOM))?.report.championTeamId).toBe(
        'franchise-p1',
      );

      await repository.complete(input);
      expect(await repository.listHistory()).toHaveLength(1);
      expect((await db.capRushMultiplayerCompleted.get(ROOM))?.completedAtIso).toBe(AT);
    } finally {
      db.close();
    }
  });
});
