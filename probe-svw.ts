// TEMPORARY diagnostic (delete after use): strong-vs-weak win rate + rating bump sensitivity.
import { createEngineContext, simulateGame } from './packages/engine/src/index.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { leagueAverageTeam, poolStrengthLineups } from './tools/cli/src/commands/calibrate.ts';
import { fixtureSeed } from './tools/cli/src/commands/sim.ts';

const era = process.argv[2] ?? '2020s';
const n = Number(process.argv[3] ?? 400);
const data = createPackagedData();
const profile = resolveEraProfile(data, undefined, era);
const pool = data.pool('lakers', profile.eraId);
const average = leagueAverageTeam(pool);
const { strong, weak } = poolStrengthLineups(pool);
const context = createEngineContext();
function bump(team: typeof average, delta: number) {
  return { ...team, players: team.players.map((p) => ({ ...p, ratings: Object.fromEntries(Object.entries(p.ratings).map(([k, v]) => [k, Math.max(0, Math.min(100, (v as number) + delta))])) })) };
}
function run(label: string, home: typeof average, away: typeof average) {
  let hw = 0, margin = 0, b20 = 0;
  for (let i = 0; i < n; i++) {
    const r = simulateGame({ schemaVersion: 2, gameNumber: 1, seed: fixtureSeed('svw', i), dataVersion: profile.dataVersion, profile, home, away }, context);
    if (r.winner === 'home') hw++;
    const m = r.home.box.points - r.away.box.points; margin += m; if (Math.abs(m) >= 20) b20++;
  }
  console.log(`${label}: homeWin=${(hw / n * 100).toFixed(1)}% avgSignedMargin=${(margin / n).toFixed(1)} 20+=${(b20 / n * 100).toFixed(1)}%`);
}
run('equal', average, average);
run('plus2', bump(average, 2), average);
run('plus4', bump(average, 4), average);
run('strongWeak', strong, weak);
console.log(`profile strongVsWeak target=${(profile.targets.strongVsWeakWinRate.value * 100).toFixed(0)}% ±${profile.targets.strongVsWeakWinRate.tolerance * 100}`);
