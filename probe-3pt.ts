// TEMPORARY diagnostic (delete after use): why universe 3PRate runs hot.
import { universeEraProfileForSeason } from './packages/engine/src/index.ts';
import { toSimulationPlayer } from './packages/engine/src/league/season.ts';
import { threePointTarget, blendedZoneWeights } from './packages/engine/src/sim/usage.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './tools/cli/src/commands/lab-franchise-universe.ts';
import { resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('audit-0'), teamCount: 30, years: 4 });
const profile0 = resolveEraProfile(built.packaged, undefined, built.eraId);
const profile = universeEraProfileForSeason(profile0, { seasonYear: built.state.seasonYear, baseSeasonYear: built.state.header.startedSeasonYear });
let wSum = 0, tW = 0, tendW = 0, blend3W = 0;
let anchorsNull = 0, obsNull3 = 0, recon = 0, total = 0;
const byOvr = new Map<string, { w: number; t: number; n: number }>();
for (const p of built.state.players) {
  const sp = toSimulationPlayer(p);
  total++;
  if (p.anchors === undefined || p.anchors === null) anchorsNull++;
  else if ((p.anchors as any).threePointAttemptRate === null || (p.anchors as any).threePointAttemptRate === undefined) obsNull3++;
  if (sp.reconstructedThreePoint !== undefined) recon++;
  const target = threePointTarget(sp, profile);
  const blend = blendedZoneWeights(sp, profile);
  const blend3 = (blend[3] ?? 0) + (blend[4] ?? 0);
  const usage = Math.max(0.01, sp.tendencies.usageRate);
  wSum += usage; tW += usage * target; tendW += usage * (sp.tendencies.threePointRate / 100); blend3W += usage * blend3;
  const ovr = p.summaryRatings.overallRating;
  const band = ovr >= 82 ? '82+' : ovr >= 78 ? '78-81' : ovr >= 74 ? '74-77' : 'under74';
  const e = byOvr.get(band) ?? { w: 0, t: 0, n: 0 }; e.w += usage; e.t += usage * target; e.n++; byOvr.set(band, e);
}
console.log(`players=${total} anchorsNull=${anchorsNull} obsRateNull=${obsNull3} reconstructed=${recon}`);
console.log(`usage-weighted threePointTarget=${(tW / wSum * 100).toFixed(1)}% tendencyRate=${(tendW / wSum * 100).toFixed(1)}% blend3=${(blend3W / wSum * 100).toFixed(1)}% eraRate=${(profile.parameters.league3PARate * 100).toFixed(1)}%`);
for (const [band, e] of byOvr) console.log(`band ${band}: n=${e.n} usageWtdTarget=${(e.t / e.w * 100).toFixed(1)}%`);
