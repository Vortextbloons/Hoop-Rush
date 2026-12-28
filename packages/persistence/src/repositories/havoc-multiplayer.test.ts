import { afterEach, describe, expect, it, vi } from 'bun:test';
import {
  HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
  HAVOC_MULTIPLAYER_SERIES_WINS,
  defaultHavocMultiplayerVersionLocks,
  havocMultiplayerCommandSchema,
  havocMultiplayerRoomSnapshotSchema,
  havocMultiplayerSeriesSnapshotSchema,
  havocMultiplayerVerificationReceiptSchema,
  seedSchema,
  type HavocMultiplayerCommand,
  type HavocMultiplayerRoomSnapshot,
  type HavocMultiplayerSeriesSnapshot,
  type HavocMultiplayerVerificationReceipt,
} from '@hoop-rush/data-contracts';
import {
  buildHavocGameInput,
  createEngineContext,
  havocBattleGameInputDigest,
  havocBattleGameResultDigest,
  havocBattleGameTapeDigest,
  simulateHavocGame,
  soloToBattleInput,
  soloToBattleResult,
  soloToBattleTape,
} from '@hoop-rush/engine';
import { buildHavocLockedInputs, seedFromString } from '@hoop-rush/test-fixtures';
import {
  havocMultiplayerCompletionRecapSchema,
  havocMultiplayerGameOutputSchema,
  type HavocMultiplayerActiveState,
  type HavocMultiplayerCommandEntry,
  type HavocMultiplayerCompletionRecap,
  type HavocMultiplayerGameOutput,
  type StoredHavocMultiplayerActive,
  type StoredHavocMultiplayerCommandRow,
} from '../schemas/havoc-multiplayer-record.ts';
import { DexieHavocMultiplayerRepository } from './havoc-multiplayer.ts';
import { DexieProfileRepository } from './profile.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
  TestDatabase,
} from '../testing/repo-test-support.ts';

const ROOM_ID = 'hvm-fixture-room';
const ROOM_ID_2 = 'hvm-other-room';
const context = createEngineContext();

function buildSnapshot(roomId: string): HavocMultiplayerRoomSnapshot {
  return havocMultiplayerRoomSnapshotSchema.parse({
    roomId,
    code: '1234',
    phase: 'lobby',
    revision: 0,
    settings: {
      schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      versions: defaultHavocMultiplayerVersionLocks({
        catalogHash: 'a'.repeat(64),
        profileHash: 'b'.repeat(64),
      }),
    },
    members: [
      { participantId: 'p1', displayName: 'Host', online: true, ready: false, nextGameReady: null },
      {
        participantId: 'p2',
        displayName: 'Guest',
        online: true,
        ready: false,
        nextGameReady: null,
      },
    ],
    draft: null,
    series: null,
    broadcast: null,
    deadline: null,
    successorRoomId: null,
  });
}

function buildActiveState(
  roomId = ROOM_ID,
  overrides: Partial<HavocMultiplayerActiveState> = {},
): HavocMultiplayerActiveState {
  return {
    roomId,
    snapshot: buildSnapshot(roomId),
    verification: [],
    ...overrides,
  };
}

function buildCommandEntry(
  roomId: string,
  ordinal: number,
  commandId = `cmd-${String(ordinal)}`,
  payload: HavocMultiplayerCommand['payload'] = { kind: 'ready' },
): HavocMultiplayerCommandEntry {
  return {
    ordinal,
    command: havocMultiplayerCommandSchema.parse({
      schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      commandId,
      roomId,
      actorParticipantId: 'p1',
      payload,
    }),
  };
}

