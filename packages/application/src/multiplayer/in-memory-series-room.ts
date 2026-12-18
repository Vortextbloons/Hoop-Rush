import type { SafeParsedSchema } from './command-admission.ts';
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
  };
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
