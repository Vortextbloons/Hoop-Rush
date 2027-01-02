import type { Table } from 'dexie';
import { canonicalEquals, getParsedRecord, parseVersionedRecord } from './support.ts';
import type { ParseableSchema } from './support.ts';

export type AdvanceHead = number | string | null;

export type AdvanceDecision<Result> =
  | { readonly kind: 'new' }
  | { readonly kind: 'replayed'; readonly result: Result }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'stale'; readonly expectedHead: AdvanceHead; readonly currentHead: AdvanceHead };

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

export interface StoredParserConfig {
  expectedVersion?: number;
  unsupported?: (message: string) => Error;
  corrupt?: (message: string) => Error;
  staleVersionMessage?: (label: string, stale: readonly string[], errorMessage: string) => string;
}

export function createStoredParser(config: StoredParserConfig = {}) {
  const unsupported = config.unsupported ?? ((message: string) => new SaveLoadError('unsupported', [message]));
  const corrupt = config.corrupt ?? ((message: string) => new SaveLoadError('corrupt', [message]));
  return <T>(schema: ParseableSchema<T>, row: unknown, label: string): T =>
    parseVersionedRecord({
      schema,
      row,
      label,
      expectedVersion: config.expectedVersion,
      unsupported,
      corrupt,
      staleVersionMessage: config.staleVersionMessage,
    });
}

export function makeStoredParser(label: string, expectedVersion?: number) {
  const parse = createStoredParser({ expectedVersion });
  return <T>(schema: ParseableSchema<T>, row: unknown): T => parse(schema, row, label);
}

export class SaveConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveConflictError';
  }
}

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
    return matches ? { kind: 'replayed', result: input.resultOf(input.stored) } : { kind: 'conflict' };
  }
  return canonicalEquals(input.expectedHead, input.currentHead)
    ? { kind: 'new' }
    : { kind: 'stale', expectedHead: input.expectedHead, currentHead: input.currentHead };
}

export function settledAdvanceResult<Result>(decision: AdvanceDecision<Result>, onConflict: () => Error): Result | null {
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

export function assertExpectedRevision(input: {
  expectedRevision: number;
  revisionBefore: number;
  fail: (message: string) => Error;
}): void {
  if (input.expectedRevision !== input.revisionBefore) {
    throw input.fail('commit expected revision does not match the outcome receipt');
  }
}

export function assertOutcomeIdentity(input: {
  result: Pick<OutcomeReceiptShape, 'commandId' | 'runId'>;
  commandId: string | null;
  commandRunId: string | null;
  stateRunId: string;
  messages: Pick<ReceiptMessages, 'envelope' | 'stateRun'>;
  fail: (message: string) => Error;
}): void {
  if (input.commandId !== null && (input.commandId !== input.result.commandId || input.commandRunId !== input.result.runId)) {
    throw input.fail(input.messages.envelope);
  }
  if (input.stateRunId !== input.result.runId) {
    throw input.fail(input.messages.stateRun);
  }
}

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