function buildGameOutput(roomId: string, gameNumber: number): HavocMultiplayerGameOutput {
  const locked = buildHavocLockedInputs();
  const soloInput = buildHavocGameInput({ locked, gameNumber, variant: 'havoc' });
  const battleInput = soloToBattleInput(soloInput);
  const solo = simulateHavocGame(soloInput, context);
  const inputDigest = havocBattleGameInputDigest(battleInput);
  const result = soloToBattleResult(solo.result, soloInput.humanSide, inputDigest);
  const tape = soloToBattleTape(solo.tape, soloInput.humanSide);
  const homeParticipantId = soloInput.humanSide === 'home' ? 'p1' : 'p2';
  const awayParticipantId = homeParticipantId === 'p1' ? 'p2' : 'p1';
  return havocMultiplayerGameOutputSchema.parse({
    roomId,
    gameNumber,
    winner: result.winner === 'home' ? homeParticipantId : awayParticipantId,
    result,
    tape,
    inputDigest,
    resultDigest: havocBattleGameResultDigest(result),
    tapeDigest: havocBattleGameTapeDigest(tape),
  });
}

function buildSeries(): HavocMultiplayerSeriesSnapshot {
  const digests = {
    inputDigest: 'a'.repeat(32),
    resultDigest: 'b'.repeat(32),
    tapeDigest: 'c'.repeat(32),
  };
  return havocMultiplayerSeriesSnapshotSchema.parse({
    wins: { p1: HAVOC_MULTIPLAYER_SERIES_WINS, p2: 0 },
    games: [1, 2, 3, 4].map((gameNumber) => ({
      gameNumber,
      homeParticipantId: gameNumber <= 2 ? 'p1' : 'p2',
      awayParticipantId: gameNumber <= 2 ? 'p2' : 'p1',
      status: 'verified',
      winner: 'p1',
      ...digests,
    })),
    champion: 'p1',
  });
}

function buildRecap(roomId = ROOM_ID, series = buildSeries()): HavocMultiplayerCompletionRecap {
  return havocMultiplayerCompletionRecapSchema.parse({
    roomId,
    champion: 'p1',
    series,
    mvp: { participantId: 'p1', slot: 'PG', index: 12 },
    games: series.games,
  });
}

function resultDigest(gameNumber: number): string {
  return gameNumber.toString(16).padStart(2, '0').repeat(16);
}

function buildOutcome(
  roomId: string,
  gameNumber: number,
  homeParticipantId: 'p1' | 'p2',
  winner: 'p1' | 'p2',
  margin: number,
  digest = resultDigest(gameNumber),
): HavocMultiplayerGameOutput {
  const output = buildGameOutput(roomId, gameNumber);
  const homeWins = winner === homeParticipantId;
  return havocMultiplayerGameOutputSchema.parse({
    ...output,
    winner,
    result: {
      ...output.result,
      home: {
        ...output.result.home,
        points: 100 + (homeWins ? margin : 0),
      },
      away: {
        ...output.result.away,
        points: 100 + (homeWins ? 0 : margin),
      },
      winner: homeWins ? 'home' : 'away',
    },
    resultDigest: digest,
  });
}

function buildVerifiedSeries(winners: readonly ('p1' | 'p2')[]): HavocMultiplayerSeriesSnapshot {
  const games = winners.map((winner, index) => {
    const gameNumber = index + 1;
    const homeParticipantId = [1, 2, 5, 7].includes(gameNumber) ? 'p1' : 'p2';
    return {
      gameNumber,
      homeParticipantId,
      awayParticipantId: homeParticipantId === 'p1' ? 'p2' : 'p1',
      status: 'verified' as const,
      winner,
      inputDigest: resultDigest(gameNumber),
      resultDigest: resultDigest(gameNumber),
      tapeDigest: resultDigest(gameNumber),
    };
  });
  const p1Wins = winners.filter((winner) => winner === 'p1').length;
  const p2Wins = winners.length - p1Wins;
  return havocMultiplayerSeriesSnapshotSchema.parse({
    wins: { p1: p1Wins, p2: p2Wins },
    games,
    champion: p1Wins === 4 ? 'p1' : p2Wins === 4 ? 'p2' : null,
  });
}

