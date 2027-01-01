import { SIMULATION_RATINGS, seedFromString, seedSchema, type Seed } from '@hoop-rush/data-contracts';
import {
  createSyntheticUniversePlayer,
  createUniverseBaseState,
  generateUniverseProspects,
  buildUniverseLeagueImpact,
  createUniverseProspectClass,
  newProspectClassBuildState,
  simulationRatingsSchema,
  DEFAULT_ERA_SIM_PROFILE,
  createEngineContext,
  scoutProspect,
  createRng,
} from '@hoop-rush/engine';
import { buildInitialUniverseLeague } from './src/commands/lab-franchise-universe.ts';
import { universeTradeBlock } from '../../packages/engine/src/franchise-universe/trade-block.ts';
import { _neutralTradeRatiosForIndex } from '../../packages/engine/src/franchise-universe/trade-acceptance.ts';
import { toTradeLeagueIndex } from '../../packages/engine/src/franchise-universe/projections.ts';
import { progressionSummaryOf } from '../../packages/engine/src/progression/simulate.ts';
import { retirementProbability } from '../../packages/engine/src/progression/retirement.ts';
import { universeTrainingModifiers } from '../../packages/engine/src/franchise-universe/phases/progression.ts';
import { universeSettingsOf } from '../../packages/engine/src/franchise-universe/universe-settings.ts';

const out: Record<string, unknown> = {};

// 1. Retirement risk baseline
out.retirement = [32, 33, 34, 35, 36, 37, 38, 39, 40, 41].map((age) => ({
  age,
  star90: retirementProbability({ age, overall: 90, previousOverall: 90, peakOverall: 93, role: 'star' }),
  starter80: retirementProbability({ age, overall: 80, previousOverall: 81, peakOverall: 84, role: 'starter' }),
  rotation72: retirementProbability({ age, overall: 72, previousOverall: 73, peakOverall: 78, role: 'rotation' }),
  bench62: retirementProbability({ age, overall: 62, previousOverall: 63, peakOverall: 70, role: 'bench' }),
}));

// 2. Draft class sample
const draftYears = 100;
let totalProspects = 0;
let sumOverall = 0;
let sumFloor = 0;
let sumCeiling = 0;
let elite85 = 0;
let elite90 = 0;
let top5Count = 0;
const top5Overalls: number[] = [];
const top5Floors: number[] = [];
const unicornFloors: number[] = [];
const unicornCeilings: number[] = [];
const weaknessCounts: number[] = [];
const minRatingList: number[] = [];
const arcCounts = new Map<string, number>();
const slotAverages = new Map<number, { sum: number; n: number; floor: number; minRating: number }>();
for (let cls = 0; cls < draftYears; cls += 1) {
  const classSeed = seedSchema.parse(seedFromString(`baseline-class-${cls}`));
  const profiles = createUniverseProspectClass({
    draftYear: 2026 + cls,
    classSeed,
    profileSeedFor: (index) => seedSchema.parse(seedFromString(`baseline-profile-${cls}-${index}`)),
    count: 60,
    buildState: newProspectClassBuildState(),
  });
  for (const [index, p] of profiles.entries()) {
    totalProspects += 1;
    sumOverall += p.trueOverall;
    sumFloor += p.trueFloorOverall;
    sumCeiling += p.trueCeilingOverall;
    if (p.trueOverall >= 85) elite85 += 1;
    if (p.trueOverall >= 90) elite90 += 1;
    if (index < 5) {
      top5Count += 1;
      top5Overalls.push(p.trueOverall);
      top5Floors.push(p.trueFloorOverall);
    }
    if (p.isGenerationalUnicorn) {
      unicornFloors.push(p.trueFloorOverall);
      unicornCeilings.push(p.trueCeilingOverall);
    }
    const ratings = Object.values(p.detailedRatings) as number[];
    const minRating = Math.min(...ratings);
    const lowCount = ratings.filter((value) => value <= 60).length;
    weaknessCounts.push(lowCount);
    minRatingList.push(minRating);
    arcCounts.set(p.hiddenArc, (arcCounts.get(p.hiddenArc) ?? 0) + 1);
    const slot = slotAverages.get(index) ?? { sum: 0, n: 0, floor: 0, minRating: 0 };
    slot.sum += p.trueOverall;
    slot.floor += p.trueFloorOverall;
    slot.minRating += minRating;
    slot.n += 1;
    slotAverages.set(index, slot);
  }
}
const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
out.draft = {
  totalProspects,
  meanOverall: mean([sumOverall / totalProspects]),
  meanFloor: sumFloor / totalProspects,
  meanCeiling: sumCeiling / totalProspects,
  elite85PerClass: elite85 / draftYears,
  elite90PerClass: elite90 / draftYears,
  top5MeanOverall: mean(top5Overalls),
  top5MeanFloor: mean(top5Floors),
  top5MeanFloorGap: mean(top5Overalls) - mean(top5Floors),
  unicornCount: unicornFloors.length,
  unicornMeanFloor: unicornFloors.length ? mean(unicornFloors) : null,
  unicornMeanCeiling: unicornCeilings.length ? mean(unicornCeilings) : null,
  meanLowRatings60: mean(weaknessCounts),
  pctWithLowRating60: weaknessCounts.filter((n) => n > 0).length / totalProspects,
  pctWithMin55: minRatingList.filter((n) => n <= 55).length / totalProspects,
  arcs: Object.fromEntries(arcCounts),
  slotAvgOverall: [0, 1, 2, 4, 9, 14, 20, 29, 40, 59].map((index) => {
    const s = slotAverages.get(index);
    return {
      slot: index + 1,
      overall: s ? +(s.sum / s.n).toFixed(2) : null,
      floor: s ? +(s.floor / s.n).toFixed(2) : null,
      minRating: s ? +(s.minRating / s.n).toFixed(2) : null,
    };
  }),
};

