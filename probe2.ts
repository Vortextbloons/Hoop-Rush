// Temporary perf probe 2 (delete after use).
import { createEngineContext, createUniverseRuntimeDriver, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { toTradeLeagueIndex } from './packages/engine/src/franchise-universe/projections.ts';
import { universeShopTradePlayer, universeTradeOffersForUserBestPlayer } from './packages/engine/src/franchise-universe/index.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';

const mode = process.argv[2] ?? 'index';
const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('perf-universe-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, {
  seasonYear: built.state.seasonYear,
  baseSeasonYear: built.state.header.startedSeasonYear,
});
const context = createEngineContext();
const state = built.state;

function time(label: string, n: number, fn: () => unknown) {
  const v = fn();
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  console.log(`${label}: ${((performance.now() - t0) / n).toFixed(2)} ms/op`, 'first:', JSON.stringify(v)?.slice(0, 80));
}
const enc = new TextEncoder();
const size = (v: unknown) => enc.encode(JSON.stringify(v)).length;
function dumpSizes(label: string) {
  console.log(`== ${label} total=${size(state)}`);
  for (const [k, v] of Object.entries(state)) if (size(v) > 2000) console.log(' ', k, size(v));
  const season: any = state.season;
  for (const [k, v] of Object.entries(season)) console.log('  season.' + k, size(v), Array.isArray(v) ? `len=${v.length}` : '');
}

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

if (mode === 'hash') {
  const exp = createUniverseRuntimeDriver(state);
  const t0 = performance.now();
  for (let s = 0; s < 10; s++) {
    advanceUniverseRegular(state, 1, profile, context, { experiment: exp });
    console.log(`slot ${s + 1} games=${fnv(JSON.stringify(state.season.games))} players=${fnv(JSON.stringify(state.players))}`);
  }
  const ms = performance.now() - t0;
  console.log(`advance10x1 ${ms.toFixed(0)}ms hash=${fnv(JSON.stringify(state))}`);
  console.log(`offers=${state.incomingTradeOffers.length} rumors=${state.tradeRumors.length} txns=${state.leagueTransactions.length}`);
} else if (mode === 'index') {
  time('toTradeLeagueIndex', 10, () => {
    const i = toTradeLeagueIndex(state);
    return i.snapshot.players.length;
  });
  const best = [...state.players]
    .filter((p) => p.teamId === state.userTeamId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0]!;
  time('universeShopTradePlayer(best)', 3, () => universeShopTradePlayer(state, best.playerId, { maxOffers: 2 }).length);
  time('universeTradeOffersForUserBestPlayer', 3, () => universeTradeOffersForUserBestPlayer(state).length);
} else if (mode === 'season-storage') {
  dumpSizes('initial');
  const exp = createUniverseRuntimeDriver(state);
  let t0 = performance.now();
  while (state.season.completedRegularSlots < 82) {
    advanceUniverseRegular(state, 10, profile, context, { experiment: exp });
  }
  console.log('regular season ms', (performance.now() - t0).toFixed(0));
  dumpSizes('after regular season');
  console.log('games', state.season.games.length, 'playerStats', state.season.playerStats.length);
  const g = state.season.games.find((x: any) => x.boxScore);
  console.log('user game summary size', g ? size(g) : 0, g ? Object.keys(g) : '');
  const ai = state.season.games.find((x: any) => !x.boxScore);
  console.log('ai game summary size', ai ? size(ai) : 0);
  console.log('health teams', Object.keys(seasonHealth(state)).length);
  function seasonHealth(s: any) {
    return s.season.health;
  }
}
