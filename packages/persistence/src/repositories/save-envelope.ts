import type { Table } from 'dexie';
import { canonicalEquals, getParsedRecord, parseVersionedRecord } from './support.ts';
import type { ParseableSchema } from './support.ts';

/**
 * Shared save-commit mechanics.
 *
 * Milestone 4 of `spec/refactors/shared-mode-infrastructure.md`.
 *
 * This module owns the *order* and *preconditions* of a save commit, not the
 * contents. Every mode does the same four things before writing anything:
 *
 *   1. read the stored record and replay it when it matches exactly;
 *   2. refuse a reused identity with a different payload;
 *   3. refuse a write based on a stale durable head;
 *   4. write the state, artifacts, and receipt together.
 *
 * What deliberately stays in each repository:
 *
 *   - the table set, including profile tables for atomic awards;
 *   - artifact shape (Havoc: game + tape + comparison + report; Cap Rush:
 *     game/playoff/league/report + playback evidence);
 *   - the replay match test (Havoc also compares an outcome digest);
 *   - Cap Rush's pending-playback gate, which has no Havoc equivalent.
 *
 * The spec is explicit that a common envelope must not make these artifacts
 * interchangeable, and that the transaction must not hide its scope behind an
 * arbitrary callback. Every function here takes an explicit table list.
 */

/** Durable head used by compare-and-swap advances: a revision, slot, or length. */
export type AdvanceHead = number | string | null;

/** Classification of an attempt to advance a durable save head. */
export type AdvanceDecision<Result> =
  /** Nothing with this identity is stored and the durable head matches. */
  | { readonly kind: 'new' }
  /** The same payload and result are already committed; return the stored result. */
  | { readonly kind: 'replayed'; readonly result: Result }
  /** A different payload or result reused this identity. */
  | { readonly kind: 'conflict' }
  /** The durable head moved away from the head this attempt was based on. */
  | {
      readonly kind: 'stale';
      readonly expectedHead: AdvanceHead;
      readonly currentHead: AdvanceHead;
    };

/** A stored record cannot be read by the current save format. */
export class SaveLoadError extends Error {
  readonly kind: 'corrupt' | 'unsupported';
  readonly diagnostics: readonly string[];

  constructor(kind: 'corrupt' | 'unsupported', diagnostics: readonly string[], message?: string) {
    super(message ?? `save could not be loaded: ${diagnostics.join('; ')}`);
    this.name = 'SaveLoadError';
    this.kind = kind;
    this.diagnostics = diagnostics;
  }
}

/** Stored-row parser bound to a mode label/version and `SaveLoadError`. */
export function makeStoredParser(label: string, expectedVersion?: number) {
  const unsupported = (message: string) => new SaveLoadError('unsupported', [message]);
  const corrupt = (message: string) => new SaveLoadError('corrupt', [message]);
  return <T>(schema: ParseableSchema<T>, row: unknown): T =>
    parseVersionedRecord({ schema, row, label, expectedVersion, unsupported, corrupt });
}

/** A different payload reused an identity that is already committed. */
export class SaveConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveConflictError';
  }
}

/** A write was based on a durable head that has since advanced. */
export class SaveStaleError extends Error {
  readonly expected: unknown;
  readonly actual: unknown;

  constructor(message: string, details: { expected?: unknown; actual?: unknown } = {}) {
    super(message);
    this.name = 'SaveStaleError';
    this.expected = details.expected ?? null;
    this.actual = details.actual ?? null;
  }
}

/**
 * Decide whether an advance is new, already committed, conflicting, or stale.
 *
 * The durable head is read inside the caller's write transaction. A stored
 * record always wins over the head comparison: the same identity is either a
 * replay or a conflict even if another writer moved the head afterwards.
 *
 * `matches` is per-mode because Havoc also compares an outcome digest, while
 * Cap Rush compares the result status. Passing it in keeps that difference
 * visible at the call site rather than buried here.
 */
