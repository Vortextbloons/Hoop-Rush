import { describe, expect, test } from 'bun:test';
import {
  LINEUP_PAIR_TOTAL_KEYS,
  compactUniverseLineups,
  expandUniverseLineups,
  validateLineupPlayerDictionary,
  type UniverseState,
} from '@hoop-rush/data-contracts';

function pair(home: string[], away: string[], seed: number) {
  return {
    homePlayerIds: home,
    awayPlayerIds: away,
    homePossessions: seed,
    awayPossessions: seed + 1,
    homePoints: seed + 2,
    awayPoints: seed + 3,
    homeFga: seed + 4,
    awayFga: seed + 5,
    homeFta: seed + 6,
    awayFta: seed + 7,
    homeTurnovers: seed + 8,
    awayTurnovers: seed + 9,
    homeAssists: seed + 10,
    awayAssists: seed + 11,
  };
}

const HOME = ['p-alpha', 'p-beta', 'p-gamma', 'p-delta', 'p-epsilon'];
const AWAY = ['p-zeta', 'p-eta', 'p-theta', 'p-iota', 'p-kappa'];

interface GamesLike {
  readonly season: {
    readonly games: ReadonlyArray<{ readonly gameId?: string; readonly lineups?: { readonly pairs: readonly unknown[] } }>;
  };
}

function gamesOf(state: unknown): GamesLike['season']['games'] {
  return (state as GamesLike).season.games;
}

function stateFixture(): UniverseState {
  return {
    season: {
      games: [
        {
          gameId: 'g1',
          lineups: { pairs: [pair(HOME, AWAY, 10), pair([...HOME].reverse(), [...AWAY].reverse(), 40)], omittedPairs: pair([], [], 0) },
        },
        { gameId: 'g2' },
        { gameId: 'g3', lineups: { pairs: [], omittedPairs: pair([], [], 0) } },
      ],
    },
  } as unknown as UniverseState;
}

describe('lineup compaction', () => {
  test('round-trips pairs losslessly through tuples and a player dictionary', () => {
    const state = stateFixture();
    const compacted = compactUniverseLineups(state);
    const tuple = gamesOf(compacted.state)[0]?.lineups?.pairs[0] as unknown[];
    expect(Array.isArray(tuple)).toBe(true);
    expect(tuple).toHaveLength(2 + LINEUP_PAIR_TOTAL_KEYS.length);
    expect(compacted.playerIds).toContain('p-alpha');
    expect(compacted.playerIds).toContain('p-kappa');
    // Compaction must not mutate the source state.
    expect(gamesOf(state)[0]?.lineups?.pairs[0]).toEqual(pair(HOME, AWAY, 10));

    const expanded = expandUniverseLineups(compacted.state, compacted.playerIds);
    expect(gamesOf(expanded)[0]?.lineups?.pairs).toEqual(gamesOf(state)[0]?.lineups?.pairs);
    expect(gamesOf(expanded)[1]).toEqual({ gameId: 'g2' });
    expect(gamesOf(expanded)[2]?.lineups?.pairs).toEqual([]);
    // Serialized form is smaller than the verbose object form.
    expect(JSON.stringify(compacted.state).length).toBeLessThan(JSON.stringify(state).length);
  });

  test('expansion leaves older object-form pairs untouched', () => {
    const state = stateFixture();
    const expanded = expandUniverseLineups(state, []);
    expect(gamesOf(expanded)[0]?.lineups?.pairs).toEqual(gamesOf(state)[0]?.lineups?.pairs);
  });

  test('compaction shares unchanged branches instead of cloning the whole state', () => {
    const state = stateFixture();
    const compacted = compactUniverseLineups(state);
    const sourceGames = gamesOf(state);
    const compactGames = gamesOf(compacted.state);
    // Games without pairs keep their identity; only the path to pairs is copied.
    expect(compactGames[1]).toBe(sourceGames[1]);
    expect(compactGames[2]).toBe(sourceGames[2]);
    expect(compactGames[0]).not.toBe(sourceGames[0]);
    const expanded = expandUniverseLineups(compacted.state, compacted.playerIds);
    expect(gamesOf(expanded)[1]).toBe(compactGames[1]);
  });

  test('strict expansion rejects malformed tuples instead of coercing them', () => {
    const state = stateFixture();
    const compacted = compactUniverseLineups(state);
    const dict = compacted.playerIds;
    const tupleOf = (mutate: (tuple: unknown[]) => unknown[]): unknown => {
      const stored = structuredClone(compacted.state) as { season: { games: Array<{ lineups?: { pairs: unknown[] } }> } };
      const pairs = stored.season.games[0]?.lineups?.pairs ?? [];
      pairs[0] = mutate(pairs[0] as unknown[]);
      return stored;
    };
    const strict = (stored: unknown) => () => expandUniverseLineups(stored, dict, { strict: true });

    // Wrong arity.
    expect(strict(tupleOf((t) => t.slice(0, 10)))).toThrow('expected 14');
    // Index outside the dictionary.
    expect(
      strict(
        tupleOf((t) => {
          const home = [...(t[0] as number[])];
          home[0] = dict.length;
          return [home, t[1], ...t.slice(2)];
        }),
      ),
    ).toThrow('outside the player dictionary');
    // Duplicate player within a side.
    expect(
      strict(
        tupleOf((t) => {
          const home = [...(t[0] as number[])];
          home[1] = home[0] ?? 0;
          return [home, t[1], ...t.slice(2)];
        }),
      ),
    ).toThrow('repeat player');
    // Non-integer and negative totals.
    expect(
      strict(
        tupleOf((t) => {
          const copy = [...t];
          copy[3] = 1.5;
          return copy;
        }),
      ),
    ).toThrow('not an integer');
    expect(
      strict(
        tupleOf((t) => {
          const copy = [...t];
          copy[2] = -1;
          return copy;
        }),
      ),
    ).toThrow('nonnegative');
    // Object-form pair inside a marked compact state.
    expect(strict(tupleOf(() => pair(HOME, AWAY, 10) as unknown as unknown[]))).toThrow('object-form pair');
  });

  test('dictionary validation rejects duplicates, non-strings, and empties', () => {
    expect(() => validateLineupPlayerDictionary(['p-a', 'p-a'])).toThrow('duplicates');
    expect(() => validateLineupPlayerDictionary(['p-a', 7])).toThrow('non-empty strings');
    expect(() => validateLineupPlayerDictionary([''])).toThrow('non-empty strings');
    expect(() => validateLineupPlayerDictionary('p-a')).toThrow('not an array');
  });
});
