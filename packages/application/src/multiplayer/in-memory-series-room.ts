import type { CommandRejectionCodes, SafeParsedSchema } from './command-admission.ts';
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

export { createRoomCommandRouter, type InMemoryCommandRoom } from './in-memory-room-runtime.ts';
