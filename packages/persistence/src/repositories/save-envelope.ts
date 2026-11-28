import type { Table } from 'dexie';
import { canonicalEquals, getParsedRecord } from './support.ts';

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
 *   - the table set (Havoc touches profile tables, Cap Rush does not);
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

export async function readStoredCommand<Row, Key extends string>(input: {
  table: Pick<Table<Row, Key>, 'get'>;
  commandId: Key;
  parse: (row: unknown) => Row;
}): Promise<Row | null> {
  return getParsedRecord(input.table, input.commandId, input.parse);
}
