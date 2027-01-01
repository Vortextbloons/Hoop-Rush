/* Overall audit stress test — temporary research script (bun overall-audit-stress.ts) */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  CORE_RATING_KEYS,
  REQUIRED_RATING_KEYS,
  OVERALL_BANDS,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  summaryRatingsOfRatings,
  ratingPositionGroupOf,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from './packages/data-contracts/src/index.ts';
import {
  createUniverseProspectClass,
  createSyntheticUniversePlayer,
  newProspectClassBuildState,
} from './packages/engine/src/franchise-universe/player-factory.ts';
import { abilitySummaryFor, evaluateUniverseOverall, performanceOverallOf } from './packages/engine/src/franchise-universe/overall.ts';
import { simulatePlayerProgression } from './packages/engine/src/progression/index.ts';
import { progressionTrajectoryForArc } from './packages/engine/src/prospect-gen/adapters.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './packages/engine/src/franchise-universe/state.ts';
import { advanceUniverseProgression } from './packages/engine/src/franchise-universe/phases/progression.ts';
import { ensureHealthForRoster } from './packages/engine/src/franchise-universe/phases/game-sim.ts';
import { seasonKeyForYear } from './packages/engine/src/franchise-universe/util.ts';
import { calibrateRatingsToOverall } from './packages/engine/src/skill-splits.ts';

const seed = (s: string): Seed => seedSchema.parse(seedFromString(s));
const RUN = seed('overall-audit-run');
function statsOf(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  const mean = n ? s.reduce((a, b) => a + b, 0) / n : 0;
  const q = (p: number) => (n ? s[Math.min(n - 1, Math.floor(p * n))]! : 0);
  const sd = n > 1 ? Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  return {
    n,
    mean: +mean.toFixed(2),
    sd: +sd.toFixed(2),
    min: n ? s[0] : null,
    p10: q(0.1),
    p25: q(0.25),
    median: q(0.5),
    p75: q(0.75),
    p90: q(0.9),
    p99: q(0.99),
    max: n ? s[n - 1] : null,
  };
}
const pct = (n: number, d: number) => (d ? +((n / d) * 100).toFixed(2) : 0);
function bandCounts(xs: number[]) {
  const bands: Record<string, number> = {};
  for (const b of OVERALL_BANDS) bands[b.label] = xs.filter((x) => x >= b.min && x <= b.max).length;
  for (const [k, v] of Object.entries(bands)) bands[k] = +((v / Math.max(1, xs.length)) * 100).toFixed(2);
  return bands;
}
function byGroup<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const t of items) {
    const k = key(t);
    m.set(k, [...(m.get(k) ?? []), t]);
  }
  return m;
}
const out: Record<string, unknown> = {};

/* ============ 1. Packaged historical catalog distribution ============ */
{
  const catalog = JSON.parse(readFileSync('apps/web/static/data/franchise-universe/catalog.json', 'utf8'));
  const records: any[] = [];
  const seasons = catalog.seasons ?? {};
  const seasonEntries = Array.isArray(seasons) ? seasons : Object.values(seasons);
  for (const season of seasonEntries as any[]) for (const team of season.teams ?? []) for (const r of team.roster ?? []) records.push(r);
  const ovrs = records.map((r) => r.summaryRatings?.overallRating ?? r.overallRating).filter((x) => typeof x === 'number');
  const gaps: number[] = [];
  const top: any[] = [];
  let sampleKeys: string[] = [];
  for (const r of records.slice(0, 5000)) {
    sampleKeys = Object.keys(r);
    try {
      const pos = r.positions?.playable ?? [r.positions?.primary ?? 'SF'];
      const mapped = summaryRatingsOfRatings(r.detailedRatings, r.tendencies, undefined, ratingPositionGroupOf(pos)).overallRating;
      const stored = r.summaryRatings?.overallRating;
      if (typeof stored === 'number') gaps.push(mapped - stored);
    } catch {
      /* skip shape mismatches */
    }
  }
  const sorted = [...records].sort((a, b) => (b.summaryRatings?.overallRating ?? 0) - (a.summaryRatings?.overallRating ?? 0));
  for (const r of sorted.slice(0, 15))
    top.push({
      name: r.displayName,
      ovr: r.summaryRatings?.overallRating,
      off: r.summaryRatings?.offenseRating,
      def: r.summaryRatings?.defenseRating,
      pos: r.positions?.primary,
    });
  const byPos = byGroup(
    records.filter((r) => typeof r.summaryRatings?.overallRating === 'number'),
    (r) => r.positions?.primary ?? '?',
  );
  out.catalog = {
    recordCount: records.length,
    ovr: statsOf(ovrs),
    bandsPct: bandCounts(ovrs),
    ge95: ovrs.filter((x) => x >= 95).length,
    ge99: ovrs.filter((x) => x >= 99).length,
    eq100: ovrs.filter((x) => x >= 100).length,
    mappedMinusStoredOverallSample: statsOf(gaps),
    byPrimaryPosition: Object.fromEntries([...byPos].map(([k, v]) => [k, statsOf(v.map((r) => r.summaryRatings.overallRating))])),
    top15: top,
    sampleKeys,
  };
  console.log('CATALOG', JSON.stringify(out.catalog.ovr), 'bands%', JSON.stringify(out.catalog.bandsPct));
}

