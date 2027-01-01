/**
 * Manual bench (not a test): real Dexie/IndexedDB save + load timings for
 * a late-season Franchise Universe state against fake-indexeddb.
 *
 *   bun packages/persistence/scripts/bench-franchise-save.ts
 *
 * The state is a real created run inflated with 1,230 schema-valid games
 * carrying recorded lineup pairs, which is where save payloads peak.
 * Timings cover the repository paths players actually pay: createSlot,
 * saveRun (validate + compact + write), loadRun/loadActiveRun
 * (read + expand + validate).
 */
import {
  compactUniverseLineups,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeSetupSchema,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { createUniverseState, type UniverseHistoricalCatalog, type UniverseHistoricalPlayer } from '@hoop-rush/engine';

const NOW = '2026-01-01T00:00:00.000Z';
const RUN_SEED = seedSchema.parse(seedFromString('idb-bench'));

function makePlayer(name: string, teamId: string, index: number): UniverseHistoricalPlayer {
  const base = buildSeasonDraftCandidate({ franchiseId: teamId, eraId: '2020s', index });
  const playerId = playerIdSchema.parse(`p-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, teamId, '2020s', '2026-27'),
    franchiseId: franchiseIdSchema.parse(teamId),
    seasonKey: seasonKeySchema.parse('2026-27'),
    displayName: name,
    summaryRatings: { overallRating: 68, offenseRating: 68, defenseRating: 68 },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function catalogFixture(): UniverseHistoricalCatalog {
  const teams: readonly [string, string, 'east' | 'west'][] = [
    ['pistons', 'DET', 'east'],
    ['hornets', 'CHA', 'east'],
    ['celtics', 'BOS', 'east'],
    ['suns', 'PHX', 'west'],
    ['lakers', 'LAL', 'west'],
    ['kings', 'SAC', 'west'],
    ['rockets', 'HOU', 'west'],
    ['heat', 'MIA', 'east'],
  ];
  return {
    schemaVersion: 1,
    catalogVersion: 'idb-bench-fixture',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse('2026-27'),
        seasonYear: 2026,
        teams: teams.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) => makePlayer(`${abbreviation} Player ${String(index + 1)}`, teamId, index)),
        })),
      },
    ],
  };
}

function lateSeasonState(): UniverseState {
  const state = createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'hot-seat', scenarioId: 'start-with-nothing' }),
    catalog: catalogFixture(),
    runId: 'idb-bench-run',
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
  const playerIds = state.players.map((player) => player.playerId).sort();
  const teamIds = state.teams.map((team) => team.teamId);
  const totals = (homePoints: number, awayPoints: number) => ({
    homePossessions: 30,
    awayPossessions: 30,
    homePoints,
    awayPoints,
    homeFga: 40,
    awayFga: 40,
    homeFta: 5,
    awayFta: 5,
    homeTurnovers: 8,
    awayTurnovers: 8,
    homeAssists: 20,
    awayAssists: 18,
  });
  state.season.games = Array.from({ length: 1230 }, (_, index) => {
    const home = teamIds[index % teamIds.length] ?? teamIds[0];
    const away = teamIds[(index + 1) % teamIds.length] ?? teamIds[1];
    const start = (index * 5) % Math.max(1, playerIds.length - 20);
    return {
      gameId: `bench-g${String(index)}`,
      phase: 'regular' as const,
      slot: (index % 82) + 1,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: index,
      homeTeamId: home!,
      awayTeamId: away!,
      homePoints: 100,
      awayPoints: 95,
      overtimePeriods: 0,
      lineups: {
        pairs: Array.from({ length: 15 }, (_, pairIndex) => {
          const pairStart = (start + pairIndex * 5) % Math.max(1, playerIds.length - 10);
          return {
            homePlayerIds: playerIds.slice(pairStart, pairStart + 5).sort(),
            awayPlayerIds: playerIds.slice(pairStart + 5, pairStart + 10).sort(),
            ...totals(pairIndex === 0 ? 100 : 0, pairIndex === 0 ? 95 : 0),
          };
        }),
        omittedPairs: { pairs: 0, ...totals(0, 0) },
      },
    };
  });
  state.season.completedRegularSlots = 82;
  return state;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function main(): Promise<void> {
  const fake = await import('fake-indexeddb');
  (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
  (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
  const { HoopRushDatabase } = await import('../src/repositories/dexie.ts');
  const { DexieUniverseRepository } = await import('../src/repositories/franchise-universe.ts');

  const state = lateSeasonState();
  const expandedBytes = new TextEncoder().encode(JSON.stringify(state)).length;
  const compacted = compactUniverseLineups(state);
  const compactBytes = new TextEncoder().encode(JSON.stringify({ state: compacted.state, playerIds: compacted.playerIds })).length;
  console.log(
    `late-season fixture: expanded ${(expandedBytes / 1024 / 1024).toFixed(2)} MB · compact ${(compactBytes / 1024 / 1024).toFixed(2)} MB`,
  );

  const samples = 3;
  const timings = { createSlot: [] as number[], saveRun: [] as number[], loadRun: [] as number[], loadActive: [] as number[] };
  for (let sample = 0; sample < samples; sample += 1) {
    const db = new HoopRushDatabase(`hoop-rush-bench-${String(sample)}`);
    const repository = new DexieUniverseRepository(db);
    let started = performance.now();
    await repository.createSlot(state, 'Bench');
    timings.createSlot.push(performance.now() - started);

    const updated: UniverseState = { ...structuredClone(state), revision: 1, updatedAtIso: '2026-01-02T00:00:00.000Z' };
    started = performance.now();
    await repository.saveRun(updated, 0);
    timings.saveRun.push(performance.now() - started);

    started = performance.now();
    const loaded = await repository.loadRun(state.runId);
    timings.loadRun.push(performance.now() - started);
    if (loaded?.season.games.length !== 1230) throw new Error('loadRun did not round-trip the bench state');

    started = performance.now();
    await repository.loadActiveRun();
    timings.loadActive.push(performance.now() - started);
    await db.delete();
  }
  for (const [operation, values] of Object.entries(timings)) {
    console.log(`${operation}: median ${median(values).toFixed(1)} ms (${values.map((v) => v.toFixed(0)).join(', ')})`);
  }
}

await main();
