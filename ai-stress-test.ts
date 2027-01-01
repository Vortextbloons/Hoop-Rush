/* Staff-automation AI stress test (the enable-able staff duties in settings).
 * Randomized decision-quality probes vs ground-truth trade value / roster
 * need / market salary. Run: bun ai-stress-test.ts  (seeded, deterministic)
 */
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
  type UniverseAutomationSettings,
  type UniverseIncomingTradeOffer,
  type UniversePlayer,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from './packages/data-contracts/src/index.ts';
import * as EXT from './packages/data-contracts/src/index.ts';
import {
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  seasonKeyForYear,
  startUniverseOffseason,
  universeScheduleForState,
} from './packages/engine/src/franchise-universe/index.ts';
import { evaluateIncomingOfferNeed, autoDeclineIncomingOffers } from './packages/engine/src/franchise-universe/trade-desk.ts';
import { universeUserTradeEvaluation } from './packages/engine/src/franchise-universe/trade-counters.ts';
import {
  applyUniverseAutoRotation,
  applyUniverseAutoHealth,
  applyUniverseAutoDevelopmentFocus,
} from './packages/engine/src/franchise-universe/automation-duties.ts';
import {
  autoResolveUniverseTeamOptions,
  autoHandleUniverseExtensions,
} from './packages/engine/src/franchise-universe/offseason-session.ts';
import { _autoUserBidsForWave } from './packages/engine/src/franchise-universe/offseason-signing.ts';
import { rosterNeedFor } from './packages/engine/src/offseason/market.ts';
import { fairSalaryDollarsFor } from './packages/engine/src/trade/valuation.ts';
import { ensureHealthForRoster } from './packages/engine/src/franchise-universe/phases/game-sim.ts';
import { createRng } from './packages/engine/src/sim/rng.ts';
import { executeUniverseTrade } from './packages/engine/src/franchise-universe/commands/trade.ts';

const rng = createRng('ai-stress-test-seed-v1');
const ri = (min: number, max: number) => rng.nextInt(min, max);
const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const testSeed = (label: string): Seed => seedSchema.parse(seedFromString(`ai-stress:${label}`));
const pct = (n: number, d: number) => (d ? +((n / d) * 100).toFixed(1) : 0);
const out: Record<string, unknown> = {};

function buildLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${i}`),
    displayName: `Team ${i}`,
    abbreviation: `T${i}`,
    conference: i < 3 ? ('east' as const) : ('west' as const),
  }));
  const userOveralls = [88, 84, 82, 68, 67, 65, 66, 69];
  const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let pi = 0; pi < 8; pi++) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${pi}`);
      const primary = primaryPositions[pi]!;
      const isUser = String(team.teamId) === String(teams[0]!.teamId);
      const overall = isUser ? userOveralls[pi]! : 68 + ((pi + Number(String(team.teamId).slice(-1))) % 14);
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${String(team.teamId).slice(-1)} Player ${pi}`,
          teamId: team.teamId,
          age: isUser ? 22 + pi : 24 + (pi % 9),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 120_000,
            yearsRemaining: pi === 1 && isUser ? 1 : 2,
            optionType: isUser && pi === 1 ? 'team' : 'none',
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
    runId: 'ai-stress',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  state.season.completedRegularSlots = 10;
  return state;
}
const userPlayers = (s: UniverseState) => s.players.filter((p) => p.teamId === s.userTeamId);
const partnerPlayers = (s: UniverseState) => s.players.filter((p) => p.teamId !== s.userTeamId);
function setAutomation(state: UniverseState, patch: Partial<UniverseAutomationSettings>) {
  (state as { automation?: UniverseAutomationSettings }).automation = { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, ...patch };
}
function offerFor(
  state: UniverseState,
  outgoing: UniversePlayer,
  incoming: UniversePlayer,
  partnerTeamId: UniversePlayer['teamId'],
  offerId: string,
  firstPickId?: string,
): UniverseIncomingTradeOffer {
  const proposal: TradeProposal = {
    sides: [
      { teamId: state.userTeamId, playerIds: [outgoing.playerId], assetIds: [] },
      { teamId: partnerTeamId, playerIds: [incoming.playerId], assetIds: firstPickId ? [firstPickId as never] : [] },
    ],
  };
  return {
    offerId,
    seasonKey: state.seasonKey,
    partnerTeamId,
    partnerTeamName: 'Partner',
    proposal,
    reason: 'Stress offer.',
    status: 'pending',
    marketWindow: 'quiet-early',
    createdSlot: state.season.completedRegularSlots,
    expiresSlot: state.season.completedRegularSlots + 5,
    resolvedSlot: null,
    edited: false,
    userNetGain: 0,
    partnerNetGain: 0,
  } as UniverseIncomingTradeOffer;
}
function staffRatio(evaluation: { netGain: number; outgoingValue: number } | null): number | null {
  if (evaluation === null) return null;
  const { netGain, outgoingValue } = evaluation;
  if (outgoingValue > 0) return netGain / outgoingValue;
  if (outgoingValue < 0) return netGain / Math.abs(outgoingValue);
  return netGain > 0 ? 1 : netGain < 0 ? -1 : 0;
}
function tunePlayer(player: UniversePlayer, overall: number, age: number, potentialGap: number) {
  player.summaryRatings.overallRating = overall;
  player.age = age;
  player.potentialOverall = Math.min(99, overall + potentialGap);
  player.peakOverall = Math.max(player.peakOverall, overall);
  player.contract.salaryDollars = Math.max(1_500_000, Math.round((overall - 55) * 520_000));
  player.contract.yearsRemaining = ri(1, 4);
}

/* ================= A. Trade desk: randomized decision quality ================= */
{
  type Trial = {
    ratio: number | null;
    need: number;
    keep: boolean | null;
    accepted: boolean | null;
    protected_: boolean;
    firstPick: boolean;
    youngGuard: boolean;
    rejectionReason?: string | null;
  };
  const trials: Trial[] = [];
  const base = buildLeague();
  const TRIALS = 240;
  for (let t = 0; t < TRIALS; t++) {
    const state = structuredClone(base) as UniverseState;
    const users = userPlayers(state);
    const partners = partnerPlayers(state);
    const outgoing = users[ri(0, users.length - 1)]!;
    const incoming = partners[ri(0, partners.length - 1)]!;
    const outBucket = rng.next();
    const outOvr = outBucket < 0.4 ? ri(60, 72) : outBucket < 0.8 ? ri(73, 82) : ri(83, 92);
    const inOvr = Math.max(58, Math.min(95, outOvr + ri(-18, 18)));
    tunePlayer(outgoing, outOvr, ri(20, 35), ri(0, 10));
    tunePlayer(incoming, inOvr, ri(20, 35), ri(0, 10));
    if (rng.next() < 0.3) outgoing.contract.salaryDollars = ri(20_000_000, 55_000_000); // bad-contract outgoing sometimes
    const partnerTeam = state.teams.find((team) => team.teamId === incoming.teamId)!;
    const firstPick = rng.next() < 0.15 ? state.draftAssets.find((a) => a.ownerTeamId === partnerTeam.teamId && a.round === 1) : undefined;
    const offer = offerFor(state, outgoing, incoming, incoming.teamId, `stress-${t}`, firstPick?.pickId);

    const evaluation = universeUserTradeEvaluation(state, offer.proposal);
    const ratio = staffRatio(evaluation);
    const remaining = users
      .filter((p) => p.playerId !== outgoing.playerId)
      .map((p) => ({ overall: Math.round(p.summaryRatings.overallRating), positions: [...p.positions.playable] }));
    const need = rosterNeedFor(
      { overall: Math.round(incoming.summaryRatings.overallRating), positions: [...incoming.positions.playable] },
      remaining,
    );
    const protectedStar = outgoing.summaryRatings.overallRating >= 85;
    const youngGuard = outgoing.age <= 23 && outgoing.potentialOverall - outgoing.summaryRatings.overallRating >= 6 && incoming.age >= 29;

    // decline-unneeded verdict (balanced)
    const s1 = structuredClone(state) as UniverseState;
    setAutomation(s1, { incomingOffers: 'decline-unneeded' });
    ensureHealthForRoster(s1);
    const offer1 =
      s1.incomingTradeOffers[0] ??
      offerFor(
        s1,
        s1.players.find((p) => p.playerId === outgoing.playerId)!,
        s1.players.find((p) => p.playerId === incoming.playerId)!,
        incoming.teamId,
        `stress-${t}`,
        firstPick?.pickId,
      );
    const verdict = evaluateIncomingOfferNeed(s1, offer1);

    // auto-accept execution (fresh clone)
    const s2 = structuredClone(state) as UniverseState;
    setAutomation(s2, { incomingOffers: 'auto-accept' });
    ensureHealthForRoster(s2);
    const offer2 = offerFor(
      s2,
      s2.players.find((p) => p.playerId === outgoing.playerId)!,
      s2.players.find((p) => p.playerId === incoming.playerId)!,
      incoming.teamId,
      `stress-${t}`,
      firstPick?.pickId,
    );
    s2.incomingTradeOffers = [offer2];
    const res = autoDeclineIncomingOffers(s2);
    const accepted = res.acceptedIds.includes(offer2.offerId);

    // Execution probe: when the staff ratio gate passes but nothing
    // executed, what does the trade path itself reject on? (partner
    // acceptance / legality / hard cap live inside executeUniverseTrade)
    let rejectionReason: string | null = null;
    if (!accepted && ratio !== null && ratio >= 0.1 && !protectedStar && firstPick === undefined) {
      const s3 = structuredClone(state) as UniverseState;
      ensureHealthForRoster(s3);
      const offer3 = offerFor(
        s3,
        s3.players.find((p) => p.playerId === outgoing.playerId)!,
        s3.players.find((p) => p.playerId === incoming.playerId)!,
        incoming.teamId,
        `stress-${t}`,
        firstPick?.pickId,
      );
      const exec = executeUniverseTrade(s3, offer3.proposal) as { ok?: boolean; rejection?: { code?: string; message?: string } };
      rejectionReason = exec.ok ? 'executed-ok' : String(exec.rejection?.code ?? exec.rejection?.message ?? 'unknown').slice(0, 80);
    }

    trials.push({
      ratio,
      need,
      keep: verdict.keep,
      accepted,
      protected_: protectedStar,
      firstPick: firstPick !== undefined,
      youngGuard,
      rejectionReason,
    });
  }
  const unprotected = trials.filter((x) => !x.protected_ && !x.firstPick);
  const bucketOf = (r: number | null) =>
    r === null ? 'null' : r < -0.25 ? '<-0.25' : r < 0 ? '-0.25..0' : r < 0.1 ? '0..0.1' : r < 0.25 ? '0.1..0.25' : '>0.25';
  const byBucket: Record<string, { n: number; keepRate: number; acceptRate: number; needKeepRate: number }> = {};
  for (const b of ['<-0.25', '-0.25..0', '0..0.1', '0.1..0.25', '>0.25']) {
    const subset = unprotected.filter((x) => bucketOf(x.ratio) === b);
    const needy = subset.filter((x) => x.need >= 0.3);
    byBucket[b] = {
      n: subset.length,
      keepRate: pct(subset.filter((x) => x.keep).length, subset.length),
      acceptRate: pct(subset.filter((x) => x.accepted).length, subset.length),
      needKeepRate: pct(needy.filter((x) => x.keep).length, needy.length),
    };
  }
  const acceptedRatios = unprotected.filter((x) => x.accepted && x.ratio !== null).map((x) => x.ratio!);
  const rejectedRatios = unprotected.filter((x) => !x.accepted && x.ratio !== null && !x.youngGuard).map((x) => x.ratio!);
  out.tradeDesk = {
    trials: TRIALS,
    byRatioBucket: byBucket,
    falseDeclines: unprotected.filter((x) => x.keep === false && x.ratio !== null && x.ratio >= 0.25 && x.need >= 0.3).length,
    falseKeeps_valueShort: unprotected.filter((x) => x.keep === true && x.ratio !== null && x.ratio < -0.18).length,
    protectedStarViolations: trials.filter((x) => x.protected_ && (x.keep === false || x.accepted)).length,
    firstPickViolations: trials.filter((x) => x.firstPick && (x.keep === false || x.accepted)).length,
    autoAccept: {
      accepted: trials.filter((x) => x.accepted).length,
      minAcceptedRatio: acceptedRatios.length ? +Math.min(...acceptedRatios).toFixed(3) : null,
      maxRejectedRatio: rejectedRatios.length ? +Math.max(...rejectedRatios).toFixed(3) : null,
      belowBarAccepted: unprotected.filter((x) => x.accepted && x.ratio !== null && x.ratio < 0.1).length,
      youngGuardViolations: trials.filter((x) => x.youngGuard && x.accepted && x.ratio !== null && x.ratio < 0.35).length,
      youngGuardTrials: trials.filter((x) => x.youngGuard).length,
    },
    gatePassButNotExecuted: (() => {
      const gatePassed = unprotected.filter((x) => x.ratio !== null && x.ratio >= 0.1 && !x.youngGuard);
      const reasons: Record<string, number> = {};
      for (const x of gatePassed) {
        if (x.accepted) continue;
        const key = x.rejectionReason ?? 'none';
        reasons[key] = (reasons[key] ?? 0) + 1;
      }
      return { gatePassed: gatePassed.length, executed: gatePassed.filter((x) => x.accepted).length, rejectionReasons: reasons };
    })(),
  };
  console.log('TRADE-DESK', JSON.stringify(out.tradeDesk, null, 1));
}

/* ================= B. Aggressiveness sweep (trade verdicts) ================= */
{
  const presets = ['conservative', 'balanced', 'aggressive'] as const;
  const result: Record<string, unknown> = {};
  const base = buildLeague();
  for (const preset of presets) {
    const localRng = createRng('ai-stress-aggr-v1');
    const keepTrials: boolean[] = [];
    let n = 0;
    for (let t = 0; t < 90; t++) {
      const state = structuredClone(base) as UniverseState;
      const users = userPlayers(state);
      const partners = partnerPlayers(state);
      const outgoing = users[localRng.nextInt(0, users.length - 1)]!;
      const incoming = partners[localRng.nextInt(0, partners.length - 1)]!;
      const outOvr = 62 + localRng.nextInt(0, 28);
      tunePlayer(outgoing, outOvr, 26, 4);
      tunePlayer(incoming, Math.max(58, Math.min(95, outOvr + localRng.nextInt(-16, 16))), 27, 4);
      if (outgoing.summaryRatings.overallRating >= 85 || incoming.summaryRatings.overallRating >= 95) continue;
      setAutomation(state, { incomingOffers: 'decline-unneeded', aggressiveness: preset });
      ensureHealthForRoster(state);
      const offer = offerFor(state, outgoing, incoming, incoming.teamId, `aggr-${t}`);
      const verdict = evaluateIncomingOfferNeed(state, offer);
      keepTrials.push(verdict.keep);
      n++;
      void n;
    }
    result[preset] = { keepRate: pct(keepTrials.filter(Boolean).length, keepTrials.length), n: keepTrials.length };
  }
  out.aggressivenessTrade = result;
  console.log('AGGR-TRADE', JSON.stringify(result));
}

/* ================= C. Rotation stress (randomized rosters) ================= */
{
  const SLOTS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  function bestFitFive(roster: UniversePlayer[]): { sum: number; ids: Set<string> } {
    let best = { sum: -1, ids: new Set<string>() };
    const used = new Set<number>();
    const chosen: number[] = [];
    const walk = (slot: number, sum: number) => {
      if (slot === 5) {
        if (sum > best.sum) best = { sum, ids: new Set(chosen.map((i) => String(roster[i]!.playerId))) };
        return;
      }
      for (let i = 0; i < roster.length; i++) {
        if (used.has(i) || !roster[i]!.positions.playable.includes(SLOTS[slot]!)) continue;
        used.add(i);
        chosen.push(i);
        walk(slot + 1, sum + roster[i]!.summaryRatings.overallRating);
        chosen.pop();
        used.delete(i);
      }
    };
    walk(0, 0);
    return best;
  }
  const forceBaseline = (p: UniversePlayer, mpg: number) => {
    p.stamina.historicalMpg = mpg;
    const m = p as { anchors?: { minutesPerGame?: number } };
    if (m.anchors !== undefined) m.anchors.minutesPerGame = mpg;
  };
  const overlaps: number[] = [];
  const spears: number[] = [];
  let inversions = 0;
  let pairs = 0;
  const spearman = (xs: number[], ys: number[]): number => {
    const rank = (arr: number[]) => {
      const s = [...arr].map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
      const r = new Array(arr.length);
      s.forEach(([v, i], idx) => {
        void v;
        r[i] = idx;
      });
      return r;
    };
    const rx = rank(xs);
    const ry = rank(ys);
    const n = xs.length;
    const mx = rx.reduce((a, b) => a + b, 0) / n;
    const my = ry.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < n; i++) {
      num += (rx[i]! - mx) * (ry[i]! - my);
      dx += (rx[i]! - mx) ** 2;
      dy += (ry[i]! - my) ** 2;
    }
    return dx && dy ? num / Math.sqrt(dx * dy) : 0;
  };
  for (let t = 0; t < 40; t++) {
    const state = buildLeague();
    const roster = userPlayers(state);
    for (const p of roster) {
      const ovr = ri(62, 92);
      tunePlayer(p, ovr, ri(20, 34), ri(0, 10));
      // Realistic correlated baseline (the offseason thaw formula) + noise,
      // so this measures rotation quality on plausible rosters; the
      // deliberately buried star below is the decorrelated edge case.
      forceBaseline(p, Math.max(4, Math.min(36, Math.round(14 + (ovr - 60) * 0.55) + ri(-3, 3))));
    }
    applyUniverseAutoRotation(state);
    const starters = new Set((state.coaching.startingFive ?? []).map(String));
    const best = bestFitFive(roster);
    overlaps.push([...starters].filter((id) => best.ids.has(id)).length);
    const minutes = roster.map((p) => state.coaching.minuteTargets?.[String(p.playerId)] ?? 0);
    spears.push(
      spearman(
        roster.map((p) => p.summaryRatings.overallRating),
        minutes,
      ),
    );
    for (let i = 0; i < roster.length; i++)
      for (let j = 0; j < roster.length; j++) {
        if (roster[i]!.summaryRatings.overallRating < roster[j]!.summaryRatings.overallRating) {
          pairs++;
          if (minutes[i]! > minutes[j]! + 4) inversions++;
        }
      }
  }
  // Buried star: 88 OVR on a 6-MPG historical baseline vs 74-78 regulars.
  const buried = buildLeague();
  {
    const roster = userPlayers(buried);
    roster.forEach((p, i) => {
      tunePlayer(p, i === 0 ? 88 : 74 + (i % 5), 26, 4);
      forceBaseline(p, i === 0 ? 6 : 28);
    });
    applyUniverseAutoRotation(buried);
    const star = roster[0]!;
    var buriedStar = {
      starts: (buried.coaching.startingFive ?? []).map(String).includes(String(star.playerId)),
      minutes: buried.coaching.minuteTargets?.[String(star.playerId)] ?? 0,
      topStarterOvr: Math.max(
        ...(buried.coaching.startingFive ?? []).map(
          (id) => buried.players.find((p) => p.playerId === id)?.summaryRatings.overallRating ?? 0,
        ),
      ),
    };
  }
  // No natural center: only C-eligible player is a 62; guards are 90/89.
  const noC = buildLeague();
  {
    const roster = userPlayers(noC);
    roster.forEach((p, i) => {
      tunePlayer(p, i === 0 ? 90 : i === 1 ? 89 : i === 4 ? 62 : 76, 26, 4);
      forceBaseline(p, 28);
    });
    applyUniverseAutoRotation(noC);
    const cStarterId = String((noC.coaching.startingFive ?? [])[4] ?? '');
    var noCenter = {
      cSlotPlayerId: cStarterId,
      cSlotIsNaturalC: roster.find((p) => String(p.playerId) === cStarterId)?.positions.playable.includes('C') ?? false,
      cSlotOvr: roster.find((p) => String(p.playerId) === cStarterId)?.summaryRatings.overallRating ?? null,
    };
  }
  out.rotation = {
    meanStarterOverlapVsBestFit: +(overlaps.reduce((a, b) => a + b, 0) / overlaps.length).toFixed(2),
    meanSpearmanOvrMinutes: +(spears.reduce((a, b) => a + b, 0) / spears.length).toFixed(2),
    inversionsPerPairPct: pct(inversions, pairs),
    trials: overlaps.length,
    buriedStar88_baseline6: buriedStar,
    noNaturalCenter: noCenter,
  };
  console.log('ROTATION', JSON.stringify(out.rotation));
}

/* ================= D. Health/rest sweep + dev focus ================= */
{
  const fatigueByPreset: Record<string, Record<string, number>> = {};
  for (const preset of ['conservative', 'balanced', 'aggressive'] as const) {
    fatigueByPreset[preset] = {};
    for (const fatigue of [60, 68, 72, 75, 78, 82, 86, 90, 93, 96]) {
      const state = buildLeague();
      setAutomation(state, { autoHealth: true, aggressiveness: preset });
      const roster = userPlayers(state);
      const star = roster[0]!;
      const health = state.season.health[state.userTeamId]!;
      health.trainingLoad = 20;
      for (const p of roster) {
        const e = health.players[String(p.playerId)];
        if (e) e.fatigue = 65;
      }
      const se = health.players[String(star.playerId)]!;
      se.fatigue = fatigue;
      applyUniverseAutoHealth(state);
      fatigueByPreset[preset][String(fatigue)] = health.players[String(star.playerId)]?.restUntilDay != null ? 1 : 0;
    }
    fatigueByPreset[preset] = Object.fromEntries(Object.entries(fatigueByPreset[preset]).map(([k, v]) => [k, v]));
  }
  const firstRestAt: Record<string, number | null> = {};
  for (const [preset, map] of Object.entries(fatigueByPreset)) {
    const hit = Object.entries(map).find(([, v]) => v === 1);
    firstRestAt[preset] = hit ? Number(hit[0]) : null;
  }
  // Playoff star protection
  const playoff = (protect: boolean) => {
    const state = buildLeague();
    state.phase = 'playoffs' as never;
    setAutomation(state, { autoHealth: true, playoffStarProtection: protect });
    const star = userPlayers(state)[0]!;
    star.summaryRatings.overallRating = 88;
    const health = state.season.health[state.userTeamId]!;
    for (const p of userPlayers(state)) {
      const e = health.players[String(p.playerId)];
      if (e) e.fatigue = 65;
    }
    health.players[String(star.playerId)]!.fatigue = 97;
    applyUniverseAutoHealth(state);
    return health.players[String(star.playerId)]?.restUntilDay != null;
  };
  // Dev focus randomized
  let devCorrect = 0;
  let devTrials = 0;
  const devMisses: string[] = [];
  for (let t = 0; t < 30; t++) {
    const state = buildLeague();
    setAutomation(state, { autoDevelopmentFocus: true });
    const roster = userPlayers(state);
    for (const p of roster) {
      p.age = ri(19, 34);
      const ovr = ri(62, 88);
      p.summaryRatings.overallRating = ovr;
      p.potentialOverall = Math.min(99, ovr + ri(0, 14));
      p.stamina.historicalMpg = ri(4, 32);
      const m = p as { anchors?: { minutesPerGame?: number } };
      if (m.anchors !== undefined) m.anchors.minutesPerGame = p.stamina.historicalMpg;
    }
    applyUniverseAutoDevelopmentFocus(state);
    const expected = roster
      .filter((p) => p.age <= 23 && p.potentialOverall - p.summaryRatings.overallRating >= 5 && p.stamina.historicalMpg >= 8)
      .sort(
        (a, b) =>
          b.potentialOverall - b.summaryRatings.overallRating - (a.potentialOverall - a.summaryRatings.overallRating) ||
          b.summaryRatings.overallRating - a.summaryRatings.overallRating,
      )[0];
    const chosen = state.coaching.developmentPlayerId ? String(state.coaching.developmentPlayerId) : null;
    devTrials++;
    if ((expected ? String(expected.playerId) : null) === chosen) devCorrect++;
    else devMisses.push(`expected ${expected ? String(expected.playerId) : 'none'} got ${chosen}`);
  }
  out.health = {
    firstRestFatigueByPreset: firstRestAt,
    fatigueMap: fatigueByPreset,
    playoffStarRested_protectOff: playoff(false),
    playoffStarRested_protectOn: playoff(true),
  };
  out.devFocus = { correct: devCorrect, trials: devTrials, misses: devMisses.slice(0, 5) };
  console.log('HEALTH', JSON.stringify(out.health));
  console.log('DEVFOCUS', JSON.stringify(out.devFocus));
}

/* ================= E. Offseason duties: options + extensions + FA bids ================= */
{
  // Options: spectrum of salary-vs-market
  const optionRows: { surplusPct: number; exercised: boolean; personality: string }[] = [];
  for (let t = 0; t < 60; t++) {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const personalities = ['balanced', 'win-now-desperate', 'tank-commander', 'analytics-lab', 'chaos-gm'] as const;
    const personality = personalities[t % personalities.length]!;
    (state.teams[0] as { gmPersonality?: string }).gmPersonality = personality;
    const player = userPlayers(state)[1]!; // team option in builder
    const ovr = ri(68, 92);
    tunePlayer(player, ovr, ri(21, 34), 5);
    player.contract.optionType = 'team';
    player.contract.yearsRemaining = 1;
    const fair = EXT && fairSalaryDollarsFor(ovr, 2026);
    const factor = 0.45 + rng.next() * 1.5; // salary vs fair 0.45x..1.95x
    player.contract.salaryDollars = Math.round(fair * factor);
    setAutomation(state, { offseasonOptions: true });
    startUniverseOffseason(state);
    autoResolveUniverseTeamOptions(state);
    const decision = state.offseason?.optionDecisions.find((d) => String(d.playerId) === String(player.playerId));
    optionRows.push({
      surplusPct: +(((fair - player.contract.salaryDollars) / fair) * 100).toFixed(1),
      exercised: decision?.exercised ?? false,
      personality,
    });
  }
  const optBucket = (s: number) => (s < -25 ? '<-25%' : s < -5 ? '-25..-5%' : s <= 5 ? '-5..5%' : s <= 25 ? '5..25%' : '>25%');
  const optByBucket: Record<string, Record<string, number>> = {};
  for (const row of optionRows) {
    optByBucket[optBucket(row.surplusPct)] ??= {};
    optByBucket[optBucket(row.surplusPct)]![row.personality] =
      (optByBucket[optBucket(row.surplusPct)]![row.personality] ?? 0) + (row.exercised ? 1 : 0);
  }
  const optCounts: Record<string, Record<string, number>> = {};
  for (const row of optionRows) {
    optCounts[optBucket(row.surplusPct)] ??= {};
    optCounts[optBucket(row.surplusPct)]![row.personality] = (optCounts[optBucket(row.surplusPct)]![row.personality] ?? 0) + 1;
  }
  out.options = { exercisedByBucketPersonality: optByBucket, counts: optCounts };

  // Extensions buckets
  const buckets: Record<string, { offered: number; n: number; overpayVsFairPct: number[] }> = {};
  const scenarios: [string, (p: UniversePlayer) => void][] = [
    [
      'youngStar24/86',
      (p) => {
        tunePlayer(p, 86, 24, 8);
        p.contract.yearsRemaining = 2;
      },
    ],
    [
      'prime28/80',
      (p) => {
        tunePlayer(p, 80, 28, 4);
        p.contract.yearsRemaining = 2;
      },
    ],
    [
      'fadingVet35/72',
      (p) => {
        tunePlayer(p, 72, 35, 0);
        p.contract.yearsRemaining = 1;
      },
    ],
    [
      'benchVet31/lowBaseline',
      (p) => {
        tunePlayer(p, 76, 31, 2);
        p.contract.yearsRemaining = 1;
        p.stamina.historicalMpg = 4;
        const m = p as { anchors?: { minutesPerGame?: number } };
        if (m.anchors) m.anchors.minutesPerGame = 4;
      },
    ],
    [
      'kid21/68pot85',
      (p) => {
        tunePlayer(p, 68, 21, 17);
        p.contract.yearsRemaining = 2;
      },
    ],
  ];
  for (const [name, setup] of scenarios) {
    buckets[name] = { offered: 0, n: 0, overpayVsFairPct: [] };
    for (let t = 0; t < 12; t++) {
      const state = buildLeague();
      state.phase = 'options-extensions-fa';
      (state.teams[0] as { gmPersonality?: string }).gmPersonality = 'balanced';
      const player = userPlayers(state)[1 + (t % 7)]!;
      setup(player);
      player.starPatience = 90;
      setAutomation(state, { offseasonExtensions: true });
      startUniverseOffseason(state);
      autoHandleUniverseExtensions(state);
      const ext = state.offseason?.extensions.find((e) => String(e.playerId) === String(player.playerId));
      buckets[name]!.n++;
      if (ext) {
        buckets[name]!.offered++;
        const fair = fairSalaryDollarsFor(player.summaryRatings.overallRating, 2026);
        const salary = (ext as { newSalaryDollars?: number }).newSalaryDollars ?? (ext as { salaryDollars?: number }).salaryDollars;
        if (typeof salary === 'number') buckets[name]!.overpayVsFairPct.push(+(((salary - fair) / fair) * 100).toFixed(1));
      }
    }
    buckets[name]!.overpayVsFairPct = buckets[name]!.overpayVsFairPct.slice(0, 4);
  }
  out.extensions = buckets;

  // FA bids: need-position vs duplicate star
  let needPick = 0;
  let faTrials = 0;
  const bidOverpays: number[] = [];
  for (let t = 0; t < 24; t++) {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const dup = partnerPlayers(state)[0]!; // PG in builder
    const needC = partnerPlayers(state).find((p) => p.positions.primary === 'C')!;
    tunePlayer(dup, ri(82, 90), 30, 2);
    dup.contract.yearsRemaining = 1;
    tunePlayer(needC, ri(78, 90), 23, 7);
    needC.contract.yearsRemaining = 1;
    startUniverseOffseason(state);
    const session = state.offseason!;
    _autoUserBidsForWave(state, session, 'wave-1-star');
    const offer = session.userOffers.find((e) => e.teamId === state.userTeamId);
    faTrials++;
    if (offer && String(offer.playerId) === String(needC.playerId)) needPick++;
    if (offer) {
      const target = session.freeAgents.find((fa) => String(fa.player.playerId) === String(offer.playerId));
      if (target)
        bidOverpays.push(
          +(
            ((((offer as { firstYearSalaryDollars?: number }).firstYearSalaryDollars ?? 0) -
              fairSalaryDollarsFor(target.player.summaryRatings.overallRating, 2026)) /
              fairSalaryDollarsFor(target.player.summaryRatings.overallRating, 2026)) *
            100
          ).toFixed(1),
        );
    }
  }
  out.faBids = {
    needPick: `${needPick}/${faTrials}`,
    bidOverpayVsFairPctSamples: bidOverpays.slice(0, 8),
    meanOverpayPct: bidOverpays.length ? +(bidOverpays.reduce((a, b) => a + b, 0) / bidOverpays.length).toFixed(1) : null,
  };
  console.log('OPTIONS exercised', JSON.stringify(optByBucket));
  console.log('EXTENSIONS', JSON.stringify(buckets));
  console.log('FABIDS', JSON.stringify(out.faBids));
}

const fs = await import('node:fs');
fs.writeFileSync('ai-stress-results.json', JSON.stringify(out, null, 2));
console.log('WROTE ai-stress-results.json');
