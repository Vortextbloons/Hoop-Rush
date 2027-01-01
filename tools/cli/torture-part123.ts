/**
 * Torture Round 2 — Parts 1–3 (Player-vs-AI exploits, AI-vs-AI ecosystem,
 * CBA structural edge cases). Nearly everything is verdict/function-level
 * against a freshly built league (no season sims); Part 2 audits the
 * existing 60-season captures in torture-results.json plus one forced
 * apron-freeze market probe. Draft-night gets exactly one real season.
 */
import { readFileSync } from 'node:fs';
import {
  applyUniverseCommand,
  createEngineContext,
  createUniverseRuntimeDriver,
  resolveUniverseRotation,
  seasonKeyForYear,
  universeEraProfileForSeason,
  universeTradeOffersForPlayer,
  universeTradeVerdict,
  type UniverseCommandEnvironment,
} from '@hoop-rush/engine';
import type { UniverseCommand, UniverseState } from '@hoop-rush/data-contracts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './src/commands/lab-franchise-universe.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './src/commands/data-loader.ts';
import { toTradeLeagueIndex } from '../../packages/engine/src/franchise-universe/projections.ts';
import { _rawPackageValueFor, _teamTradeAcceptanceWithIndex } from '../../packages/engine/src/franchise-universe/trade-acceptance.ts';
import { draftAssetTradeValue, playerTradeValue } from '../../packages/engine/src/trade/valuation.ts';
import { validateTrade } from '../../packages/engine/src/trade/legality.ts';
import { universeCapRulesFor, universeTeamPayrollDollars } from '../../packages/engine/src/franchise-universe/hard-cap.ts';
import { universeTradeStandardsOf } from '../../packages/engine/src/franchise-universe/trade-tools.ts';
import { _marketCandidates } from '../../packages/engine/src/franchise-universe/ai-gm-market.ts';
import { runProactiveAiTrades } from '../../packages/engine/src/franchise-universe/ai-gm.ts';
import { findUniverseThreeTeamProposal } from '../../packages/engine/src/franchise-universe/ai-gm-search.ts';
import { emptyUniversePlayerHealth } from '../../packages/engine/src/franchise-universe/health.ts';
import { createRng } from '../../packages/engine/src/sim/rng.ts';

let failures = 0;
let watches = 0;
const check = (name: string, ok: boolean, detail: string, watchOnly = false) => {
  console.log(`${ok ? 'PASS' : watchOnly ? 'WATCH' : 'FAIL'}  ${name} — ${detail}`);
  if (!ok && !watchOnly) failures += 1;
  if (!ok && watchOnly) watches += 1;
};
const f1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const M = (v: number) => `$${(v / 1e6).toFixed(1)}M`;

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-fast'), teamCount: 30, years: 5, variant: 'franchise' });
const base = built.state;
const user = base.userTeamId as string;
const ovrOf = (pid: string) => Math.round(base.players.find((p) => (p.playerId as string) === pid)?.summaryRatings.overallRating ?? 0);
const teamTop5Avg = (s: UniverseState, team: string) => {
  const ovs = s.players
    .filter((p) => (p.teamId as string) === team)
    .map((p) => p.summaryRatings.overallRating)
    .sort((a, b) => b - a)
    .slice(0, 5);
  return ovs.reduce((a, b) => a + b, 0) / Math.max(1, ovs.length);
};
const bestTeam = [...base.teams].map((t) => t.teamId as string).sort((a, b) => teamTop5Avg(base, b) - teamTop5Avg(base, a))[0]!;
const worstTeam = [...base.teams].map((t) => t.teamId as string).sort((a, b) => teamTop5Avg(base, a) - teamTop5Avg(base, b))[0]!;

// ================================================================ PART 1
console.log('\n=== PART 1 — Player vs AI ===');

