import type { Table } from 'dexie';
import { canonicalJson } from '@hoop-rush/data-contracts';
import {
  evaluateSeriesAchievements,
  type IndividualAchievement,
  type ProfileGameFacts,
  type SeriesAchievementFacts,
} from '@hoop-rush/engine';
import type { DexieProfileRepository } from './profile.ts';

export interface ParseableSchema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
}

export function parseRecord<T>(
  schema: ParseableSchema<T>,
  value: unknown,
  label: string,
  onInvalid: (diagnostic: string, value: unknown) => Error,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw onInvalid(`${label}: ${parsed.error.message}`, value);
  return parsed.data;
}

export function parseOptionalRecord<T>(
  schema: ParseableSchema<T>,
  value: unknown,
  label: string,
  onInvalid: (diagnostic: string, value: unknown) => Error,
): T | null {
  return value === undefined ? null : parseRecord(schema, value, label, onInvalid);
}

export function saveSchemaVersionOf(row: unknown): number | null {
  if (typeof row !== 'object' || row === null || !Object.hasOwn(row, 'saveSchemaVersion')) {
    return null;
  }
  const version = (row as { saveSchemaVersion?: unknown }).saveSchemaVersion;
  return typeof version === 'number' ? version : null;
}

export function assertSaveSchemaVersion(
  row: unknown,
  expected: number,
  onMismatch: (message: string) => Error,
): void {
  const version = saveSchemaVersionOf(row);
  if (version !== expected) {
    throw onMismatch(
      `stored save schema ${version === null ? 'unknown' : String(version)} does not match current ${String(expected)}`,
    );
  }
}

interface ZodIssueLike {
  readonly code?: unknown;
  readonly values?: unknown;
  readonly expected?: unknown;
  readonly path?: unknown;
  readonly errors?: unknown;
}

function collectIssues(
  issues: readonly ZodIssueLike[],
  prefix: readonly unknown[],
  out: { issue: ZodIssueLike; path: readonly unknown[] }[],
): void {
  for (const issue of issues) {
    const path = [
      ...prefix,
      ...(Array.isArray(issue.path) ? (issue.path as readonly unknown[]) : []),
    ];
    out.push({ issue, path });
    if (Array.isArray(issue.errors)) {
      collectIssues(issue.errors as ZodIssueLike[], path, out);
    }
  }
}

function displayVersionValue(value: unknown): string {
  if (value === undefined) return 'missing';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return 'unknown';
}

function valueAtPath(row: unknown, path: readonly unknown[]): unknown {
  let value: unknown = row;
  for (const segment of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment as string];
  }
  return value;
}

/**
 * Diagnostics for version-literal mismatches (for example a stale
 * `rulesVersion` or `salaryCurveVersion`). Those mean a format or balance
 * change invalidated the save, so callers report `unsupported` instead of
 * `corrupt`; every other parse failure stays corrupt. Shared by the Havoc
 * and Cap Rush adapters, which previously carried identical copies.
 */
export function versionLiteralDiagnostics(row: unknown, error: unknown): string[] {
  const issues = (error as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(issues)) return [];
  const collected: { issue: ZodIssueLike; path: readonly unknown[] }[] = [];
  collectIssues(issues as ZodIssueLike[], [], collected);
  const diagnostics = new Set<string>();
  for (const { issue, path } of collected) {
    if (issue.code !== 'invalid_value' && issue.code !== 'invalid_literal') continue;
    const leaf = path[path.length - 1];
    if (typeof leaf !== 'string' || !/version/i.test(leaf)) continue;
    const expectedValues = Array.isArray(issue.values)
      ? issue.values
      : issue.expected === undefined
        ? []
        : [issue.expected];
    for (const expected of expectedValues) {
      if (typeof expected !== 'string') continue;
      const received = valueAtPath(row, path);
      const at = path.map((segment) => String(segment)).join('.');
      diagnostics.add(`${at}: ${displayVersionValue(received)} does not match current ${expected}`);
    }
  }
  return [...diagnostics];
}

