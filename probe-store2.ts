// Temporary perf probe (delete after use). Storage growth over one full season.
import {
  applyUniverseCommand,
  createEngineContext,
  createUniverseRuntimeDriver,
  universeEraProfileForSeason,
  type UniverseCommand,
} from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';

const enc = new TextEncoder();
const size = (v: unknown) => enc.encode(JSON.stringify(v)).length;
function dump(label: string, state: unknown) {
  const s = state as Record<string, unknown>;
  console.log(`\n== ${label} TOTAL ${size(state)}`);
  for (const [k, v] of Object.entries(s).sort((a, b) => size(b[1]) - size(a[1]))) console.log(' ', k, size(v));
  const season = s.season as Record<string, unknown> | undefined;
  if (season) {
    console.log(' -- season subkeys --');
    for (const [k, v] of Object.entries(season).sort((a, b) => size(b[1]) - size(a[1]))) console.log('  season.' + k, size(v), Array.isArray(v) ? `len=${v.length}` : '');
  }
  for (const k of ['history', 'leagueTransactions', 'leagueStories', 'injuryEvents', 'patienceEvents', 'tradeRumors', 'incomingTradeOffers', 'freeAgentPlayers', 'draftAssets'] as const) {
    const v = s[k];
    console.log(' ', k, Array.isArray(v) ? `len=${v.length}` : typeof v, size(v));
  }
  const players = s.players as Array<Record<string, unknown>>;
  console.log('  players.length', players.length);
  const byKey = new Map<string, number>();
  for (const p of players)
    for (const [k, v] of Object.entries(p)) byKey.set(k, (byKey.get(k) ?? 0) + size(v) + enc.encode(JSON.stringify(k)).length + 3);
  for (const [k, v] of [...byKey.entries()].sort((a, b) => b[1] - a[1])) console.log('  player.' + k, v);
  const fs = s.franchiseSystems as Record<string, unknown> | undefined;
  if (fs) for (const [k, v] of Object.entries(fs)) console.log('  franchiseSystems.' + k, size(v));
  const staff = fs?.staff as Record<string, unknown> | undefined;
  if (staff) {
    for (const [k, v] of Object.entries(staff)) console.log('  staff.' + k, size(v), Array.isArray(v) ? `len=${v.length}` : '');
    const teams = staff.teams as Array<Record<string, unknown>> | undefined;
    console.log('  staff.teams[0]', JSON.stringify(teams?.[0])?.slice(0, 400));
    const fa = staff.freeAgents as unknown[] | undefined;
    console.log('  staff.freeAgents[0]', JSON.stringify(fa?.[0])?.slice(0, 400));
    console.log('  staff.takenNames sample', JSON.stringify((staff.takenNames as unknown[])?.slice(0, 5)));
  }
  const crisis = fs?.crisis as Record<string, unknown> | undefined;
  if (crisis) for (const [k, v] of Object.entries(crisis)) console.log('  crisis.' + k, size(v), Array.isArray(v) ? `len=${v.length}` : '');
  const morale = s.persistedMorale as Record<string, unknown> | undefined;
  if (morale) for (const [k, v] of Object.entries(morale)) console.log('  persistedMorale.' + k, size(v));
}

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('perf-universe-0'), teamCount: 30, years: 4 });
const baseProfile = resolveEraProfile(built.packaged, undefined, built.eraId);
const context = createEngineContext();
let state = built.state;
dump('initial', state);
let counter = 0;
function cmd(draft: Record<string, unknown>) {
  counter += 1;
  const command = { ...draft, commandId: `probe-${counter}`, runId: state.runId, expectedRevision: state.revision } as UniverseCommand;
  const profile = universeEraProfileForSeason(baseProfile, { seasonYear: state.seasonYear, baseSeasonYear: state.header.startedSeasonYear });
  const outcome = applyUniverseCommand(state, command, { nowIso: '2026-01-01T00:00:00.000Z', profile, context, experiment: createUniverseRuntimeDriver(state) });
  if (outcome.result.status !== 'accepted') throw new Error(`rejected ${command.type}: ${outcome.result.rejection?.code}`);
  state = outcome.state;
}
const t0 = performance.now();
let guard = 0;
const startYear = state.seasonYear;
while (guard++ < 300) {
  if (state.status !== 'active') break;
  if (state.phase === 'regular-season' && state.seasonYear !== startYear && state.season.completedRegularSlots === 0) break;
  switch (state.phase) {
    case 'regular-season': {
      const remaining = 82 - state.season.completedRegularSlots;
      cmd({ type: 'advance-hot-seat-regular', slots: Math.max(1, Math.min(10, remaining)) });
      break;
    }
    case 'playoffs': cmd({ type: 'advance-hot-seat-playoffs' }); break;
    case 'lottery-and-draft': cmd({ type: 'run-hot-seat-draft' }); break;
    case 'options-extensions-fa': cmd({ type: 'advance-hot-seat-offseason' }); break;
    case 'progression-and-retirements': cmd({ type: 'advance-hot-seat-progression' }); break;
    case 'next-season-setup': cmd({ type: 'advance-hot-seat-next-season' }); break;
    default: guard = 999;
  }
}
console.log('\nseason wall ms', (performance.now() - t0).toFixed(0));
dump('after season roll (start of year 2)', state);