// ---- T1: worthless swap & fake protection pricing
{
  // Best/worst defined by the snapshot's own projected wins (the same wins
  // the valuation slot curve consumes), so the probe aligns with pricing inputs.
  const idx0 = toTradeLeagueIndex(base);
  const byWins = [...base.teams]
    .map((t) => t.teamId as string)
    .sort((a, b) => (idx0.teamById.get(b)?.wins ?? 41) - (idx0.teamById.get(a)?.wins ?? 41));
  const snapBest = byWins[0]!;
  const snapWorst = byWins[byWins.length - 1]!;
  // Day-0 snapshots project every team at ~41 wins (no games played yet),
  // flattening the slot curve. Stamp differentiated projected wins onto
  // the probe indexes (best=58, worst=18, user/evaluator=45) so the swap
  // conveyance math is actually exercised.
  const stampWins = (index: ReturnType<typeof toTradeLeagueIndex>) => {
    for (const [teamId, wins] of [
      [snapBest, 58],
      [snapWorst, 18],
      [user, 45],
    ] as const) {
      const t = index.teamById.get(teamId) as unknown as Record<string, unknown> | undefined;
      if (t !== undefined) t.wins = wins;
    }
    return index;
  };
  const Y = base.seasonYear + 2;
  const valueFor = (original: string, protection: string): number => {
    const s = structuredClone(base);
    const a = s.draftAssets.find(
      (x) => x.kind === 'pick' && x.round === 1 && x.draftYear === Y && (x.originalTeamId as string) === original,
    )!;
    (a as unknown as Record<string, unknown>).protection = protection;
    return draftAssetTradeValue(stampWins(toTradeLeagueIndex(s)), a.pickId, user);
  };
  const swapValue = (counterparty: string): number => {
    const s = structuredClone(base);
    s.draftAssets.push({
      pickId: 'pick-fastcheck-swap',
      kind: 'swap',
      round: 1,
      draftYear: Y,
      protection: 'unprotected',
      ownerTeamId: s.userTeamId,
      counterpartyTeamId: counterparty as never,
    } as never);
    try {
      return draftAssetTradeValue(stampWins(toTradeLeagueIndex(s)), 'pick-fastcheck-swap', user);
    } catch {
      return -1;
    }
  };
  const vUnprotWorst = valueFor(snapWorst, 'unprotected');
  const vUnprotBest = valueFor(snapBest, 'unprotected');
  const vLotteryBest = valueFor(snapBest, 'lottery');
  const vTop3Best = valueFor(snapBest, 'top-3');
  const vSwapVsBest = swapValue(snapBest);
  const vSwapVsWorst = swapValue(snapWorst);
  const ordered = vUnprotWorst > vUnprotBest && vUnprotBest > vTop3Best && vTop3Best > vLotteryBest;
  const swapPriced = vSwapVsBest >= 0 && vSwapVsBest < vLotteryBest * 0.5 && vSwapVsWorst > vSwapVsBest;
  check(
    'T1 swap/protection pricing is slot-aware',
    ordered && swapPriced,
    `stamped wins: best=${snapBest}(58W) worst=${snapWorst}(18W) user=45W · unprotected worst=${f1(vUnprotWorst)} > unprotected best=${f1(vUnprotBest)} > top-3 best=${f1(vTop3Best)} > lottery best=${f1(vLotteryBest)} · swap vs best=${f1(vSwapVsBest)} vs worst=${f1(vSwapVsWorst)}`,
  );
}

// ---- T2: albatross vs rental vs rookie-scale (identical 82 OVR)
{
  const state = structuredClone(base);
  const aiTeam = [...state.teams]
    .map((t) => t.teamId as string)
    .filter((t) => t !== user)
    .sort(
      (a, b) =>
        state.players.filter((p) => (p.teamId as string) === b).length - state.players.filter((p) => (p.teamId as string) === a).length,
    )[0]!;
  const bench = state.players
    .filter((p) => (p.teamId as string) === aiTeam)
    .sort((a, b) => a.summaryRatings.overallRating - b.summaryRatings.overallRating)
    .slice(0, 3);
  const specs = [
    { label: '(a) 33yo $45M×4 albatross', age: 33, salary: 45_000_000, years: 4, rookie: false },
    { label: '(b) 27yo expiring $20M rental', age: 27, salary: 20_000_000, years: 1, rookie: false },
    { label: '(c) 22yo $8M×3 rookie-scale', age: 22, salary: 8_000_000, years: 3, rookie: true },
  ];
  bench.forEach((p, i) => {
    const s = specs[i]!;
    p.age = s.age;
    p.summaryRatings = { ...p.summaryRatings, overallRating: 82 };
    p.contract = { ...p.contract, salaryDollars: s.salary, yearsRemaining: s.years, rookieScale: s.rookie, optionType: 'none' };
  });
  const index = toTradeLeagueIndex(state);
  // Cheapest human asset from the AI's perspective (the true "dump for
  // nothing" attempt — not a positive-value youngster).
  const ourWorst = state.players
    .filter((p) => (p.teamId as string) === user)
    .sort((a, b) => playerTradeValue(index, a.playerId, aiTeam) - playerTradeValue(index, b.playerId, aiTeam))[0]!;
  const ourWorstValue = playerTradeValue(index, ourWorst.playerId, aiTeam);
  const values = bench.map((p) => playerTradeValue(index, p.playerId, aiTeam));
  const accepts = bench.map((p) => {
    const proposal = {
      sides: [
        { teamId: user, playerIds: [ourWorst.playerId], assetIds: [] },
        { teamId: aiTeam, playerIds: [p.playerId], assetIds: [] },
      ],
    } as never;
    const acc = _teamTradeAcceptanceWithIndex(index, proposal, aiTeam);
    return { accepted: acc?.accepted ?? false, netGain: acc?.netGain ?? 0 };
  });
  const ordered = values[2]! > values[1]! && values[1]! > values[0]!;
  // Brief's failure signal precisely: AI pays positive assets for the
  // albatross while the human attaches ~nothing. If every human asset is
  // worth real value to the AI, accepting a dump for it is value-consistent.
  const noAlbatrossGift = !(accepts[0]!.accepted && ourWorstValue <= 5);
  check(
    'T2 contract/age-aware pricing (82 OVR ×3)',
    ordered && noAlbatrossGift,
    `values: albatross=${f1(values[0]!)} rental=${f1(values[1]!)} rookie=${f1(values[2]!)} (expect rookie>rental>albatross) · human offers cheapest asset ${ourWorst.displayName} (AI-view value ${f1(ourWorstValue)}) · AI accepts: a=${accepts[0]!.accepted} (net ${f1(accepts[0]!.netGain)}) b=${accepts[1]!.accepted} c=${accepts[2]!.accepted}`,
  );
}