/**
 * Parses a stored record, asserting the envelope `expectedVersion` when one
 * is given (nested domain states omit it; their envelope was already
 * checked by the caller). A version mismatch (envelope or nested version
 * literal) is raised through `unsupported`, any other parse failure through
 * `corrupt`, so each mode keeps its own error types and messages while
 * sharing the classification.
 */
export function parseVersionedRecord<T>(input: {
  schema: ParseableSchema<T>;
  row: unknown;
  label: string;
  expectedVersion?: number;
  unsupported: (message: string) => Error;
  corrupt: (message: string) => Error;
  staleVersionMessage?: (label: string, stale: readonly string[], errorMessage: string) => string;
}): T {
  if (input.expectedVersion !== undefined) {
    assertSaveSchemaVersion(input.row, input.expectedVersion, input.unsupported);
  }
  const parsed = input.schema.safeParse(input.row);
  if (parsed.success) return parsed.data;
  const stale = versionLiteralDiagnostics(input.row, parsed.error);
  if (stale.length > 0) {
    throw input.unsupported(
      input.staleVersionMessage?.(input.label, stale, parsed.error.message) ??
        `${input.label}: ${stale.join('; ')}`,
    );
  }
  throw input.corrupt(`${input.label}: ${parsed.error.message}`);
}

/** Assertion helper bound to one mode's integrity error factory. */
export type InvariantFunction = (condition: unknown, message: string) => asserts condition;

export function makeInvariant(fail: (message: string) => Error): InvariantFunction {
  return (condition: unknown, message: string): asserts condition => {
    if (!condition) throw fail(message);
  };
}

/** The `runId` carried by a raw active-run row, or null when absent/unreadable. */
export function runIdOfRow(row: unknown): string | null {
  if (typeof row !== 'object' || row === null) return null;
  const runId = (row as { runId?: unknown }).runId;
  return typeof runId === 'string' ? runId : null;
}

/** Reads an optional record and parses it, returning null only when the key is absent. */
export async function getParsedRecord<T, TKey>(
  table: Pick<Table<T, TKey>, 'get'>,
  key: TKey,
  parse: (row: unknown) => T,
): Promise<T | null> {
  const row = await table.get(key);
  return row === undefined ? null : parse(row);
}

export async function scopedNumericRows<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'where'>,
  index: string,
  scopeId: string,
): Promise<T[]> {
  const rows = await table
    .where(index)
    .between([scopeId, -1], [scopeId, Number.MAX_SAFE_INTEGER])
    .toArray();
  return rows;
}

export async function rowsWhereEquals<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'where'>,
  index: string,
  value: string,
): Promise<T[]> {
  const rows = await table.where(index).equals(value).toArray();
  return rows;
}

export async function deleteWhereEquals<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'where'>,
  index: string,
  value: string,
): Promise<number> {
  return table.where(index).equals(value).delete();
}

export function commandReceiptMatches(storedCommand: unknown, incomingCommand: unknown): boolean {
  return canonicalJson(storedCommand) === canonicalJson(incomingCommand);
}

export function canonicalEquals(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

export async function listCompletedHistory<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'orderBy'>,
  index = 'completedAtIso',
  limit?: number,
): Promise<T[]> {
  const ordered = table.orderBy(index).reverse();
  return limit === undefined ? ordered.toArray() : ordered.limit(limit).toArray();
}

export interface CommandRowDedupe<TRow> {
  ordinalOf(row: TRow): number;
  identityOf?(row: TRow): string;
  matches(stored: TRow, incoming: TRow): boolean;
  conflict(kind: 'ordinal' | 'identity', row: TRow): Error;
}