export function classifyAdvance<Stored, Incoming, Result>(input: {
  stored: Stored | null;
  incoming: Incoming;
  expectedHead: AdvanceHead;
  currentHead: AdvanceHead;
  payloadOf: (stored: Stored) => unknown;
  incomingPayloadOf: (incoming: Incoming) => unknown;
  resultOf: (stored: Stored) => Result;
  matches?: (stored: Stored, incoming: Incoming) => boolean;
}): AdvanceDecision<Result> {
  if (input.stored !== null) {
    const matches =
      input.matches?.(input.stored, input.incoming) ??
      canonicalEquals(input.payloadOf(input.stored), input.incomingPayloadOf(input.incoming));
    return matches
      ? { kind: 'replayed', result: input.resultOf(input.stored) }
      : { kind: 'conflict' };
  }
  return canonicalEquals(input.expectedHead, input.currentHead)
    ? { kind: 'new' }
    : { kind: 'stale', expectedHead: input.expectedHead, currentHead: input.currentHead };
}

/**
 * Settles the replay/conflict arms of an advance decision shared by every
 * mode commit: an exact replay returns its stored result, a reused identity
 * throws through `onConflict`, and a `new`/`stale` decision returns null so
 * the caller can run its own gates (pending-playback, create-shape checks,
 * stale-head errors) before writing.
 */
export function settledAdvanceResult<Result>(
  decision: AdvanceDecision<Result>,
  onConflict: () => Error,
): Result | null {
  if (decision.kind === 'replayed') return decision.result;
  if (decision.kind === 'conflict') throw onConflict();
  return null;
}

export async function readStoredCommand<Row, Key extends string>(input: {
  table: Pick<Table<Row, Key>, 'get'>;
  commandId: Key;
  parse: (row: unknown) => Row;
}): Promise<Row | null> {
  return getParsedRecord(input.table, input.commandId, input.parse);
}

/** The receipt fields every single-player command commit validates the same way. */
export interface OutcomeReceiptShape {
  readonly commandId: string;
  readonly runId: string;
  readonly status: string;
  readonly revisionBefore: number;
  readonly revisionAfter: number;
}

export interface ReceiptMessages {
  readonly envelope: string;
  readonly stateRun: string;
  readonly acceptedAdvance: string;
  readonly acceptedState: string;
  readonly rejected: string;
  readonly rejectedState?: string;
}

/**
 * The expected revision a commit declares must agree with its outcome receipt
 * before anything else about the commit is trusted.
 */
export function assertExpectedRevision(input: {
  expectedRevision: number;
  revisionBefore: number;
  fail: (message: string) => Error;
}): void {
  if (input.expectedRevision !== input.revisionBefore) {
    throw input.fail('commit expected revision does not match the outcome receipt');
  }
}

/**
 * The command envelope and the outcome state must belong to the run the
 * receipt names. `commandId`/`commandRunId` are null when a commit carries no
 * command envelope (Havoc outcome-only replays).
 */
export function assertOutcomeIdentity(input: {
  result: Pick<OutcomeReceiptShape, 'commandId' | 'runId'>;
  commandId: string | null;
  commandRunId: string | null;
  stateRunId: string;
  messages: Pick<ReceiptMessages, 'envelope' | 'stateRun'>;
  fail: (message: string) => Error;
}): void {
  if (
    input.commandId !== null &&
    (input.commandId !== input.result.commandId || input.commandRunId !== input.result.runId)
  ) {
    throw input.fail(input.messages.envelope);
  }
  if (input.stateRunId !== input.result.runId) {
    throw input.fail(input.messages.stateRun);
  }
}

/**
 * Revision accounting shared by every outcome commit: accepted commands
 * advance the head and the state lands on the new revision; rejected commands
 * change neither. Returns whether the receipt was accepted.
 */
export function assertOutcomeRevisions(input: {
  result: OutcomeReceiptShape;
  stateRevision: number;
  messages: Omit<ReceiptMessages, 'envelope' | 'stateRun'>;
  fail: (message: string) => Error;
}): boolean {
  if (input.result.status === 'accepted') {
    if (!(input.result.revisionAfter > input.result.revisionBefore)) {
      throw input.fail(input.messages.acceptedAdvance);
    }
    if (input.stateRevision !== input.result.revisionAfter) {
      throw input.fail(input.messages.acceptedState);
    }
    return true;
  }
  if (input.result.revisionAfter !== input.result.revisionBefore) {
    throw input.fail(input.messages.rejected);
  }
  if (input.stateRevision !== input.result.revisionBefore) {
    throw input.fail(input.messages.rejectedState ?? input.messages.rejected);
  }
  return false;
}
