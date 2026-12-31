// Temporary perf probe (delete after use).
import { createEngineContext, createUniverseRuntimeDriver, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { scheduleForState, ensureHealthForRoster, teamRosterOf } from './packages/engine/src/franchise-universe/phases/game-sim.ts';
import { computeUniverseStandings } from './packages/engine/src/franchise-universe/projections.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';
import { maintainAiRosters, processRosterExpirations } from './packages/engine/src/franchise-universe/roster.ts';
import { runProactiveAiTrades } from './packages/engine/src/franchise-universe/ai-gm.ts';
import { advancePersistedMorale } from './packages/engine/src/franchise-universe/persisted-morale.ts';
import { ensureUniverseAwardsLocks } from './packages/engine/src/franchise-universe/awards.ts';

const mode = process.argv[2] ?? 'storage';
const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('perf-universe-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, {
  seasonYear: built.state.seasonYear,
  baseSeasonYear: built.state.header.startedSeasonYear,
});
const context = createEngineContext();
const state = built.state;
const exp = createUniverseRuntimeDriver(state);

function time(label: string, n: number, fn: () => unknown) {
  fn();
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  const dt = performance.now() - t0;
  console.log(`${label}: ${(dt / n).toFixed(3)} ms/op x${n}`);
}

if (mode === 'storage') {
  const enc = new TextEncoder();
  const size = (v: unknown) => enc.encode(JSON.stringify(v)).length;
  console.log('TOTAL', size(state));
  for (const [k, v] of Object.entries(state)) console.log('top', k, size(v));
  const byKey = new Map<string, number>();
  for (const p of state.players)
    for (const [k, v] of Object.entries(p)) byKey.set(k, (byKey.get(k) ?? 0) + size(v) + enc.encode(JSON.stringify(k)).length + 3);
  console.log('--player subkeys aggregated over', state.players.length, 'players--');
  for (const [k, v] of [...byKey.entries()].sort((a, b) => b[1] - a[1])) console.log(k, v);
  const row = state.players[0]!;
  for (const [k, v] of Object.entries(row)) console.log('sample player', k, JSON.stringify(v)?.slice(0, 220));
  for (const arrName of ['freeAgents', 'draftProspects', 'prospects'] as const) {
    const v = (state as any)[arrName];
    if (Array.isArray(v)) console.log(arrName, v.length, size(v));
  }
} else if (mode === 'components') {
  time('scheduleForState', 20, () => scheduleForState(state));
  time('ensureHealthForRoster', 20, () => ensureHealthForRoster(state));
  time('teamRosterOf(one team)', 200, () => teamRosterOf(state, state.teams[0]!.teamId as any));
  time('computeUniverseStandings(empty games)', 20, () => computeUniverseStandings(state));
  time('ensureUniverseAwardsLocks', 20, () => ensureUniverseAwardsLocks(state));
  time('advancePersistedMorale', 20, () => advancePersistedMorale(state));
  time('processRosterExpirations', 20, () => processRosterExpirations(state));
  time('maintainAiRosters', 5, () => maintainAiRosters(state));
  time('runProactiveAiTrades(slot1)', 1, () => runProactiveAiTrades(state, 1));
  const t0 = performance.now();
  const r = advanceUniverseRegular(state, 10, profile, context, { experiment: exp });
  console.log(
    'advance10 total',
    (performance.now() - t0).toFixed(1),
    'ms',
    JSON.stringify({ slots: r.simulatedSlots, games: r.gamesSimulated }),
  );
  time('computeUniverseStandings(150 games)', 20, () => computeUniverseStandings(state));
  time('ensureHealthForRoster(after games)', 20, () => ensureHealthForRoster(state));
  const t1 = performance.now();
  const r2 = advanceUniverseRegular(state, 10, profile, context, { experiment: exp });
  console.log(
    'advance10 #2 total',
    (performance.now() - t1).toFixed(1),
    'ms',
    JSON.stringify({ slots: r2.simulatedSlots, games: r2.gamesSimulated }),
  );
} else if (mode === 'advance') {
  const n = Number(process.argv[3] ?? 20);
  const t0 = performance.now();
  const r = advanceUniverseRegular(state, n > 10 ? 10 : n, profile, context, { experiment: exp });
  console.log('advance', (performance.now() - t0).toFixed(1), 'ms', r.gamesSimulated, 'games');
}