// 3. Scouting uncertainty
const scoutMetrics: Record<
  string,
  { rmse: number; bias: number; avgWidth: number; ceilingCoverage: number; floorCoverage: number; bigMiss: number }
> = {};
for (const level of ['unscouted', 'basic', 'full-workout'] as const) {
  let n = 0;
  let sq = 0;
  let bias = 0;
  let width = 0;
  let ceilCov = 0;
  let floorCov = 0;
  let bigMiss = 0;
  for (let cls = 0; cls < 10; cls += 1) {
    const classSeed = seedSchema.parse(seedFromString(`baseline-scout-class-${cls}`));
    const profiles = createUniverseProspectClass({
      draftYear: 2026 + cls,
      classSeed,
      profileSeedFor: (index) => seedSchema.parse(seedFromString(`baseline-scout-profile-${cls}-${index}`)),
      count: 30,
      buildState: newProspectClassBuildState(),
    });
    for (const p of profiles) {
      const scouted = scoutProspect(
        {
          prospectId: p.prospectId,
          displayName: p.displayName,
          primaryPosition: p.primaryPosition,
          playablePositions: p.playablePositions,
          age: p.age,
          trueOverall: p.trueOverall,
          trueFloorOverall: p.trueFloorOverall,
          trueCeilingOverall: p.trueCeilingOverall,
          skills: p.skills,
          compArchetype: p.compArchetype,
        },
        level,
        createRng(`baseline-scout:${cls}:${p.prospectId}:${level}`),
      );
      const diff = scouted.scoutedOverall - p.trueOverall;
      n += 1;
      sq += diff * diff;
      bias += diff;
      width += scouted.ceilingOverall - scouted.floorOverall;
      if (scouted.ceilingOverall >= p.trueCeilingOverall) ceilCov += 1;
      if (scouted.floorOverall <= p.trueFloorOverall) floorCov += 1;
      if (Math.abs(diff) >= 5) bigMiss += 1;
    }
  }
  scoutMetrics[level] = {
    rmse: +Math.sqrt(sq / n).toFixed(2),
    bias: +(bias / n).toFixed(2),
    avgWidth: +(width / n).toFixed(2),
    ceilingCoverage: +(ceilCov / n).toFixed(3),
    floorCoverage: +(floorCov / n).toFixed(3),
    bigMiss: +(bigMiss / n).toFixed(3),
  };
}
out.scouting = scoutMetrics;

