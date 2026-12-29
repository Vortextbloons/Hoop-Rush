import { z } from 'zod';
import { idSchema } from './ids.ts';
import { boundedString64Schema, nonnegativeIntegerSchema } from './schema-primitives.ts';

export const roomParticipantIdSchema = z.enum(['p1', 'p2']);
export type RoomParticipantId = z.infer<typeof roomParticipantIdSchema>;

export const roomCodeSchema = z.string().regex(/^[0-9]{4}$/);

export const roomMembershipSchema = z.object({
  roomId: idSchema,
  participantId: roomParticipantIdSchema,
  code: roomCodeSchema,
});

export function roomDeadlineSchema<Fallback extends z.ZodTypeAny>(fallbackSchema: Fallback) {
  return z.object({
    roomId: idSchema,
    cursor: z.string().min(1).max(128),
    participantId: roomParticipantIdSchema,
    deadlineAt: z.string().min(1).max(64),
    fallback: fallbackSchema.nullable(),
    pickOrdinal: nonnegativeIntegerSchema,
  });
}

export function roomBroadcastSchema(maxGameNumber: number) {
  return z.object({
    gameNumber: z.number().int().min(1).max(maxGameNumber),
    startedAtIso: z.string().min(1).max(64),
    durationMs: z.number().int().positive(),
  });
}

export const roomSeriesGameSchema = z.object({
  gameNumber: z.number().int().min(1).max(7),
  homeParticipantId: roomParticipantIdSchema,
  awayParticipantId: roomParticipantIdSchema,
  winner: roomParticipantIdSchema,
});

export const receiptDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const roomMemberBaseShape = {
  participantId: roomParticipantIdSchema,
  online: z.boolean(),
  ready: z.boolean(),
};

export function stringVersionLockFields<const Keys extends string>(keys: readonly Keys[]) {
  return Object.fromEntries(keys.map((key) => [key, boundedString64Schema])) as {
    [Key in Keys]: typeof boundedString64Schema;
  };
}

export function stringVersionLocksSchema<const Keys extends string>(keys: readonly Keys[]) {
  return z.object(stringVersionLockFields(keys));
}

export const rematchRequestPayloadSchema = z.object({
  kind: z.literal('rematch-request'),
});
export const rematchConfirmPayloadSchema = z.object({
  kind: z.literal('rematch-confirm'),
});
export const leavePayloadSchema = z.object({
  kind: z.literal('leave'),
});

export interface SharedRoomTransport<
  Snapshot,
  Membership,
  Phase,
  CreateInput,
  Payload,
  VerificationReceipt,
  CommandReceipt,
> {
  create(
    settings: CreateInput,
  ): Promise<{ snapshot: Snapshot; code: string; membership: Membership }>;
  preview(code: string): Promise<Snapshot>;
  join(code: string): Promise<{ snapshot: Snapshot; membership: Membership }>;
  resume(roomId: string): Promise<{ snapshot: Snapshot; membership: Membership }>;
  subscribe(
    roomId: string,
    handler: () => void,
    onError?: (error: Error) => void,
  ): { unsubscribe: () => void };
  verificationChallenge(roomId: string): Promise<string>;
  submitVerification(
    roomId: string,
    receipt: VerificationReceipt,
    expectedRevision?: number,
  ): Promise<{ receiptId: string; revision: number }>;
  commitFallback(
    roomId: string,
    cursor: string,
    payload: Payload,
    expectedRevision?: number,
  ): Promise<{ stored: boolean; revision: number }>;
  resolveTimeout(roomId: string): Promise<CommandReceipt | null>;
  removeGuest(roomId: string, targetParticipantId: RoomParticipantId): Promise<Snapshot>;
  leave(roomId: string, participantId: RoomParticipantId): Promise<void>;
  rematch(roomId: string): Promise<{ snapshot: Snapshot; code: string }>;
  complete(roomId: string, receiptId: string): Promise<{ completed: boolean; phase: Phase }>;
  fail(roomId: string): Promise<{ failed: boolean; phase: Phase }>;
}
