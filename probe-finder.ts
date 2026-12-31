// Temporary perf probe (delete after use). Times the trade-offer finder in isolation.
import { createEngineContext, createUniverseRuntimeDriver, universeEraProfileForSeason, universeTradeOffersForUserBestPlayer } from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('perf-universe-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
const context = createEngineContext();
const state = built.state;
advanceUniverseRegular(state, 2, profile, context, { experiment: createUniverseRuntimeDriver(state) });
universeTradeOffersForUserBestPlayer(state);
const t0 = performance.now();
let total = 0;
for (let i = 0; i < 30; i += 1) total += universeTradeOffersForUserBestPlayer(state).length;
console.log('tradeOffersForUserBestPlayer avg ms', ((performance.now() - t0) / 30).toFixed(2), 'offers/first', total / 30);