// 4. Catalog overall vs progression summary mismatch
const built = buildInitialUniverseLeague({ seed: seedSchema.parse(seedFromString('baseline-universe')), teamCount: 30, years: 4 });
const diffs: number[] = [];
for (const player of [...built.state.players, ...built.state.freeAgentPlayers]) {
  const summary = progressionSummaryOf(player.detailedRatings, player.tendencies, player.positions.playable);
  diffs.push(player.summaryRatings.overallRating - summary.overall);
}
out.catalogOverall = {
  players: diffs.length,
  meanDiff: +mean(diffs).toFixed(2),
  meanAbsDiff: +mean(diffs.map(Math.abs)).toFixed(2),
  p90AbsDiff: diffs.map(Math.abs).sort((a, b) => a - b)[Math.floor(diffs.length * 0.9)] ?? null,
  maxAbsDiff: Math.max(...diffs.map(Math.abs)),
};

// 5. Health + settings
const healthDefaults = (() => {
  const base = createSyntheticUniversePlayer({
    playerId: 'baseline-health' as never,
    playerVersionId: 'baseline-health-v' as never,
    displayName: 'Baseline Health',
    teamId: 'baseline' as never,
    age: 27,
    primaryPosition: 'SF',
    playablePositions: ['SF'],
    overall: 75,
    seed: seedSchema.parse(seedFromString('baseline-health-seed')),
    trajectorySeed: seedSchema.parse(seedFromString('baseline-health-traj')),
    contract: {
      salaryDollars: 10_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: '2026-27',
    },
    isRookie: false,
    draftYear: null,
  });
  return base;
})();
const settings = universeSettingsOf({ universeSettings: undefined, healthSettings: undefined });
out.health = { defaultInjuryFrequency: settings.injuryFrequency, syntheticDurability: healthDefaults.durability.rating };

// 6. Development stack
out.development = {
  neutral: universeTrainingModifiers({
    intensity: 'standard',
    focusFamily: null,
    offseasonProgram: undefined,
    developmentFocus: false,
    developmentMinutes: 0,
    assessment: null,
  }),
  maxStack: universeTrainingModifiers({
    intensity: 'heavy',
    focusFamily: 'shooting',
    offseasonProgram: 'skills',
    developmentFocus: true,
    developmentMinutes: 30,
    assessment: { morale: 85, brokenPromise: false, minutesSource: 'actual', actualMinutes: 30 } as never,
  }),
};

// 7. Trade incoming offers baseline
out.simulationSeed = built.state.runSeed;
const tradeIndex = toTradeLeagueIndex(built.state);
const block = universeTradeBlock(built.state);
const offerRatios = block.incomingOffers.map((offer) => {
  const ratios = _neutralTradeRatiosForIndex(tradeIndex, offer.proposal);
  return {
    userRatio: ratios.find((_, index) => offer.proposal.sides[index]?.teamId === built.state.userTeamId) ?? null,
    partnerRatio: ratios.find((_, index) => offer.proposal.sides[index]?.teamId !== built.state.userTeamId) ?? null,
    partnerTeamId: offer.partnerTeamId,
    userNet: offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam,
  };
});
out.trades = {
  incomingOfferCount: block.incomingOffers.length,
  offerRatios,
  meanPartnerRatio: offerRatios.length ? +mean(offerRatios.map((r) => r.partnerRatio ?? 1)).toFixed(3) : null,
  meanUserRatio: offerRatios.length ? +mean(offerRatios.map((r) => r.userRatio ?? 1)).toFixed(3) : null,
  pctUserGainOver15: offerRatios.length
    ? +(offerRatios.filter((r) => (r.userRatio ?? 0) > 1.15).length / offerRatios.length).toFixed(3)
    : null,
};

console.log(JSON.stringify(out, null, 2));
