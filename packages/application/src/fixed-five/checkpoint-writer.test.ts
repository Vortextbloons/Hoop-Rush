import { describe, expect, it } from 'bun:test';
import {
  defaultFixedFiveVersionLocks,
  idSchema,
  playerIdSchema,
  seedSchema,
  type FixedFiveRoomSnapshot,
} from '@hoop-rush/data-contracts';
import { FixedFiveCheckpointWriter } from './checkpoint-writer.ts';

function snapshot(overrides: Partial<FixedFiveRoomSnapshot> = {}): FixedFiveRoomSnapshot {
  return {
    roomId: idSchema.parse('room-1'),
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
    phase: 'lobby',
    revision: 1,
    commandCount: 0,
    digest: null,
    members: [
      {
        participantId: 'p1',
        online: true,
        ready: false,
        picksCommitted: 0,
        locked: false,
        nextGameReady: null,
        lastSeenAt: null,
      },
      {
        participantId: 'p2',
        online: false,
        ready: false,
        picksCommitted: 0,
        locked: false,
        nextGameReady: null,
        lastSeenAt: null,
      },
    ],
    rootSeed: seedSchema.parse('a'.repeat(16)),
    deadline: null,
    series: null,
    broadcast: null,
    seasonBroadcast: null,
    resultDigest: null,
    confirmedDigest: null,
    successorRoomId: null,
    expiresAt: '2027-01-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function clone(value: FixedFiveRoomSnapshot): FixedFiveRoomSnapshot {
  return JSON.parse(JSON.stringify(value)) as FixedFiveRoomSnapshot;
}

function createWriter() {
  const saves: Array<{ snapshot: FixedFiveRoomSnapshot; cursor: number }> = [];
  const repository = {
    appendCommand: () => Promise.resolve(),
    saveActiveSnapshot: (saved: FixedFiveRoomSnapshot, cursor: number) => {
      saves.push({ snapshot: saved, cursor });
      return Promise.resolve();
    },
  };
  return { writer: new FixedFiveCheckpointWriter(repository), saves, repository };
}

const current = () => true;

describe('FixedFiveCheckpointWriter.saveSnapshot', () => {
  it('saves once for identical content in a fresh object and for the same reference', async () => {
    const { writer, saves } = createWriter();
    const first = snapshot();

    expect(await writer.saveSnapshot(first, 0, current)).toBe(true);
    expect(await writer.saveSnapshot(first, 0, current)).toBe(true);
    expect(await writer.saveSnapshot(clone(first), 0, current)).toBe(true);
    expect(saves).toHaveLength(1);
    expect(saves[0]?.cursor).toBe(0);
  });

  it('saves again when the cursor or any mutable snapshot field changes', async () => {
    const { writer, saves } = createWriter();
    const base = snapshot({
      deadline: {
        roomId: idSchema.parse('room-1'),
        cursor: 'd1',
        participantId: 'p1',
        deadlineAt: '2026-12-29T00:00:00.000Z',
        fallback: {
          kind: 'timeout-autopick',
          playerId: playerIdSchema.parse('player-1'),
          slotIndex: 0,
          pickOrdinal: 0,
          seedPath: 'path',
        },
        pickOrdinal: 0,
      },
      series: {
        games: [{ gameNumber: 1, homeParticipantId: 'p1', awayParticipantId: 'p2', winner: 'p1' }],
        p1Wins: 1,
        p2Wins: 0,
        currentGameNumber: 2,
        champion: null,
      },
      broadcast: {
        gameNumber: 1,
        startedAtIso: '2026-12-29T00:00:00.000Z',
        durationMs: 10_000,
      },
      seasonBroadcast: { eligibleGameNumbers: [1, 2], lastCompletedGameNumber: 1 },
    });

    expect(await writer.saveSnapshot(base, 1, current)).toBe(true);
    expect(await writer.saveSnapshot(clone(base), 2, current)).toBe(true);
    expect(saves).toHaveLength(2);

    const mutations: FixedFiveRoomSnapshot[] = [
      { ...clone(base), revision: 2 },
      { ...clone(base), phase: 'drafting' },
      {
        ...clone(base),
        members: base.members.map((member, index) =>
          index === 0 ? { ...member, ready: true } : member,
        ),
      },
      {
        ...clone(base),
        deadline:
          base.deadline === null
            ? null
            : {
                ...base.deadline,
                fallback:
                  base.deadline.fallback?.kind === 'timeout-autopick'
                    ? { ...base.deadline.fallback, playerId: playerIdSchema.parse('player-2') }
                    : base.deadline.fallback,
              },
      },
      {
        ...clone(base),
        series:
          base.series === null
            ? null
            : {
                ...base.series,
                games: base.series.games.map((game) => ({ ...game, winner: 'p2' as const })),
              },
      },
      {
        ...clone(base),
        broadcast: base.broadcast === null ? null : { ...base.broadcast, gameNumber: 2 },
      },
      {
        ...clone(base),
        seasonBroadcast:
          base.seasonBroadcast === null
            ? null
            : { ...base.seasonBroadcast, lastCompletedGameNumber: 2 },
      },
      {
        ...clone(base),
        settings: {
          ...base.settings,
          versions: { ...base.settings.versions, dataVersion: 'data-v2' },
        },
      },
      { ...clone(base), successorRoomId: idSchema.parse('room-2') },
    ];

    for (const mutated of mutations) {
      const before = saves.length;
      expect(await writer.saveSnapshot(mutated, 2, current)).toBe(true);
      expect(saves).toHaveLength(before + 1);
    }
  });

  it('retries after a failed save instead of remembering the key', async () => {
    const saves: FixedFiveRoomSnapshot[] = [];
    let fail = true;
    const writer = new FixedFiveCheckpointWriter({
      appendCommand: () => Promise.resolve(),
      saveActiveSnapshot: (saved) => {
        if (fail) return Promise.reject(new Error('storage unavailable'));
        saves.push(saved);
        return Promise.resolve();
      },
    });
    const room = snapshot();

    expect(await writer.saveSnapshot(room, 0, current)).toBe(false);
    expect(writer.getError()).toContain('storage unavailable');

    fail = false;
    expect(await writer.saveSnapshot(room, 0, current)).toBe(true);
    expect(writer.getError()).toBeNull();
    expect(saves).toHaveLength(1);
    expect(await writer.saveSnapshot(clone(room), 0, current)).toBe(true);
    expect(saves).toHaveLength(1);
  });
});
