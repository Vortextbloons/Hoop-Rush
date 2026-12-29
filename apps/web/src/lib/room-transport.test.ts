import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import { commandIdSchema, idSchema } from '@hoop-rush/data-contracts';
import {
  decodeMemberPair,
  decodeOrdinalPreview,
  decodeOrdinalRoomDeadline,
  makeOrdinalReceipt,
  makeTimeoutReceipt,
  previewTimestamps,
  readyGameFromRow,
  readyGameOrNull,
} from './room-transport.js';

describe('shared room row decoding', () => {
  it('pairs members by seat with fallbacks for missing rows', () => {
    const fallback = (participantId: 'p1' | 'p2') => ({ participantId, ready: false });
    const members = decodeMemberPair(
      [{ seat: 'p2', ready: true }],
      (row) =>
        row.seat === 'p1' || row.seat === 'p2'
          ? { participantId: row.seat, ready: row.ready }
          : null,
      fallback,
    );
    expect(members).toEqual([
      { participantId: 'p1', ready: false },
      { participantId: 'p2', ready: true },
    ]);
  });

  it('preserves each mode ready-game decoding', () => {
    expect(readyGameFromRow(3, 7)).toBe(3);
    expect(readyGameFromRow(0, 7)).toBeNull();
    expect(readyGameFromRow(8, 7)).toBeNull();
    expect(readyGameFromRow(null, 7)).toBeNull();
    expect(readyGameOrNull(0)).toBeNull();
    expect(readyGameOrNull(5)).toBe(5);
  });

  it('decodes ordinal-room deadlines with lobby defaults and rejects bad fallbacks to null', () => {
    const fallbackSchema = z.object({ kind: z.literal('ready') });
    const base = {
      roomId: idSchema.parse('room-1'),
      deadlineAt: '2026-01-01T00:00:00.000Z',
      cursor: null,
      participant: 'p2',
      fallback: { kind: 'ready' },
      pickOrdinal: null,
      fallbackSchema,
      participantOf: (value: string | null): 'p1' | 'p2' => (value === 'p2' ? 'p2' : 'p1'),
    };
    expect(decodeOrdinalRoomDeadline(base)).toEqual({
      roomId: idSchema.parse('room-1'),
      cursor: 'lobby',
      participantId: 'p2',
      deadlineAt: '2026-01-01T00:00:00.000Z',
      fallback: { kind: 'ready' },
      pickOrdinal: 0,
    });
    expect(decodeOrdinalRoomDeadline({ ...base, participant: 'other' })?.participantId).toBe('p1');
    expect(decodeOrdinalRoomDeadline({ ...base, fallback: { kind: 'nope' } })?.fallback).toBeNull();
    expect(decodeOrdinalRoomDeadline({ ...base, deadlineAt: null })).toBeNull();
  });

  it('fills preview timestamps only when the server omits them', () => {
    const now = () => Date.parse('2026-01-01T00:00:00.000Z');
    expect(previewTimestamps({ expiresAt: null, createdAt: null }, now)).toEqual({
      expiresAt: '2026-01-01T00:15:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(
      previewTimestamps(
        { expiresAt: '2026-02-01T00:00:00.000Z', createdAt: '2026-01-15T00:00:00.000Z' },
        now,
      ),
    ).toEqual({ expiresAt: '2026-02-01T00:00:00.000Z', createdAt: '2026-01-15T00:00:00.000Z' });
  });

  it('keeps ordinal receipt command-id preference per mode', () => {
    const commandId = commandIdSchema.parse('cmd-local');
    const result = {
      accepted: true,
      ordinal: 4,
      revision: 5,
      rejectionCode: undefined,
      commandId: 'cmd-server',
    };
    expect(makeOrdinalReceipt('room-1', result, commandId, false).commandId).toBe(commandId);
    expect(makeOrdinalReceipt('room-1', result, commandId, true).commandId).toBe(
      commandIdSchema.parse('cmd-server'),
    );
    expect(
      makeOrdinalReceipt('room-1', { ...result, commandId: undefined }, commandId, true),
    ).toEqual({
      roomId: idSchema.parse('room-1'),
      commandId,
      ordinal: 4,
      accepted: true,
      rejectionCode: null,
      revision: 5,
    });
  });

  it('decodes the shared ordinal preview fields with a lobby phase fallback', () => {
    const codeSchema = {
      parse: (value: string) => value,
      safeParse: (value: string) => ({ success: true as const, data: value }),
    };
    const preview = decodeOrdinalPreview({
      code: '1234',
      record: {
        room_id: 'room-1',
        revision: 3,
        expires_at: '2026-02-01T00:00:00.000Z',
        created_at: '2026-01-15T00:00:00.000Z',
      },
      codeSchema,
      parsePhase: (value) => value,
      members: [{ participantId: 'p1' as const }, { participantId: 'p2' as const }],
    });
    expect(preview).toEqual({
      roomId: idSchema.parse('room-1'),
      code: '1234',
      codeActive: true,
      phase: 'lobby',
      revision: 3,
      commandCount: 0,
      members: [{ participantId: 'p1' }, { participantId: 'p2' }],
      expiresAt: '2026-02-01T00:00:00.000Z',
      createdAt: '2026-01-15T00:00:00.000Z',
    });
  });

  it('forces the Fixed Five timeout ordinal only when asked', () => {
    const timeout = {
      roomId: idSchema.parse('room-1'),
      commandId: commandIdSchema.parse('timeout-cmd'),
      ordinal: 7,
      revision: 3,
    };
    expect(makeTimeoutReceipt(timeout)).toEqual({
      ...timeout,
      accepted: true,
      rejectionCode: null,
    });
    expect(makeTimeoutReceipt(timeout, -1).ordinal).toBe(-1);
  });
});
