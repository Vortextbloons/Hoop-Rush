import type { UniverseState } from './universe.ts';

/**
 * Compact at-rest encoding for recorded lineup pairs.
 *
 * A late-season save carries ~1,230 games of lineup observations whose
 * verbose object form (repeated property names + repeated player-id
 * strings) dominates the serialized payload. At rest (IndexedDB) a state
 * may instead store each pair as a tuple
 * `[homeIndex[], awayIndex[], ...12 totals]` plus a season-level
 * player-id dictionary. Expansion is lossless: pair order, id order
 * within a pair, and every total round-trip exactly, so the expanded
 * form parses against the ordinary UniverseState schema unchanged.
 * Older stored states (object pairs, no encoding marker) pass through
 * the reader untouched.
 *
 * Encoding/decoding copies only the path season → games → lineups
 * (untouched branches keep their references; the storage layer clones
 * once when writing). Decoding strictly validates tuple arity, index
 * bounds/uniqueness, integer totals, and dictionary integrity — a
 * malformed compact payload throws instead of being silently coerced.
 */

export const LINEUP_ENCODING_TUPLES_V1 = 'lineup-tuples-v1';

/** Totals in tuple order, matching `lineupPairTotalsShape` in lineup-facts.ts. */
export const LINEUP_PAIR_TOTAL_KEYS = [
  'homePossessions',
  'awayPossessions',
  'homePoints',
  'awayPoints',
  'homeFga',
  'awayFga',
  'homeFta',
  'awayFta',
  'homeTurnovers',
  'awayTurnovers',
  'homeAssists',
  'awayAssists',
] as const;

/** Totals-slice positions allowed any integer (points, per schema); all others are nonnegative. */
const SIGNED_TOTAL_POSITIONS = new Set([2, 3]);

const MAX_DICTIONARY_ENTRIES = 100_000;
const MIN_LINEUP_SIZE = 5;
const MAX_LINEUP_SIZE = 10;

export type LineupPairTuple = readonly [
  homePlayerIndexes: readonly number[],
  awayPlayerIndexes: readonly number[],
  ...totals: readonly number[],
];

type LineupPairLike = { readonly homePlayerIds: readonly string[]; readonly awayPlayerIds: readonly string[] } & Record<
  (typeof LINEUP_PAIR_TOTAL_KEYS)[number],
  number
>;

interface LineupsLike {
  pairs: unknown[];
  [key: string]: unknown;
}

interface GameLike {
  lineups?: LineupsLike;
  [key: string]: unknown;
}

interface StateLike {
  season: { games: GameLike[]; [key: string]: unknown };
  [key: string]: unknown;
}

export interface CompactedUniverseState {
  /** Structurally the input state with every pair replaced by a tuple. */
  readonly state: unknown;
  readonly playerIds: readonly string[];
}

function invalidEncoding(reason: string): Error {
  return new Error(`Invalid compact lineup encoding: ${reason}`);
}

/** Validates a stored player-id dictionary; returns it as a string list. */
export function validateLineupPlayerDictionary(value: unknown): readonly string[] {
  if (!Array.isArray(value)) throw invalidEncoding('player dictionary is not an array');
  if (value.length > MAX_DICTIONARY_ENTRIES) throw invalidEncoding('player dictionary is unreasonably large');
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.length > 64) {
      throw invalidEncoding('player dictionary entries must be non-empty strings up to 64 chars');
    }
    if (seen.has(entry)) throw invalidEncoding(`player dictionary duplicates ${entry}`);
    seen.add(entry);
  }
  return value as string[];
}

function validateIndexList(value: unknown, dictionarySize: number, label: string): readonly number[] {
  if (!Array.isArray(value)) throw invalidEncoding(`${label} indexes are not an array`);
  if (value.length < MIN_LINEUP_SIZE || value.length > MAX_LINEUP_SIZE) {
    throw invalidEncoding(`${label} indexes must hold ${String(MIN_LINEUP_SIZE)}-${String(MAX_LINEUP_SIZE)} players`);
  }
  const seen = new Set<number>();
  for (const entry of value) {
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0 || entry >= dictionarySize) {
      throw invalidEncoding(`${label} index ${String(entry)} is outside the player dictionary`);
    }
    if (seen.has(entry)) throw invalidEncoding(`${label} indexes repeat player ${String(entry)}`);
    seen.add(entry);
  }
  return value as number[];
}

