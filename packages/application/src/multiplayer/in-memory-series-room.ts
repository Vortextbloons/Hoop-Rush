import type {
  AcceptedCommandIdentity,
  CommandAdmissionReason,
  CommandRejectionCodes,
  SafeParsedSchema,
} from './command-admission.ts';
import { decideCommandAdmission, rememberAcceptedCommand } from './command-admission.ts';
import { roomError } from './in-memory-room-store.ts';
import type { SeriesParticipantId } from './series-coordinator.ts';

export interface InMemoryGameProposal {
  gameNumber: number;
  resultDigest: string;
  tapeDigest: string;
  inputDigest: string;
  winner: SeriesParticipantId;
}

export interface InMemoryGameConfirmation {
  gameNumber: number;
  resultDigest: string;
  verified: boolean;
  inputDigest?: string;
  tapeDigest?: string;
}

export interface InMemoryGameVotes {
  proposals: Partial<Record<SeriesParticipantId, InMemoryGameProposal>>;
  confirmations: Partial<Record<SeriesParticipantId, InMemoryGameConfirmation>>;
}

export function emptyGameVotes(): InMemoryGameVotes {
  return { proposals: {}, confirmations: {} };
}

export function recordGameProposal(
  votes: InMemoryGameVotes,
  actor: SeriesParticipantId,
  payload: InMemoryGameProposal,
): void {
  votes.proposals[actor] = {
    gameNumber: payload.gameNumber,
    resultDigest: payload.resultDigest,
    tapeDigest: payload.tapeDigest,
    inputDigest: payload.inputDigest,
    winner: payload.winner,
  };
}

export function recordGameConfirmation(
  votes: InMemoryGameVotes,
  actor: SeriesParticipantId,
  payload: InMemoryGameConfirmation,
): void {
  votes.confirmations[actor] = {
    gameNumber: payload.gameNumber,
    resultDigest: payload.resultDigest,
    verified: payload.verified,
    ...(payload.inputDigest === undefined ? {} : { inputDigest: payload.inputDigest }),
    ...(payload.tapeDigest === undefined ? {} : { tapeDigest: payload.tapeDigest }),
  };
}

/**
 * Rejection spellings shared by the ordinal-numbered rooms (Fixed Five and
 * Draft Duel). Invalid identities fail their full-envelope check as
 * `illegal-move`, and a duplicate command ID replays the original receipt
 * regardless of actor or payload, so the actor/payload mismatch rows are
 * currently unreachable; they are kept here so normalization stays in one
 * place when the modes converge.
 */
export const ORDINAL_ROOM_REJECTION_CODES: CommandRejectionCodes = {
  'invalid-command-id': 'illegal-move',
  'payload-too-large': 'payload-too-large',
  'actor-mismatch': 'membership',
  'payload-mismatch': 'duplicate-command',
  'stale-revision': 'stale-revision',
  'illegal-payload': 'illegal-move',
};

/**
 * The receipt that completes a series room, or null when completion is not
 * allowed: the room must be in the completion phase, the receipt must be
 * stored, and a second receipt must confirm the same result digest.
 */
export function pairCompletionReceipt<
  Receipt extends { resultDigest: string; receiptDigest: string },
>(
  record: {
    snapshot: { phase: string };
    receipts: ReadonlyMap<string, Receipt>;
  },
  receiptId: string,
  completionPhase: string,
): Receipt | null {
  if (record.snapshot.phase !== completionPhase) return null;
  const receipt = record.receipts.get(receiptId);
  if (!receipt || !hasMatchingReceiptPair(record.receipts, receiptId)) return null;
  return receipt;
}

export function hasMatchingReceiptPair(
  receipts: ReadonlyMap<string, { resultDigest: string; receiptDigest: string }>,
  receiptId: string,
): boolean {
  const receipt = receipts.get(receiptId);
  if (!receipt) return false;
  const digests = new Set<string>();
  for (const entry of receipts.values()) {
    if (entry.resultDigest === receipt.resultDigest) digests.add(entry.receiptDigest);
  }
  return digests.size >= 2;
}

export type BroadcastReadiness = 'ready' | 'auto' | 'blocked';

export function broadcastReadiness(input: {
  readyCount: number;
  auto: boolean | undefined;
  nowMs: number;
  updatedAtMs: number;
  idleMs: number;
}): BroadcastReadiness {
  if (input.readyCount >= 2) return 'ready';
  return input.auto === true && input.nowMs - input.updatedAtMs >= input.idleMs
    ? 'auto'
    : 'blocked';
}

export function membersReadyForGame<Member extends { nextGameReady: number | null }>(
  members: readonly Member[],
  gameNumber: number,
): Member[] {
  return members.map((member) => ({ ...member, nextGameReady: gameNumber }));
}

export function verifiedGameResult(
  votes: InMemoryGameVotes,
): { gameNumber: number; resultDigest: string } | null {
  const p1 = votes.confirmations.p1;
  const p2 = votes.confirmations.p2;
  if (
    !p1 ||
    !p2 ||
    p1.gameNumber !== p2.gameNumber ||
    p1.resultDigest !== p2.resultDigest ||
    !p1.verified ||
    !p2.verified
  ) {
    return null;
  }
  return { gameNumber: p1.gameNumber, resultDigest: p1.resultDigest };
}

export interface InMemoryFallbackCommitment<Payload> {
  cursor: string;
  participantId: SeriesParticipantId;
  pickOrdinal: number;
  payload: Payload;
}

