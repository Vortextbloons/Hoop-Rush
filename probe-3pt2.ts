// TEMPORARY diagnostic (delete after use): shotShare-weighted 3PTarget prediction.
import { universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { toSimulationPlayer } from './packages/engine/src/league/season.ts';
import { prepareTeam } from './packages/engine/src/sim/prepare.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { cpuRotationFor } from './packages/engine/src/league/rotation.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('audit-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
const byTeam = new Map<string, typeof built.state.players>();
for (const p of built.state.players) { const a = byTeam.get(p.teamId) ?? []; a.push(p); byTeam.set(p.teamId, a); }
let expSum = 0, wSum = 0, usageExp = 0;
for (const roster of byTeam.values()) {
  const sorted = [...roster].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  let teamExp = 0;
  for (const [unit, weight] of [[sorted.slice(0, 5), 0.65], [sorted.slice(5, 10), 0.35]] as const) {
    const sims = unit.map((p) => toSimulationPlayer(p as never));
    const prep = prepareTeam({ teamId: 'x', displayName: 'x', players: sims } as never, profile);
    let uExp = 0, uW = 0;
    sims.forEach((sp, i) => {
      const zp = prep.zonePrep.get(prep.keyOf(sp));
      const share = prep.offense.shotShares[i] ?? 0;
      uExp += share * (zp?.threePointTarget ?? 0); uW += share;
    });
    teamExp += weight * (uExp / Math.max(1e-9, uW));
  }
  expSum += teamExp; wSum += 1;
}
console.log(`shotShare-weighted expected 3PRate (avg over teams): ${(expSum / wSum * 100).toFixed(1)}%  era=${(profile.parameters.league3PARate * 100).toFixed(1)}% realized(universe audit)=46.2%`);
