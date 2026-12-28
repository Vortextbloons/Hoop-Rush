import { afterEach, describe, expect, it, vi } from 'bun:test';
import {
  LINEUP_STRUCTURE,
  defaultFixedFiveVersionLocks,
  fixedFiveCommandSchema,
  fixedFiveCompetitionRunSchema,
  fixedFiveRoomSnapshotSchema,
  seedSchema,
  type FixedFiveCompetitionRun,
  type FixedFiveRoomSnapshot,
} from '@hoop-rush/data-contracts';
import { buildLegalSimulationTeam, seedFromString } from '@hoop-rush/test-fixtures';
import { DexieFixedFiveRepository } from './fixed-five.ts';
import { DexieProfileRepository } from './profile.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
  TestDatabase,
} from '../testing/repo-test-support.ts';

const ROOM_ID = 'ff-room';

function buildRun(roomId = ROOM_ID): FixedFiveCompetitionRun {
  const players = buildLegalSimulationTeam({ teamId: 'p1', displayName: 'P1' }).players;
  const entry = {
    lineup: {
      structure: LINEUP_STRUCTURE,
      assignments: players.map((player, slotIndex) => ({
        slotIndex: slotIndex as 0 | 1 | 2 | 3 | 4,
        playerId: player.playerId,
        positions: player.positions,
      })),
    },
    players,
  };
  const rootSeed = seedSchema.parse(seedFromString('ff-run-seed'));
  return fixedFiveCompetitionRunSchema.parse({
    schemaVersion: 1,
    runId: 'ff-run',
    roomId,
    mode: 'classic',
    competition: 'duel',
    lineups: { p1: entry, p2: entry },
    rootSeed,
    versions: defaultFixedFiveVersionLocks({}),
    acceptedCommands: [],
    authorityFacts: {
      tiebreakPath: 'test',
      tiebreakWinner: 'p1',
      weakestReplacedOpponentId: null,
    },
    resultDigest: 'a'.repeat(64),
    result: {
      competition: 'duel',
      games: [1, 2, 3, 4].map((gameNumber) => ({
        gameNumber,
        seed: rootSeed,
        winner: 'p1' as const,
      })),
      p1Wins: 4,
      p2Wins: 0,
      winner: 'p1',
      stoppedAtGame: 4,
    },
  });
}

function buildSnapshot(roomId = ROOM_ID): FixedFiveRoomSnapshot {
  return fixedFiveRoomSnapshotSchema.parse({
    roomId,
    code: '1234',
    codeActive: true,
    settings: {
      schemaVersion: 1,
      mode: 'duel',
      sourceMode: 'classic',
      variant: 'ratings',
      timerPolicyVersion: 'fixed-five-autopick-v1',
      versions: defaultFixedFiveVersionLocks({}),
    },
    phase: 'completed',
    revision: 1,
    commandCount: 0,
    digest: null,
    members: [
      {
        participantId: 'p1',
        online: true,
        ready: true,
        picksCommitted: 0,
        locked: true,
        nextGameReady: null,
        lastSeenAt: null,
      },
      {
        participantId: 'p2',
        online: true,
        ready: true,
        picksCommitted: 0,
        locked: true,
        nextGameReady: null,
        lastSeenAt: null,
      },
    ],
    rootSeed: null,
    deadline: null,
    series: null,
    broadcast: null,
    seasonBroadcast: null,
    resultDigest: null,
    confirmedDigest: null,
    successorRoomId: null,
    expiresAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
}

afterEach(restoreIndexedDb);

describe('DexieFixedFiveRepository', () => {
  it('records career progress and achievement evidence in one transaction', async () => {
    resetIndexedDb();
    const db = new TestDatabase(testDatabaseName('fixed-five-career'));
    const repo = new DexieFixedFiveRepository(db);
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = 'fixed-five:room';
    await profiles.bind(bindingId, 'p2');
    const splash = {
      id: 'the-splash-brothers' as const,
      evidence: 'completed an 82-0 shared season with another player',
    };
    await repo.recordCareer(
      bindingId,
      [{ gameId: '1', facts: { won: true, multiplayer: true, players: [] } }],
      true,
      'career',
      [splash],
    );
    expect(await profiles.listUnlocks(bindingId)).toContain(splash.id);
    const profile = await profiles.loadBound(bindingId);
    expect(profile?.games).toBe(1);
    expect(profile?.wins).toBe(1);
    expect(profile?.achievementMoments).toEqual([splash]);
    db.close();
  });

  it('rolls back and then repeats promotion while cleaning room rows and recording duel stats', async () => {
    resetIndexedDb();
    const db = new TestDatabase(testDatabaseName('fixed-five-promote'));
    const repo = new DexieFixedFiveRepository(db);
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `fixed-five:${ROOM_ID}`;
    const run = buildRun();
    await repo.saveActiveSnapshot(buildSnapshot(), 1);
    await repo.appendCommand(
      fixedFiveCommandSchema.parse({
        schemaVersion: 1,
        roomId: ROOM_ID,
        commandId: 'cmd-1',
        ordinal: 0,
        actorParticipantId: 'p1',
        payload: { kind: 'ready', ready: true },
      }),
    );
    await repo.savePendingResult(ROOM_ID, run, 'p1');
    const spy = vi.spyOn(db.fixedFiveHistory, 'put').mockImplementation(() => {
      throw new Error('injected-fixed-five-write-failure');
    });
    await expect(repo.promoteToCompleted(ROOM_ID, run)).rejects.toThrow(
      'injected-fixed-five-write-failure',
    );
    spy.mockRestore();
    expect(await repo.loadActive(ROOM_ID)).not.toBeNull();
    expect(await repo.loadPendingResult(ROOM_ID)).not.toBeNull();
    expect(await repo.listCommands(ROOM_ID)).toHaveLength(1);
    expect(await repo.loadCompleted(ROOM_ID)).toBeNull();
    expect(await repo.listHistory()).toEqual([]);

    await profiles.bind(bindingId, 'p2');
    await repo.promoteToCompleted(ROOM_ID, run);
    expect(await repo.loadActive(ROOM_ID)).toBeNull();
    expect(await repo.loadPendingResult(ROOM_ID)).toBeNull();
    expect(await repo.listCommands(ROOM_ID)).toEqual([]);
    const completed = await repo.loadCompleted(ROOM_ID);
    expect(completed?.run.runId).toBe(run.runId);
    expect(completed?.completedAtIso).toBeTruthy();
    const history = await repo.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      recordId: ROOM_ID,
      runId: 'ff-run',
      roomId: ROOM_ID,
      winner: 'p1',
      completedAtIso: completed?.completedAtIso,
    });
    const profile = await profiles.loadBound(bindingId);
    expect(profile?.games).toBe(4);
    expect(profile?.wins).toBe(0);

    await repo.promoteToCompleted(ROOM_ID, run);
    expect(await repo.listHistory()).toHaveLength(1);
    expect(await profiles.loadBound(bindingId)).toEqual(profile);
    db.close();
  });
});