function validateTuple(pair: unknown[], dictionarySize: number): LineupPairTuple {
  const expected = 2 + LINEUP_PAIR_TOTAL_KEYS.length;
  if (pair.length !== expected) {
    throw invalidEncoding(`tuple has ${String(pair.length)} fields, expected ${String(expected)}`);
  }
  const home = validateIndexList(pair[0], dictionarySize, 'home');
  const away = validateIndexList(pair[1], dictionarySize, 'away');
  const totals = pair.slice(2);
  for (const [position, total] of totals.entries()) {
    if (typeof total !== 'number' || !Number.isInteger(total)) {
      throw invalidEncoding(`total ${String(position)} is not an integer`);
    }
    if (!SIGNED_TOTAL_POSITIONS.has(position) && total < 0) {
      throw invalidEncoding(`total ${String(position)} must be nonnegative`);
    }
  }
  return [home, away, ...totals] as LineupPairTuple;
}

export function compactUniverseLineups(state: UniverseState): CompactedUniverseState {
  const source = state as unknown as StateLike;
  const playerIds: string[] = [];
  const indexByPlayerId = new Map<string, number>();
  const indexOf = (playerId: string): number => {
    const existing = indexByPlayerId.get(playerId);
    if (existing !== undefined) return existing;
    const index = playerIds.length;
    playerIds.push(playerId);
    indexByPlayerId.set(playerId, index);
    return index;
  };
  let changed = false;
  const games = source.season.games.map((game) => {
    const pairs = game.lineups?.pairs;
    if (pairs === undefined || pairs.length === 0) return game;
    changed = true;
    return {
      ...game,
      lineups: {
        ...game.lineups,
        pairs: pairs.map((pair) => {
          const typed = pair as LineupPairLike;
          const tuple: [...unknown[]] = [
            typed.homePlayerIds.map(indexOf),
            typed.awayPlayerIds.map(indexOf),
            ...LINEUP_PAIR_TOTAL_KEYS.map((key) => typed[key] ?? 0),
          ];
          return tuple;
        }),
      },
    };
  });
  if (!changed) return { state, playerIds };
  return { state: { ...source, season: { ...source.season, games } }, playerIds };
}

export interface ExpandLineupsOptions {
  /**
   * Strict mode (used when a storage marker claims tuple encoding):
   * every pair must be a valid tuple. Default mode leaves object-form
   * pairs untouched so older saves pass through the helper unchanged.
   */
  readonly strict?: boolean;
}

/**
 * Inverse of {@link compactUniverseLineups}. Tuple pairs become objects
 * again after strict validation; malformed tuples throw. In non-strict
 * mode anything else (older object-form saves) is left as-is.
 */
export function expandUniverseLineups(storedState: unknown, playerIds: readonly string[], options: ExpandLineupsOptions = {}): unknown {
  if (typeof storedState !== 'object' || storedState === null) return storedState;
  const validateDictionary = options.strict === true;
  const dictionary = validateDictionary ? validateLineupPlayerDictionary(playerIds) : playerIds;
  const source = storedState as StateLike;
  const games = source.season?.games;
  if (!Array.isArray(games)) {
    if (validateDictionary) throw invalidEncoding('stored state has no games array');
    return storedState;
  }
  let changed = false;
  const nextGames = games.map((game) => {
    const pairs = game.lineups?.pairs;
    if (!Array.isArray(pairs)) return game;
    let gameChanged = false;
    const nextPairs = pairs.map((pair) => {
      if (!Array.isArray(pair)) {
        if (validateDictionary) throw invalidEncoding('marked compact state contains an object-form pair');
        return pair;
      }
      gameChanged = true;
      const [homeIndexes, awayIndexes, ...totals] = validateTuple(pair, dictionary.length);
      const expanded: Record<string, unknown> = {
        homePlayerIds: homeIndexes.map((index) => dictionary[index]),
        awayPlayerIds: awayIndexes.map((index) => dictionary[index]),
      };
      LINEUP_PAIR_TOTAL_KEYS.forEach((key, position) => {
        expanded[key] = totals[position];
      });
      return expanded;
    });
    if (!gameChanged) return game;
    changed = true;
    return { ...game, lineups: { ...game.lineups, pairs: nextPairs } };
  });
  if (!changed) return storedState;
  return { ...source, season: { ...source.season, games: nextGames } };
}
