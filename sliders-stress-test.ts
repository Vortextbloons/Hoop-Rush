/* Universe settings-slider effectiveness sweep + draft-quality star rates.
 * Run: bun sliders-stress-test.ts (seeded, deterministic)
 */
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
  type TradeProposal,
} from './packages/data-contracts/src/index.ts';
import {
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  createUniverseProspectClass,
  newProspectClassBuildState,
  draftClassQualityOffsetFor,
  seasonKeyForYear,
  universeGrowthScale,
} from './packages/engine/src/franchise-universe/index.ts';
import { simulatePlayerProgression } from './packages/engine/src/progression/index.ts';
import { progressionTrajectoryForArc } from './packages/engine/src/prospect-gen/adapters.ts';
import { advanceUniverseProgression } from './packages/engine/src/franchise-universe/phases/progression.ts';
import { advanceUniverseRegular } from './packages/engine/src/franchise-universe/phases/regular-season.ts';
import { ensureHealthForRoster } from './packages/engine/src/franchise-universe/phases/game-sim.ts';
import { historyDriftCoefficients, resolvePlayerDestiny, type CareerArc } from './packages/engine/src/franchise-universe/career-destiny.ts';
import { universeIncomingOfferChance } from './packages/engine/src/franchise-universe/ai-gm.ts';
import { universeTradeStandardsForValue } from './packages/engine/src/franchise-universe/trade-tools.ts';
import { toTradeLeagueIndex } from './packages/engine/src/franchise-universe/projections.ts';
import { universeTeamTradeAcceptanceForIndex } from './packages/engine/src/franchise-universe/trade-acceptance.ts';
import { neutralPackageTradeValue } from './packages/engine/src/trade/valuation.ts';
import {
  universeFatigueStrainScale,
  universeInjuryGamesForDurationSetting,
  universeInjuryProbabilityFor,
  universeInjurySeverityMultiplier,
  sampleUniverseInjury,
} from './packages/engine/src/franchise-universe/health.ts';
import { createEngineContext } from './packages/engine/src/sim/kernel.ts';
import { DEFAULT_ERA_SIM_PROFILE } from './packages/test-fixtures/src/index.ts';
import { createRng } from './packages/engine/src/sim/rng.ts';

const seed = (s: string): Seed => seedSchema.parse(seedFromString(s));
const RUN = seed('sliders-stress-run');
const NOW = '2026-01-01T00:00:00.000Z';
const pct = (n: number, d: number) => (d ? +((n / d) * 100).toFixed(2) : 0);
const mean = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : 0);
const out: Record<string, unknown> = {};

