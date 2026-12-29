import { describe, expect, it } from 'bun:test';
import {
  broadcastReadiness,
  hasMatchingReceiptPair,
  membersReadyForGame,
  ORDINAL_ROOM_REJECTION_CODES,
} from './in-memory-series-room.ts';
import {
  cursorTimeoutCommandId,
  ordinalTimeoutCommandId,
  withMemberPatch,
} from './in-memory-transport-support.ts';

describe('shared in-memory series room helpers', () => {
  it('pins the ordinal-room rejection spellings', () => {
    expect(ORDINAL_ROOM_REJECTION_CODES).toEqual({
      'invalid-command-id': 'illegal-move',
      'payload-too-large': 'payload-too-large',
      'actor-mismatch': 'membership',
      'payload-mismatch': 'duplicate-command',
      'stale-revision': 'stale-revision',
      'illegal-payload': 'illegal-move',
    });
  });

  it('requires two distinct receipt digests for the same result', () => {
    const receipts = new Map([
      ['r1', { resultDigest: 'd1', receiptDigest: 'h1' }],
      ['r2', { resultDigest: 'd1', receiptDigest: 'h1' }],
      ['r3', { resultDigest: 'd2', receiptDigest: 'h3' }],
    ]);
    expect(hasMatchingReceiptPair(receipts, 'missing')).toBe(false);
    expect(hasMatchingReceiptPair(receipts, 'r1')).toBe(false);
    receipts.set('r4', { resultDigest: 'd1', receiptDigest: 'h4' });
    expect(hasMatchingReceiptPair(receipts, 'r1')).toBe(true);
    expect(hasMatchingReceiptPair(receipts, 'r3')).toBe(false);
  });

  it('distinguishes ready, auto-start, and blocked broadcasts', () => {
    const base = { nowMs: 100_000, updatedAtMs: 0, idleMs: 60_000 };
    expect(broadcastReadiness({ ...base, readyCount: 2, auto: undefined })).toBe('ready');
    expect(broadcastReadiness({ ...base, readyCount: 1, auto: true })).toBe('auto');
    expect(broadcastReadiness({ ...base, readyCount: 1, auto: false })).toBe('blocked');
    expect(
      broadcastReadiness({
        readyCount: 1,
        auto: true,
        nowMs: 59_999,
        updatedAtMs: 0,
        idleMs: 60_000,
      }),
    ).toBe('blocked');
    expect(
      broadcastReadiness({
        readyCount: 1,
        auto: true,
        nowMs: 60_000,
        updatedAtMs: 0,
        idleMs: 60_000,
      }),
    ).toBe('auto');
  });

  it('marks every member ready without mutating the input', () => {
    const members: Array<{ participantId: 'p1' | 'p2'; nextGameReady: number | null }> = [
      { participantId: 'p1', nextGameReady: 1 },
      { participantId: 'p2', nextGameReady: null },
    ];
    expect(membersReadyForGame(members, 3)).toEqual([
      { participantId: 'p1', nextGameReady: 3 },
      { participantId: 'p2', nextGameReady: 3 },
    ]);
    expect(members[0]?.nextGameReady).toBe(1);
  });

  it('patches one member and builds timeout command ids', () => {
    const snapshot = {
      roomId: 'room-1',
      members: [
        { participantId: 'p1' as const, online: true },
        { participantId: 'p2' as const, online: false },
      ],
    };
    expect(withMemberPatch(snapshot, 'p2', { online: true }).members).toEqual([
      { participantId: 'p1', online: true },
      { participantId: 'p2', online: true },
    ]);
    expect(ordinalTimeoutCommandId('t2', 2)).toBe('timeout-t2-2');
    expect(cursorTimeoutCommandId('t2')).toBe('timeout-t2');
  });
});