function buildVerification(
  resultDigest: string,
  gameNumber = 1,
): HavocMultiplayerVerificationReceipt {
  return havocMultiplayerVerificationReceiptSchema.parse({
    receiptId: `hvr-${String(gameNumber)}`,
    challenge: 'a'.repeat(64),
    receiptDigest: 'b'.repeat(64),
    resultDigest,
    commandIds: ['cmd-0'],
    gameSeeds: [seedSchema.parse(seedFromString('hvm-verification-seed'))],
  });
}

function createRepository(name: string): {
  db: TestDatabase;
  repo: DexieHavocMultiplayerRepository;
} {
  resetIndexedDb();
  const db = new TestDatabase(testDatabaseName(name));
  return { db, repo: new DexieHavocMultiplayerRepository(db) };
}

afterEach(restoreIndexedDb);

describe('DexieHavocMultiplayerRepository', () => {
  it('round-trips the active room state', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-active');
    const state = buildActiveState(ROOM_ID, { verification: [buildVerification('b'.repeat(32))] });
    await repo.saveActive(state);
    const loaded = await repo.loadActive(ROOM_ID);
    expect(loaded).not.toBeNull();
    expect(loaded?.saveSchemaVersion).toBe(HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION);
    expect(loaded?.roomId).toBe(ROOM_ID);
    expect(loaded?.snapshot.phase).toBe('lobby');
    expect(loaded?.snapshot.members).toHaveLength(2);
    expect(loaded?.verification).toEqual(state.verification);
    expect(loaded?.updatedAtIso).toBeTruthy();
    db.close();
  });

  it('appends commands idempotently and rejects conflicting ordinals and duplicate ids', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-commands');
    const first = buildCommandEntry(ROOM_ID, 0);
    const second = buildCommandEntry(ROOM_ID, 1, 'cmd-1', { kind: 'start' });
    await repo.appendCommands(ROOM_ID, [second, first]);
    await repo.appendCommands(ROOM_ID, [first, second]);
    const commands = await repo.loadCommands(ROOM_ID);
    expect(commands.map((command) => command.commandId as string)).toEqual(['cmd-0', 'cmd-1']);
    expect(commands.map((command) => command.payload.kind)).toEqual(['ready', 'start']);
    const rows = await db.havocMultiplayerCommands
      .where('roomId')
      .equals(ROOM_ID)
      .sortBy('ordinal');
    expect(rows.map((row) => row.ordinal)).toEqual([0, 1]);
    const conflictingOrdinal = buildCommandEntry(ROOM_ID, 1, 'cmd-other', { kind: 'leave' });
    await expect(repo.appendCommands(ROOM_ID, [conflictingOrdinal])).rejects.toThrow(
      /conflicting command at ordinal 1/,
    );
    const conflictingDuplicate = buildCommandEntry(ROOM_ID, 2, 'cmd-0', { kind: 'leave' });
    await expect(repo.appendCommands(ROOM_ID, [conflictingDuplicate])).rejects.toThrow(
      /conflicting command cmd-0/,
    );
    expect(await repo.loadCommands(ROOM_ID)).toHaveLength(2);
    await expect(repo.appendCommands(ROOM_ID, [buildCommandEntry(ROOM_ID_2, 2)])).rejects.toThrow(
      /does not belong to room/,
    );
    db.close();
  });

  it('upserts local results by room and game number', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-results');
    const output = buildGameOutput(ROOM_ID, 1);
    await repo.saveResult(output);
    await repo.saveResult(output);
    const rows = await repo.loadResults(ROOM_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.gameNumber).toBe(1);
    expect(rows[0]?.verified).toBe(false);
    expect(rows[0]?.winner).toBe(output.winner);
    expect(rows[0]?.resultDigest).toBe(output.resultDigest);
    expect(rows[0]?.result).toEqual(output.result);
    expect(rows[0]?.tape).toEqual(output.tape);
    db.close();
  });

  it('persists verification receipts and marks matching results verified', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-verification');
    await repo.saveActive(buildActiveState());
    const output = buildGameOutput(ROOM_ID, 1);
    await repo.saveResult(output);
    const receipt = buildVerification(output.resultDigest);
    await repo.saveVerification(ROOM_ID, [receipt]);
    const active = await repo.loadActive(ROOM_ID);
    expect(active?.verification).toEqual([receipt]);
    expect((await repo.loadResults(ROOM_ID))[0]?.verified).toBe(true);
    const mismatch = buildVerification('d'.repeat(32));
    await repo.saveVerification(ROOM_ID, [mismatch]);
    expect((await repo.loadResults(ROOM_ID))[0]?.verified).toBe(false);
    expect((await repo.loadActive(ROOM_ID))?.verification).toEqual([mismatch]);
    db.close();
  });

  it('updates only the results named by verification receipts', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-verification-rows');
    await repo.saveActive(buildActiveState());
    const first = buildGameOutput(ROOM_ID, 1);
    const second = buildGameOutput(ROOM_ID, 2);
    await repo.saveResult(first);
    await repo.saveResult(second);
    const secondRow = await db.havocMultiplayerResults.get([ROOM_ID, 2]);
    if (secondRow === undefined) throw new Error('expected a stored result');
    await db.havocMultiplayerResults.put({
      ...secondRow,
      result: { ...secondRow.result, home: null },
    } as never);

    await repo.saveVerification(ROOM_ID, [buildVerification(first.resultDigest, 1)]);

    expect((await db.havocMultiplayerResults.get([ROOM_ID, 1]))?.verified).toBe(true);
    // The untouched row is still malformed, proving it was never parsed.
    expect((await db.havocMultiplayerResults.get([ROOM_ID, 2]))?.verified).toBe(false);
    db.close();
  });

  it('completes atomically: recap persisted and results kept for the recap screen', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-complete');
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `havoc-multiplayer:${ROOM_ID}`;
    await profiles.bind(bindingId, 'p1');
    await repo.saveActive(buildActiveState());
    await repo.appendCommands(ROOM_ID, [
      buildCommandEntry(ROOM_ID, 0),
      buildCommandEntry(ROOM_ID, 1),
    ]);
    const output = buildGameOutput(ROOM_ID, 1);
    await repo.saveResult(output);
    const recap = buildRecap();
    await repo.complete(recap);
    expect(await repo.loadActive(ROOM_ID)).toBeNull();
    expect(await repo.loadCommands(ROOM_ID)).toEqual([]);
    const results = await repo.loadResults(ROOM_ID);
    expect(results).toHaveLength(1);
    expect(results[0]?.resultDigest).toBe(output.resultDigest);
    const completed = await repo.loadCompleted(ROOM_ID);
    expect(completed?.champion).toBe('p1');
    expect(completed?.series.champion).toBe('p1');
    expect(completed?.mvp?.slot).toBe('PG');
    expect(completed?.games).toHaveLength(4);
    const history = await repo.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.recordId).toBe(`hvm-${ROOM_ID}`);
    expect(history[0]?.roomId).toBe(ROOM_ID);
    expect(history[0]?.championParticipantId).toBe('p1');
    expect(history[0]?.wins).toBe(HAVOC_MULTIPLAYER_SERIES_WINS);
    const profile = await profiles.loadBound(bindingId);
    expect(profile?.games).toBe(4);
    expect(profile?.wins).toBe(4);
    const unlocks = await profiles.listUnlocks(bindingId);
    await repo.complete(recap);
    expect(await repo.loadActive(ROOM_ID)).toBeNull();
    expect(await repo.loadCommands(ROOM_ID)).toEqual([]);
    expect(await repo.listHistory()).toHaveLength(1);
    expect(await profiles.loadBound(bindingId)).toEqual(profile);
    expect(await profiles.listUnlocks(bindingId)).toEqual(unlocks);
    db.close();
  });

  it('awards verified series achievements without inventing rematch evidence', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-achievements');
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `havoc-multiplayer:${ROOM_ID}`;
    await profiles.bind(bindingId, 'p1');
    const winners = ['p1', 'p1', 'p1', 'p1'] as const;
    const series = buildVerifiedSeries(winners);
    await repo.saveActive(
      buildActiveState(ROOM_ID, {
        snapshot: { ...buildSnapshot(ROOM_ID), phase: 'championship', series },
      }),
    );
    for (const [index, game] of series.games.entries()) {
      await repo.saveResult(
        buildOutcome(ROOM_ID, game.gameNumber, game.homeParticipantId, winners[index] ?? 'p1', 7),
      );
    }
    await repo.complete(buildRecap(ROOM_ID, series));
    const unlocks = await profiles.listUnlocks(bindingId);
    expect(unlocks).toContain('bring-out-the-brooms');
    expect(unlocks).not.toContain('upset-of-the-year');
    expect(unlocks).not.toContain('dame-time');
    expect(unlocks).not.toContain('the-revenge-tour');
    const reveal = (await profiles.listAchievementReveals(bindingId)).find(
      (entry) => entry.id === 'bring-out-the-brooms',
    );
    expect(reveal?.evidence).not.toContain(ROOM_ID);
    const profile = await profiles.loadBound(bindingId);
    expect(profile?.games).toBe(4);
    expect(profile?.wins).toBe(4);
    db.close();
  });

  it('awards Dame Time when the verified Game 7 score is one point apart', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-dame-time');
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `havoc-multiplayer:${ROOM_ID}`;
    await profiles.bind(bindingId, 'p1');
    const winners = ['p1', 'p2', 'p1', 'p2', 'p1', 'p2', 'p1'] as const;
    const series = buildVerifiedSeries(winners);
    await repo.saveActive(
      buildActiveState(ROOM_ID, {
        snapshot: { ...buildSnapshot(ROOM_ID), phase: 'championship', series },
      }),
    );
    for (const [index, game] of series.games.entries()) {
      await repo.saveResult(
        buildOutcome(
          ROOM_ID,
          game.gameNumber,
          game.homeParticipantId,
          winners[index] ?? 'p1',
          index === 6 ? 1 : 7,
        ),
      );
    }
    await repo.complete(buildRecap(ROOM_ID, series));
    expect(await profiles.listUnlocks(bindingId)).toContain('dame-time');
    db.close();
  });

  it('requires the stored Game 7 result digest to match the verified game', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-dame-time-digest');
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `havoc-multiplayer:${ROOM_ID}`;
    await profiles.bind(bindingId, 'p1');
    const winners = ['p1', 'p2', 'p1', 'p2', 'p1', 'p2', 'p1'] as const;
    const series = buildVerifiedSeries(winners);
    await repo.saveActive(
      buildActiveState(ROOM_ID, {
        snapshot: { ...buildSnapshot(ROOM_ID), phase: 'championship', series },
      }),
    );
    for (const [index, game] of series.games.entries()) {
      await repo.saveResult(
        buildOutcome(
          ROOM_ID,
          game.gameNumber,
          game.homeParticipantId,
          winners[index] ?? 'p1',
          index === 6 ? 1 : 7,
          index === 6 ? 'f'.repeat(32) : undefined,
        ),
      );
    }
    await repo.complete(buildRecap(ROOM_ID, series));
    expect(await profiles.listUnlocks(bindingId)).not.toContain('dame-time');
    db.close();
  });

  it('rolls back the completion transaction when a write fails', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-rollback');
    await repo.saveActive(buildActiveState());
    await repo.appendCommands(ROOM_ID, [buildCommandEntry(ROOM_ID, 0)]);
    const spy = vi.spyOn(db.havocMultiplayerHistory, 'put').mockImplementation(() => {
      throw new Error('injected-havoc-multiplayer-write-failure');
    });
    await expect(repo.complete(buildRecap())).rejects.toThrow(
      'injected-havoc-multiplayer-write-failure',
    );
    spy.mockRestore();
    expect(await repo.loadActive(ROOM_ID)).not.toBeNull();
    expect(await repo.loadCommands(ROOM_ID)).toHaveLength(1);
    expect(await repo.loadCompleted(ROOM_ID)).toBeNull();
    expect(await repo.listHistory()).toEqual([]);
    db.close();
  });

  it('keeps two rooms isolated across every store', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-isolation');
    await repo.saveActive(buildActiveState(ROOM_ID));
    await repo.saveActive(buildActiveState(ROOM_ID_2));
    await repo.appendCommands(ROOM_ID, [buildCommandEntry(ROOM_ID, 0)]);
    await repo.appendCommands(ROOM_ID_2, [
      buildCommandEntry(ROOM_ID_2, 0),
      buildCommandEntry(ROOM_ID_2, 1),
    ]);
    await repo.saveResult(buildGameOutput(ROOM_ID, 1));
    await repo.saveResult(buildGameOutput(ROOM_ID_2, 1));
    await repo.saveResult(buildGameOutput(ROOM_ID_2, 2));
    await repo.complete(buildRecap(ROOM_ID));
    expect(await repo.loadActive(ROOM_ID)).toBeNull();
    expect((await repo.loadActive(ROOM_ID_2))?.snapshot.roomId as string).toBe(ROOM_ID_2);
    expect(await repo.loadCommands(ROOM_ID)).toEqual([]);
    expect(await repo.loadCommands(ROOM_ID_2)).toHaveLength(2);
    expect(await repo.loadResults(ROOM_ID)).toHaveLength(1);
    expect(await repo.loadResults(ROOM_ID_2)).toHaveLength(2);
    expect((await repo.listHistory()).map((entry) => entry.roomId)).toEqual([ROOM_ID]);
    expect(await repo.loadCompleted(ROOM_ID_2)).toBeNull();
    db.close();
  });

  it('lists history newest first', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-history');
    await db.havocMultiplayerHistory.bulkPut([
      {
        saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        recordId: 'hvm-older-room',
        roomId: 'older-room',
        championParticipantId: 'p1',
        wins: 4,
        completedAtIso: '2026-01-01T00:00:00.000Z',
      },
      {
        saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        recordId: 'hvm-newer-room',
        roomId: 'newer-room',
        championParticipantId: 'p2',
        wins: 4,
        completedAtIso: '2026-02-01T00:00:00.000Z',
      },
    ]);
    const history = await repo.listHistory();
    expect(history.map((entry) => entry.recordId)).toEqual(['hvm-newer-room', 'hvm-older-room']);
    db.close();
  });

  it('throws on corrupt stored records', async () => {
    const { db, repo } = createRepository('havoc-multiplayer-corrupt');
    await repo.saveActive(buildActiveState());
    const corruptActive = {
      ...buildActiveState(),
      saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      snapshot: { ...buildSnapshot(ROOM_ID), phase: 'not-a-phase' },
    };
    await db.havocMultiplayerActive.put(corruptActive as unknown as StoredHavocMultiplayerActive);
    await expect(repo.loadActive(ROOM_ID)).rejects.toThrow();
    const corruptRow = {
      saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      roomId: ROOM_ID,
      ordinal: 0,
      commandId: 'cmd-0',
      actorParticipantId: 'p3',
      payload: { kind: 'ready' },
      storedAtIso: '2026-01-01T00:00:00.000Z',
    };
    await db.havocMultiplayerCommands.put(
      corruptRow as unknown as StoredHavocMultiplayerCommandRow,
    );
    await expect(repo.loadCommands(ROOM_ID)).rejects.toThrow();
    db.close();
  });
});
