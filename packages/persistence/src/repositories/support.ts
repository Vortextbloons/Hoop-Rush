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