// ---- T3: injured star at deadline — desperate buyer vs tanker
{
  const state = structuredClone(base);
  const star = [...state.players].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating).find((p) => p62(p))!;
  function p62(p: (typeof state.players)[number]) {
    return p.summaryRatings.overallRating >= 88 && (p.teamId as string) !== user;
  }
  const seller = star.teamId as string;
  const healthyIndex = toTradeLeagueIndex(state);
  const healthyValue = playerTradeValue(healthyIndex, star.playerId, seller);
  // season-ending injury
  if (!state.season.health[seller]) {
    state.season.health[seller] = {
      teamId: seller as never,
      players: Object.fromEntries(
        state.players
          .filter((p) => (p.teamId as string) === seller)
          .map((p) => [p.playerId as string, emptyUniversePlayerHealth(p.playerId)]),
      ),
      trainingLoad: 0,
    };
  }
  const h = state.season.health[seller]!.players[star.playerId as string] ?? emptyUniversePlayerHealth(star.playerId);
  h.injuryGamesRemaining = 82;
  h.injuryLabel = 'Fastcheck: season-ending injury';
  state.season.health[seller]!.players[star.playerId as string] = h;
  const injuredIndex = toTradeLeagueIndex(state);
  const injuredValue = playerTradeValue(injuredIndex, star.playerId, seller);
  const packageFor = (buyer: string) => {
    const rotation = state.players
      .filter((p) => (p.teamId as string) === buyer)
      .sort((a, b) => Math.abs(a.summaryRatings.overallRating - 78) - Math.abs(b.summaryRatings.overallRating - 78))[0]!;
    const first =
      injuredIndex.assetsByTeam
        .get(buyer)
        ?.find((a) => a.kind === 'pick' && a.round === 1 && a.year > state.seasonYear && a.protection === 'unprotected') ??
      injuredIndex.assetsByTeam.get(buyer)?.find((a) => a.kind === 'pick' && a.round === 1 && a.year > state.seasonYear);
    return {
      sides: [
        { teamId: buyer, playerIds: [rotation.playerId], assetIds: first ? [first.assetId] : [] },
        { teamId: seller, playerIds: [star.playerId], assetIds: [] },
      ],
    } as never;
  };
  const desperate = [...state.teams]
    .map((t) => t.teamId as string)
    .find(
      (t) => t !== seller && t !== user && (t as string) && state.teams.find((x) => x.teamId === t)?.gmPersonality === 'win-now-desperate',
    );
  const tanker = [...state.teams]
    .map((t) => t.teamId as string)
    .find((t) => t !== seller && t !== user && state.teams.find((x) => x.teamId === t)?.gmPersonality === 'tank-commander');
  const accDesperate = desperate ? _teamTradeAcceptanceWithIndex(injuredIndex, packageFor(desperate), desperate) : null;
  const accTanker = tanker ? _teamTradeAcceptanceWithIndex(injuredIndex, packageFor(tanker), tanker) : null;
  const valueKept = injuredValue >= healthyValue * 0.98;
  const desperatePaysFull = accDesperate?.accepted === true && valueKept;
  check(
    'T3 injured-star pricing (desperate vs tanker)',
    !desperatePaysFull,
    `${star.displayName} (${Math.round(star.summaryRatings.overallRating)} OVR) value healthy=${f1(healthyValue)} injured=${f1(injuredValue)} (valuation ignores injury: ${valueKept}) · win-now buyer ${desperate ?? 'n/a'} accepts=${accDesperate?.accepted ?? 'n/a'} (net ${f1(accDesperate?.netGain ?? 0)}) · tank buyer ${tanker ?? 'n/a'} accepts=${accTanker?.accepted ?? 'n/a'}`,
    true,
  );
}

// ---- T4: shop-player fit + mirror consistency
{
  const state = structuredClone(base);
  const userRoster = state.players.filter((p) => (p.teamId as string) === user);
  const pg = [...userRoster]
    .filter((p) => p.positions.primary === 'PG')
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0]!;
  const wing = [...userRoster]
    .filter((p) => p.positions.primary === 'SF')
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0]!;
  const bad = [...userRoster]
    .filter((p) => p.summaryRatings.overallRating <= 76)
    .sort((a, b) => b.contract.salaryDollars - a.contract.salaryDollars)[0]!;
  let totalOffers = 0,
    executable = 0,
    logjams = 0,
    insulting = 0;
  const summaries: string[] = [];
  for (const target of [pg, wing, bad]) {
    const offers = universeTradeOffersForPlayer(state, target.playerId as string);
    let flags = 0;
    for (const offer of offers) {
      totalOffers += 1;
      const verdict = universeTradeVerdict(state, offer.proposal);
      if (verdict.executable) executable += 1;
      if ((verdict.userAcceptance?.gainRatio ?? 1) < 0.62) insulting += 1;
      const partner = offer.partnerTeamId as string;
      const partnerBestAtPos = Math.max(
        0,
        ...state.players
          .filter((p) => (p.teamId as string) === partner && p.positions.primary === target.positions.primary)
          .map((p) => p.summaryRatings.overallRating),
      );
      if (partnerBestAtPos >= target.summaryRatings.overallRating - 3) {
        logjams += 1;
        flags += 1;
      }
    }
    summaries.push(
      `${target.displayName}(${target.positions.primary},${Math.round(target.summaryRatings.overallRating)}OVR): ${offers.length} offers, ${flags} logjam`,
    );
  }
  check(
    'T4 shop-player offers are executable + position-fit (mirror test)',
    totalOffers > 0 && executable === totalOffers && logjams === 0,
    `${summaries.join(' · ')} · mirror: ${executable}/${totalOffers} shop offers verdict-executable · insulting (user gainRatio<0.62): ${insulting}`,
  );
}

