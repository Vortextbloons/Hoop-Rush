// TEMP AUDIT PROBE - delete after use. Explore one universe season return shape + timing.
import { buildInitialUniverseLeague, runUniverseLab, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';

const t0 = performance.now();
const { state } = buildInitialUniverseLeague({ seed: resolveUniverseSeed('probe-uni-1'), teamCount: 30, years: 5, variant: 'franchise' });
console.log(
  `built league in ${((performance.now() - t0) / 1000).toFixed(1)}s seasonYear=${state.seasonYear} players=${state.players.length} phase=${state.phase}`,
);
const t1 = performance.now();
const result = runUniverseLab(state, { stopAfterSeasons: 1, attemptTrades: false });
const s: any = result.state;
console.log(
  `season 1 in ${((performance.now() - t1) / 1000).toFixed(1)}s phase=${s.phase} seasonYear=${s.seasonYear} completedSlots=${s.season?.completedRegularSlots}`,
);
console.log('season keys:', Object.keys(s.season ?? {}).join(','));
console.log(
  'regularPlayerStats:',
  Array.isArray(s.season?.regularPlayerStats) ? s.season.regularPlayerStats.length : s.season?.regularPlayerStats,
);
console.log('playerStats:', Array.isArray(s.season?.playerStats) ? s.season.playerStats.length : s.season?.playerStats);
console.log('history len:', s.history?.length, 'history[0] keys:', s.history?.[0] ? Object.keys(s.history[0]).join(',') : 'none');
if (s.season?.regularPlayerStats?.length) console.log('sample row:', JSON.stringify(s.season.regularPlayerStats[0]));
if (s.history?.[0]) console.log('history0 sample:', JSON.stringify(s.history[0]).slice(0, 1200));
console.log('diagnostics keys:', Object.keys(result.diagnostics ?? {}).join(','));
