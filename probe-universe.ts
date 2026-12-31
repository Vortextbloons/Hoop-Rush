// TEMPORARY audit probe (delete after use). Universe full-court season sample.
import { createEngineContext, createUniverseRuntimeDriver, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';

const slots = Number(process.argv[2] ?? 20);
const seedArg = process.argv[3] ?? 'audit-0';
const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed(seedArg), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
const context = createEngineContext();
const state = built.state;
const exp = createUniverseRuntimeDriver(state);
const t0 = performance.now();
while (state.season.completedRegularSlots < slots) {
  advanceUniverseRegular(state, Math.min(10, slots - state.season.completedRegularSlots), profile, context, { experiment: exp });
}
const ms = performance.now() - t0;
const games = state.season.games;
const n = games.length;
let margin = 0, b20 = 0, b30 = 0, close5 = 0, ot = 0, homeW = 0, pts = 0;
const wins = new Map<string, number>(); const losses = new Map<string, number>();
for (const g of games) {
  const m = Math.abs(g.homePoints - g.awayPoints); margin += m; pts += g.homePoints + g.awayPoints;
  if (m >= 20) b20++; if (m >= 30) b30++; if (m <= 5) close5++;
  if (g.overtimePeriods > 0) ot++;
  const hw = g.homePoints > g.awayPoints; if (hw) homeW++;
  const w = hw ? g.homeTeamId : g.awayTeamId, l = hw ? g.awayTeamId : g.homeTeamId;
  wins.set(w, (wins.get(w) ?? 0) + 1); losses.set(l, (losses.get(l) ?? 0) + 1);
}
console.log(`universe seed=${seedArg} era=${built.eraId} slots=${slots} games=${n} in ${ms.toFixed(0)}ms (${(ms / n).toFixed(1)}ms/game)`);
console.log(`ppg=${(pts / (2 * n)).toFixed(1)} avgMargin=${(margin / n).toFixed(1)} 20+=${(b20 / n * 100).toFixed(1)}% 30+=${(b30 / n * 100).toFixed(1)}% close5=${(close5 / n * 100).toFixed(1)}% OT=${(ot / n * 100).toFixed(2)}% homeWin=${(homeW / n * 100).toFixed(1)}%`);
const tot = [...wins.keys()].map((t) => ({ t, pct: (wins.get(t) ?? 0) / Math.max(1, games.filter((g) => g.homeTeamId === t || g.awayTeamId === t).length) })).sort((a, b) => a.pct - b.pct);
console.log('worst5 win%:', tot.slice(0, 5).map((x) => `${x.t} ${(x.pct * 100).toFixed(0)}`).join(' '), '| best5:', tot.slice(-5).map((x) => `${x.t} ${(x.pct * 100).toFixed(0)}`).join(' '));
const stats = state.season.playerStats;
let fga = 0, fgm = 0, tpa = 0, tpm = 0, fta = 0, ftm = 0, pf = 0, gp = 0;
const gpByOvr = new Map<string, number[]>();
const ovrOf = new Map(state.players.map((p) => [p.playerId, p.summaryRatings.overallRating]));
for (const s of stats) {
  fga += s.fga; fgm += s.fgm; tpa += s.tpa; tpm += s.tpm; fta += s.fta; ftm += s.ftm; pf += s.fouls;
  const ovr = ovrOf.get(s.playerId) ?? 0;
  const band = ovr >= 85 ? '85+' : ovr >= 80 ? '80-84' : ovr >= 75 ? '75-79' : 'under75';
  const arr = gpByOvr.get(band) ?? []; arr.push(s.gamesPlayed); gpByOvr.set(band, arr);
}
console.log(`FG%=${(fgm / fga * 100).toFixed(1)} 3P%=${(tpm / Math.max(1, tpa) * 100).toFixed(1)} 3PRate=${(tpa / fga * 100).toFixed(1)} FT%=${(ftm / Math.max(1, fta) * 100).toFixed(1)} FTA/g/team=${(fta / (2 * n)).toFixed(1)} PF/g/team=${(pf / (2 * n)).toFixed(1)}`);
for (const [band, arr] of gpByOvr) {
  arr.sort((a, b) => a - b);
  console.log(`GP band ${band}: n=${arr.length} median=${arr[Math.floor(arr.length / 2)]} p25=${arr[Math.floor(arr.length / 4)]}`);
}
const band3 = new Map<string, { fga: number; tpa: number }>();
for (const s of stats) {
  const ovr = ovrOf.get(s.playerId) ?? 0;
  const band = ovr >= 85 ? '85+' : ovr >= 80 ? '80-84' : ovr >= 75 ? '75-79' : 'under75';
  const e = band3.get(band) ?? { fga: 0, tpa: 0 }; e.fga += s.fga; e.tpa += s.tpa; band3.set(band, e);
}
for (const [band, e] of band3) console.log(`3PRate band ${band}: ${(e.tpa / Math.max(1, e.fga) * 100).toFixed(1)}% (fga=${e.fga})`);
