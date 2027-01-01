// TEMP AUDIT PROBE - delete after use. Deterministic fatigue effect on make probability, anchored vs anchorless.
import { prepareTeam } from './packages/engine/src/sim/prepare.ts';
import { makeProbability } from './packages/engine/src/sim/shooting.ts';
import { fatiguedPlayer, fatigueBucketOf, fatigueLevelOf } from './packages/engine/src/league-game/rotation-core.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import type { SimulationPlayer, SeasonDraftCandidate } from './packages/data-contracts/src/index.ts';
import { SHOT_ZONES } from './packages/engine/src/domain/zones.ts';

const data = createPackagedData();
const catalog = data.draftCatalog().candidates;
const normName = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function resolvePlayer(name: string, season: string): SeasonDraftCandidate {
  const byName = catalog.filter((c) => normName(c.displayName) === normName(name));
  const exact = byName.filter((c) => c.seasonKey === season);
  const pool = exact.length > 0 ? exact : byName;
  const targetYear = Number(season.slice(0, 4));
  return [...pool].sort(
    (a, b) => Math.abs(Number(a.seasonKey.slice(0, 4)) - targetYear) - Math.abs(Number(b.seasonKey.slice(0, 4)) - targetYear),
  )[0]!;
}
function toSim(c: SeasonDraftCandidate): SimulationPlayer {
  return {
    playerId: c.playerId,
    playerVersionId: c.playerVersionId,
    displayName: c.displayName,
    positions: [...c.positions.playable],
    heightInches: c.heightInches,
    weightLbs: c.weightLbs,
    ratings: c.detailedRatings,
    tendencies: c.tendencies,
    ...(c.anchors === undefined ? {} : { anchors: c.anchors }),
    ...(c.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: c.reconstructedThreePoint }),
    overall: c.summaryRatings.overallRating,
  } as SimulationPlayer;
}
function pickMirror(seasonKey: string, position: string, exclude: Set<string>): SeasonDraftCandidate {
  const cands = catalog.filter(
    (c) => c.seasonKey === seasonKey && c.positions.playable.includes(position as never) && !exclude.has(c.playerId),
  );
  return [...cands].sort((a, b) => Math.abs(a.summaryRatings.overallRating - 75.5) - Math.abs(b.summaryRatings.overallRating - 75.5))[0]!;
}

const defenderCache = new Map<string, SimulationPlayer>();
function defender(seasonKey: string, position: string): SimulationPlayer {
  const k = `${seasonKey}|${position}`;
  let d = defenderCache.get(k);
  if (d === undefined) {
    d = toSim(pickMirror(seasonKey, position, new Set()));
    defenderCache.set(k, d);
  }
  return d;
}

const cases = [
  { name: 'Stephen Curry', season: '2015-16', era: '2010s', focalPos: 'PG' },
  { name: 'Andre Roberson', season: '2016-17', era: '2010s', focalPos: 'SG' },
  { name: 'Nikola Jokic', season: '2022-23', era: '2020s', focalPos: 'C' },
];
const ACTIONS = ['isolation', 'pickAndRoll', 'spotUp', 'transition'] as const;

for (const spec of cases) {
  const profile = resolveEraProfile(data, undefined, spec.era);
  const base = toSim(resolvePlayer(spec.name, spec.season));
  const variants: { label: string; player: SimulationPlayer }[] = [
    { label: 'fresh anchored', player: base },
    { label: 'mid-bucket (E~0.5) anchored', player: fatiguedPlayer(base, 3) },
    { label: 'max-bucket (E~0) anchored', player: fatiguedPlayer(base, 6) },
    { label: 'fresh NO anchors', player: { ...base, anchors: undefined, reconstructedThreePoint: undefined } as SimulationPlayer },
    {
      label: 'max-bucket NO anchors',
      player: fatiguedPlayer({ ...base, anchors: undefined, reconstructedThreePoint: undefined } as SimulationPlayer, 6),
    },
  ];
  console.log(
    `\n== ${spec.name} (${spec.season}) ratings 3P=${base.ratings.threePoint} catch=${base.ratings.catchAndShootThree} pullup=${base.ratings.pullUpThree} inside=${base.ratings.insideScoring} mid=${base.ratings.midrange} handle=${base.ratings.ballHandling}`,
  );
  console.log(
    `   fatigue buckets: level(E=1)=${fatigueLevelOf(1)} (E=.75)=${fatigueLevelOf(0.75)}->bucket ${fatigueBucketOf(fatigueLevelOf(0.75))} (E=.5)=${fatigueLevelOf(0.5)}->${fatigueBucketOf(fatigueLevelOf(0.5))} (E=.3)=${fatigueLevelOf(0.3)}->${fatigueBucketOf(fatigueLevelOf(0.3))} (E=.1)=${fatigueLevelOf(0.1)}->${fatigueBucketOf(fatigueLevelOf(0.1))}`,
  );
  for (const v of variants) {
    // opponent: mirror defender at focal slot
    const def = defender(spec.season, spec.focalPos);
    const prep = { spacing: 0.55, twoPointAnchor: null as number | null, volumePenalty: 0 };
    const cells: string[] = [];
    let weighted = 0;
    let wSum = 0;
    for (const action of ACTIONS) {
      for (const zone of SHOT_ZONES) {
        const p = makeProbability(v.player, def, profile, zone, action, 12, prep);
        cells.push(`${action.slice(0, 4)}/${zone}=${(p * 100).toFixed(1)}`);
        weighted += p;
        wSum += 1;
      }
    }
    console.log(`  ${v.label}: meanMake ${((weighted / wSum) * 100).toFixed(2)}% | ${cells.join(' ')}`);
  }
}