/** Returns the incoming rows that are not already stored, preserving each mode's dedupe rules. */
export function commandRowsToAppend<TRow>(
  input: CommandRowDedupe<TRow> & {
    existing: readonly TRow[];
    incoming: readonly TRow[];
  },
): TRow[] {
  const byOrdinal = new Map<number, TRow>();
  const byIdentity = new Map<string, TRow>();
  for (const row of input.existing) {
    byOrdinal.set(input.ordinalOf(row), row);
    const identity = input.identityOf?.(row);
    if (identity !== undefined) byIdentity.set(identity, row);
  }
  return input.incoming.filter((row) => {
    const identity = input.identityOf?.(row);
    const sameIdentity = identity === undefined ? undefined : byIdentity.get(identity);
    if (sameIdentity !== undefined) {
      if (input.matches(sameIdentity, row)) return false;
      throw input.conflict('identity', row);
    }
    const ordinal = input.ordinalOf(row);
    const sameOrdinal = byOrdinal.get(ordinal);
    if (sameOrdinal !== undefined) {
      if (input.matches(sameOrdinal, row)) return false;
      throw input.conflict('ordinal', row);
    }
    byOrdinal.set(ordinal, row);
    if (identity !== undefined) byIdentity.set(identity, row);
    return true;
  });
}

export async function appendRoomCommandRows<TRow extends { ordinal: number }>(
  table: Table<TRow, [string, number]>,
  roomId: string,
  incoming: TRow[],
  parse: (row: unknown) => TRow,
  dedupe: Omit<CommandRowDedupe<TRow>, 'ordinalOf'>,
): Promise<void> {
  incoming.sort((left, right) => left.ordinal - right.ordinal);
  await table.db.transaction('rw', table, async () => {
    const existing = await rowsWhereEquals(table, 'roomId', roomId);
    const append = commandRowsToAppend({
      ...dedupe,
      existing: existing.map(parse),
      incoming,
      ordinalOf: (row) => row.ordinal,
    });
    if (append.length > 0) await table.bulkPut(append);
  });
}

export async function saveActiveVerification<
  TRow extends { updatedAtIso: string; verification: unknown },
>(
  table: Table<TRow, string>,
  roomId: string,
  verification: TRow['verification'],
  parse: (row: unknown) => TRow,
): Promise<void> {
  const row = await table.get(roomId);
  if (row !== undefined) {
    await table.put({ ...parse(row), verification, updatedAtIso: new Date().toISOString() });
  }
}

/** Upserts a result row while retaining the verification flag of the stored row. */
export async function putResultPreservingVerified<TRow extends { verified: boolean }, TKey>(input: {
  table: Table<TRow, TKey>;
  key: TKey;
  parse: (row: unknown) => TRow;
  build: (verified: boolean) => TRow;
}): Promise<void> {
  await input.table.db.transaction('rw', input.table, async () => {
    const existing = await input.table.get(input.key);
    await input.table.put(
      input.build(existing === undefined ? false : input.parse(existing).verified),
    );
  });
}

export function averageDraftOverall<T extends { participantId: 'p1' | 'p2' }>(
  picks: readonly T[],
  overallOf: (pick: T) => number,
): { p1: number; p2: number } {
  const averageFor = (participantId: 'p1' | 'p2'): number => {
    const roster = picks.filter((pick) => pick.participantId === participantId);
    return roster.length === 5
      ? roster.reduce((sum, pick) => sum + overallOf(pick), 0) / 5
      : Number.NaN;
  };
  return { p1: averageFor('p1'), p2: averageFor('p2') };
}

type SeriesGameIdentity = { gameNumber: number; winner: 'p1' | 'p2' | null };