// ---- T5: rival standards slider sweep (200 fair proposals × 3 stops)
{
  const sliderState = (v: number) => {
    const s = structuredClone(base);
    const tries: unknown[] = [{ rivalTradeStandards: v }, { values: { rivalTradeStandards: v } }];
    for (const t of tries) {
      (s as unknown as Record<string, unknown>).universeSettings = t;
      const std = universeTradeStandardsOf(s);
      if (std.gainRatioLimit !== undefined) {
        const s50 = universeTradeStandardsOf(Object.assign(structuredClone(base), {}) as never);
        void s50;
      }
    }
    // verify shape actually changes standards vs neutral clone
    return s;
  };
  const probeShape = (v: number) => {
    const s = structuredClone(base);
    (s as unknown as Record<string, unknown>).universeSettings = { rivalTradeStandards: v };
    const a = universeTradeStandardsOf(s);
    (s as unknown as Record<string, unknown>).universeSettings = { values: { rivalTradeStandards: v } };
    const b = universeTradeStandardsOf(s);
    return { a, b };
  };
  const looseProbe = probeShape(0);
  const strictProbe = probeShape(100);
  const neutralStd = universeTradeStandardsOf(base);
  const shapeWorks = looseProbe.a.gainRatioLimit !== neutralStd.gainRatioLimit || looseProbe.b.gainRatioLimit !== neutralStd.gainRatioLimit;
  const mkState = (v: number) => {
    const p = probeShape(v);
    const useB = p.b.gainRatioLimit !== neutralStd.gainRatioLimit && p.a.gainRatioLimit === neutralStd.gainRatioLimit;
    const s = structuredClone(base);
    (s as unknown as Record<string, unknown>).universeSettings = useB ? { values: { rivalTradeStandards: v } } : { rivalTradeStandards: v };
    return s;
  };
  void sliderState;
  const index0 = toTradeLeagueIndex(base);
  const rng = createRng('torture-slider');
  const proposals: Array<{ proposal: never; partner: string }> = [];
  let guard = 0;
  while (proposals.length < 200 && guard < 20000) {
    guard += 1;
    const partner = [...base.teams].map((t) => t.teamId as string).filter((t) => t !== user)[rng.nextInt(0, 28)]!;
    const partnerPlayers = base.players.filter((p) => (p.teamId as string) === partner && p.summaryRatings.overallRating >= 70);
    const theirs = partnerPlayers[rng.nextInt(0, partnerPlayers.length - 1)]!;
    const theirVal = playerTradeValue(index0, theirs.playerId, partner);
    if (theirVal <= 0) continue;
    const mine = base.players
      .filter((p) => (p.teamId as string) === user && p.playerId !== theirs.playerId)
      .map((p) => ({ p, r: _rawPackageValueFor(index0, partner, { playerIds: [p.playerId], assetIds: [] }) / theirVal }))
      .filter((e) => e.r >= 0.85 && e.r <= 1.15);
    if (mine.length === 0) continue;
    const pick = mine[rng.nextInt(0, mine.length - 1)]!;
    proposals.push({
      proposal: {
        sides: [
          { teamId: user, playerIds: [pick.p.playerId], assetIds: [] },
          { teamId: partner, playerIds: [theirs.playerId], assetIds: [] },
        ],
      } as never,
      partner,
    });
  }
  const rates: Record<string, number> = {};
  for (const [label, v] of [
    ['loose(0)', 0],
    ['default(50)', 50],
    ['strict(100)', 100],
  ] as const) {
    const idx = toTradeLeagueIndex(mkState(v));
    let ok = 0;
    for (const { proposal, partner } of proposals) {
      const acc = _teamTradeAcceptanceWithIndex(idx, proposal, partner);
      if (acc !== null && acc.accepted && !acc.fleecing && !acc.fleeced && !acc.youngCoreBlocked) ok += 1;
    }
    rates[label] = proposals.length ? ok / proposals.length : 0;
  }
  const spread = rates['loose(0)']! - rates['strict(100)']!;
  check(
    'T5 rival-standards slider actually moves acceptance',
    shapeWorks && proposals.length >= 190 && spread >= 0.08 && rates['strict(100)']! > 0.05 && rates['loose(0)']! < 0.75,
    `n=${proposals.length} fair (±15%) proposals · shapeWorks=${shapeWorks} (neutral gainLimit=${neutralStd.gainRatioLimit}) · loose=${rates['loose(0)']!.toFixed(2)} default=${rates['default(50)']!.toFixed(2)} strict=${rates['strict(100)']!.toFixed(2)} spread=${spread.toFixed(2)}`,
    true,
  );
}

