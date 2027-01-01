/* Compare Hoop Rush catalog distribution vs averaged NBA 2K25/26/27 launch
 * distributions; proxy-refit the linear skill calibration under 2K-target bands.
 * Run: bun nba2k-target-analysis.ts */
import { readFileSync } from 'node:fs';
import {
  rawSummaryRatingsOfRatings,
  ratingPositionGroupOf,
  overallBandForPercentile,
  OVERALL_BANDS,
  type OverallBand,
} from './packages/data-contracts/src/index.ts';

const catalog = JSON.parse(readFileSync('apps/web/static/data/franchise-universe/catalog.json', 'utf8'));
const seasons = Object.values<any>(catalog.seasons);

// Averaged 2K launch counts per OVR value (top spins from official launch lists).
const k25: Record<number, number> = {
  97: 3,
  96: 2,
  95: 3,
  94: 2,
  93: 3,
  92: 4,
  91: 1,
  90: 2,
  89: 6,
  88: 6,
  87: 7,
  86: 7,
  85: 7,
  84: 10,
  83: 7,
  82: 9,
  81: 21,
  80: 2,
};
const k26: Record<number, number> = {
  98: 2,
  97: 1,
  95: 2,
  94: 4,
  93: 5,
  92: 4,
  91: 2,
  90: 4,
  89: 5,
  88: 2,
  87: 10,
  86: 4,
  85: 8,
  84: 6,
  83: 6,
  82: 18,
  81: 17,
};
const k27: Record<number, number> = {
  97: 3,
  96: 3,
  95: 1,
  94: 1,
  93: 6,
  92: 1,
  91: 4,
  90: 2,
  89: 1,
  88: 4,
  87: 11,
  86: 7,
  85: 14,
  84: 12,
  83: 8,
  82: 13,
  81: 10,
};
const avgCount = (ovr: number) => ((k25[ovr] ?? 0) + (k26[ovr] ?? 0) + (k27[ovr] ?? 0)) / 3;
const bandOf = (ovr: number, bands: readonly OverallBand[]) => bands.find((b) => ovr >= b.min && ovr <= b.max)?.label ?? '?';

const TARGET_BANDS: OverallBand[] = [
  { label: '95-99', min: 95, max: 99, share: 0.0148 },
  { label: '90-94', min: 90, max: 94, share: 0.0333 },
  { label: '85-89', min: 85, max: 89, share: 0.0733 },
  { label: '80-84', min: 80, max: 84, share: 0.1031 },
  { label: '75-79', min: 75, max: 79, share: 0.2684 },
  { label: '70-74', min: 70, max: 74, share: 0.2438 },
  { label: '65-69', min: 65, max: 69, share: 0.1317 },
  { label: '60-64', min: 60, max: 64, share: 0.0439 },
  { label: '50-59', min: 50, max: 59, share: 0.0293 },
  { label: '40-49', min: 40, max: 49, share: 0.0584 },
];
console.log('target share sum', TARGET_BANDS.reduce((a, b) => a + b.share, 0).toFixed(4));

function distOf(ovrs: number[], bands: readonly OverallBand[]) {
  const d: Record<string, number> = {};
  for (const b of bands) d[b.label] = +((ovrs.filter((x) => x >= b.min && x <= b.max).length / ovrs.length) * 100).toFixed(2);
  return d;
}
const season2425 = seasons.find((s) => s.seasonKey === '2024-25')!;
const ovrs2425 = (season2425.teams.flatMap((t: any) => t.roster) as any[]).map((r) => r.summaryRatings.overallRating);
console.log('OURS 2024-25 (n=' + ovrs2425.length + ')', JSON.stringify(distOf(ovrs2425, TARGET_BANDS)));
console.log('2K-AVG target (per 450)', JSON.stringify(Object.fromEntries(TARGET_BANDS.map((b) => [b.label, +(b.share * 450).toFixed(1)]))));
console.log('CURRENT design bands', JSON.stringify(Object.fromEntries(OVERALL_BANDS.map((b) => [b.label, +(b.share * 100).toFixed(2)]))));

// Rotation-pool records (>=400 total minutes via anchors) for calibration proxy refit.
const rows: { raw: number; group: string; stored: number }[] = [];
for (const s of seasons) {
  for (const t of s.teams)
    for (const r of t.roster) {
      const a = r.anchors;
      if (!a || (a.gamesPlayed ?? 0) * (a.minutesPerGame ?? 0) < 400) continue;
      try {
        const group = ratingPositionGroupOf(r.positions?.playable ?? []);
        const raw = rawSummaryRatingsOfRatings(r.detailedRatings, r.tendencies, undefined, group).overallRating;
        rows.push({ raw, group, stored: r.summaryRatings.overallRating });
      } catch {
        /* skip */
      }
    }
}
rows.sort((a, b) => a.raw - b.raw);
const n = rows.length;
const withNew = rows.map((r, i) => {
  const pct = 1 - (i + 0.5) / n;
  return { ...r, newOvr: overallBandForPercentile(pct, TARGET_BANDS), oldOvr: overallBandForPercentile(pct, OVERALL_BANDS) };
});
function linfit(xs: number[], ys: number[]) {
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0,
    den = 0;
  xs.forEach((x, i) => {
    num += (x - mx) * (ys[i]! - my);
    den += (x - mx) ** 2;
  });
  const slope = num / den;
  return { slope: +slope.toFixed(4), offset: +(my - slope * mx).toFixed(2) };
}
const fitNew = linfit(
  withNew.map((r) => r.raw),
  withNew.map((r) => r.newOvr),
);
const fitOldBand = linfit(
  withNew.map((r) => r.raw),
  withNew.map((r) => r.oldOvr),
);
const fitStored = linfit(
  withNew.map((r) => r.raw),
  withNew.map((r) => r.stored),
);
console.log(`rotation pool n=${n}`);
console.log('fit raw->stored overall   ', JSON.stringify(fitStored));
console.log('fit raw->old-band overall ', JSON.stringify(fitOldBand));
console.log('fit raw->new-band overall ', JSON.stringify(fitNew));
console.log('current SKILL_CALIBRATION overall: offset -60.36 slope 2.27 posAdj G+0.1 F-2.7 C-2.1');
for (const [g] of [['G'], ['F'], ['C']] as const) {
  const sub = withNew.filter((r) => r.group === g);
  const resid = sub.map((r) => r.newOvr - (fitNew.offset + fitNew.slope * r.raw));
  console.log(`group ${g}: mean residual vs new fit ${+(resid.reduce((a, b) => a + b, 0) / resid.length).toFixed(2)} (n=${sub.length})`);
}
for (const raw of [55, 60, 65, 68, 70]) {
  const cur = -60.36 + 2.27 * raw;
  const nw = fitNew.offset + fitNew.slope * raw;
  console.log(`raw ${raw}: current ${cur.toFixed(1)} -> newfit ${nw.toFixed(1)} (delta ${(nw - cur).toFixed(1)})`);
}
void bandOf;
