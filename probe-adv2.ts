// Temporary perf probe (delete after use). Profiles advanceUniverseRegular only.
import { createEngineContext, createUniverseRuntimeDriver, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('perf-universe-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, {
  seasonYear: built.state.seasonYear,
  baseSeasonYear: built.state.header.startedSeasonYear,
});
const context = createEngineContext();
const state = built.state;
const exp = createUniverseRuntimeDriver(state);
// Warmup: JIT + wasm instantiation + caches.
advanceUniverseRegular(state, 2, profile, context, { experiment: exp });
const t0 = performance.now();
const r = advanceUniverseRegular(state, 10, profile, context, { experiment: exp });
console.log('advance10', (performance.now() - t0).toFixed(1), 'ms', r.gamesSimulated, 'games');