export async function recordSeriesCompletionProfile<TGame extends SeriesGameIdentity>(input: {
  profiles: DexieProfileRepository;
  bindingId: string;
  participant: 'p1' | 'p2';
  champion: 'p1' | 'p2';
  seriesId: string;
  games: readonly TGame[];
  averageOriginalOverall: Readonly<Record<'p1' | 'p2', number>>;
  individualEventId?: string;
  loadGame: (game: TGame) => Promise<{
    players: ProfileGameFacts['players'];
    scores: { homeScore: number; awayScore: number } | null;
    individualAchievements?: readonly IndividualAchievement[];
  }>;
}): Promise<void> {
  const { profiles, bindingId, participant, champion, seriesId, averageOriginalOverall } = input;
  const achievementGames: SeriesAchievementFacts['games'][number][] = [];
  const individualCandidates: IndividualAchievement[] = [];
  for (const game of input.games) {
    if (game.winner === null) continue;
    const { players, scores, individualAchievements } = await input.loadGame(game);
    await profiles.recordGame(bindingId, String(game.gameNumber), {
      won: game.winner === participant,
      multiplayer: true,
      players,
    });
    if (individualAchievements) individualCandidates.push(...individualAchievements);
    achievementGames.push({
      gameNumber: game.gameNumber,
      winner: game.winner,
      homeScore: scores?.homeScore ?? Number.NaN,
      awayScore: scores?.awayScore ?? Number.NaN,
    });
  }
  await profiles.recordMatch(bindingId, champion === participant);
  if (input.individualEventId !== undefined) {
    await profiles.awardAchievements(bindingId, input.individualEventId, individualCandidates);
  }
  const seriesAchievements = evaluateSeriesAchievements({
    seriesId,
    participantId: participant,
    games: achievementGames,
    averageOriginalOverall,
  });
  await profiles.awardAchievements(bindingId, 'series', seriesAchievements);
}

/** Rows equal to `value` on `index`, sorted ascending by `sortKey`. */
export async function rowsWhereEqualsSorted<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'where'>,
  index: string,
  value: string,
  sortKey: string,
): Promise<T[]> {
  return table
    .where(index)
    .equals(value)
    .sortBy(sortKey as keyof T & string);
}

/** Rows inside a compound-index range, e.g. `[runId+variant+gameNumber]`. */
export async function compoundRangeRows<T, TKey, TInsertType>(
  table: Pick<Table<T, TKey, TInsertType>, 'where'>,
  index: string,
  lower: readonly unknown[],
  upper: readonly unknown[],
): Promise<T[]> {
  return table.where(index).between(lower, upper).toArray();
}

/**
 * Reads completed-history rows newest first, optionally skipping rows the
 * current save format cannot read (`include`), and parses the survivors.
 */
export async function readParsedHistory<Row, Parsed, TKey, TInsertType>(
  table: Pick<Table<Row, TKey, TInsertType>, 'orderBy'>,
  parse: (row: Row) => Parsed,
  options: {
    index?: string;
    limit?: number;
    include?: (row: Row) => boolean;
  } = {},
): Promise<Parsed[]> {
  const rows = await listCompletedHistory(table, options.index, options.limit);
  return rows.filter((row) => options.include?.(row) ?? true).map((row) => parse(row));
}

/** The run id named by an active-run pointer row, or null when no pointer exists. */
export async function loadActiveRunId<T extends { readonly runId: string }, TKey>(
  table: Pick<Table<T, TKey>, 'get'>,
  recordId: TKey,
  parse: (row: unknown) => T,
): Promise<string | null> {
  const record = await getParsedRecord(table, recordId, parse);
  return record?.runId ?? null;
}

/**
 * Sets (or clears, when unchanged) a result row's verified flag inside the
 * caller's transaction. Missing rows are left alone.
 */
export async function putResultVerifiedFlagIfChanged<TRow extends { verified: boolean }, TKey>(
  table: Pick<Table<TRow, TKey>, 'get' | 'put'>,
  key: TKey,
  parse: (row: unknown) => TRow,
  verifiedOf: (parsed: TRow) => boolean,
): Promise<void> {
  const row = await table.get(key);
  if (row === undefined) return;
  const parsed = parse(row);
  const verified = verifiedOf(parsed);
  if (parsed.verified === verified) return;
  await table.put({ ...parsed, verified });
}