/* ============ 2. Draft-class generation (auto-generated prospects) ============ */
const prospectsAll: any[] = [];
{
  const CLASSES = 200;
  for (let c = 0; c < CLASSES; c++) {
    const cls = createUniverseProspectClass({
      draftYear: 2030 + c,
      classSeed: seed(`audit-class-${c}`),
      profileSeedFor: (i) => seed(`audit-prof-${c}-${i}`),
      buildState: newProspectClassBuildState(),
    });
    prospectsAll.push(...cls);
  }
  const ovr = prospectsAll.map((p) => p.trueOverall);
  const ceil = prospectsAll.map((p) => p.trueCeilingOverall);
  const floor = prospectsAll.map((p) => p.trueFloorOverall);
  const slotBucket = (i: number) => (i === 0 ? 'pick1' : i < 5 ? '2-5' : i < 14 ? '6-14' : i < 30 ? '15-30' : i < 60 ? '31-60' : '60+');
  // index unknown per prospect object? prospectId hs-<year>-pNNN
  const idxOf = (p: any) => Number.parseInt(String(p.prospectId).split('-p').at(-1), 10) - 1;
  const bySlot = byGroup(prospectsAll, (p) => slotBucket(idxOf(p)));
  out.generation = {
    prospects: prospectsAll.length,
    trueOverall: statsOf(ovr),
    ceiling: statsOf(ceil),
    floor: statsOf(floor),
    bandsPctTrue: bandCounts(ovr),
    bandsPctCeiling: bandCounts(ceil),
    atDraft_ge90: pct(ovr.filter((x) => x >= 90).length, ovr.length),
    atDraft_ge95: pct(ovr.filter((x) => x >= 95).length, ovr.length),
    ceiling_ge95: pct(ceil.filter((x) => x >= 95).length, ceil.length),
    ceiling_ge99: pct(ceil.filter((x) => x >= 99).length, ceil.length),
    ceiling_eq99_count: ceil.filter((x) => x >= 99).length,
    unicornRatePct: pct(prospectsAll.filter((p) => p.isGenerationalUnicorn).length, prospectsAll.length),
    bySlot: Object.fromEntries(
      [...bySlot].map(([k, v]) => [
        k,
        {
          n: v.length,
          ovr: statsOf(v.map((p) => p.trueOverall)),
          ceilMean: +(v.reduce((a, p) => a + p.trueCeilingOverall, 0) / v.length).toFixed(1),
          ceil_ge99_pct: pct(v.filter((p) => p.trueCeilingOverall >= 99).length, v.length),
          ceil_ge95_pct: pct(v.filter((p) => p.trueCeilingOverall >= 95).length, v.length),
        },
      ]),
    ),
    byPosition: Object.fromEntries(
      [...byGroup(prospectsAll, (p) => p.primaryPosition)].map(([k, v]) => [k, statsOf(v.map((p) => p.trueOverall))]),
    ),
    byArc: Object.fromEntries(
      [...byGroup(prospectsAll, (p) => p.hiddenArc)].map(([k, v]) => [
        k,
        {
          n: v.length,
          ovrMean: +(v.reduce((a, p) => a + p.trueOverall, 0) / v.length).toFixed(1),
          ceilMean: +(v.reduce((a, p) => a + p.trueCeilingOverall, 0) / v.length).toFixed(1),
        },
      ]),
    ),
  };
  console.log(
    'GEN',
    JSON.stringify(out.generation.trueOverall),
    'ceil99count',
    out.generation.ceiling_eq99_count,
    '/',
    prospectsAll.length,
  );
}

/* ============ 3. Synthetic factory accuracy across targets/positions ============ */
{
  const errs: number[] = [];
  const byTarget = new Map<number, number[]>();
  const mk = (label: string, overall: number, pos: any) =>
    createSyntheticUniversePlayer({
      playerId: playerIdSchema.parse(`hs-audit-${label.toLowerCase()}`),
      playerVersionId: playerVersionId(
        playerIdSchema.parse(`hs-audit-${label.toLowerCase()}`),
        'team-a' as never,
        'audit',
        seasonKeyForYear(2026),
      ),
      displayName: `Audit ${label}`,
      teamId: 'team-a' as never,
      age: 24,
      primaryPosition: pos,
      playablePositions: [pos],
      overall,
      seed: seed(`syn-${label}`),
      trajectorySeed: seed(`synt-${label}`),
      contract: {
        salaryDollars: 5_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
        signedSeasonKey: seasonKeyForYear(2026),
      },
      isRookie: false,
      draftYear: null,
    });
  for (const target of [55, 60, 65, 70, 75, 80, 85, 90, 95, 97, 99]) {
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      for (let s = 0; s < 8; s++) {
        const p = mk(`${target}-${pos}-${s}`, target, pos);
        const e = p.summaryRatings.overallRating - target;
        errs.push(e);
        byTarget.set(target, [...(byTarget.get(target) ?? []), e]);
        const mapped = abilitySummaryFor({ ratings: p.detailedRatings, tendencies: p.tendencies, positions: p.positions.playable }).overall;
        if (mapped !== p.summaryRatings.overallRating) errs.push(mapped - p.summaryRatings.overallRating);
      }
    }
  }
  out.syntheticFactory = {
    errVsTarget: statsOf(errs),
    byTargetMeanErr: Object.fromEntries([...byTarget].map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)])),
  };
  console.log('SYNFACTORY err', JSON.stringify(out.syntheticFactory.errVsTarget), JSON.stringify(out.syntheticFactory.byTargetMeanErr));
}

