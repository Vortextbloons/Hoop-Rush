// TEMPORARY diagnostic (delete after use): universe team talent spread.
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('audit-0'), teamCount: 30, years: 4 });
const byTeam = new Map<string, number[]>();
const allOvr: number[] = [];
for (const p of built.state.players) {
  const a = byTeam.get(p.teamId) ?? []; a.push(p.summaryRatings.overallRating); byTeam.set(p.teamId, a);
  allOvr.push(p.summaryRatings.overallRating);
}
const rows = [...byTeam.entries()].map(([t, ovrs]) => {
  const s = [...ovrs].sort((a, b) => b - a);
  return { t, top5: s.slice(0, 5).reduce((x, y) => x + y, 0) / 5, top10: s.reduce((x, y) => x + y, 0) / s.length, best: s[0] ?? 0 };
}).sort((a, b) => b.top10 - a.top10);
for (const r of rows) console.log(`${r.t}: top10avg=${r.top10.toFixed(1)} top5avg=${r.top5.toFixed(1)} best=${r.best}`);
const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
console.log(`top10 team-mean spread: min=${rows.at(-1)?.top10.toFixed(1)} max=${rows[0]?.top10.toFixed(1)} sd=${sd(rows.map((r) => r.top10)).toFixed(2)}`);
console.log(`player ovr: sd=${sd(allOvr).toFixed(2)} min=${Math.min(...allOvr)} max=${Math.max(...allOvr)}`);
