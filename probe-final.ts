// TEMPORARY audit probe (delete after use). Modes: ff <era> <n> | svw <era> <n> | uni <slots> <seed>
import { createEngineContext, createUniverseRuntimeDriver, simulateGame, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { leagueAverageTeam, poolStrengthLineups } from './tools/cli/src/commands/calibrate.ts';
import { fixtureSeed } from './tools/cli/src/commands/sim.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';

const mode = process.argv[2] ?? 'ff';
const context = createEngineContext();
if (mode === 'ff' || mode === 'svw') {
  const era = process.argv[3] ?? '2020s';
  const n = Number(process.argv[4] ?? 400);
  const data = createPackagedData();
  const profile = resolveEraProfile(data, undefined, era);
  const pool = data.pool('lakers', profile.eraId);
  const average = leagueAverageTeam(pool);
  const { strong, weak } = poolStrengthLineups(pool);
  const run = (label: string, home: typeof average, away: typeof average) => {
    let pts = 0, poss = 0, fga = 0, fgm = 0, tpa = 0, tpm = 0, fta = 0, ftm = 0, margin = 0, b20 = 0, b30 = 0, ot = 0, hw = 0;
    const zoneA: Record<string, number> = {}, zoneM: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = simulateGame({ schemaVersion: 2, gameNumber: 1, seed: fixtureSeed(label === 'equal' ? 'calibrate' : 'svw', i), dataVersion: profile.dataVersion, profile, home, away }, context);
      const b = r.home.box, o = r.away.box;
      pts += b.points; poss += b.possessions; fga += b.fieldGoals.attempted; fgm += b.fieldGoals.made;
      tpa += b.threes.attempted; tpm += b.threes.made; fta += b.freeThrows.attempted; ftm += b.freeThrows.made;
      const m = Math.abs(b.points - o.points); margin += m; if (m >= 20) b20++; if (m >= 30) b30++;
      if (r.overtimePeriods > 0) ot++; if (r.winner === 'home') hw++;
      for (const side of [r.home, r.away]) for (const z of side.shotZones) { zoneA[z.zone] = (zoneA[z.zone] ?? 0) + z.attempts; zoneM[z.zone] = (zoneM[z.zone] ?? 0) + z.makes; }
    }
    console.log(`${label} era=${era} n=${n} ppg=${(pts / n).toFixed(1)}(tgt ${profile.targets.pointsPerGame.value.toFixed(1)}) poss=${(poss / n).toFixed(1)}(tgt ${profile.targets.possessionsPerGame.value.toFixed(1)}) FG%=${(fgm / fga * 100).toFixed(1)}(tgt ${(profile.targets.fieldGoalPct.value * 100).toFixed(1)}) 3P%=${(tpm / Math.max(1, tpa) * 100).toFixed(1)} 3PR=${(tpa / fga * 100).toFixed(1)}(tgt ${(profile.targets.threePointRate.value * 100).toFixed(1)}) FT%=${(ftm / Math.max(1, fta) * 100).toFixed(1)} margin=${(margin / n).toFixed(1)} 20+=${(b20 / n * 100).toFixed(1)}% 30+=${(b30 / n * 100).toFixed(1)}% OT=${(ot / n * 100).toFixed(2)}% homeWin=${(hw / n * 100).toFixed(1)}%`);
    if (label === 'equal') for (const z of ['rim', 'shortMid', 'longMid', 'cornerThree', 'aboveBreakThree']) console.log(`  zone ${z}: FG%=${zoneA[z] ? (zoneM[z]! / zoneA[z]! * 100).toFixed(1) : 'n/a'} att%=${(zoneA[z]! / (fga * 2) * 100).toFixed(1)}`);
  };
  run('equal', average, average);
  if (mode === 'svw') run('strongWeak', strong, weak);
} else if (mode === 'uni') {
  const slots = Number(process.argv[3] ?? 82);
  const seedArg = process.argv[4] ?? 'audit-0';
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed(seedArg), teamCount: 30, years: 4 });
  const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
  const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
  const state = built.state;
  const exp = createUniverseRuntimeDriver(state);
  while (state.season.completedRegularSlots < slots) advanceUniverseRegular(state, Math.min(10, slots - state.season.completedRegularSlots), profile, context, { experiment: exp });
  const games = state.season.games; const n = games.length;
  let margin = 0, b20 = 0, b30 = 0, close5 = 0, ot = 0, homeW = 0, pts = 0;
  for (const g of games) {
    const m = Math.abs(g.homePoints - g.awayPoints); margin += m; pts += g.homePoints + g.awayPoints;
    if (m >= 20) b20++; if (m >= 30) b30++; if (m <= 5) close5++; if (g.overtimePeriods > 0) ot++; if (g.homePoints > g.awayPoints) homeW++;
  }
  const stats = state.season.playerStats;
  let fga = 0, fgm = 0, tpa = 0, tpm = 0, fta = 0, ftm = 0, oreb = 0, tov = 0, pf = 0, ptsAll = 0;
  const teamAgg = new Map<string, { fga: number; fta: number; oreb: number; tov: number; pts: number }>();
  const teamOf = new Map(state.players.map((p) => [p.playerId, p.teamId]));
  for (const s of stats) {
    fga += s.fga; fgm += s.fgm; tpa += s.tpa; tpm += s.tpm; fta += s.fta; ftm += s.ftm; oreb += s.offRebounds; tov += s.turnovers; pf += s.fouls; ptsAll += s.points;
    const t = teamOf.get(s.playerId) ?? '?'; const e = teamAgg.get(t) ?? { fga: 0, fta: 0, oreb: 0, tov: 0, pts: 0 };
    e.fga += s.fga; e.fta += s.fta; e.oreb += s.offRebounds; e.tov += s.turnovers; e.pts += s.points; teamAgg.set(t, e);
  }
  const possBB = (fga + 0.44 * fta - oreb + tov) / (2 * n);
  const ortgs = [...teamAgg.values()].map((e) => (e.pts / Math.max(1, e.fga + 0.44 * e.fta - e.oreb + e.tov)) * 100);
  const sd = (xs: number[]) => { const m2 = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m2) ** 2, 0) / xs.length); };
  console.log(`uni seed=${seedArg} games=${n} ppg=${(pts / (2 * n)).toFixed(1)} possBB=${possBB.toFixed(1)} ORtgSD=${sd(ortgs).toFixed(1)} FG%=${(fgm / fga * 100).toFixed(1)} 3P%=${(tpm / Math.max(1, tpa) * 100).toFixed(1)} 3PR=${(tpa / fga * 100).toFixed(1)} FT%=${(ftm / Math.max(1, fta) * 100).toFixed(1)} FTA/g=${(fta / (2 * n)).toFixed(1)} PF/g=${(pf / (2 * n)).toFixed(1)} margin=${(margin / n).toFixed(1)} 20+=${(b20 / n * 100).toFixed(1)}% 30+=${(b30 / n * 100).toFixed(1)}% close5=${(close5 / n * 100).toFixed(1)}% OT=${(ot / n * 100).toFixed(2)}% homeWin=${(homeW / n * 100).toFixed(1)}%`);
}