/* ============ 4. Core progression: developed peaks (simulatePlayerProgression) ============ */
{
  const sample = prospectsAll.filter((_, i) => i % 4 === 0).slice(0, 6000); // ~3000
  const runs: any[] = [];
  for (const p of sample) {
    const traj = progressionTrajectoryForArc(p.hiddenArc);
    const result = simulatePlayerProgression({
      seed: seed(`dev-${p.prospectId}`),
      years: 16,
      yearOffset: 0,
      player: {
        playerId: p.prospectId,
        displayName: p.displayName,
        positions: p.playablePositions,
        age: p.age,
        ratings: p.detailedRatings,
        tendencies: p.tendencies,
        minutesPerGame: 28,
        mentorship: 'none',
        trajectory: traj,
        peakOverall: p.trueOverall,
        potentialOverall: p.trueCeilingOverall,
        baselineSummary: p.summaryRatings,
      } as never,
    });
    const rows = result.rows;
    const peak = Math.max(...rows.map((r) => r.overall));
    runs.push({
      start: p.trueOverall,
      ceiling: p.trueCeilingOverall,
      potentialOut: result.potentialOverall,
      peak,
      final: rows.at(-1)?.overall,
      traj,
      arc: p.hiddenArc,
      pos: p.primaryPosition,
      unicorn: !!p.isGenerationalUnicorn,
      idx: Number.parseInt(String(p.prospectId).split('-p').at(-1), 10) - 1,
      retired: result.retirement !== null,
      ageAtPeak: rows.find((r) => r.overall === peak)?.age,
    });
  }
  const peak = runs.map((r) => r.peak);
  const bucket = (v: number) =>
    v >= 99 ? '99+' : v >= 95 ? '95-98' : v >= 90 ? '90-94' : v >= 85 ? '85-89' : v >= 80 ? '80-84' : v >= 75 ? '75-79' : '<75';
  out.coreProgression = {
    n: runs.length,
    peakOvr: statsOf(peak),
    peakBandsPct: bandCounts(peak),
    ever_ge90_pct: pct(runs.filter((r) => r.peak >= 90).length, runs.length),
    ever_ge95_pct: pct(runs.filter((r) => r.peak >= 95).length, runs.length),
    ever_ge97_pct: pct(runs.filter((r) => r.peak >= 97).length, runs.length),
    ever_ge99_pct: pct(runs.filter((r) => r.peak >= 99).length, runs.length),
    ever99_count: runs.filter((r) => r.peak >= 99).length,
    attainment_peakMinusCeiling: statsOf(runs.map((r) => r.peak - r.ceiling)),
    pctReachCeiling: pct(runs.filter((r) => r.peak >= r.ceiling).length, runs.length),
    pctWithin2OfCeiling: pct(runs.filter((r) => r.peak >= r.ceiling - 2).length, runs.length),
    byTrajectory: Object.fromEntries(
      [...byGroup(runs, (r) => r.traj)].map(([k, v]) => [
        k,
        {
          n: v.length,
          peakMean: +(v.reduce((a, r) => a + r.peak, 0) / v.length).toFixed(1),
          ge90: pct(v.filter((r) => r.peak >= 90).length, v.length),
          ge95: pct(v.filter((r) => r.peak >= 95).length, v.length),
          ge99: pct(v.filter((r) => r.peak >= 99).length, v.length),
          reachCeil: pct(v.filter((r) => r.peak >= r.ceiling).length, v.length),
        },
      ]),
    ),
    byCeilingBucket: Object.fromEntries(
      [...byGroup(runs, (r) => bucket(r.ceiling))].map(([k, v]) => [
        k,
        {
          n: v.length,
          peakMean: +(v.reduce((a, r) => a + r.peak, 0) / v.length).toFixed(1),
          ge95: pct(v.filter((r) => r.peak >= 95).length, v.length),
          ge99: pct(v.filter((r) => r.peak >= 99).length, v.length),
          reachCeilPct: pct(v.filter((r) => r.peak >= r.ceiling).length, v.length),
        },
      ]),
    ),
    byStartBucket: Object.fromEntries(
      [...byGroup(runs, (r) => bucket(r.start))].map(([k, v]) => [
        k,
        {
          n: v.length,
          peakMean: +(v.reduce((a, r) => a + r.peak, 0) / v.length).toFixed(1),
          gainMean: +(v.reduce((a, r) => a + r.peak - r.start, 0) / v.length).toFixed(1),
        },
      ]),
    ),
    unicorn: {
      n: runs.filter((r) => r.unicorn).length,
      peakMean: runs.some((r) => r.unicorn)
        ? +(runs.filter((r) => r.unicorn).reduce((a, r) => a + r.peak, 0) / Math.max(1, runs.filter((r) => r.unicorn).length)).toFixed(1)
        : null,
      ge99pct: pct(runs.filter((r) => r.unicorn && r.peak >= 99).length, Math.max(1, runs.filter((r) => r.unicorn).length)),
    },
    ageAtPeak: statsOf(runs.map((r) => r.ageAtPeak ?? 0)),
  };
  console.log(
    'COREDEV peak',
    JSON.stringify(out.coreProgression.peakOvr),
    'ever99',
    out.coreProgression.ever99_count,
    'ge95%',
    out.coreProgression.ever_ge95_pct,
  );
  console.log('COREDEV byTraj', JSON.stringify(out.coreProgression.byTrajectory));
  console.log('COREDEV byCeil', JSON.stringify(out.coreProgression.byCeilingBucket));
}