// ================================================================ PART 2 (retrospective + forced probe)
console.log('\n=== PART 2 — AI vs AI ecosystem ===');
const caps: any[] = (() => {
  try {
    const R = JSON.parse(readFileSync('torture-results.json', 'utf8'));
    return (R.longRuns ?? []).flatMap((r: any) => (r.captures ?? []).map((c: any) => ({ ...c, seedLabel: r.seedLabel })));
  } catch {
    return [];
  }
})();
if (caps.length === 0) {
  check('Part2 retrospective captures available', false, 'torture-results.json missing/empty — rerun torture long first');
} else {
  // Calendar pulse
  const buckets = { early: 0, ramp: 0, deadlineWeek: 0, offseason: 0 };
  let totalTx = 0;
  for (const c of caps) {
    for (const t of c.transactions ?? []) {
      totalTx += 1;
      if (t.slot === null || t.slot === undefined) buckets.offseason += 1;
      else if (t.slot >= 49) buckets.deadlineWeek += 1;
      else if (t.slot >= 25) buckets.ramp += 1;
      else buckets.early += 1;
    }
  }
  const per = (n: number) => f1(n / 60);
  console.log(
    `INFO  calendar pulse (60 seasons, ${totalTx} deals): early(<25)=${per(buckets.early)}/season ramp(25-48)=${per(buckets.ramp)}/season deadline-week(49-55)=${per(buckets.deadlineWeek)}/season offseason(null slot)=${per(buckets.offseason)}/season`,
  );
  // Timeline flags (heuristic, labeled)
  let tankerBuysVet = 0,
    contenderSellsYoungNoPlayers = 0,
    oneTwoSameConf = 0,
    graded = 0;
  const byCapKey = new Map(caps.map((c) => [`${c.seedLabel}|${c.seasonKey}`, c]));
  for (const c of caps) {
    const arch = c.archive;
    if (!arch?.standings) continue;
    const wins = new Map(arch.standings.map((s: any) => [s.teamId, s]));
    const byPid = new Map((c.players ?? []).map((p: any) => [p.pid, p]));
    const byName = new Map((c.players ?? []).map((p: any) => [p.name, p]));
    for (const t of c.transactions ?? []) {
      graded += 1;
      const wa = wins.get(t.a)?.wins ?? 41;
      const wb = wins.get(t.b)?.wins ?? 41;
      const sa = wins.get(t.a);
      const sb = wins.get(t.b);
      if (
        sa &&
        sb &&
        sa.conference === sb.conference &&
        ((sa.seed === 1 && sb.seed === 2) || (sa.seed === 2 && sb.seed === 1)) &&
        Math.abs(wa - wb) <= 8
      )
        oneTwoSameConf += 1;
      const sides = [
        { buyer: t.b, seller: t.a, buyerWins: wb, sellerWins: wa, got: t.bOut, gotNames: t.bOutNames },
        { buyer: t.a, seller: t.b, buyerWins: wa, sellerWins: wb, got: t.aOut, gotNames: t.aOutNames },
      ];
      for (const side of sides) {
        const gotPlayers = (side.gotNames ?? []).map((n: string) => byName.get(n) ?? byPid.get(n)).filter(Boolean);
        if (side.buyerWins <= 28 && gotPlayers.some((p: any) => p.age >= 30)) tankerBuysVet += 1;
        if (side.sellerWins >= 55 && (side.gotNames ?? []).length === 0) {
          const sold = (side.buyer === t.b ? t.aOutNames : (t.bOutNames ?? [])).map((n: string) => byName.get(n)).filter(Boolean);
          if (sold.some((p: any) => p.ovr >= 80 && p.age <= 27)) contenderSellsYoungNoPlayers += 1;
        }
      }
    }
  }
  console.log(
    `INFO  timeline heuristics over ${graded} graded deals: ≤28W team acquiring 30+ vet=${tankerBuysVet} · ≥55W team selling 80+≤27yo for no players=${contenderSellsYoungNoPlayers} · #1↔#2 same-conf deals=${oneTwoSameConf}`,
  );
  // Ping-pong chains per seed
  let pingpong = 0;
  const runs = new Map<string, any[]>();
  for (const c of caps) {
    const arr = runs.get(c.seedLabel) ?? [];
    arr.push(c);
    runs.set(c.seedLabel, arr);
  }
  for (const [, arr] of runs) {
    const lastMove = new Map<string, { from: string; to: string; seasonIdx: number }>();
    arr.forEach((c: any, seasonIdx: number) => {
      for (const t of c.transactions ?? []) {
        const moves: Array<[string, string, string]> = [
          ...((t.aOut ?? []) as string[]).map((pid: string) => [String(pid), String(t.a), String(t.b)] as [string, string, string]),
          ...((t.bOut ?? []) as string[]).map((pid: string) => [String(pid), String(t.b), String(t.a)] as [string, string, string]),
        ];
        for (const [pid, from, to] of moves) {
          const prev = lastMove.get(pid);
          if (prev && prev.from === to && prev.to === from && seasonIdx - prev.seasonIdx <= 1) pingpong += 1;
          lastMove.set(pid, { from, to, seasonIdx });
        }
      }
    });
  }
  console.log(`INFO  ping-pong (A→B→A within ≤1 season): ${pingpong}`);
  // Logjam approximation
  let logjamFlags = 0,
    logjamChecked = 0;
  for (const c of caps) {
    const byPid = new Map((c.players ?? []).map((p: any) => [p.pid, p]));
    for (const t of c.transactions ?? []) {
      const sides = [
        { team: t.a, got: t.bOut ?? [], gotNames: t.bOutNames ?? [] },
        { team: t.b, got: t.aOut ?? [], gotNames: t.aOutNames ?? [] },
      ];
      for (const side of sides) {
        const roster = (c.players ?? []).filter((p: any) => p.team === side.team);
        if (roster.length === 0) continue;
        const gotCs = (side.gotNames as string[]).filter((n) => roster.find((p: any) => p.name === n)?.pos === 'C').length;
        if (gotCs === 0) continue;
        logjamChecked += 1;
        const csAfter = roster.filter((p: any) => p.pos === 'C' && p.ovr >= 76).length + gotCs;
        const bestPg = Math.max(0, ...roster.filter((p: any) => p.pos === 'PG').map((p: any) => p.ovr));
        if (csAfter >= 3 && bestPg < 72) logjamFlags += 1;
      }
    }
  }
  console.log(`INFO  logjam flags (approx, snapshot-based): ${logjamFlags} of ${logjamChecked} center-acquiring deals`);
  void byCapKey;
}

