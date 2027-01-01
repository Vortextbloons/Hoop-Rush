/* Jokic-type late breakouts: how often do 2nd-round/late picks become stars?
 * Run: bun late-breakout-probe.ts (seeded) */
import { seedFromString, seedSchema, type Seed } from './packages/data-contracts/src/index.ts';
import {
  createUniverseProspectClass,
  newProspectClassBuildState,
  draftClassQualityOffsetFor,
} from './packages/engine/src/franchise-universe/player-factory.ts';
import { simulatePlayerProgression } from './packages/engine/src/progression/index.ts';
import { progressionTrajectoryForArc } from './packages/engine/src/prospect-gen/adapters.ts';

const seed = (s: string): Seed => seedSchema.parse(seedFromString(s));
const pct = (n: number, d: number) => (d ? +((n / d) * 100).toFixed(3) : 0);

for (const slider of [50, 100]) {
  const offset = draftClassQualityOffsetFor(slider);
  const all: any[] = [];
  for (let c = 0; c < 200; c++) {
    const cls = createUniverseProspectClass({
      draftYear: 2030 + c,
      classSeed: seed(`lb-class-${c}`),
      profileSeedFor: (i) => seed(`lb-prof-${c}-${i}`),
      buildState: newProspectClassBuildState(),
      qualityOffset: offset,
    });
    cls.forEach((p, index) => all.push({ ...p, _index: index }));
  }
  const buckets: [string, (i: number) => boolean][] = [
    ['pick1-5', (i) => i < 5],
    ['pick6-14', (i) => i >= 5 && i < 14],
    ['pick15-29', (i) => i >= 14 && i < 29],
    ['pick30-44 (Jokic zone)', (i) => i >= 29 && i < 44],
    ['pick45-60', (i) => i >= 44],
  ];
  console.log(`\n=== draft quality slider ${slider} (offset ${offset}) — 200 classes ===`);
  for (const [label, pred] of buckets) {
    const inBucket = all.filter((p) => pred(p._index));
    // Uniform stride sample of up to 1200 for progression runs.
    const stride = Math.max(1, Math.floor(inBucket.length / 1200));
    const sample = inBucket.filter((_, i) => i % stride === 0);
    let ge85 = 0,
      ge90 = 0,
      ge95 = 0,
      ge97 = 0;
    const examples: string[] = [];
    for (const p of sample) {
      const r = simulatePlayerProgression({
        seed: seed(`lb-dev-${p.prospectId}`),
        years: 16,
        player: {
          playerId: p.prospectId,
          displayName: p.displayName,
          positions: p.playablePositions,
          age: p.age,
          ratings: p.detailedRatings,
          tendencies: p.tendencies,
          minutesPerGame: 28,
          mentorship: 'none',
          trajectory: progressionTrajectoryForArc(p.hiddenArc),
          peakOverall: p.trueOverall,
          potentialOverall: p.trueCeilingOverall,
          baselineSummary: p.summaryRatings,
        } as never,
      });
      const peak = Math.max(...r.rows.map((x) => x.overall));
      if (peak >= 85) ge85++;
      if (peak >= 90) ge90++;
      if (peak >= 95) ge95++;
      if (peak >= 97) {
        ge97++;
        if (examples.length < 3) examples.push(`#${p._index + 1} ${p.displayName} peak${peak}`);
      }
    }
    const perClass = (n: number) => +(((n / sample.length) * inBucket.length) / 200).toFixed(3);
    console.log(
      `${label}: n=${inBucket.length} sampled=${sample.length} | ever85 ${pct(ge85, sample.length)}% (${perClass(ge85)}/class) | ever90 ${pct(ge90, sample.length)}% (${perClass(ge90)}/class) | ever95 ${pct(ge95, sample.length)}% (${perClass(ge95)}/class) | ever97 ${pct(ge97, sample.length)}%`,
    );
    if (examples.length) console.log('   97+ examples:', examples.join('; '));
  }
  // Ceiling-only view for the Jokic zone (no progression): how often does a
  // late pick even carry a 90+ ceiling?
  const late = all.filter((p) => p._index >= 29);
  const jokicZone = all.filter((p) => p._index >= 29 && p._index < 44);
  console.log(
    `Late picks (30+): ceiling>=90 ${pct(late.filter((p) => p.trueCeilingOverall >= 90).length, late.length)}% (${(late.filter((p) => p.trueCeilingOverall >= 90).length / 200).toFixed(3)}/class) | Jokic zone 30-44 ceiling>=90 ${(jokicZone.filter((p) => p.trueCeilingOverall >= 90).length / 200).toFixed(3)}/class, ceiling>=85 ${(jokicZone.filter((p) => p.trueCeilingOverall >= 85).length / 200).toFixed(3)}/class`,
  );
}