/* ============ 5. Minutes / mentorship sweep on identical prospects ============ */
{
  const sample = prospectsAll.filter((_, i) => i % 20 === 0).slice(0, 800);
  const scenarios = [
    { name: '28mpg-none', mpg: 28, ment: 'none' },
    { name: '36mpg-elite', mpg: 36, ment: 'elite' },
    { name: '12mpg-none', mpg: 12, ment: 'none' },
    { name: '0mpg-none', mpg: 0, ment: 'none' },
    { name: '28mpg-elite', mpg: 28, ment: 'elite' },
  ] as const;
  const res: Record<string, unknown> = {};
  for (const sc of scenarios) {
    const peaks: number[] = [];
    let ge95 = 0,
      ge99 = 0;
    for (const p of sample) {
      const r = simulatePlayerProgression({
        seed: seed(`dev-${p.prospectId}`),
        years: 12,
        player: {
          playerId: p.prospectId,
          displayName: p.displayName,
          positions: p.playablePositions,
          age: p.age,
          ratings: p.detailedRatings,
          tendencies: p.tendencies,
          minutesPerGame: sc.mpg,
          mentorship: sc.ment,
          trajectory: progressionTrajectoryForArc(p.hiddenArc),
          peakOverall: p.trueOverall,
          potentialOverall: p.trueCeilingOverall,
          baselineSummary: p.summaryRatings,
        } as never,
      });
      const peak = Math.max(...r.rows.map((x) => x.overall));
      peaks.push(peak);
      if (peak >= 95) ge95++;
      if (peak >= 99) ge99++;
    }
    res[sc.name] = { peak: statsOf(peaks), ge95pct: pct(ge95, peaks.length), ge99count: ge99 };
  }
  out.minutesMentorship = res;
  console.log('MINUTES', JSON.stringify(res));
}

