// TEMPORARY diagnostic (delete after use): multi-season persistence via lab clock.
import { buildInitialUniverseLeague, resolveUniverseSeed, runUniverseLab } from './tools/cli/src/commands/lab-franchise-universe.ts';

const seedArg = process.argv[2] ?? 'persist-0';
const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed(seedArg), teamCount: 30, years: 4 });
const t0 = performance.now();
const { state } = runUniverseLab(built.state);
console.log(`ran in ${((performance.now() - t0) / 1000).toFixed(0)}s status=${state.status} historySeasons=${state.history.length}`);
const first = state.history[0] as unknown as Record<string, unknown> | undefined;
console.log('history[0] keys:', first ? Object.keys(first).join(',') : 'none');
type Standing = { teamId: string; wins: number; qualified: boolean };
const seasons = state.history.map((h) => (h as unknown as { standings: Standing[] }).standings);
function corr(xs: number[], ys: number[]): number {
  const n = xs.length; const mx = xs.reduce((a, b) => a + b, 0) / n; const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { const a = (xs[i] ?? 0) - mx, b = (ys[i] ?? 0) - my; num += a * b; dx += a * a; dy += b * b; }
  return num / Math.max(1e-9, Math.sqrt(dx * dy));
}
let pairs = 0, corrSum = 0, retSum = 0, retN = 0;
for (let s = 0; s + 1 < seasons.length; s++) {
  const a = seasons[s]!, b = seasons[s + 1]!;
  const wOf = (rows: Standing[]) => new Map(rows.map((r) => [r.teamId, r.wins]));
  const wa = wOf(a), wb = wOf(b);
  const ids = [...wa.keys()];
  const c = corr(ids.map((id) => wa.get(id) ?? 0), ids.map((id) => wb.get(id) ?? 0));
  const qualA = new Set(a.filter((r) => r.qualified).map((r) => r.teamId));
  const qualB = new Set(b.filter((r) => r.qualified).map((r) => r.teamId));
  const retained = [...qualA].filter((id) => qualB.has(id)).length;
  console.log(`season ${s}->${s + 1}: winsCorr=${c.toFixed(3)} playoffRetention=${retained}/${qualA.size} (${(retained / Math.max(1, qualA.size) * 100).toFixed(0)}%) winRange=${Math.min(...wa.values())}-${Math.max(...wa.values())}`);
  pairs++; corrSum += c; retSum += retained / Math.max(1, qualA.size); retN++;
  // roster churn proxy: overall rating changes not available here; skip
}
console.log(`AVG winsCorr=${(corrSum / Math.max(1, pairs)).toFixed(3)} retention=${(retSum / Math.max(1, retN) * 100).toFixed(1)}% (real: corr~0.615 retention~76%)`);
