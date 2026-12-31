// TEMPORARY probe (delete after use): 30-team fixed-five league proxy.
import { seedSchema, simulationPlayerSchema, type Position, type SimulationPlayer, type SimulationTeam } from '@hoop-rush/data-contracts';
import { createEngineContext, createGameBatchSimulator } from '../../packages/engine/src/index.ts';
import { seedFromString } from '../../packages/test-fixtures/src/index.ts';
import { createPackagedData, resolveEraProfile } from './src/commands/data-loader.ts';
import { toSimulationPlayer } from '../../packages/engine/src/modes/sandbox/adapters.ts';

const SEASON = '2023-24';
const GAMES_PER_PAIR = 16;
const data = createPackagedData();
const profile = resolveEraProfile(data, undefined, '2020s');
const catalog = data.draftCatalog().candidates.filter((c) => c.seasonKey === SEASON);
const byFranchise = new Map<string, typeof catalog>();
for (const c of catalog) {
  const list = byFranchise.get(c.franchiseId) ?? [];
  list.push(c);
  byFranchise.set(c.franchiseId, list);
}
const SLOTS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
function toSim(c: (typeof catalog)[number]): SimulationPlayer {
  return simulationPlayerSchema.parse({
    playerId: c.playerId,
    playerVersionId: c.playerVersionId,
    displayName: c.displayName,
    positions: [...c.positions.playable],
    heightInches: c.heightInches,
    weightLbs: c.weightLbs,
    ratings: c.detailedRatings,
    tendencies: c.tendencies,
    ...(c.anchors === undefined ? {} : { anchors: c.anchors }),
    overall: c.summaryRatings.overallRating,
  });
}
const teams: SimulationTeam[] = [];
for (const [franchiseId, players] of [...byFranchise.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const used = new Set<string>();
  const five: SimulationPlayer[] = [];
  for (const slot of SLOTS) {
    const ranked = [...players].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
    const best =
      ranked.find((p) => p.positions.playable.includes(slot) && !used.has(p.playerId)) ??
      ranked.find((p) => !used.has(p.playerId));
    if (best === undefined) break;
    used.add(best.playerId);
    five.push(toSim(best));
  }
  if (five.length < 5) {
    const pool = data.pool(franchiseId, '2020s');
    const rankedPool = [...pool.players].sort(
      (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating,
    );
    for (const candidate of rankedPool) {
      if (five.length >= 5) break;
      if (used.has(candidate.playerId)) continue;
      used.add(candidate.playerId);
      five.push(toSimulationPlayer(candidate));
    }
  }
  if (five.length < 5) throw new Error(`could not build five for ${franchiseId} (${String(five.length)})`);
  teams.push({ teamId: franchiseId, displayName: franchiseId, players: five });
}
console.log('teams:', teams.length);
const simulate = createGameBatchSimulator(createEngineContext());
interface Agg { pts: number; oppPts: number; poss: number; est: number; fgm: number; fga: number; tpm: number; tpa: number; tov: number; fta: number; rimM: number; rimA: number; wins: number; games: number }
const agg = new Map<string, Agg>(teams.map((t) => [t.teamId, { pts: 0, oppPts: 0, poss: 0, est: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, tov: 0, fta: 0, rimM: 0, rimA: 0, wins: 0, games: 0 }]));
let games = 0, ots = 0, homeWins = 0;
const margins: number[] = [];
const pairMargins = new Map<string, number[]>();
for (let i = 0; i < teams.length; i += 1) {
  for (let j = i + 1; j < teams.length; j += 1) {
    const home0 = teams[i]!;
    const away0 = teams[j]!;
    const key = `${home0.teamId}|${away0.teamId}`;
    const list: number[] = [];
    pairMargins.set(key, list);
    for (let g = 0; g < GAMES_PER_PAIR; g += 1) {
      const home = g % 2 === 0 ? home0 : away0;
      const away = g % 2 === 0 ? away0 : home0;
      const result = simulate({
        schemaVersion: 2,
        seed: seedSchema.parse(seedFromString(`league-proxy-${key}-${String(g)}`)),
        gameNumber: 1,
        dataVersion: 'probe',
        profile,
        home,
        away,
      });
      games += 1;
      if (result.overtimePeriods > 0) ots += 1;
      if (result.winner === 'home') homeWins += 1;
      const m = result.home.box.points - result.away.box.points;
      margins.push(m);
      list.push(m);
      for (const [team, other] of [[result.home, result.away], [result.away, result.home]] as const) {
        const a = agg.get(team.teamId)!;
        a.games += 1;
        if (team.box.points > other.box.points) a.wins += 1;
        a.pts += team.box.points;
        a.oppPts += other.box.points;
        a.poss += team.box.possessions;
        a.est += team.box.fieldGoals.attempted + 0.44 * team.box.freeThrows.attempted + team.box.turnovers;
        a.fgm += team.box.fieldGoals.made;
        a.fga += team.box.fieldGoals.attempted;
        a.tpm += team.box.threes.made;
        a.tpa += team.box.threes.attempted;
        a.tov += team.box.turnovers;
        a.fta += team.box.freeThrows.attempted;
        const rim = team.shotZones.find((z) => z.zone === 'rim');
        a.rimM += rim?.makes ?? 0;
        a.rimA += rim?.attempts ?? 0;
      }
    }
  }
}
const mean = margins.reduce((s, v) => s + v, 0) / margins.length;
const sd = Math.sqrt(margins.reduce((s, v) => s + (v - mean) ** 2, 0) / (margins.length - 1));
const pairMeans = [...pairMargins.values()].map((list) => list.reduce((s, v) => s + v, 0) / list.length);
const pairMeanSd = Math.sqrt(pairMeans.reduce((s, v) => s + (v - 0) ** 2, 0) / pairMeans.length);
const withinVar = [...pairMargins.values()].reduce((acc, list) => {
  const pm = list.reduce((s, v) => s + v, 0) / list.length;
  return acc + list.reduce((s, v) => s + (v - pm) ** 2, 0);
}, 0) / (margins.length - pairMargins.size);
const rows = teams.map((t) => {
  const a = agg.get(t.teamId)!;
  const bbref = a.poss / 0.93;
  return {
    team: t.teamId,
    ovr: t.players.reduce((s, p) => s + (p.overall ?? 0), 0) / 5,
    ppg: a.pts / a.games,
    pace: bbref / a.games,
    estPace: a.est / a.games,
    ortg: (a.pts / bbref) * 100,
    drtg: (a.oppPts / bbref) * 100,
    fg: a.fgm / a.fga,
    rim: a.rimM / Math.max(1, a.rimA),
    tovPct: a.tov / (a.fga + 0.44 * a.fta + a.tov),
    winPct: a.wins / a.games,
  };
});
const avg = (f: (r: (typeof rows)[number]) => number): number => rows.reduce((s, r) => s + f(r), 0) / rows.length;
const spread = (f: (r: (typeof rows)[number]) => number): number => Math.max(...rows.map(f)) - Math.min(...rows.map(f));
const tot = [...agg.values()].reduce((acc, a) => ({
  fgm: acc.fgm + a.fgm, fga: acc.fga + a.fga, tpm: acc.tpm + a.tpm, tpa: acc.tpa + a.tpa, rimM: acc.rimM + a.rimM, rimA: acc.rimA + a.rimA,
}), { fgm: 0, fga: 0, tpm: 0, tpa: 0, rimM: 0, rimA: 0 });
console.log(JSON.stringify({
  games,
  ppg: avg((r) => r.ppg).toFixed(1),
  pace: avg((r) => r.pace).toFixed(1),
  estPace: avg((r) => r.estPace).toFixed(1),
  fgPct: (tot.fgm / tot.fga).toFixed(4),
  threePct: (tot.tpm / tot.tpa).toFixed(4),
  threeRate: (tot.tpa / tot.fga).toFixed(4),
  rimPct: (tot.rimM / tot.rimA).toFixed(4),
  tovPct: avg((r) => r.tovPct).toFixed(4),
  marginSd: sd.toFixed(2),
  matchupSd: pairMeanSd.toFixed(2),
  withinSd: Math.sqrt(withinVar).toFixed(2),
  blow20: (margins.filter((m) => Math.abs(m) >= 20).length / margins.length).toFixed(3),
  blow30: (margins.filter((m) => Math.abs(m) >= 30).length / margins.length).toFixed(3),
  otPct: (ots / games).toFixed(4),
  homeWinPct: (homeWins / games).toFixed(3),
  ortgSpread: spread((r) => r.ortg).toFixed(1),
  drtgSpread: spread((r) => r.drtg).toFixed(1),
  paceSpread: spread((r) => r.pace).toFixed(1),
  winPctRange: `${Math.min(...rows.map((r) => r.winPct)).toFixed(2)}-${Math.max(...rows.map((r) => r.winPct)).toFixed(2)}`,
}, null, 1));
console.log('best:', rows.sort((a, b) => b.ortg - b.drtg - (a.ortg - a.drtg)).slice(0, 3).map((r) => `${r.team} net ${(r.ortg - r.drtg).toFixed(1)}`).join(', '));
console.log('worst:', [...rows].sort((a, b) => a.ortg - a.drtg - (b.ortg - b.drtg)).slice(0, 3).map((r) => `${r.team} net ${(r.ortg - r.drtg).toFixed(1)}`).join(', '));