export function autopickFallback<Payload extends { kind: string }>(input: {
  cursor: string;
  payload: unknown;
  deadline: { participantId: SeriesParticipantId; pickOrdinal: number };
  payloadSchema: SafeParsedSchema<Payload>;
}): InMemoryFallbackCommitment<Payload> {
  const parsed = input.payloadSchema.safeParse(input.payload);
  if (
    !parsed.success ||
    parsed.data.kind !== 'timeout-autopick' ||
    ('pickOrdinal' in parsed.data ? parsed.data.pickOrdinal : undefined) !==
      input.deadline.pickOrdinal
  ) {
    throw roomError(
      'commit-fallback: payload must match the deadline autopick',
      'illegal-move',
      false,
    );
  }
  return {
    cursor: input.cursor,
    participantId: input.deadline.participantId,
    pickOrdinal: input.deadline.pickOrdinal,
    payload: parsed.data,
  };
}

export interface InMemoryCommandRoom<
  TSnapshot extends { roomId: string; revision: number },
  TCommand,
> {
  snapshot: TSnapshot;
  commands: TCommand[];
  commandRevisions: number[];
  commandIds: Set<string>;
  payloadHashes: Map<string, string>;
  updatedAt: number;
}

type InMemoryOutboundCommand<TCommandId extends string, TParticipantId extends string> = {
  schemaVersion?: number;
  roomId: string;
  commandId: TCommandId;
  actorParticipantId: TParticipantId;
  payload: unknown;
  ordinal?: number;
  expectedRevision?: number;
};

export function createRoomCommandRouter<
  TSnapshot extends { roomId: string; revision: number },
  TParticipantId extends string,
  TCommandId extends string,
  TCommand extends { commandId: string },
  TPayload,
  TOutReceipt,
  TRejectionCode extends string,
  TRecord extends InMemoryCommandRoom<TSnapshot, TCommand>,
>(options: {
  store: { require(roomId: string): TRecord; emit(record: TRecord): void };
  clock: () => number;
  commandIdSchema: SafeParsedSchema<TCommandId>;
  accepted: (record: TRecord) => readonly AcceptedCommandIdentity[];
  admissionOrdinal?: (
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>,
  ) => number | undefined;
  payloadSchema: (
    record: TRecord,
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>,
  ) => SafeParsedSchema<TPayload>;
  codes: CommandRejectionCodes<TRejectionCode>;
  maxPayloadBytes?: number;
  rejectionReceipt: (record: TRecord, commandId: TCommandId, code: TRejectionCode) => TOutReceipt;
  acceptedReceipt: (
    record: TRecord,
    commandId: TCommandId,
    ordinal: number | undefined,
    revision: number,
  ) => TOutReceipt;
  onAdmissionRejected?: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    reason: CommandAdmissionReason;
    code: TRejectionCode;
  }) => TOutReceipt | null;
  applyPayload: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    commandId: TCommandId;
    actor: TParticipantId;
    payload: TPayload;
    payloadHash: string;
    ordinal: number;
  }) => TRejectionCode | null;
  buildCommand: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    commandId: TCommandId;
    actor: TParticipantId;
    payload: TPayload;
    ordinal: number;
  }) => TCommand;
  updateSnapshot: (input: { record: TRecord; command: TCommand; revision: number }) => TSnapshot;
  afterSnapshot?: (input: { record: TRecord; command: TCommand; revision: number }) => void;
  afterAccepted?: (input: { record: TRecord; command: TCommand; revision: number }) => void;
}): (command: InMemoryOutboundCommand<TCommandId, TParticipantId>) => TOutReceipt {
  return (command) => {
    const record = options.store.require(command.roomId);
    const admission = decideCommandAdmission({
      commandId: command.commandId,
      actor: command.actorParticipantId,
      payload: command.payload,
      expectedRevision: command.expectedRevision,
      revision: record.snapshot.revision,
      ordinal: options.admissionOrdinal?.(command),
      accepted: options.accepted(record),
      payloadHashOf: (id) => record.payloadHashes.get(id),
      payloadSchema: options.payloadSchema(record, command),
      commandIdSchema: options.commandIdSchema,
      codes: options.codes,
      ...(options.maxPayloadBytes === undefined
        ? {}
        : { maxPayloadBytes: options.maxPayloadBytes }),
    });
    if (admission.kind === 'rejected') {
      const special = options.onAdmissionRejected?.({
        record,
        command,
        reason: admission.reason,
        code: admission.code,
      });
      if (special !== null && special !== undefined) return special;
      return options.rejectionReceipt(record, command.commandId, admission.code);
    }
    if (admission.kind === 'replayed') {
      return options.acceptedReceipt(
        record,
        admission.commandId,
        admission.ordinal ?? -1,
        record.snapshot.revision,
      );
    }
    const ordinal = record.commands.length;
    const rejection = options.applyPayload({
      record,
      command,
      commandId: admission.commandId,
      actor: command.actorParticipantId,
      payload: admission.payload,
      payloadHash: admission.payloadHash,
      ordinal,
    });
    if (rejection !== null) {
      return options.rejectionReceipt(record, admission.commandId, rejection);
    }
    const stored = options.buildCommand({
      record,
      command,
      commandId: admission.commandId,
      actor: command.actorParticipantId,
      payload: admission.payload,
      ordinal,
    });
    const revision = record.snapshot.revision + 1;
    record.commands.push(stored);
    record.commandRevisions.push(revision);
    rememberAcceptedCommand(record, admission.commandId, admission.payloadHash);
    record.snapshot = options.updateSnapshot({ record, command: stored, revision });
    options.afterSnapshot?.({ record, command: stored, revision });
    record.updatedAt = options.clock();
    options.afterAccepted?.({ record, command: stored, revision });
    options.store.emit(record);
    return options.acceptedReceipt(record, admission.commandId, ordinal, revision);
  };
}