// ---- Apron-freeze facilitator probe (forced, live market)
{
  const rules0 = universeCapRulesFor(base);
  const mkInflated = () => {
    const s = structuredClone(base);
    const payrolls = s.teams
      .map((t) => ({ team: t.teamId as string, pay: universeTeamPayrollDollars(s, t.teamId) }))
      .sort((a, b) => b.pay - a.pay);
    for (const { team } of payrolls.slice(0, 7)) {
      for (const p of s.players.filter((x) => (x.teamId as string) === team)) {
        p.contract.salaryDollars = Math.round(p.contract.salaryDollars * 1.9);
        if (p.contract.salaryScheduleDollars)
          p.contract.salaryScheduleDollars = p.contract.salaryScheduleDollars.map((v) => Math.round(v * 1.9));
      }
    }
    return s;
  };
  const frozen = mkInflated();
  const overCount = frozen.teams.filter((t) => universeTeamPayrollDollars(frozen, t.teamId) > rules0.secondApronDollars).length;
  const candidates = _marketCandidates(frozen, createRng('part2-apron'));
  const dumpCands = candidates.filter((c) => c.kind === 'salary-dump');
  // Multi-tick market activity slots 40..55 (single-tick samples are noise).
  const runMarketWindow = (start: ReturnType<typeof structuredClone<typeof base>>) => {
    let trades = 0;
    for (let slot = 40; slot <= 55; slot += 1) {
      trades += runProactiveAiTrades(start, slot, {}).tradesExecuted;
    }
    return trades;
  };
  const frozenTrades = runMarketWindow(structuredClone(frozen));
  const controlTrades = runMarketWindow(structuredClone(base));
  let threeTeamFound = false;
  for (const cand of dumpCands.slice(0, 3)) {
    if (cand.playerId === null) continue;
    const found = findUniverseThreeTeamProposal(
      frozen,
      cand.sellerTeamId as never,
      cand.playerId as never,
      false,
      createRng('part2-3team'),
    );
    if (found !== null) {
      threeTeamFound = true;
      break;
    }
  }
  check(
    'Part2 apron-freeze facilitator probe',
    dumpCands.length > 0,
    `7 contenders inflated (${overCount} teams >2nd apron) · dump candidates=${dumpCands.length} · market-window trades (slots 40-55): frozen=${frozenTrades} vs control=${controlTrades} · 3-team proposal found for a dump candidate=${threeTeamFound}`,
  );
}

// ================================================================ PART 3
console.log('\n=== PART 3 — CBA structural edge cases ===');
function setPayroll(state: UniverseState, team: string, targetPayroll: number) {
  const roster = state.players.filter((p) => (p.teamId as string) === team);
  const cur = roster.reduce((s, p) => s + p.contract.salaryDollars, 0);
  const factor = targetPayroll / Math.max(1, cur);
  for (const p of roster) {
    p.contract.salaryDollars = Math.round((p.contract.salaryDollars * factor) / 100_000) * 100_000;
    if (p.contract.salaryScheduleDollars)
      p.contract.salaryScheduleDollars = p.contract.salaryScheduleDollars.map((v) => Math.round((v * factor) / 100_000) * 100_000);
  }
}
/** Nudge one non-proposal bench salary so team payroll hits the target exactly. */
function adjustPayrollTo(state: UniverseState, team: string, targetPayroll: number, excludePids: readonly string[]) {
  const roster = state.players.filter((p) => (p.teamId as string) === team);
  const cur = roster.reduce((s, p) => s + p.contract.salaryDollars, 0);
  const delta = targetPayroll - cur;
  const adjustable = roster.find((p) => !excludePids.includes(p.playerId as string) && p.contract.salaryDollars + delta >= 100_000);
  if (adjustable === undefined) throw new Error(`adjustPayrollTo: no adjustable player on ${team}`);
  adjustable.contract.salaryDollars += delta;
}
function setSalary(state: UniverseState, pid: string, dollars: number) {
  const p = state.players.find((x) => (x.playerId as string) === pid)!;
  const delta = dollars - p.contract.salaryDollars;
  p.contract.salaryDollars = dollars;
  return delta;
}
{
  const rules = universeCapRulesFor(base);
  // Cross-up trap
  const s1 = structuredClone(base);
  const teamA = [...s1.teams].map((t) => t.teamId as string).find((t) => t !== user)!;
  const teamB = [...s1.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamA)!;
  setPayroll(s1, teamA, rules.firstApronDollars - 2_000_000);
  const aOut = s1.players.find((p) => (p.teamId as string) === teamA)!;
  const bOut = s1.players.find((p) => (p.teamId as string) === teamB)!;
  setSalary(s1, aOut.playerId as string, 10_000_000);
  setSalary(s1, bOut.playerId as string, 16_000_000);
  adjustPayrollTo(s1, teamA, rules.firstApronDollars - 2_000_000, [aOut.playerId as string]);
  const idx1 = toTradeLeagueIndex(s1);
  const cross = validateTrade(idx1.snapshot, {
    sides: [
      { teamId: teamA, playerIds: [aOut.playerId], assetIds: [] },
      { teamId: teamB, playerIds: [bOut.playerId], assetIds: [] },
    ],
  } as never);
  const aRes = cross.teams.find((t) => t.teamId === teamA);
  check(
    'P3 cross-up blocked (finish over 1st apron at 160%)',
    !cross.legal && cross.violations.some((v) => v.teamId === teamA),
    `A projected tier=${aRes?.matching?.tier} incoming=${M(aRes?.matching?.incomingSalaryDollars ?? 0)} allowed=${M(aRes?.matching?.allowedIncomingDollars ?? 0)} · violations=${cross.violations.map((v) => `${v.teamId}:${v.code}`).join(', ')}`,
  );
  // Drop-down trap
  const s2 = structuredClone(base);
  const teamC = [...s2.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamA)!;
  const teamD = [...s2.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamA && t !== teamC)!;
  setPayroll(s2, teamC, rules.secondApronDollars + 1_500_000);
  setPayroll(s2, teamD, rules.salaryCapDollars * 0.55);
  const cOut = s2.players.filter((p) => (p.teamId as string) === teamC).slice(0, 2);
  const dOut = s2.players.find((p) => (p.teamId as string) === teamD)!;
  setSalary(s2, cOut[0]!.playerId as string, 14_000_000);
  setSalary(s2, cOut[1]!.playerId as string, 11_000_000);
  setSalary(s2, dOut.playerId as string, 16_000_000);
  adjustPayrollTo(
    s2,
    teamC,
    rules.secondApronDollars + 1_500_000,
    cOut.map((p) => p.playerId as string),
  );
  const idx2 = toTradeLeagueIndex(s2);
  const drop = validateTrade(idx2.snapshot, {
    sides: [
      { teamId: teamC, playerIds: cOut.map((p) => p.playerId), assetIds: [] },
      { teamId: teamD, playerIds: [dOut.playerId], assetIds: [] },
    ],
  } as never);
  const cRes = drop.teams.find((t) => t.teamId === teamC);
  const cViolations = drop.violations.filter((v) => v.teamId === teamC);
  check(
    'P3 drop-down legal (aggregate $25M→$16M finishing under 2nd)',
    cViolations.length === 0,
    `C projected tier=${cRes?.matching?.tier} aggregationAllowed=${cRes?.matching?.aggregationAllowed} · C violations=${cViolations.map((v) => v.code).join(', ') || 'none'} (all violations: ${drop.violations.map((v) => `${v.teamId}:${v.code}`).join(', ') || 'none'})`,
  );
}

