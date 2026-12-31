// TEMPORARY diagnostic (delete after use): fixed-five 3PRate with real universe players.
import { createEngineContext, simulateGame, universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { toSimulationPlayer } from './packages/engine/src/league/season.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { fixtureSeed } from './tools/cli/src/commands/sim.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('audit-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
const byTeam = new Map<string, typeof built.state.players>();
for (const p of built.state.players) { const a = byTeam.get(p.teamId) ?? []; a.push(p); byTeam.set(p.teamId, a); }
const teamIds = [...byTeam.keys()];
const sliceOff = Number(process.argv[2] ?? 0);
const top5 = (tid: string) => {
  const sorted = [...(byTeam.get(tid) ?? [])].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  const picked = sliceOff === -1 ? [...sorted.slice(0, 3), ...sorted.slice(5, 7)] : sorted.slice(sliceOff, sliceOff + 5);
  return { teamId: tid, displayName: tid, players: picked.map((p) => toSimulationPlayer(p as never)) };
};
const context = createEngineContext();
let fga = 0, tpa = 0, pts = 0, margins = 0, blow = 0, n = 0;
for (let k = 0; k < 15; k++) {
  const home = top5(teamIds[k]!); const away = top5(teamIds[k + 15]!);
  for (let i = 0; i < 10; i++) {
    const r = simulateGame({ schemaVersion: 2, gameNumber: 1, seed: fixtureSeed(`pair${k}`, i), dataVersion: profile.dataVersion, profile, home, away }, context);
    fga += r.home.box.fieldGoals.attempted + r.away.box.fieldGoals.attempted;
    tpa += r.home.box.threes.attempted + r.away.box.threes.attempted;
    pts += r.home.box.points + r.away.box.points;
    const m = Math.abs(r.home.box.points - r.away.box.points); margins += m; if (m >= 20) blow++; n++;
  }
}
console.log(`fixed-five real-player top5: games=${n} 3PRate=${(tpa / fga * 100).toFixed(1)}% ppg=${(pts / (2 * n)).toFixed(1)} avgMargin=${(margins / n).toFixed(1)} 20+=${(blow / n * 100).toFixed(1)}%`);
