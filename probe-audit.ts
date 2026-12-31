// TEMPORARY audit probe (delete after use). Fixed-five equal-lineup audit per era.
import { simulateGame, createEngineContext } from './packages/engine/src/index.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { leagueAverageTeam } from './tools/cli/src/commands/calibrate.ts';
import { fixtureSeed } from './tools/cli/src/commands/sim.ts';

const era = process.argv[2] ?? '2020s';
const n = Number(process.argv[3] ?? 300);
const data = createPackagedData();
const profile = resolveEraProfile(data, undefined, era);
const pool = data.pool('lakers', profile.eraId);
const average = leagueAverageTeam(pool);
const context = createEngineContext();

let pts = 0, fga = 0, fgm = 0, tpa = 0, tpm = 0, fta = 0, ftm = 0, tov = 0, pf = 0, poss = 0, oreb = 0;
let marginSum = 0, blow20 = 0, blow30 = 0, close5 = 0, ot = 0, homeWins = 0, foulOuts = 0;
const zoneAtt: Record<string, number> = {}; const zoneMak: Record<string, number> = {};
let down10Q4Win = 0, down10Q4 = 0; // proxied below via period scores? need tape; skip
for (let i = 0; i < n; i++) {
  const result = simulateGame({ schemaVersion: 2, gameNumber: 1, seed: fixtureSeed('calibrate', i), dataVersion: profile.dataVersion, profile, home: average, away: average }, context);
  const b = result.home.box, o = result.away.box;
  pts += b.points; fga += b.fieldGoals.attempted; fgm += b.fieldGoals.made;
  tpa += b.threes.attempted; tpm += b.threes.made; fta += b.freeThrows.attempted; ftm += b.freeThrows.made;
  tov += b.turnovers; pf += b.fouls; poss += b.possessions; oreb += b.rebounds.offensive;
  const m = Math.abs(b.points - o.points); marginSum += m;
  if (m >= 20) blow20++; if (m >= 30) blow30++; if (m <= 5) close5++;
  if (result.overtimePeriods > 0) ot++;
  if (result.winner === 'home') homeWins++;
  for (const p of result.home.players.concat(result.away.players)) if (p.fouls >= 6) foulOuts++;
  for (const side of [result.home, result.away]) for (const z of side.shotZones) {
    zoneAtt[z.zone] = (zoneAtt[z.zone] ?? 0) + z.attempts; zoneMak[z.zone] = (zoneMak[z.zone] ?? 0) + z.makes;
  }
}
const possEst = poss / n;
console.log(`era=${era} n=${n} profile=${profile.profileVersion}`);
console.log(`ppg=${(pts / n).toFixed(1)} target=${profile.targets.pointsPerGame.value} poss=${possEst.toFixed(1)} target=${profile.targets.possessionsPerGame.value.toFixed(1)} ortg=${((pts / n) / possEst * 100).toFixed(1)} target=${profile.targets.offensiveRating.value.toFixed(1)}`);
console.log(`FG%=${(fgm / fga * 100).toFixed(1)} target=${(profile.targets.fieldGoalPct.value * 100).toFixed(1)} 3P%=${(tpm / tpa * 100).toFixed(1)} target=${(profile.targets.threePointPct.value * 100).toFixed(1)} 3PRate=${(tpa / (fga) * 100).toFixed(1)} target=${(profile.targets.threePointRate.value * 100).toFixed(1)} FT%=${(ftm / Math.max(1, fta) * 100).toFixed(1)} target=${(profile.targets.freeThrowPct.value * 100).toFixed(1)} FTA/g=${(fta / n).toFixed(1)} target=${profile.targets.freeThrowsAttemptedPerGame.value.toFixed(1)}`);
console.log(`TS%=${(pts / (2 * (fga + 0.44 * fta - (oreb) + tov) * (n / n)) * 100).toFixed(1)} tov/g=${(tov / n).toFixed(1)} pf/g=${(pf / n).toFixed(1)} targetPF=${profile.targets.personalFoulsPerGame.value.toFixed(1)} foulOutsPerGame=${(foulOuts / n).toFixed(2)}`);
console.log(`avgMargin=${(marginSum / n).toFixed(1)} 20+=${(blow20 / n * 100).toFixed(1)}% 30+=${(blow30 / n * 100).toFixed(1)}% close5=${(close5 / n * 100).toFixed(1)}% OT=${(ot / n * 100).toFixed(2)}% homeWin=${(homeWins / n * 100).toFixed(1)}%`);
for (const z of ['rim', 'shortMid', 'longMid', 'cornerThree', 'aboveBreakThree']) {
  const att = zoneAtt[z] ?? 0, mak = zoneMak[z] ?? 0;
  console.log(`zone ${z}: att%=${(att / (fga * 2) * 100).toFixed(1)} (target ${(profile.targets.zoneMix as any)[z].value * 100}%) FG%=${att ? (mak / att * 100).toFixed(1) : 'n/a'}`);
}
