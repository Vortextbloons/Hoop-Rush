/* Auto-generated player variance (playstyle diversity) + bust rates by draft slot.
 * Run: bun autogen-variance-test.ts (seeded, deterministic) */
import { seedFromString, seedSchema, type Seed } from './packages/data-contracts/src/index.ts';
import {
  createUniverseProspectClass,
  newProspectClassBuildState,
  draftClassQualityOffsetFor,
} from './packages/engine/src/franchise-universe/player-factory.ts';
import { simulatePlayerProgression, growthFamilyScores, type GrowthFamily } from './packages/engine/src/progression/index.ts';
import { progressionTrajectoryForArc } from './packages/engine/src/prospect-gen/adapters.ts';
import { CORE_RATING_KEYS } from './packages/data-contracts/src/index.ts';

const seed = (s: string): Seed => seedSchema.parse(seedFromString(s));
const pct = (n: number, d: number) => (d ? +((n / d) * 100).toFixed(2) : 0);
const mean = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : 0);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return +Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)).toFixed(2);
};
const FAMILIES: GrowthFamily[] = ['athleticism', 'shooting', 'playmaking', 'perimeterDefense', 'rimProtection', 'rebounding'];
const byGroup = <T>(items: T[], key: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const t of items) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return m;
};

function generate(slider: number) {
  const offset = draftClassQualityOffsetFor(slider);
  const all: any[] = [];
  for (let c = 0; c < 200; c++) {
    const cls = createUniverseProspectClass({
      draftYear: 2030 + c,
      classSeed: seed(`av-class-${c}`),
      profileSeedFor: (i) => seed(`av-prof-${c}-${i}`),
      buildState: newProspectClassBuildState(),
      qualityOffset: offset,
    });
    cls.forEach((p, index) => all.push({ ...p, _index: index }));
  }
  return all;
}
const enrich = (p: any) => {
  const fam = growthFamilyScores(p.detailedRatings);
  const vals = FAMILIES.map((f) => fam[f]);
  const topFamily = FAMILIES[vals.indexOf(Math.max(...vals))]!;
  const core = CORE_RATING_KEYS.map((k) => p.detailedRatings[k]);
  return {
    ...p,
    fam,
    gap: Math.max(...vals) - Math.min(...vals),
    topFamily,
    eliteCount: core.filter((v) => v >= 80).length,
    weakCount: core.filter((v) => v <= 55).length,
  };
};

/* ===== Variance / playstyle diversity (slider 50) ===== */
const all50 = generate(50).map(enrich);
const variance: Record<string, unknown> = {
  total: all50.length,
  overallGap: { mean: mean(all50.map((p) => p.gap)), sd: sd(all50.map((p) => p.gap)) },
  gapHistogramPct: Object.fromEntries(
    ['0-5', '5-10', '10-15', '15-20', '20+'].map((label, i) => {
      const lo = [0, 5, 10, 15, 20][i]!;
      const hi = [5, 10, 15, 20, 999][i]!;
      return [label, pct(all50.filter((p) => p.gap >= lo && p.gap < hi).length, all50.length)];
    }),
  ),
  specialists_ge15_pct: pct(all50.filter((p) => p.gap >= 15).length, all50.length),
  specialists_ge20_pct: pct(all50.filter((p) => p.gap >= 20).length, all50.length),
  flat_lt8_pct: pct(all50.filter((p) => p.gap < 8).length, all50.length),
  meanEliteSkills_ge80: mean(all50.map((p) => p.eliteCount)),
  meanWeakSkills_le55: mean(all50.map((p) => p.weakCount)),
  topFamilyShare: Object.fromEntries(FAMILIES.map((f) => [f, pct(all50.filter((p) => p.topFamily === f).length, all50.length)])),
  byPosition: {} as Record<string, unknown>,
  archetypeEntropy: 0,
  topArchetypes: [] as [string, number][],
  arcShare: {} as Record<string, number>,
};
{
  const byPos: Record<string, unknown> = {};
  for (const [pos, group] of byGroup(all50, (p) => p.primaryPosition)) {
    const archetypes = [...byGroup(group, (p) => p.compArchetype)]
      .map(([k, v]) => [k, v.length] as [string, number])
      .sort((a, b) => b[1] - a[1]);
    const tendencySpread = (key: string) => {
      const xs = group.map((p) => (p.tendencies as Record<string, number>)[key] ?? 0).sort((a, b) => a - b);
      const q = (f: number) => xs[Math.min(xs.length - 1, Math.floor(f * xs.length))]!;
      return { p25: q(0.25), median: q(0.5), p75: q(0.75), sd: sd(xs) };
    };
    byPos[pos] = {
      n: group.length,
      meanOvr: mean(group.map((p) => p.trueOverall)),
      familyMeans: Object.fromEntries(FAMILIES.map((f) => [f, mean(group.map((p) => p.fam[f]))])),
      familySds: Object.fromEntries(FAMILIES.map((f) => [f, sd(group.map((p) => p.fam[f]))])),
      meanGap: mean(group.map((p) => p.gap)),
      specialists_ge15_pct: pct(group.filter((p) => p.gap >= 15).length, group.length),
      topFamilyShare: Object.fromEntries(FAMILIES.map((f) => [f, pct(group.filter((p) => p.topFamily === f).length, group.length)])),
      topArchetype: archetypes[0] ? `${archetypes[0][0]} (${pct(archetypes[0][1], group.length)}%)` : null,
      distinctArchetypes: archetypes.length,
      tendencies: {
        usageRate: tendencySpread('usageRate'),
        threePointRate: tendencySpread('threePointRate'),
        passRate: tendencySpread('passRate'),
      },
    };
  }
  variance.byPosition = byPos;
  const archetypes = [...byGroup(all50, (p) => p.compArchetype)]
    .map(([k, v]) => [k, v.length] as [string, number])
    .sort((a, b) => b[1] - a[1]);
  const entropy = archetypes.reduce((acc, [, count]) => {
    const pr = count / all50.length;
    return acc - pr * Math.log2(pr);
  }, 0);
  variance.archetypeEntropy = +entropy.toFixed(3);
  variance.topArchetypes = archetypes.slice(0, 10).map(([k, v]) => [k, pct(v, all50.length)] as [string, number]);
  variance.arcShare = Object.fromEntries([...byGroup(all50, (p) => p.hiddenArc)].map(([k, v]) => [k, pct(v.length, all50.length)]));
  variance.distinctArchetypes = archetypes.length;
}
console.log(
  'VARIANCE',
  JSON.stringify({
    gap: variance.overallGap,
    hist: variance.gapHistogramPct,
    specialists15: variance.specialists_ge15_pct,
    flat: variance.flat_lt8_pct,
    entropy: variance.archetypeEntropy,
    distinct: variance.distinctArchetypes,
  }),
);
console.log('TOP-ARCHETYPES', JSON.stringify(variance.topArchetypes));
console.log('ARCS', JSON.stringify(variance.arcShare));

