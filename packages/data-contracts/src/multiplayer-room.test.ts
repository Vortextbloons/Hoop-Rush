import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import {
  draftDuelDeadlineSchema,
  draftDuelRoomMembershipSchema,
  draftDuelVersionLocksSchema,
  fixedFiveBroadcastSchema,
  fixedFiveDeadlineSchema,
  fixedFiveParticipantIdSchema,
  fixedFiveRoomCodeSchema,
  fixedFiveRoomMembershipSchema,
  fixedFiveVersionLocksSchema,
  havocMultiplayerParticipantIdSchema,
  havocMultiplayerRoomMembershipSchema,
  havocMultiplayerVersionLocksSchema,
  contentHashSchema,
  idSchema,
} from '@hoop-rush/data-contracts';
import {
  leavePayloadSchema,
  receiptDigestSchema,
  roomBroadcastSchema,
  roomDeadlineSchema,
  roomMembershipSchema,
  roomParticipantIdSchema,
} from './multiplayer-room.ts';

const HASH = 'a'.repeat(64);

describe('shared multiplayer room contracts', () => {
  it('aliases one participant, code, and membership schema across modes', () => {
    expect(fixedFiveParticipantIdSchema).toBe(roomParticipantIdSchema);
    expect(havocMultiplayerParticipantIdSchema).toBe(roomParticipantIdSchema);
    expect(fixedFiveRoomCodeSchema.safeParse('1234').success).toBe(true);
    expect(fixedFiveRoomCodeSchema.safeParse('12a4').success).toBe(false);
    expect(fixedFiveRoomMembershipSchema).toBe(roomMembershipSchema);
    expect(draftDuelRoomMembershipSchema).toBe(roomMembershipSchema);
    expect(havocMultiplayerRoomMembershipSchema).toBe(roomMembershipSchema);
    expect(
      roomMembershipSchema.parse({ roomId: 'room-1', participantId: 'p2', code: '4321' }),
    ).toEqual({ roomId: idSchema.parse('room-1'), participantId: 'p2', code: '4321' });
  });

  it('builds deadline and broadcast schemas with mode payloads and ranges', () => {
    const payload = z.object({ kind: z.literal('timeout-autopick') });
    const deadline = roomDeadlineSchema(payload);
    expect(
      deadline.parse({
        roomId: 'room-1',
        cursor: 't0',
        participantId: 'p1',
        deadlineAt: '2026-01-01T00:00:00.000Z',
        fallback: null,
        pickOrdinal: 0,
      }).cursor,
    ).toBe('t0');
    expect(fixedFiveDeadlineSchema).toBeDefined();
    expect(draftDuelDeadlineSchema).toBeDefined();
    expect(fixedFiveDeadlineSchema.shape.participantId).toBe(roomParticipantIdSchema);
    expect(
      roomBroadcastSchema(82).parse({ gameNumber: 82, startedAtIso: 'x', durationMs: 1 })
        .gameNumber,
    ).toBe(82);
    expect(
      roomBroadcastSchema(82).safeParse({ gameNumber: 83, startedAtIso: 'x', durationMs: 1 })
        .success,
    ).toBe(false);
    expect(fixedFiveBroadcastSchema.shape.gameNumber).toBeDefined();
    expect(receiptDigestSchema.safeParse(HASH).success).toBe(true);
    expect(receiptDigestSchema.safeParse('xyz').success).toBe(false);
    expect(leavePayloadSchema.parse({ kind: 'leave' })).toEqual({ kind: 'leave' });
  });

  it('keeps string version locks bounded at 1..64 characters', () => {
    const ff = fixedFiveVersionLocksSchema.parse({
      dataVersion: 'd',
      ratingVersion: 'r',
      positionNormalizationVersion: 'p',
      engineVersion: 'e',
      bracketVersion: 'b',
      scheduleVersion: 's',
      seedDerivationVersion: 'seed',
      classicRollVersion: 'c',
      profileVersion: 'profile',
      multiplayerVersion: 'm',
      autopickVersion: 'a',
    });
    expect(ff.scheduleVersion).toBe('s');
    expect(fixedFiveVersionLocksSchema.safeParse({ ...ff, dataVersion: '' }).success).toBe(false);
    expect(
      fixedFiveVersionLocksSchema.safeParse({ ...ff, dataVersion: 'x'.repeat(65) }).success,
    ).toBe(false);

    const dd = draftDuelVersionLocksSchema.parse({
      dataVersion: 'd',
      ratingsVersion: 'r',
      catalogVersion: 'c',
      catalogHash: HASH,
      playerVersionIdVersion: 'pv',
      positionNormalizationVersion: 'pos',
      engineVersion: 'e',
      profileVersion: 'profile',
      seedDerivationVersion: 'seed',
      multiplayerVersion: 'm',
      autopickVersion: 'a',
    });
    expect(dd.catalogHash).toBe(contentHashSchema.parse(HASH));
    expect(draftDuelVersionLocksSchema.safeParse({ ...dd, catalogHash: 'nope' }).success).toBe(
      false,
    );

    const havoc = havocMultiplayerVersionLocksSchema.shape;
    expect(havoc.engineVersion.safeParse('e').success).toBe(true);
    expect(havoc.engineVersion.safeParse('').success).toBe(false);
  });
});