/* ============ S1. Draft class quality: generation + developed peaks ============ */
{
  const levels = [0, 25, 50, 75, 100].map((value) => ({ slider: value, offset: draftClassQualityOffsetFor(value) }));
  const generation: Record<string, unknown> = {};
  const developed: Record<string, unknown> = {};
  const prospectsByLevel = new Map<number, any[]>();
  for (const { slider, offset } of levels) {
    const all: any[] = [];
    for (let c = 0; c < 200; c++) {
      all.push(
        ...createUniverseProspectClass({
          draftYear: 2030 + c,
          classSeed: seed(`dq-class-${c}`),
          profileSeedFor: (i) => seed(`dq-prof-${c}-${i}`),
          buildState: newProspectClassBuildState(),
          qualityOffset: offset,
        }),
      );
    }
    prospectsByLevel.set(slider, all);
    const perClass = (pred: (p: any) => boolean) => +(all.filter(pred).length / 200).toFixed(3);
    generation[`slider${slider} (offset ${offset > 0 ? '+' : ''}${offset})`] = {
      meanTrueOverall: mean(all.map((p) => p.trueOverall)),
      pctTrue_ge85: pct(all.filter((p) => p.trueOverall >= 85).length, all.length),
      true_ge90_perClass: perClass((p) => p.trueOverall >= 90),
      ceiling_ge90_perClass: perClass((p) => p.trueCeilingOverall >= 90),
      ceiling_ge95_perClass: perClass((p) => p.trueCeilingOverall >= 95),
      ceiling_ge99_perClass: perClass((p) => p.trueCeilingOverall >= 99),
      meanCeiling: mean(all.map((p) => p.trueCeilingOverall)),
    };
    // Developed core peaks: uniform stride sample across all slots
    // (9973 is coprime with 12000, so indices cycle through every slot).
    const sample = Array.from({ length: 600 }, (_, k) => all[(k * 9973) % all.length]!);
    let ge85 = 0,
      ge90 = 0,
      ge95 = 0,
      ge99 = 0;
    const peaks: number[] = [];
    for (const p of sample) {
      const r = simulatePlayerProgression({
        seed: seed(`dq-dev-${p.prospectId}`),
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
      peaks.push(peak);
      if (peak >= 85) ge85++;
      if (peak >= 90) ge90++;
      if (peak >= 95) ge95++;
      if (peak >= 99) ge99++;
    }
    developed[`slider${slider}`] = {
      n: sample.length,
      meanPeak: mean(peaks),
      ever_ge85_perClass: +((ge85 / sample.length) * 60).toFixed(3),
      ever_ge90_perClass: +((ge90 / sample.length) * 60).toFixed(3),
      ever_ge95_perClass: +((ge95 / sample.length) * 60).toFixed(3),
      ever_ge99_count: ge99,
      pct_ge90: pct(ge90, sample.length),
    };
  }
  out.draftQualityGeneration = generation;
  out.draftQualityDevelopedCore = developed;
  console.log('DQ-GEN', JSON.stringify(generation, null, 1));
  console.log('DQ-DEV', JSON.stringify(developed, null, 1));

  // Universe layer (chaos + training + Fix-4 ceiling tail): 8-team leagues of
  // prospect graduates at slider 50 vs 100, 10 seasons, no recorded stats.
  const universeArm = (slider: number) => {
    const offset = draftClassQualityOffsetFor(slider);
    const pool: any[] = [];
    for (let c = 0; c < 40; c++) {
      pool.push(
        ...createUniverseProspectClass({
          draftYear: 2030 + c,
          classSeed: seed(`dq-u-${c}`),
          profileSeedFor: (i) => seed(`dq-up-${c}-${i}`),
          buildState: newProspectClassBuildState(),
          qualityOffset: offset,
        }),
      );
    }
    const teams = Array.from({ length: 8 }, (_, i) => ({
      teamId: franchiseIdSchema.parse(`team-${i}`),
      displayName: `Team ${i}`,
      abbreviation: `T${i}`,
      conference: i < 4 ? ('east' as const) : ('west' as const),
    }));
    const players: UniversePlayer[] = [];
    let cursor = 0;
    for (let t = 0; t < 8; t++) {
      for (let i = 0; i < 15; i++) {
        const p = pool[cursor++ % pool.length];
        const pid = playerIdSchema.parse(`hs-dq-${slider}-${t}-${i}`);
        const pl = createSyntheticUniversePlayer({
          playerId: pid,
          playerVersionId: playerVersionId(pid, teams[t]!.teamId, 'audit', seasonKeyForYear(2026)),
          displayName: `DQ ${t}-${i}`,
          teamId: teams[t]!.teamId,
          age: p.age,
          primaryPosition: p.primaryPosition,
          playablePositions: p.playablePositions,
          overall: p.trueOverall,
          seed: seed(`dql-${slider}-${t}-${i}`),
          trajectorySeed: seed(`dqlt-${slider}-${t}-${i}`),
          contract: {
            salaryDollars: 6_000_000,
            yearsRemaining: 3,
            optionType: 'none',
            rookieScale: false,
            birdRights: true,
            signedSeasonKey: seasonKeyForYear(2026),
          },
          isRookie: i < 3,
          draftYear: 2026,
        });
        pl.potentialOverall = p.trueCeilingOverall;
        pl.peakOverall = p.trueOverall;
        players.push(pl);
      }
    }
    const state = createUniverseBaseState({
      runId: `dq-${slider}`,
      runSeed: seed(`dq-league-${slider}`),
      nowIso: NOW,
      seasonYear: 2026,
      userTeamId: teams[0]!.teamId,
      teams,
      players,
    });
    ensureHealthForRoster(state);
    const peakById = new Map(players.map((p) => [String(p.playerId), p.summaryRatings.overallRating]));
    for (let y = 0; y < 10; y++) {
      advanceUniverseProgression(state);
      for (const p of state.players)
        peakById.set(String(p.playerId), Math.max(peakById.get(String(p.playerId)) ?? 0, p.summaryRatings.overallRating));
      state.seasonYear += 1;
      state.seasonKey = seasonKeyForYear(state.seasonYear);
      (state.season as { playerStats: unknown[] }).playerStats = [];
      ensureHealthForRoster(state);
    }
    const peaks = [...peakById.values()];
    const finalOvrs = state.players.map((p) => p.summaryRatings.overallRating);
    return {
      players: players.length,
      ever90: peaks.filter((x) => x >= 90).length,
      ever95: peaks.filter((x) => x >= 95).length,
      final90: finalOvrs.filter((x) => x >= 90).length,
      final85: finalOvrs.filter((x) => x >= 85).length,
      pot90AtEnd: state.players.filter((p) => p.potentialOverall >= 90).length,
      meanFinalOvr: mean(finalOvrs),
    };
  };
  out.draftQualityUniverseLayer = { slider50: universeArm(50), slider100: universeArm(100) };
  console.log('DQ-UNIVERSE', JSON.stringify(out.draftQualityUniverseLayer));
}

/* ============ S2. Player growth slider (league-wide, universe layer) ============ */
{
  const buildGrowthLeague = (growthSlider: number): UniverseState => {
    const seasonYear = 2026;
    const seasonKey = seasonKeyForYear(seasonYear);
    const teams = Array.from({ length: 4 }, (_, i) => ({
      teamId: franchiseIdSchema.parse(`team-${i}`),
      displayName: `Team ${i}`,
      abbreviation: `T${i}`,
      conference: i < 2 ? ('east' as const) : ('west' as const),
    }));
    const players: UniversePlayer[] = [];
    const mk = (t: number, i: number, age: number, ovr: number) => {
      const pid = playerIdSchema.parse(`hs-gr-${t}-${i}`);
      return createSyntheticUniversePlayer({
        playerId: pid,
        playerVersionId: playerVersionId(pid, teams[t]!.teamId, 'audit', seasonKey),
        displayName: `G ${t}-${i}`,
        teamId: teams[t]!.teamId,
        age,
        primaryPosition: (['PG', 'SG', 'SF', 'PF', 'C'] as const)[i % 5]!,
        playablePositions: [(['PG', 'SG', 'SF', 'PF', 'C'] as const)[i % 5]!],
        overall: ovr,
        seed: seed(`gr-${t}-${i}`),
        trajectorySeed: seed(`grt-${t}-${i}`),
        contract: {
          salaryDollars: 6_000_000,
          yearsRemaining: 4,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKey,
        },
        isRookie: false,
        draftYear: null,
      });
    };
    for (let i = 0; i < 12; i++) players.push(mk(0, i, 20 + (i % 4), 64 + (i % 5) * 2)); // young cohort
    for (let i = 0; i < 12; i++) players.push(mk(1, i, 31 + (i % 6), 74 + (i % 4) * 2)); // vet cohort
    for (let t = 2; t < 4; t++) for (let i = 0; i < 12; i++) players.push(mk(t, i, 24 + (i % 8), 68 + (i % 9)));
    const state = createUniverseBaseState({
      runId: 'growth-test',
      runSeed: seed('growth-run'),
      nowIso: NOW,
      seasonYear,
      userTeamId: teams[0]!.teamId,
      teams,
      players,
    });
    (state as { universeSettings?: Record<string, number> }).universeSettings = { playerGrowth: growthSlider };
    ensureHealthForRoster(state);
    return state;
  };
  const growthResults: Record<string, unknown> = {};
  for (const slider of [0, 25, 50, 75, 100]) {
    const state = buildGrowthLeague(slider);
    const youngStart = new Map(
      state.players.filter((p) => p.teamId === state.teams[0]!.teamId).map((p) => [String(p.playerId), p.summaryRatings.overallRating]),
    );
    const vetStart = new Map(
      state.players.filter((p) => p.teamId === state.teams[1]!.teamId).map((p) => [String(p.playerId), p.summaryRatings.overallRating]),
    );
    for (let y = 0; y < 6; y++) {
      advanceUniverseProgression(state);
      state.seasonYear += 1;
      state.seasonKey = seasonKeyForYear(state.seasonYear);
      (state.season as { playerStats: unknown[] }).playerStats = [];
      ensureHealthForRoster(state);
    }
    const deltaOf = (start: Map<string, number>) => {
      const deltas: number[] = [];
      for (const [id, ovr] of start) {
        const p = state.players.find((x) => String(x.playerId) === id);
        deltas.push((p?.summaryRatings.overallRating ?? ovr - 18) - ovr); // retired ≈ gone from pool
      }
      return mean(deltas);
    };
    growthResults[`slider${slider} (scale ${universeGrowthScale(slider)})`] = {
      youngMeanDelta6y: deltaOf(youngStart),
      vetMeanDelta6y: deltaOf(vetStart),
      retirements: state.progression?.retirements.length ?? 0,
    };
  }
  out.playerGrowth = growthResults;
  console.log('GROWTH', JSON.stringify(growthResults, null, 1));
}

/* ============ S3. History drift: coefficients + destiny empirics ============ */
{
  const driftLevels = [0, 25, 50, 75, 100];
  const coefficients = Object.fromEntries(
    driftLevels.map((d) => {
      const c = historyDriftCoefficients(d);
      return [
        `drift${d}`,
        {
          anchorChance: +c.anchorChance.toFixed(3),
          anchoredHeadroomShare: c.anchoredHeadroomShare,
          formulaHeadroomShare: c.formulaHeadroomShare,
          leapChance: +c.leapChance.toFixed(4),
          wildCard: c.wildCard,
        },
      ];
    }),
  );
  const rngLocal = createRng('drift-empirics');
  type Fab = { id: string; overall: number; age: number; arc: CareerArc };
  const fabs: Fab[] = [];
  for (let i = 0; i < 300; i++) {
    const overall = 68 + rngLocal.nextInt(0, 14);
    const age = 19 + rngLocal.nextInt(0, 5);
    const peak = Math.min(97, overall + rngLocal.nextInt(4, 18));
    const peakIdx = rngLocal.nextInt(2, 5);
    const seasons = Array.from({ length: 6 }, (_, idx) => {
      const ovr =
        idx < peakIdx
          ? Math.round(overall + ((peak - overall) * idx) / peakIdx)
          : Math.max(58, peak - rngLocal.nextInt(0, 6) * (idx - peakIdx));
      return { seasonYear: 2018 + idx, ovr, gamesPlayed: 70, minutesPerGame: 28 };
    });
    seasons[peakIdx] = { ...seasons[peakIdx]!, ovr: peak };
    fabs.push({ id: `hs-dest-${i}`, overall, age, arc: { playerId: playerIdSchema.parse(`hs-dest-${i}`), seasons } });
  }
  const destiny: Record<string, unknown> = {};
  for (const drift of driftLevels) {
    let anchored = 0;
    let leaps = 0;
    const headrooms: number[] = [];
    for (const f of fabs) {
      const r = resolvePlayerDestiny({
        runSeed: RUN,
        playerId: playerIdSchema.parse(f.id),
        overall: f.overall,
        age: f.age,
        arc: f.arc,
        historyDrift: drift,
        seasonYear: 2023,
      });
      if (r.destinyWeight > 0) anchored++;
      if (r.leap) leaps++;
      headrooms.push(r.potentialOverall - f.overall);
    }
    destiny[`drift${drift}`] = {
      anchoredSharePct: pct(anchored, fabs.length),
      leaps,
      meanHeadroom: mean(headrooms),
      pctHeadroom_ge10: pct(headrooms.filter((h) => h >= 10).length, headrooms.length),
    };
  }
  // Arc-less players: tempering only.
  const arcless: Record<string, unknown> = {};
  for (const drift of driftLevels) {
    const headrooms: number[] = [];
    for (let i = 0; i < 150; i++) {
      const overall = 68 + rngLocal.nextInt(0, 14);
      const r = resolvePlayerDestiny({
        runSeed: RUN,
        playerId: playerIdSchema.parse(`hs-destnl-${i}`),
        overall,
        age: 20,
        historyDrift: drift,
      });
      headrooms.push(r.potentialOverall - overall);
    }
    arcless[`drift${drift}`] = { meanHeadroom: mean(headrooms) };
  }
  out.historyDrift = { coefficients, destinyWithArc: destiny, destinyArclessHeadroom: arcless };
  console.log('DRIFT-COEF', JSON.stringify(coefficients));
  console.log('DRIFT-DESTINY', JSON.stringify(destiny));
  console.log('DRIFT-ARCLESS', JSON.stringify(arcless));
}

/* ============ Shared mini-league for trade/health season probes ============ */
function buildMiniLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${i}`),
    displayName: `Team ${i}`,
    abbreviation: `T${i}`,
    conference: i < 3 ? ('east' as const) : ('west' as const),
  }));
  const userOveralls = [88, 84, 82, 68, 67, 65, 66, 69];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    const isUser = String(team.teamId) === String(teams[0]!.teamId);
    for (let pi = 0; pi < 12; pi++) {
      const pid = playerIdSchema.parse(`player-${team.teamId}-${pi}`);
      const primary = positions[pi % 5]!;
      const overall = isUser ? (userOveralls[pi] ?? 62 + pi) : 66 + ((pi * 3 + Number(String(team.teamId).slice(-1))) % 20);
      players.push(
        createSyntheticUniversePlayer({
          playerId: pid,
          playerVersionId: playerVersionId(pid, team.teamId, 'audit', seasonKey),
          displayName: `Team ${String(team.teamId).slice(-1)} Player ${pi}`,
          teamId: team.teamId,
          age: 22 + (pi % 9),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: seed(`mini:${pid}`),
          trajectorySeed: seed(`minit:${pid}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 120_000,
            yearsRemaining: 3,
            optionType: 'none',
            rookieScale: false,
            birdRights: pi % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'sliders-mini',
    runSeed: seed('sliders-mini-run'),
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}
const withSettings = (state: UniverseState, patch: Record<string, number>) => {
  (state as { universeSettings?: Record<string, number> }).universeSettings = patch;
  return state;
};

/* ============ S4. Trade sliders: offer volume + rival standards ============ */
{
  const chanceTable = Object.fromEntries(
    [0, 25, 50, 75, 100].map((v) => [
      `v${v}`,
      { base05: +universeIncomingOfferChance(0.05, v).toFixed(3), base20: +universeIncomingOfferChance(0.2, v).toFixed(3) },
    ]),
  );
  const delivered: Record<string, unknown> = {};
  for (const slider of [0, 50, 100]) {
    const state = withSettings(buildMiniLeague(), { incomingTradeOffers: slider });
    const seen = new Set<string>();
    const ctx = createEngineContext();
    for (let chunk = 0; chunk < 3; chunk++) {
      advanceUniverseRegular(state, 10, DEFAULT_ERA_SIM_PROFILE, ctx, { record: true });
      for (const o of state.incomingTradeOffers) seen.add(o.offerId);
    }
    delivered[`slider${slider}`] = {
      distinctOffersIn30Slots: seen.size,
      pending: state.incomingTradeOffers.filter((o) => o.status === 'pending').length,
    };
  }
  const standards = Object.fromEntries([0, 25, 50, 75, 100].map((v) => [`v${v}`, universeTradeStandardsForValue(v)]));
  // Acceptance probe: realistic near-value, salary-close 1-for-1 proposals
  // (neutral value within ±25%, salaries within ±40%) — deals a real
  // deadline market actually negotiates. Hard rails (fleecing/young-core)
  // stay gates at every stop.
  const acceptRates: Record<string, unknown> = {};
  for (const slider of [0, 50, 100]) {
    const state = withSettings(buildMiniLeague(), { rivalTradeStandards: slider });
    const index = toTradeLeagueIndex(state);
    const cpu = state.players.filter((p) => p.teamId !== state.userTeamId);
    const valueOf = new Map(
      cpu.map((p) => [String(p.playerId), neutralPackageTradeValue(index, { teamId: p.teamId, playerIds: [p.playerId], assetIds: [] })]),
    );
    const realistic: [UniversePlayer, UniversePlayer][] = [];
    for (const a of cpu) {
      const va = valueOf.get(String(a.playerId)) ?? 0;
      if (!(va > 0)) continue;
      const match = cpu.find(
        (b) =>
          b.teamId !== a.teamId &&
          Math.abs((valueOf.get(String(b.playerId)) ?? 0) / va - 1) <= 0.25 &&
          Math.abs(b.contract.salaryDollars / a.contract.salaryDollars - 1) <= 0.4,
      );
      if (match) realistic.push([a, match]);
    }
    let accepted = 0;
    for (const [a, b] of realistic) {
      const proposal: TradeProposal = {
        sides: [
          { teamId: a.teamId, playerIds: [a.playerId], assetIds: [] },
          { teamId: b.teamId, playerIds: [b.playerId], assetIds: [] },
        ],
      };
      const sidesOk = proposal.sides.every((side) => {
        const acc = universeTeamTradeAcceptanceForIndex(index, proposal, side.teamId);
        return acc?.accepted === true && !acc.fleecing && !acc.fleeced && !acc.youngCoreBlocked;
      });
      if (sidesOk) accepted++;
    }
    acceptRates[`slider${slider}`] = { bothSidesAcceptPct: pct(accepted, realistic.length), evaluated: realistic.length };
  }
  out.tradeSliders = {
    incomingChanceTable: chanceTable,
    deliveredOffers30Slots: delivered,
    rivalStandards: standards,
    acceptanceProbe: acceptRates,
  };
  console.log('TRADE-SLIDERS chance', JSON.stringify(chanceTable));
  console.log('TRADE-SLIDERS delivered', JSON.stringify(delivered));
  console.log('TRADE-SLIDERS standards', JSON.stringify(standards));
  console.log('TRADE-SLIDERS accept', JSON.stringify(acceptRates));
}

/* ============ S5. Health sliders: frequency / severity / duration / fatigue ============ */
{
  const freqRows: Record<string, unknown> = {};
  for (const freq of [0, 50, 100, 150]) {
    const state = withSettings(buildMiniLeague(), { injuryFrequency: freq });
    const roster = state.players.filter((p) => p.teamId === state.userTeamId);
    const player = roster[0]!;
    const health = state.season.health[state.userTeamId]!.players[String(player.playerId)]!;
    const p = universeInjuryProbabilityFor({ state, player, health, minutes: 30, gapDays: 2, trainingLoadHigh: false, dayOffset: 10 });
    freqRows[`freq${freq}`] = +p.toFixed(5);
  }
  const severityRows: Record<string, unknown> = {};
  for (const sev of [0, 50, 100]) {
    const state = withSettings(buildMiniLeague(), { injurySeverity: sev });
    const player = state.players.filter((p) => p.teamId === state.userTeamId)[0]!;
    const counts: Record<string, number> = {};
    let gamesSum = 0;
    const r = createRng(`sev-${sev}`);
    for (let i = 0; i < 3000; i++) {
      const s = sampleUniverseInjury(r, { state, player, phase: 'regular' });
      counts[s.severity] = (counts[s.severity] ?? 0) + 1;
      gamesSum += s.gamesOut;
    }
    severityRows[`sev${sev} (mult ${universeInjurySeverityMultiplier(sev)})`] = {
      mixPct: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, pct(v, 3000)])),
      meanGamesOut: +(gamesSum / 3000).toFixed(2),
    };
  }
  const durationRows: Record<string, unknown> = {};
  for (const [label, games, sev] of [
    ['day-to-day@2', 2, 'day-to-day'],
    ['short-term@6', 6, 'short-term'],
    ['long-term@15', 15, 'long-term'],
    ['season-ending@60', 60, 'season-ending'],
  ] as const) {
    durationRows[label] = Object.fromEntries(
      [0, 50, 100].map((v) => [`dur${v}`, universeInjuryGamesForDurationSetting(games, sev as never, v)]),
    );
  }
  const fatigueRows: Record<string, unknown> = {};
  for (const fatigueSlider of [0, 50, 100]) {
    const state = withSettings(buildMiniLeague(), { fatigueAccumulation: fatigueSlider });
    const ctx = createEngineContext();
    advanceUniverseRegular(state, 12, DEFAULT_ERA_SIM_PROFILE, ctx, { record: true });
    const health = state.season.health[state.userTeamId]!.players;
    const rotationFatigue = Object.values(health).map((h) => h.fatigue);
    fatigueRows[`slider${fatigueSlider} (scale ${universeFatigueStrainScale(fatigueSlider)})`] = {
      meanFatigueAfter12Slots: mean(rotationFatigue),
      maxFatigue: Math.max(...rotationFatigue),
    };
  }
  out.healthSliders = {
    injuryProbabilityByFrequency: freqRows,
    severitySampling: severityRows,
    durationTable: durationRows,
    fatigueEmpirical: fatigueRows,
  };
  console.log('HEALTH freq', JSON.stringify(freqRows));
  console.log('HEALTH severity', JSON.stringify(severityRows));
  console.log('HEALTH duration', JSON.stringify(durationRows));
  console.log('HEALTH fatigue', JSON.stringify(fatigueRows));
}

const fs = await import('node:fs');
fs.writeFileSync('sliders-stress-results.json', JSON.stringify(out, null, 2));
console.log('WROTE sliders-stress-results.json');