/* ===== Bust rates by draft slot (developed peaks) ===== */
const bucketOf = (i: number) =>
  i < 1 ? 'pick1' : i < 5 ? 'picks2-5' : i < 14 ? 'picks6-14' : i < 29 ? 'picks15-29' : i < 44 ? 'picks30-44' : 'picks45-60';
function developedPeaks(sample: any[], mpg: number) {
  return sample.map((p) => {
    const r = simulatePlayerProgression({
      seed: seed(`av-dev-${p.prospectId}`),
      years: 16,
      player: {
        playerId: p.prospectId,
        displayName: p.displayName,
        positions: p.playablePositions,
        age: p.age,
        ratings: p.detailedRatings,
        tendencies: p.tendencies,
        minutesPerGame: mpg,
        mentorship: 'none',
        trajectory: progressionTrajectoryForArc(p.hiddenArc),
        peakOverall: p.trueOverall,
        potentialOverall: p.trueCeilingOverall,
        baselineSummary: p.summaryRatings,
      } as never,
    });
    return Math.max(...r.rows.map((x) => x.overall));
  });
}
const bust: Record<string, unknown> = {};
for (const slider of [50, 100]) {
  const pool = slider === 50 ? all50 : generate(100).map(enrich);
  bust[`slider${slider}`] = {};
  const byBucket = byGroup(pool, (p) => bucketOf(p._index));
  for (const [bucket, group] of byBucket) {
    const stride = Math.max(1, Math.floor(group.length / 400));
    const sample = group.filter((_, i) => i % stride === 0);
    const peaks = developedPeaks(sample, 28);
    const n = peaks.length;
    (bust[`slider${slider}`] as Record<string, unknown>)[bucket] = {
      n,
      draftDayOvr_ge70_pct: pct(group.filter((p) => p.trueOverall >= 70).length, group.length),
      bust_peak_lt75_pct: pct(peaks.filter((x) => x < 75).length, n),
      bust_peak_lt80_pct: pct(peaks.filter((x) => x < 80).length, n),
      neverStar_peak_lt85_pct: pct(peaks.filter((x) => x < 85).length, n),
      star90_pct: pct(peaks.filter((x) => x >= 90).length, n),
      meanPeak: mean(peaks),
    };
  }
  // Buried scenario for top picks: 12 MPG instead of 28.
  for (const bucket of ['pick1', 'picks2-5', 'picks6-14']) {
    const group = byBucket.get(bucket) ?? [];
    const stride = Math.max(1, Math.floor(group.length / 400));
    const sample = group.filter((_, i) => i % stride === 0);
    const peaks = developedPeaks(sample, 12);
    (bust[`slider${slider}`] as Record<string, unknown>)[`${bucket}@12mpg`] = {
      n: peaks.length,
      bust_peak_lt80_pct: pct(peaks.filter((x) => x < 80).length, peaks.length),
      star90_pct: pct(peaks.filter((x) => x >= 90).length, peaks.length),
      meanPeak: mean(peaks),
    };
  }
}
console.log('BUST', JSON.stringify(bust, null, 1));

const fs = await import('node:fs');
fs.writeFileSync('autogen-variance-results.json', JSON.stringify({ variance, bust }, null, 2));
console.log('WROTE autogen-variance-results.json');