/* ============ 6. Full Universe offseason layer (chaos/training/thermostat) ============ */
function buildLeague(mode: 'nostats' | 'stats', tag: string): UniverseState {
  const seasonYear = 2026;
  const teams: UniverseInitialTeam[] = Array.from({ length: 8 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-${i}`),
    displayName: `Team ${i}`,
    abbreviation: `T${i}X`,
    conference: i % 2 ? ('west' as const) : ('east' as const),
  }));
  const players: UniversePlayer[] = [];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const prospectPool = [...prospectsAll];
  let pi = 0;
  for (let t = 0; t < 8; t++) {
    for (let i = 0; i < 15; i++) {
      const pos = positions[i % 5]!;
      const id = `p-${tag}-${t}-${i}`;
      const pid = playerIdSchema.parse(id);
      let overall: number;
      let age: number;
      let potentialOverride: number | null = null;
      let cohort = 'synthetic';
      if (i === 0) {
        overall = 91 + (t % 5);
        age = 19;
        cohort = 'unicorn-synth';
      } else if (i === 1) {
        const p = prospectPool[pi++ % prospectPool.length];
        overall = p.trueOverall;
        age = p.age;
        potentialOverride = p.trueCeilingOverall;
        cohort = 'prospect-pool';
      } else if (i === 2) {
        const p = prospectPool[(pi += 37) % prospectPool.length];
        overall = p.trueOverall;
        age = p.age;
        potentialOverride = p.trueCeilingOverall;
        cohort = 'prospect-pool';
      } else {
        overall = 62 + ((t * 7 + i * 3) % 24);
        age = 20 + ((t + i) % 12);
      }
      const pl = createSyntheticUniversePlayer({
        playerId: pid,
        playerVersionId: playerVersionId(pid, teams[t]!.teamId, 'audit', seasonKeyForYear(seasonYear)),
        displayName: `P ${tag} ${t}-${i}`,
        teamId: teams[t]!.teamId,
        age,
        primaryPosition: pos,
        playablePositions: [pos],
        overall,
        seed: seed(`lg-${tag}-${t}-${i}`),
        trajectorySeed: seed(`lgt-${tag}-${t}-${i}`),
        contract: {
          salaryDollars: 8_000_000,
          yearsRemaining: 3,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKeyForYear(seasonYear),
        },
        isRookie: i < 3,
        draftYear: seasonYear,
      });
      if (potentialOverride !== null) {
        (pl as any).potentialOverall = potentialOverride;
        (pl as any)._cohort = cohort;
      } else (pl as any)._cohort = cohort;
      players.push(pl);
    }
  }
  const state = createUniverseBaseState({
    runId: `audit-${tag}`,
    runSeed: seed(`league-${tag}`),
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}
function fabStats(state: UniverseState) {
  return state.players.map((p) => {
    const o = p.summaryRatings.overallRating;
    const mpg = o >= 88 ? 34 : o >= 80 ? 30 : o >= 72 ? 24 : o >= 65 ? 16 : 8;
    const g = 70;
    const per =
      o >= 88
        ? { pts: 27, reb: 8, ast: 7, fga: 19 }
        : o >= 80
          ? { pts: 20, reb: 7, ast: 5, fga: 15 }
          : o >= 72
            ? { pts: 14, reb: 6, ast: 3, fga: 11 }
            : { pts: 8, reb: 4, ast: 2, fga: 7 };
    return {
      playerId: p.playerId,
      teamId: p.teamId,
      gamesPlayed: g,
      starts: Math.round(g * 0.8),
      seconds: g * mpg * 60,
      points: per.pts * g,
      rebounds: per.reb * g,
      offRebounds: Math.round(per.reb * g * 0.2),
      assists: per.ast * g,
      steals: Math.round(1.2 * g),
      blocks: Math.round(0.7 * g),
      turnovers: Math.round(2.2 * g),
      fouls: 2 * g,
      fgm: Math.round(per.fga * g * 0.48),
      fga: per.fga * g,
      tpm: Math.round(2 * g),
      tpa: Math.round(5 * g),
      ftm: Math.round(3 * g),
      fta: Math.round(4 * g),
    } as never;
  });
}
for (const mode of ['nostats', 'stats'] as const) {
  const state = buildLeague(mode, mode);
  const startById = new Map(
    state.players.map((p) => [p.playerId, { ovr: p.summaryRatings.overallRating, pot: p.potentialOverall, cohort: (p as any)._cohort }]),
  );
  const peakById = new Map([...startById].map(([k, v]) => [k, v.ovr]));
  const bySeason: any[] = [];
  const YEARS = mode === 'stats' ? 8 : 10;
  for (let y = 0; y < YEARS; y++) {
    if (mode === 'stats') state.season.playerStats = fabStats(state) as never;
    advanceUniverseProgression(state);
    for (const p of state.players) peakById.set(p.playerId, Math.max(peakById.get(p.playerId) ?? 0, p.summaryRatings.overallRating));
    const ovrs = state.players.map((p) => p.summaryRatings.overallRating);
    bySeason.push({
      yearOffset: y,
      mean: +statsOf(ovrs).mean.toFixed(1),
      max: Math.max(...ovrs),
      ge90: ovrs.filter((x) => x >= 90).length,
      ge95: ovrs.filter((x) => x >= 95).length,
      ge99: ovrs.filter((x) => x >= 99).length,
      players: ovrs.length,
    });
    state.seasonYear += 1;
    state.seasonKey = seasonKeyForYear(state.seasonYear);
    (state.season as any).playerStats = [];
    ensureHealthForRoster(state);
  }
  const peaks = [...peakById];
  const summary = {
    mode,
    years: YEARS,
    bySeason,
    peak: statsOf(peaks.map(([, v]) => v)),
    ever99: peaks.filter(([, v]) => v >= 99).length,
    ever95: peaks.filter(([, v]) => v >= 95).length,
    ever90: peaks.filter(([, v]) => v >= 90).length,
    byCohort: Object.fromEntries(
      [
        ...byGroup(
          peaks.map(([id, peak]) => ({ id, peak, ...(startById.get(id) ?? { ovr: 0, pot: 0, cohort: '?' }) })),
          (r) => r.cohort,
        ),
      ].map(([k, v]) => [
        k,
        {
          n: v.length,
          peakMean: +(v.reduce((a, r) => a + r.peak, 0) / v.length).toFixed(1),
          ever95: v.filter((r) => r.peak >= 95).length,
          ever99: v.filter((r) => r.peak >= 99).length,
          startPotMean: +(v.reduce((a, r) => a + r.pot, 0) / v.length).toFixed(1),
        },
      ]),
    ),
    top10: peaks
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, peak]) => ({ id, peak, start: startById.get(id) })),
  };
  (out as any)[mode === 'stats' ? 'universeLeagueWithStats' : 'universeLeagueNoStats'] = summary;
  console.log('LEAGUE', mode, JSON.stringify(summary.bySeason), 'ever99', summary.ever99, 'ever95', summary.ever95);
  console.log('LEAGUE top', JSON.stringify(summary.top10));
}

/* ============ 7. Ability sensitivity: custom characters / playstyles ============ */
function basePlayer(overall = 80, pos: any = 'SF') {
  return createSyntheticUniversePlayer({
    playerId: playerIdSchema.parse(`hs-sens-${overall}-${pos.toLowerCase()}`),
    playerVersionId: playerVersionId(
      playerIdSchema.parse(`hs-sens-${overall}-${pos.toLowerCase()}`),
      'team-a' as never,
      'audit',
      seasonKeyForYear(2026),
    ),
    displayName: 'Sens',
    teamId: 'team-a' as never,
    age: 26,
    primaryPosition: pos,
    playablePositions: [pos],
    overall,
    seed: seed(`sens-${overall}-${pos}-${Math.random()}`),
    trajectorySeed: seed(`senst-${overall}-${pos}`),
    contract: {
      salaryDollars: 5_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(2026),
    },
    isRookie: false,
    draftYear: null,
  });
}
{
  // deterministic base (avoid Math.random in seeds above by rebuilding)
  const base = createSyntheticUniversePlayer({
    playerId: playerIdSchema.parse('hs-sens-base'),
    playerVersionId: playerVersionId(playerIdSchema.parse('hs-sens-base'), 'team-a' as never, 'audit', seasonKeyForYear(2026)),
    displayName: 'Sens Base',
    teamId: 'team-a' as never,
    age: 26,
    primaryPosition: 'SF',
    playablePositions: ['SF'],
    overall: 80,
    seed: seed('sens-base'),
    trajectorySeed: seed('sens-base-t'),
    contract: {
      salaryDollars: 5_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(2026),
    },
    isRookie: false,
    draftYear: null,
  });
  const baseAbility = abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['SF'] });
  const clamp99 = (v: number) => Math.max(0, Math.min(99, v));
  const bump = (keys: string[], amt: number) => {
    const r: any = { ...base.detailedRatings };
    for (const k of keys) r[k] = clamp99((r[k] ?? 50) + amt);
    return r;
  };
  const sens: Record<string, number> = {};
  for (const k of CORE_RATING_KEYS) {
    const a = abilitySummaryFor({ ratings: bump([k], 10) as never, tendencies: base.tendencies, positions: ['SF'] });
    sens[k] = a.overall - baseAbility.overall;
  }
  const tendencySens: Record<string, number> = {};
  for (const [k, amt] of [
    ['turnoverRate', 20],
    ['foulRate', 20],
    ['threePointRate', 30],
    ['usageRate', 30],
  ] as const) {
    const t: any = { ...base.tendencies, [k]: Math.max(0, Math.min(100, (base.tendencies as any)[k] + amt)) };
    tendencySens[`${k}+${amt}`] =
      abilitySummaryFor({ ratings: base.detailedRatings, tendencies: t, positions: ['SF'] }).overall - baseAbility.overall;
  }
  const arch = (name: string, fn: (r: any) => any, pos: string[]) => {
    const r = fn({ ...base.detailedRatings });
    const a = abilitySummaryFor({ ratings: r, tendencies: base.tendencies, positions: pos as never });
    return { name, ...a };
  };
  const archetypes = [
    arch('base80 SF', (r) => r, ['SF']),
    arch(
      'sniper: 3PT/C&S/pullup +25, defense -20',
      (r) => {
        r.threePoint += 25;
        r.catchAndShootThree += 25;
        r.pullUpThree += 15;
        r.cornerThree += 20;
        r.perimeterDefense -= 20;
        r.interiorDefense -= 20;
        r.defensiveIq -= 15;
        return r;
      },
      ['SF'],
    ),
    arch(
      'rim protector: block/rim/interior +25, shooting/passing -25',
      (r) => {
        r.block += 25;
        r.rimProtection += 25;
        r.interiorDefense += 20;
        r.postDefense += 15;
        r.threePoint -= 25;
        r.passing -= 20;
        r.ballHandling -= 20;
        return r;
      },
      ['C'],
    ),
    arch(
      'playmaker: passing/vision/handle +25, finishing/def -20',
      (r) => {
        r.passing += 25;
        r.courtVision += 25;
        r.passAccuracy += 20;
        r.ballHandling += 15;
        r.insideScoring -= 15;
        r.perimeterDefense -= 15;
        return r;
      },
      ['PG'],
    ),
    arch(
      'pure athlete: speed/vert/accel/latQ/strength +25',
      (r) => {
        r.speed += 25;
        r.vertical += 25;
        r.acceleration += 25;
        r.lateralQuickness += 25;
        r.strength += 25;
        return r;
      },
      ['SF'],
    ),
    arch(
      '3&D wing: 3PT +20, perimeter/steal +20, handle/passing -20',
      (r) => {
        r.threePoint += 20;
        r.catchAndShootThree += 20;
        r.perimeterDefense += 20;
        r.onBallContainment += 15;
        r.stealFresh += 0;
        r.steal += 15;
        r.ballHandling -= 20;
        r.passing -= 20;
        return r;
      },
      ['SF'],
    ),
    arch(
      'empty-calorie scorer: inside/mid/pullup +20, passing/IQ/TOsec -20',
      (r) => {
        r.insideScoring += 20;
        r.midrange += 20;
        r.pullUpThree += 20;
        r.passing -= 20;
        r.offensiveIq -= 20;
        r.shotSelection -= 20;
        return r;
      },
      ['SG'],
    ),
  ];
  // position-only effect: identical ratings, different position sets
  const posEffect = Object.fromEntries(
    (['PG', 'SG', 'SF', 'PF', 'C'] as const).map((p) => [
      p,
      abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: [p] }),
    ]),
  );
  const multiPos = {
    PGonly: abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['PG'] }).overall,
    PGplusC: abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['PG', 'C'] }).overall,
    SFonly: abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['SF'] }).overall,
    SFplusC: abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['SF', 'C'] }).overall,
    SFplusPG: abilitySummaryFor({ ratings: base.detailedRatings, tendencies: base.tendencies, positions: ['SF', 'PG'] }).overall,
  };
  // uniform-rating curve by position group
  const uniformCurve: any[] = [];
  for (const v of [30, 40, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 99]) {
    const r: any = {};
    for (const k of REQUIRED_RATING_KEYS) r[k] = v;
    const tend: any = { ...base.tendencies, turnoverRate: 15, foulRate: 15 };
    uniformCurve.push({
      rawUniform: v,
      G: summaryRatingsOfRatings(r, tend, undefined, 'G'),
      F: summaryRatingsOfRatings(r, tend, undefined, 'F'),
      C: summaryRatingsOfRatings(r, tend, undefined, 'C'),
    });
  }
  out.sensitivity = {
    baseAbility,
    perCoreRating_plus10_overallDelta: sens,
    tendency_plus: tendencySens,
    archetypes,
    posEffect,
    multiPos,
    uniformCurve,
  };
  console.log('SENS +10/core', JSON.stringify(sens));
  console.log('SENS tendency', JSON.stringify(tendencySens), 'multiPos', JSON.stringify(multiPos));
  console.log('ARCHETYPES', JSON.stringify(archetypes));
}

/* ============ 8. Performance overall: production archetypes ============ */
function line(
  p: number,
  r: number,
  a: number,
  s: number,
  b: number,
  tov: number,
  fga: number,
  fta: number,
  ts: number,
  games = 72,
  mpg = 32,
) {
  const tsa = fga + 0.44 * fta;
  return {
    playerId: 'p-x',
    teamId: 'team-a',
    gamesPlayed: games,
    starts: games,
    seconds: games * mpg * 60,
    points: p * games,
    rebounds: r * games,
    offRebounds: Math.round(r * games * 0.2),
    assists: a * games,
    steals: s * games,
    blocks: b * games,
    turnovers: tov * games,
    fouls: 2 * games,
    fgm: Math.round(((ts * 2 * tsa + 0.8 * fta) / 2) * games),
    fga: fga * games,
    tpm: Math.round(3 * games),
    tpa: Math.round(8 * games),
    ftm: Math.round(fta * games * 0.8),
    fta: fta * games,
  } as never;
}
{
  const cases: [string, ReturnType<typeof line>][] = [
    ['32/7/7 elite 63%TS', line(32, 7, 7, 1.5, 0.8, 3.2, 22, 7, 0.63)],
    ['28/5/5 avg eff 52%TS empty-ish', line(28, 5, 5, 0.8, 0.3, 3.4, 22, 6, 0.52)],
    ['25/10/10 65%TS', line(25, 10, 10, 1.6, 0.7, 3.5, 17, 6, 0.65)],
    ['12/7/9 pass-first 60%TS low score', line(12, 7, 9, 1.4, 0.4, 2.5, 9, 3, 0.6)],
    ['20/12/2 efficient big 62%TS', line(20, 12, 2, 0.5, 1.2, 1.8, 13, 5, 0.62)],
    ['14/10/2 rim protector 3blk', line(14, 10, 2, 0.6, 3.0, 1.5, 10, 4, 0.62)],
    ['10/4/4 stopper 3stl 60%TS', line(10, 4, 4, 3.0, 0.8, 1.5, 8, 2, 0.6)],
    ['18/6/3 3&D 61%TS', line(18, 6, 3, 1.2, 0.5, 1.2, 13, 3, 0.61)],
    ['22/4/2 chucker 50%TS 4TO', line(22, 4, 2, 0.7, 0.2, 4.0, 19, 4, 0.5)],
    ['8/8/2 bench rebounder 8mpg-ish volume lg mpg', line(8, 8, 2, 0.6, 1.0, 1.0, 6, 2, 0.58, 72, 18)],
    ['30/6/6 but 10 games only', line(30, 6, 6, 1.5, 0.8, 3, 20, 7, 0.63, 10, 34)],
    ['elite per36 bench: 20ppg in 18mpg', line(12, 4, 3, 1, 0.5, 1.5, 9, 3, 0.62, 72, 18)],
  ];
  out.performanceArchetypes = cases.map(([name, stats]) => ({ name, performanceOverall: performanceOverallOf(stats as never) }));
  console.log('PERF', JSON.stringify(out.performanceArchetypes));
}

/* ============ 9. Blend dynamics: evaluateUniverseOverall loops ============ */
{
  const base = abilitySummaryFor({
    ratings: Object.fromEntries(REQUIRED_RATING_KEYS.map((k) => [k, 65])) as never,
    tendencies: { turnoverRate: 15, foulRate: 15 } as never,
    positions: ['SF'],
  });
  // Use a real synthetic for ratings (override ability explicitly)
  const proto = createSyntheticUniversePlayer({
    playerId: playerIdSchema.parse('hs-blend-proto'),
    playerVersionId: playerVersionId(playerIdSchema.parse('hs-blend-proto'), 'team-a' as never, 'audit', seasonKeyForYear(2026)),
    displayName: 'Blend Proto',
    teamId: 'team-a' as never,
    age: 27,
    primaryPosition: 'SF',
    playablePositions: ['SF'],
    overall: 80,
    seed: seed('blend-proto'),
    trajectorySeed: seed('blend-proto-t'),
    contract: {
      salaryDollars: 5_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(2026),
    },
    isRookie: false,
    draftYear: null,
  });
  void base;
  const eliteStats = line(28, 9, 8, 1.6, 0.9, 3.0, 19, 7, 0.63);
  const poorStats = line(11, 4, 2, 0.5, 0.2, 2.8, 10, 2, 0.5);
  function loop(
    label: string,
    startAbility: number,
    stats: any,
    impactIndex: number | null,
    priorStart: number,
    mode: 'offseason' | 'in-season',
  ) {
    let ability = startAbility;
    let current = startAbility;
    let prevReview: any = undefined;
    const rows: any[] = [];
    for (let y = 0; y < 8; y++) {
      const r = evaluateUniverseOverall({
        ratings: proto.detailedRatings,
        tendencies: proto.tendencies,
        positions: ['SF'],
        age: 27,
        currentOverall: current,
        seasonKey: `20${26 + y}-27`,
        stats: mode === 'in-season' ? (stats as never) : (stats as never),
        ...(impactIndex === null ? {} : { impactIndex }),
        priorSeasons: Math.min(3, priorStart + y),
        mode,
        abilityOverride: ability,
        offenseAbilityOverride: ability,
        defenseAbilityOverride: ability,
        ...(prevReview === undefined ? {} : { previousReview: prevReview }),
      });
      rows.push({
        y,
        ability: r.abilityOverall,
        overall: r.overall,
        wPerf: +r.weights.performance.toFixed(3),
        wImpact: +r.weights.impact.toFixed(3),
        perf: r.performanceOverall,
      });
      ability = r.abilityOverall;
      current = r.overall;
      prevReview = r.review;
    }
    return { label, rows };
  }
  out.blendLoops = [
    loop('underrated 80, elite production, +8 impact, prior0', 80, eliteStats, 8, 0, 'offseason'),
    loop('underrated 80, elite production, no impact, prior0', 80, eliteStats, null, 0, 'offseason'),
    loop('overrated 90, poor production, -6 impact, prior2', 90, poorStats, -6, 2, 'offseason'),
    loop('star 92, elite production, +10 impact, prior3', 92, eliteStats, 10, 3, 'offseason'),
    loop('mid 78, elite production IN-SEASON (fixed 72g stats)', 78, eliteStats, 8, 1, 'in-season'),
    loop('young 75 age27codepath elite, prior0, no impact', 75, eliteStats, null, 0, 'offseason'),
  ];
  // age / minutes / games weight sweep (single offseason eval)
  const sweep: any[] = [];
  for (const age of [19, 22, 27, 34])
    for (const gamesMpg of [
      [72, 34],
      [40, 24],
      [20, 14],
      [10, 10],
    ] as const) {
      const st = line(26, 8, 7, 1.4, 0.8, 3, 18, 6, 0.62, gamesMpg[0], gamesMpg[1]);
      const r = evaluateUniverseOverall({
        ratings: proto.detailedRatings,
        tendencies: proto.tendencies,
        positions: ['SF'],
        age,
        currentOverall: 82,
        seasonKey: '2026-27',
        stats: st as never,
        impactIndex: 6,
        priorSeasons: 1,
        mode: 'offseason',
        abilityOverride: 82,
        offenseAbilityOverride: 82,
        defenseAbilityOverride: 82,
      });
      sweep.push({
        age,
        games: gamesMpg[0],
        mpg: gamesMpg[1],
        overall: r.overall,
        ability: r.abilityOverall,
        wPerf: +r.weights.performance.toFixed(3),
        wImpact: +r.weights.impact.toFixed(3),
        perf: r.performanceOverall,
      });
    }
  out.blendSweep = sweep;
  console.log('BLENDLOOPS', JSON.stringify(out.blendLoops.map((l: any) => [l.label, l.rows.map((r: any) => r.overall).join('>')])));
  console.log('BLENDSWEEP', JSON.stringify(sweep));
}

writeFileSync('overall-audit-results.json', JSON.stringify(out, null, 2));
console.log('WROTE overall-audit-results.json');