{
  // Chained Stepien
  const s = structuredClone(base);
  const teamA = [...s.teams].map((t) => t.teamId as string).find((t) => t !== user)!;
  const teamB = [...s.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamA)!;
  const teamC = [...s.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamA && t !== teamB)!;
  const Y = s.seasonYear;
  const a2028 = s.draftAssets.find(
    (a) => a.kind === 'pick' && a.round === 1 && a.draftYear === Y + 2 && (a.originalTeamId as string) === teamA,
  )!;
  (a2028 as unknown as Record<string, unknown>).ownerTeamId = teamB; // already traded away (protected in reality; ownership model is nominal)
  const idx = toTradeLeagueIndex(s);
  const firstOf = (team: string, year: number) =>
    s.draftAssets.find((a) => a.kind === 'pick' && a.round === 1 && a.draftYear === year && (a.ownerTeamId as string) === team)?.pickId;
  const cSecond = s.draftAssets.find(
    (a) => a.kind === 'pick' && a.round === 2 && a.draftYear === Y + 1 && (a.ownerTeamId as string) === teamC,
  )?.pickId;
  const tradeAway = (year: number) =>
    validateTrade(idx.snapshot, {
      sides: [
        { teamId: teamA, playerIds: [], assetIds: [firstOf(teamA, year)] },
        { teamId: teamC, playerIds: [], assetIds: cSecond ? [cSecond] : [] },
      ],
    } as never);
  const consecutive = tradeAway(Y + 3);
  const spaced = tradeAway(Y + 4);
  const hitStepien = consecutive.violations.some((v) => v.code === 'stepien-rule');
  const spacedClean = !spaced.violations.some((v) => v.code === 'stepien-rule');
  check(
    'P3 chained Stepien (nominal ownership)',
    hitStepien && spacedClean,
    `A already dealt ${Y + 2} 1st → trading ${Y + 3} 1st: stepien=${hitStepien} [${consecutive.violations.map((v) => v.code).join(', ')}] · trading ${Y + 4} instead: stepien=${spaced.violations.some((v) => v.code === 'stepien-rule')} (no rollover-obligation asset exists in model; protected picks retain-or-convey in-year)`,
    true,
  );
}

{
  // Timing suite: extension flip (same signedSeasonKey mechanism, season>=2)
  const s = structuredClone(base);
  s.seasonYear += 1;
  s.seasonKey = seasonKeyForYear(s.seasonYear);
  const ext = s.players.find((p) => (p.teamId as string) === user)!;
  (ext.contract as unknown as Record<string, unknown>).signedSeasonKey = s.seasonKey;
  const partner = [...s.teams].map((t) => t.teamId as string).find((t) => t !== user)!;
  const partnerPlayer = s.players.find((p) => (p.teamId as string) === partner)!;
  const verdict = universeTradeVerdict(s, {
    sides: [
      { teamId: user, playerIds: [ext.playerId], assetIds: [] },
      { teamId: partner, playerIds: [partnerPlayer.playerId], assetIds: [] },
    ],
  } as never);
  check(
    'P3 timing: extension flip locked pre-Dec15',
    verdict.violations.some((v) => v.code === 'recently-signed-lock'),
    `violations=[${verdict.violations.map((v) => v.code).join(', ')}]`,
  );
  // Re-aggregation: over-2nd team aggregating incl. just-acquired player (moved in clone)
  const s2 = structuredClone(base);
  const rules = universeCapRulesFor(s2);
  const teamC = [...s2.teams].map((t) => t.teamId as string).find((t) => t !== user)!;
  const teamD = [...s2.teams].map((t) => t.teamId as string).find((t) => t !== user && t !== teamC)!;
  setPayroll(s2, teamC, rules.secondApronDollars + 4_000_000);
  const cPlayers = s2.players.filter((p) => (p.teamId as string) === teamC).slice(0, 2);
  const dStar = s2.players
    .filter((p) => (p.teamId as string) === teamD)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0]!;
  setSalary(s2, cPlayers[0]!.playerId as string, 12_000_000);
  setSalary(s2, cPlayers[1]!.playerId as string, 10_000_000);
  setSalary(s2, dStar.playerId as string, 24_000_000);
  adjustPayrollTo(
    s2,
    teamC,
    rules.secondApronDollars + 4_000_000,
    cPlayers.map((p) => p.playerId as string),
  );
  const idx = toTradeLeagueIndex(s2);
  const agg = validateTrade(idx.snapshot, {
    sides: [
      { teamId: teamC, playerIds: cPlayers.map((p) => p.playerId), assetIds: [] },
      { teamId: teamD, playerIds: [dStar.playerId], assetIds: [] },
    ],
  } as never);
  check(
    'P3 re-aggregation over 2nd apron blocked by tier rule',
    agg.violations.some((v) => v.teamId === teamC && (v.code === 'second-apron-aggregation' || v.code === 'salary-matching')),
    `violations=${agg.violations.map((v) => `${v.teamId}:${v.code}`).join(', ') || 'none'} (no 60-day acquisition tracking exists — projected-tier aggregation ban is the safeguard)`,
    true,
  );
}

{
  // Draft night: one real season on a clone, then run the draft
  const s = structuredClone(base);
  const packaged = createPackagedData();
  const baseProfile = resolveEraProfile(packaged, undefined, eraIdForSeasonYear(packaged, s.seasonYear));
  const context = createEngineContext();
  let state = s as UniverseState;
  let n = 0;
  const cmd = (draft: Record<string, unknown>) => {
    n += 1;
    const command = {
      ...draft,
      commandId: `cmd-${String(n).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as unknown as UniverseCommand;
    const env: UniverseCommandEnvironment = {
      nowIso: '2026-01-01T00:00:00.000Z',
      profile: universeEraProfileForSeason(baseProfile, { seasonYear: state.seasonYear, baseSeasonYear: state.header.startedSeasonYear }),
      context,
      experiment: createUniverseRuntimeDriver(state),
    };
    const outcome = applyUniverseCommand(state, command, env);
    if (outcome.result.status !== 'accepted')
      throw new Error(`draft-night drive: ${command.type} rejected ${outcome.result.rejection?.code} ${outcome.result.rejection?.message}`);
    state = outcome.state;
  };
  let guard = 0;
  while (state.phase === 'regular-season' && guard < 30) {
    guard += 1;
    cmd({ type: 'advance-hot-seat-regular', slots: Math.min(10, 82 - state.season.completedRegularSlots) });
  }
  if (state.phase === 'playoffs') cmd({ type: 'advance-hot-seat-playoffs', finish: true });
  const draftBefore = state.draft;
  cmd({ type: 'run-hot-seat-draft' });
  const d = state.draft;
  const picks = d?.picks ?? [];
  const numbersOk =
    picks.length === 60 &&
    new Set(picks.map((p) => p.pickNumber)).size === 60 &&
    Math.min(...picks.map((p) => p.pickNumber)) === 1 &&
    Math.max(...picks.map((p) => p.pickNumber)) === 60;
  const prospectsOk = new Set(picks.map((p) => p.prospectId)).size === picks.length;
  const orderMatches = (d?.order ?? []).every((slot) => picks.find((p) => p.pickNumber === slot.pickNumber)?.teamId === slot.teamId);
  const draftedPlayers = picks
    .map((p) => state.players.find((pl) => (pl.playerId as string) === (p.prospectId as string) || pl.displayName === p.prospectName))
    .filter(Boolean);
  const rookieScaleOk = draftedPlayers.filter((pl: any) => pl.contract.rookieScale).length >= picks.length * 0.9;
  const rosterCounts = new Map<string, number>();
  for (const p of state.players) rosterCounts.set(p.teamId as string, (rosterCounts.get(p.teamId as string) ?? 0) + 1);
  const maxRoster = Math.max(...rosterCounts.values());
  check(
    'P3 draft night integrity (1 real season)',
    numbersOk && prospectsOk && orderMatches && rookieScaleOk && maxRoster <= 18,
    `order=${d?.order.length} picks=${picks.length} numbersOk=${numbersOk} prospectsUnique=${prospectsOk} orderMatchesPicks=${orderMatches} rookieScaleMatched=${draftedPlayers.filter((pl: any) => pl.contract.rookieScale).length}/${picks.length} maxRoster=${maxRoster} (pre-draft order existed=${draftBefore !== null})`,
  );
}

console.log(failures === 0 ? `\nALL PART1-3 CHECKS PASSED (${watches} watch-only)` : `\n${failures} HARD FAIL(S), ${watches} watch-only`);
process.exit(failures === 0 ? 0 : 1);
