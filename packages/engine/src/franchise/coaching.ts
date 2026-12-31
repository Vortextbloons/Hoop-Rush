import {
  FRANCHISE_SCHEMES,
  type FranchisePrepId,
  type FranchiseSchemeId,
  type FranchiseStaffMember,
  type FranchiseTimeline,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import type { FullCourtCoachContext, FullCourtCoachDecision } from '../league-game/game.ts';
import type { EffectsHook } from '../game/effects.ts';
import type {
  HotSeatRuntimeGameExperiment,
  HotSeatRuntimeTeamPlan,
} from '../modes/hot-seat/runtime-hooks.ts';
import { createRng as createEngineRng } from '../sim/rng.ts';
import { franchiseSeed, clamp, compareIds, projectMinutes, round1 } from './util.ts';
import {
  SCHEME_DEFINITIONS,
  buildSchemeHierarchy,
  schemeEffectsProfile,
  teamSchemeFit,
  type SchemeFitState,
  type SchemeEffectsProfile,
} from './schemes.ts';
import type { FranchiseEventSink } from './events.ts';

export type CoachingEventSink = FranchiseEventSink;

export interface CoachingIdentity {
  readonly label: string;
  readonly archetype:
    | 'contender-tactician'
    | 'mad-scientist'
    | 'steady-hand'
    | 'development-whisperer'
    | 'ego-stylist';
  readonly personality: string;
  readonly prepSkill: number;
  readonly leverIq: number;
  readonly closingTightness: number;
  readonly experimentation: number;
  readonly ego: number;
  readonly preferredScheme: FranchiseSchemeId | null;
  readonly staffId: string | null;
}

export interface OpponentTendencyProfile {
  readonly alpha: number;
  readonly shooting: number;
  readonly paint: number;
  readonly weakLink: number;
  readonly primaryThreat: 'alpha' | 'shooters' | 'paint' | 'weak-link';
}

export interface PrepSelection {
  readonly prepId: FranchisePrepId;
  readonly edge: number;
  readonly bestPrepId: FranchisePrepId;
  readonly counterHit: boolean;
}

export interface TeamCoachingState {
  readonly teamId: string;
  readonly schemeId: FranchiseSchemeId;
  readonly reason: string;
  readonly identity: CoachingIdentity;
  readonly fit: SchemeFitState;
  readonly coachSchemeLevel?: number;
}

export function prepLabel(prepId: FranchisePrepId): string {
  switch (prepId) {
    case 'blitz-the-alpha':
      return 'Blitz the Alpha';
    case 'stay-home-on-shooters':
      return 'Stay Home on Shooters';
    case 'pack-the-paint':
      return 'Pack the Paint';
    case 'attack-weak-link':
      return 'Attack the Weak Link';
  }
}

export function prepDescription(prepId: FranchisePrepId): string {
  switch (prepId) {
    case 'blitz-the-alpha':
      return 'Send late help at the primary creator; forces quick decisions but leaves shooters open.';
    case 'stay-home-on-shooters':
      return 'Chase shooters off the line; concedes paint touches and driving lanes.';
    case 'pack-the-paint':
      return 'Wall off the rim and post; concedes clean catch-and-shoot threes.';
    case 'attack-weak-link':
      return 'Hunt the weakest perimeter defender every trip; fails against elite, connected defenses.';
  }
}

export function coachSchemeLabel(schemeId: FranchiseSchemeId): string {
  return SCHEME_DEFINITIONS[schemeId].label;
}

export function opponentTendencyProfile(roster: readonly HotSeatPlayer[]): OpponentTendencyProfile {
  if (roster.length === 0) {
    return { alpha: 0.3, shooting: 0.3, paint: 0.3, weakLink: 0.3, primaryThreat: 'weak-link' };
  }
  const rotation = [...roster]
    .sort(
      (left, right) =>
        projectMinutes(right) - projectMinutes(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 9);
  const weights = rotation.map((player) => Math.max(1, projectMinutes(player)));
  const total = weights.reduce((sum, value) => sum + value, 0);
  const weighted = (fn: (player: HotSeatPlayer) => number): number =>
    rotation.reduce((sum, player, index) => sum + fn(player) * (weights[index] ?? 0), 0) /
    Math.max(1, total);
  const topUsage = Math.max(...rotation.map((player) => player.tendencies.usageRate), 0);
  const alpha = clamp(
    (topUsage / 40) * 0.65 +
      weighted(
        (player) =>
          (player.tendencies.isolationRate / 30) * 0.35 +
          (player.tendencies.pickAndRollBallHandlerRate / 45) * 0.2,
      ) *
        0.45,
    0,
    1,
  );
  const shooting = clamp(
    weighted(
      (player) =>
        (player.tendencies.threePointRate / 70) * 0.45 +
        (player.detailedRatings.threePoint / 100) * 0.35 +
        (player.tendencies.spotUpRate / 45) * 0.2,
    ) * 1.15,
    0,
    1,
  );
  const paint = clamp(
    weighted(
      (player) =>
        ((player.tendencies.rimFrequency + player.tendencies.shortMidFrequency) / 110) * 0.4 +
        (player.tendencies.postUpRate / 35) * 0.25 +
        (player.detailedRatings.insideScoring / 100) * 0.25 +
        (player.detailedRatings.offensiveRebound / 100) * 0.1,
    ) * 1.1,
    0,
    1,
  );
  const perimeterDefense = rotation
    .map((player) => player.detailedRatings.perimeterDefense)
    .sort((left, right) => left - right);
  const weakest = perimeterDefense.slice(0, 2);
  const weakAverage = weakest.reduce((sum, value) => sum + value, 0) / Math.max(1, weakest.length);
  const weakLink = clamp((78 - weakAverage) / 35 + (topUsage > 28 ? 0.08 : 0), 0, 1);
  const components: Array<[OpponentTendencyProfile['primaryThreat'], number]> = [
    ['alpha', alpha],
    ['shooters', shooting],
    ['paint', paint],
    ['weak-link', weakLink],
  ];
  const primaryThreat = components.sort((left, right) => right[1] - left[1])[0]?.[0] ?? 'weak-link';
  return {
    alpha: round2(alpha),
    shooting: round2(shooting),
    paint: round2(paint),
    weakLink: round2(weakLink),
    primaryThreat,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Signed matchup edge (-1..+1): positive means the prep counters this opponent. */
export function prepEdgeFor(prepId: FranchisePrepId, profile: OpponentTendencyProfile): number {
  let edge: number;
  switch (prepId) {
    case 'blitz-the-alpha':
      edge =
        0.55 * profile.alpha -
        0.5 * profile.shooting -
        0.15 * profile.paint +
        0.05 * profile.weakLink;
      break;
    case 'stay-home-on-shooters':
      edge =
        0.65 * profile.shooting -
        0.45 * profile.paint -
        0.1 * profile.alpha +
        0.05 * profile.weakLink;
      break;
    case 'pack-the-paint':
      edge =
        0.6 * profile.paint -
        0.55 * profile.shooting -
        0.1 * profile.alpha +
        0.05 * profile.weakLink;
      break;
    case 'attack-weak-link':
      edge =
        0.7 * profile.weakLink -
        0.2 * profile.alpha -
        0.15 * profile.shooting -
        0.1 * profile.paint;
      break;
  }
  return clamp(edge, -1, 1);
}

export function bestPrepFor(profile: OpponentTendencyProfile): {
  prepId: FranchisePrepId;
  edge: number;
} {
  let best: FranchisePrepId = 'blitz-the-alpha';
  let bestEdge = -2;
  for (const prepId of [
    'blitz-the-alpha',
    'stay-home-on-shooters',
    'pack-the-paint',
    'attack-weak-link',
  ] as const) {
    const edge = prepEdgeFor(prepId, profile);
    if (edge > bestEdge) {
      bestEdge = edge;
      best = prepId;
    }
  }
  return { prepId: best, edge: bestEdge };
}

export function choosePrepFor(
  identity: CoachingIdentity,
  profile: OpponentTendencyProfile,
  rngSeed: Seed,
): PrepSelection {
  const best = bestPrepFor(profile);
  const rng = createEngineRng(rngSeed);
  const allPreps = [
    'blitz-the-alpha',
    'stay-home-on-shooters',
    'pack-the-paint',
    'attack-weak-link',
  ] as const;
  // Keep the counter-hit spread playable: smart staff land ~56-60%, weaker
  // staff ~44-50%, tanker experiments floor near 42-45% rather than 25%.
  const baseChance = clamp(0.5 + (identity.prepSkill - 55) * 0.003, 0.44, 0.6);
  const bestChance =
    identity.experimentation >= 0.6 ? clamp(baseChance - 0.03, 0.42, 0.56) : baseChance;
  if (rng.chance(bestChance)) {
    return toPrepSelection(best.prepId, profile, best.prepId);
  }
  const alternatives = allPreps.filter((prepId) => prepId !== best.prepId);
  const fallback =
    identity.experimentation >= 0.6 && identity.archetype === 'mad-scientist' && rng.chance(0.45)
      ? 'blitz-the-alpha'
      : (alternatives[rng.nextInt(0, alternatives.length - 1)] ?? alternatives[0] ?? best.prepId);
  const chosen = fallback === best.prepId ? (alternatives[0] ?? best.prepId) : fallback;
  return toPrepSelection(chosen, profile, best.prepId);
}

function toPrepSelection(
  prepId: FranchisePrepId,
  profile: OpponentTendencyProfile,
  bestPrepId: FranchisePrepId,
): PrepSelection {
  return {
    prepId,
    edge: round1(prepEdgeFor(prepId, profile) * 100) / 100,
    bestPrepId,
    counterHit: prepId === bestPrepId,
  };
}

export function chooseCoachingIdentity(input: {
  readonly teamId: string;
  readonly timeline: FranchiseTimeline;
  readonly staff?: FranchiseStaffMember | null;
}): CoachingIdentity {
  const baseByTimeline: Record<
    FranchiseTimeline,
    {
      label: string;
      archetype: CoachingIdentity['archetype'];
      personality: string;
      prepSkill: number;
      leverIq: number;
      closingTightness: number;
      experimentation: number;
    }
  > = {
    'all-in-contender': {
      label: 'Championship-or-bust tactician',
      archetype: 'contender-tactician',
      personality: 'Championship-or-bust',
      prepSkill: 82,
      leverIq: 80,
      closingTightness: 90,
      experimentation: 0.05,
    },
    'playoff-hopeful': {
      label: 'Playoff-series planner',
      archetype: 'steady-hand',
      personality: 'Playoff-steady',
      prepSkill: 70,
      leverIq: 68,
      closingTightness: 76,
      experimentation: 0.12,
    },
    'stuck-in-the-middle': {
      label: 'Middle-deck pragmatist',
      archetype: 'steady-hand',
      personality: 'Pragmatic',
      prepSkill: 60,
      leverIq: 58,
      closingTightness: 64,
      experimentation: 0.2,
    },
    'soft-retool': {
      label: 'Development-first teacher',
      archetype: 'development-whisperer',
      personality: 'Development-first',
      prepSkill: 56,
      leverIq: 54,
      closingTightness: 55,
      experimentation: 0.36,
    },
    'full-tank': {
      label: 'Mad scientist with a clipboard',
      archetype: 'mad-scientist',
      personality: 'Mad scientist',
      prepSkill: 48,
      leverIq: 50,
      closingTightness: 42,
      experimentation: 0.85,
    },
  };
  const base = baseByTimeline[input.timeline];
  const staff = input.staff ?? null;
  if (staff === null || staff.role !== 'head-coach') {
    return {
      label: base.label,
      archetype: base.archetype,
      personality: base.personality,
      prepSkill: base.prepSkill,
      leverIq: base.leverIq,
      closingTightness: base.closingTightness,
      experimentation: base.experimentation,
      ego: 45,
      preferredScheme: null,
      staffId: null,
    };
  }
  const ego = staff.attributes.ego;
  const staffArchetype =
    staff.personality === 'mad-scientist'
      ? 'mad-scientist'
      : staff.personality === 'ego-driven' && ego >= 66
        ? 'ego-stylist'
        : staff.personality === 'development-first'
          ? 'development-whisperer'
          : staff.personality === 'championship-or-bust'
            ? 'contender-tactician'
            : base.archetype;
  const experimentation =
    staffArchetype === 'mad-scientist'
      ? 0.8
      : clamp(base.experimentation + (staff.attributes.adaptability - 50) / 240, 0.02, 0.9);
  return {
    label: `${staff.displayName} — ${staff.personality}`.slice(0, 80),
    archetype: staffArchetype,
    personality: staff.personality,
    prepSkill: Math.round(staff.attributes.tactics * 0.72 + base.prepSkill * 0.28),
    leverIq: Math.round(staff.attributes.crunchIq * 0.78 + base.leverIq * 0.22),
    closingTightness: Math.round(staff.attributes.ego * 0.12 + base.closingTightness * 0.88),
    experimentation: Math.round(experimentation * 100) / 100,
    ego,
    preferredScheme: staff.preferredScheme ?? null,
    staffId: staff.staffId,
  };
}

export function chooseSchemeForTeam(input: {
  readonly roster: readonly HotSeatPlayer[];
  readonly identity: CoachingIdentity;
  readonly fitOverrides?: Readonly<Record<string, number>>;
  readonly coachSchemeLevel?: number;
}): { schemeId: FranchiseSchemeId; reason: string; fit: number } {
  const scored = FRANCHISE_SCHEMES.map((schemeId) => {
    const fit = teamSchemeFit(input.roster, schemeId, {
      ...(input.fitOverrides === undefined ? {} : { fitOverrides: input.fitOverrides }),
      ...(input.coachSchemeLevel === undefined ? {} : { coachSchemeLevel: input.coachSchemeLevel }),
    });
    let score = fit.fit;
    const preferred = input.identity.preferredScheme === schemeId;
    if (preferred) {
      // A head coach installs his own system; roster fit only decides when
      // there is no preferred scheme. Strong comfort keeps identity visible
      // even when the roster fit is rough.
      const comfort = 28 + input.identity.prepSkill * 0.12 + input.identity.ego * 0.12;
      score += comfort;
    }
    if (schemeId === 'modern' && !preferred) {
      const youngCount = input.roster.filter((player) => player.age <= 24).length;
      if (input.identity.experimentation >= 0.6) score += 4 + youngCount * 0.4;
      else if (input.identity.archetype === 'development-whisperer') {
        score += 2 + youngCount * 0.3;
      }
    }
    return { schemeId, fit: fit.fit, score };
  }).sort((left, right) => right.score - left.score || compareIds(left.schemeId, right.schemeId));
  const chosen = scored[0];
  if (chosen === undefined) {
    return { schemeId: 'pace-and-space', reason: 'fallback', fit: 50 };
  }
  const reason =
    input.identity.preferredScheme === chosen.schemeId
      ? `${input.identity.label} installs preferred ${SCHEME_DEFINITIONS[chosen.schemeId].label}`
      : chosen.schemeId === 'modern'
        ? `${input.identity.label} experiments with ${SCHEME_DEFINITIONS[chosen.schemeId].label}`
        : `${SCHEME_DEFINITIONS[chosen.schemeId].label} is the best roster fit (${String(chosen.fit)})`;
  return { schemeId: chosen.schemeId, reason, fit: chosen.fit };
}

export interface CoachingGameInput {
  readonly state: HotSeatState;
  readonly descriptor: {
    readonly gameId: string;
    readonly slot: number;
    readonly phase: 'regular' | 'playoff';
  };
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homeCoaching: TeamCoachingState;
  readonly awayCoaching: TeamCoachingState;
  readonly homePrepId?: FranchisePrepId;
  readonly awayPrepId?: FranchisePrepId;
  readonly emit: FranchiseEventSink;
  readonly stats: CoachingRuntimeStats;
}

export interface CoachingRuntimeStats {
  prepPicks: number;
  prepHits: number;
  prepByTeam: Map<string, { picks: number; hits: number; preps: Record<string, number> }>;
  timeoutsCalled: number;
  timeoutsByTeam: Map<string, number>;
  challengesAttempted: number;
  challengesWon: number;
  closingSwitches: number;
  schemeAssignments: number;
  schemesByTeam: Map<string, FranchiseSchemeId>;
}

export function createCoachingRuntimeStats(): CoachingRuntimeStats {
  return {
    prepPicks: 0,
    prepHits: 0,
    prepByTeam: new Map(),
    timeoutsCalled: 0,
    timeoutsByTeam: new Map(),
    challengesAttempted: 0,
    challengesWon: 0,
    closingSwitches: 0,
    schemeAssignments: 0,
    schemesByTeam: new Map(),
  };
}

type ClosingStyle = 'offense-first' | 'defense-first' | 'small-ball';

function closingStyleLabel(style: ClosingStyle): string {
  switch (style) {
    case 'offense-first':
      return 'offense-first';
    case 'defense-first':
      return 'defense-first';
    case 'small-ball':
      return 'small-ball';
  }
}

function offensiveScore(player: HotSeatPlayer): number {
  return (
    player.summaryRatings.offenseRating * 0.55 +
    player.detailedRatings.threePoint * 0.15 +
    player.detailedRatings.passing * 0.1 +
    player.detailedRatings.ballHandling * 0.1 +
    player.tendencies.usageRate * 0.35
  );
}

function defensiveScore(player: HotSeatPlayer): number {
  return (
    player.summaryRatings.defenseRating * 0.6 +
    player.detailedRatings.perimeterDefense * 0.14 +
    player.detailedRatings.interiorDefense * 0.12 +
    player.detailedRatings.steal * 0.08 +
    player.detailedRatings.block * 0.06
  );
}

function smallBallScore(player: HotSeatPlayer): number {
  const big = player.positions.playable.includes('C') || player.positions.playable.includes('PF');
  return (
    player.detailedRatings.speed * 0.3 +
    player.detailedRatings.threePoint * 0.25 +
    player.detailedRatings.perimeterDefense * 0.2 +
    player.detailedRatings.ballHandling * 0.15 +
    player.summaryRatings.overallRating * 0.25 -
    (big ? 8 : 0)
  );
}

export function pickClosingFive(roster: readonly HotSeatPlayer[], style: ClosingStyle): string[] {
  if (roster.length < 5) return roster.map((player) => player.playerId);
  const scoreOf =
    style === 'offense-first'
      ? offensiveScore
      : style === 'defense-first'
        ? defensiveScore
        : smallBallScore;
  const sorted = [...roster].sort(
    (left, right) =>
      scoreOf(right) - scoreOf(left) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  if (style !== 'small-ball') return sorted.slice(0, 5).map((player) => player.playerId);
  // Keep at most one traditional big in the small-ball unit when possible.
  const picked: HotSeatPlayer[] = [];
  let bigs = 0;
  for (const player of sorted) {
    if (picked.length >= 5) break;
    const big = player.positions.playable.includes('C') || player.positions.playable.includes('PF');
    if (
      big &&
      bigs >= 1 &&
      sorted.some(
        (other) =>
          !picked.includes(other) &&
          !other.positions.playable.includes('C') &&
          !other.positions.playable.includes('PF'),
      )
    ) {
      continue;
    }
    if (big) bigs += 1;
    picked.push(player);
  }
  for (const player of sorted) {
    if (picked.length >= 5) break;
    if (!picked.includes(player)) picked.push(player);
  }
  return picked.map((player) => player.playerId);
}

export function createCoachingGameExperiment(
  input: CoachingGameInput,
): HotSeatRuntimeGameExperiment {
  const homeRoster = input.state.players
    .filter((player) => player.teamId === input.homeTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const awayRoster = input.state.players
    .filter((player) => player.teamId === input.awayTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const homeProfile = opponentTendencyProfile(homeRoster);
  const awayProfile = opponentTendencyProfile(awayRoster);
  const prepRngSeed = franchiseSeed(
    input.seed,
    'coaching-prep',
    input.homeTeamId,
    input.awayTeamId,
    input.gameNumber,
  );
  const homeBest = bestPrepFor(awayProfile).prepId;
  const awayBest = bestPrepFor(homeProfile).prepId;
  const homePrep =
    input.homePrepId === undefined
      ? choosePrepFor(input.homeCoaching.identity, awayProfile, prepRngSeed)
      : toPrepSelection(input.homePrepId, awayProfile, homeBest);
  const awayPrep =
    input.awayPrepId === undefined
      ? choosePrepFor(input.awayCoaching.identity, homeProfile, prepRngSeed)
      : toPrepSelection(input.awayPrepId, homeProfile, awayBest);
  const homeTeamName =
    input.state.teams.find((team) => team.teamId === input.homeTeamId)?.displayName ??
    input.homeTeamId;
  const awayTeamName =
    input.state.teams.find((team) => team.teamId === input.awayTeamId)?.displayName ??
    input.awayTeamId;
  input.stats.prepPicks += 2;
  if (homePrep.counterHit) input.stats.prepHits += 1;
  if (awayPrep.counterHit) input.stats.prepHits += 1;
  for (const [teamId, prep] of [
    [input.homeTeamId, homePrep],
    [input.awayTeamId, awayPrep],
  ] as const) {
    const record = input.stats.prepByTeam.get(teamId) ?? { picks: 0, hits: 0, preps: {} };
    record.picks += 1;
    if (prep.counterHit) record.hits += 1;
    record.preps[prep.prepId] = (record.preps[prep.prepId] ?? 0) + 1;
    input.stats.prepByTeam.set(teamId, record);
  }
  input.emit({
    kind: 'coaching-prep',
    teamId: input.homeTeamId,
    headline: `${homeTeamName} prep: ${prepLabel(homePrep.prepId)}${homePrep.counterHit ? ' (counter hit)' : ''}`,
    detail: `Against ${awayTeamName}'s ${awayProfile.primaryThreat} lean (${prepLabel(homePrep.prepId)} edge ${homePrep.edge >= 0 ? '+' : ''}${homePrep.edge.toFixed(2)}; best look was ${prepLabel(homePrep.bestPrepId)}).`,
    importance: 1,
  });
  input.emit({
    kind: 'coaching-prep',
    teamId: input.awayTeamId,
    headline: `${awayTeamName} prep: ${prepLabel(awayPrep.prepId)}${awayPrep.counterHit ? ' (counter hit)' : ''}`,
    detail: `Against ${homeTeamName}'s ${homeProfile.primaryThreat} lean (${prepLabel(awayPrep.prepId)} edge ${awayPrep.edge >= 0 ? '+' : ''}${awayPrep.edge.toFixed(2)}; best look was ${prepLabel(awayPrep.bestPrepId)}).`,
    importance: 1,
  });

  const sideOf = (side: 0 | 1): 'home' | 'away' => (side === 0 ? 'home' : 'away');
  const coachingOf = (side: 0 | 1): TeamCoachingState =>
    side === 0 ? input.homeCoaching : input.awayCoaching;
  const teamIdOf = (side: 0 | 1): string => (side === 0 ? input.homeTeamId : input.awayTeamId);
  const teamNameOf = (side: 0 | 1): string => (side === 0 ? homeTeamName : awayTeamName);
  const rosterOf = (side: 0 | 1): HotSeatPlayer[] => (side === 0 ? homeRoster : awayRoster);
  const profileOf = (side: 0 | 1): OpponentTendencyProfile =>
    side === 0 ? homeProfile : awayProfile;

  const fitByTeam: Record<string, Record<string, number>> = {
    [input.homeTeamId]: input.homeCoaching.fit.fitByPlayer as Record<string, number>,
    [input.awayTeamId]: input.awayCoaching.fit.fitByPlayer as Record<string, number>,
  };
  const schemeProfileOf = (side: 0 | 1): SchemeEffectsProfile => {
    const coaching = coachingOf(side);
    const roster = rosterOf(side);
    return schemeEffectsProfile(
      coaching.schemeId,
      coaching.fit.fitByPlayer
        ? Math.round(
            roster.reduce(
              (sum, player) =>
                sum +
                (fitByTeam[coaching.teamId]?.[player.playerId] ??
                  coaching.fit.fitByPlayer[player.playerId] ??
                  55) *
                  Math.max(1, projectMinutes(player)),
              0,
            ) /
              Math.max(
                1,
                roster.reduce((sum, player) => sum + Math.max(1, projectMinutes(player)), 0),
              ),
          )
        : 55,
      roster,
      coaching.coachSchemeLevel ?? 0,
    );
  };
  const homeScheme = schemeProfileOf(0);
  const awayScheme = schemeProfileOf(1);
  const prepBySide: Record<'home' | 'away', PrepSelection> = {
    home: homePrep,
    away: awayPrep,
  };
  const playerKeyToId = new Map<string, string>();
  for (const player of [...homeRoster, ...awayRoster]) {
    playerKeyToId.set(player.playerVersionId, player.playerId);
    playerKeyToId.set(player.playerId, player.playerId);
  }
  const playerIdOfKey = (key: string): string | null => playerKeyToId.get(key) ?? null;
  const fitOf = (side: 0 | 1, playerId: string | null): number => {
    if (playerId === null) return 55;
    return (
      fitByTeam[teamIdOf(side)]?.[playerId] ?? coachingOf(side).fit.fitByPlayer[playerId] ?? 55
    );
  };

  let currentGlobalSeconds = 0;
  const composureUntilSeconds: Record<'home' | 'away', number> = { home: -1, away: -1 };
  const challengeBoostUntil: Record<'home' | 'away', number> = { home: -1, away: -1 };
  const timeoutsRemaining: Record<'home' | 'away', number> = { home: 3, away: 3 };
  const challengeUsed: Record<'home' | 'away', boolean> = { home: false, away: false };
  const currentClosingStyle: Record<'home' | 'away', ClosingStyle | null> = {
    home: null,
    away: null,
  };
  const lastClosingSwitchSeconds: Record<'home' | 'away', number> = {
    home: -999,
    away: -999,
  };
  const lastTimeoutCallIndex: Record<'home' | 'away', number> = { home: -99, away: -99 };
  let coachCallIndex = 0;
  let lastHomePoints = 0;
  let lastAwayPoints = 0;
  const recentScoring: Array<{ home: number; away: number }> = [];
  const challengeRng = createEngineRng(
    franchiseSeed(
      input.seed,
      'coaching-challenge',
      input.homeTeamId,
      input.awayTeamId,
      input.gameNumber,
    ),
  );

  const millionths = (probabilityDelta: number): number => Math.round(probabilityDelta * 1_000_000);

  const prepOpponentOf = (side: 0 | 1): 'home' | 'away' => (side === 0 ? 'away' : 'home');
  const schemeOf = (side: 0 | 1): SchemeEffectsProfile => (side === 0 ? homeScheme : awayScheme);

  const effects: EffectsHook = {
    makeAdjustment(facts) {
      const offenseSide = facts.offenseSide;
      const defenseSide = (1 - offenseSide) as 0 | 1;
      const offense = schemeOf(offenseSide);
      const defense = schemeOf(defenseSide);
      const offenseKey = offenseSide === 0 ? 'home' : 'away';
      const shooterId = playerIdOfKey(facts.shooterVersion);
      const shooterFit = fitOf(offenseSide, shooterId);
      const playerFactor = clamp((shooterFit - 55) / 45, -1, 1);
      let delta = (offense.offenseMakeScale - 1) * 0.019;
      delta += playerFactor * 0.004;
      if (shooterId !== null && offense.starId === shooterId) {
        delta += offense.starMakeBonus * 0.008;
      }
      delta -= (defense.defenseMakeScale - 1) * 0.02;
      delta -= prepBySide[prepOpponentOf(offenseSide)].edge * 0.013;
      if (currentGlobalSeconds < composureUntilSeconds[offenseKey]) delta += 0.006;
      if (currentGlobalSeconds < challengeBoostUntil[offenseKey]) delta += 0.003;
      return millionths(clamp(delta, -0.03, 0.03));
    },
    turnoverAdjustment(facts) {
      const side = facts.offenseSide;
      const key = sideOf(side);
      const offense = schemeOf(side);
      const handlerId = playerIdOfKey(facts.handlerVersion);
      const handlerFit = fitOf(side, handlerId);
      const playerFactor = clamp((handlerFit - 55) / 45, -1, 1);
      let delta = (offense.turnoverScale - 1) * 0.017;
      delta -= playerFactor * 0.003;
      delta += prepBySide[prepOpponentOf(side)].edge * 0.009;
      if (currentGlobalSeconds < composureUntilSeconds[key]) delta -= 0.006;
      return millionths(clamp(delta, -0.028, 0.028));
    },
    assistAdjustment(facts) {
      const side = facts.offenseSide;
      const key = sideOf(side);
      const offense = schemeOf(side);
      let delta = (offense.assistScale - 1) * 0.02;
      if (currentGlobalSeconds < composureUntilSeconds[key]) delta += 0.004;
      return millionths(clamp(delta, -0.035, 0.035));
    },
    setActiveUnits() {},
    recordStintSeconds() {},
    recordTrip() {},
    halftime() {},
  };

  const pickStyleForLive = (side: 0 | 1, context: FullCourtCoachContext): ClosingStyle => {
    const identity = coachingOf(side).identity;
    const margin =
      side === 0
        ? context.homePoints - context.awayPoints
        : context.awayPoints - context.homePoints;
    const opponentProfile = profileOf((1 - side) as 0 | 1);
    if (identity.experimentation >= 0.65) {
      const pickRng = createEngineRng(
        franchiseSeed(
          input.seed,
          'closing-style',
          teamIdOf(side),
          input.gameNumber,
          Math.floor(context.globalSeconds / 60),
        ),
      );
      const styles: ClosingStyle[] = ['offense-first', 'defense-first', 'small-ball'];
      return styles[pickRng.nextInt(0, styles.length - 1)] ?? 'small-ball';
    }
    if (identity.closingTightness >= 75) {
      if (margin > 0) return 'defense-first';
      if (margin < 0) return 'offense-first';
      return opponentProfile.paint >= 0.55 ? 'small-ball' : 'defense-first';
    }
    if (margin > 0) return 'defense-first';
    if (margin < 0) return 'offense-first';
    return 'small-ball';
  };

  const rosterForContext = (context: FullCourtCoachContext, side: 0 | 1): HotSeatPlayer[] => {
    const entries = side === 0 ? context.homeRoster : context.awayRoster;
    const statePlayers = new Map<string, HotSeatPlayer>(
      input.state.players.map((player) => [player.playerId, player]),
    );
    const result: HotSeatPlayer[] = [];
    const fouls = side === 0 ? context.homeFouls : context.awayFouls;
    for (const entry of entries) {
      const player = statePlayers.get(entry.playerId);
      if (player === undefined) continue;
      if ((fouls[entry.playerId] ?? 0) >= 6) continue;
      result.push(player);
    }
    return result;
  };

  const teamPlan = (
    request: Parameters<NonNullable<HotSeatRuntimeGameExperiment['teamPlan']>>[0],
  ): HotSeatRuntimeTeamPlan => {
    const side: 0 | 1 = request.side === 'home' ? 0 : 1;
    const coaching = coachingOf(side);
    const definition = SCHEME_DEFINITIONS[coaching.schemeId];
    const hierarchy = buildSchemeHierarchy(request.selected, coaching.schemeId);
    const opponentProfile = profileOf((1 - side) as 0 | 1);
    const pregameStyle: ClosingStyle =
      coaching.identity.experimentation >= 0.65
        ? 'small-ball'
        : coaching.identity.closingTightness >= 75
          ? opponentProfile.paint >= 0.55
            ? 'small-ball'
            : 'defense-first'
          : 'offense-first';
    currentClosingStyle[request.side] = pregameStyle;
    const closingFive = pickClosingFive(request.selected, pregameStyle);
    return {
      tactics: definition.tactics,
      ...(hierarchy === undefined ? {} : { hierarchy }),
      ...(closingFive.length === 5 ? { closingFive } : {}),
    };
  };

  const coach = (context: FullCourtCoachContext): FullCourtCoachDecision | void => {
    currentGlobalSeconds = context.globalSeconds;
    coachCallIndex += 1;
    const homeDelta = Math.max(0, context.homePoints - lastHomePoints);
    const awayDelta = Math.max(0, context.awayPoints - lastAwayPoints);
    lastHomePoints = context.homePoints;
    lastAwayPoints = context.awayPoints;
    if (homeDelta > 0 || awayDelta > 0) {
      recentScoring.push({ home: homeDelta, away: awayDelta });
      if (recentScoring.length > 10) recentScoring.shift();
    }
    const decision: {
      homeClosingFive?: readonly string[];
      awayClosingFive?: readonly string[];
      homeTimeout?: boolean;
      awayTimeout?: boolean;
      homeChallenge?: { readonly playerId: string; readonly upheld: boolean };
      awayChallenge?: { readonly playerId: string; readonly upheld: boolean };
    } = {};
    if (!context.deadBall) return undefined;
    const marginHome = context.homePoints - context.awayPoints;

    // Momentum timeout: stop an opponent run from the recent scoring window.
    const window = recentScoring.slice(-6);
    const homeWindowPoints = window.reduce((sum, entry) => sum + entry.home, 0);
    const awayWindowPoints = window.reduce((sum, entry) => sum + entry.away, 0);
    let timeoutSide: 0 | 1 | null = null;
    const homeNeedsTimeout =
      timeoutsRemaining.home > 0 &&
      awayWindowPoints >= 8 &&
      awayWindowPoints - homeWindowPoints >= 8 &&
      coachCallIndex - lastTimeoutCallIndex.home >= 5;
    const awayNeedsTimeout =
      timeoutsRemaining.away > 0 &&
      homeWindowPoints >= 8 &&
      homeWindowPoints - awayWindowPoints >= 8 &&
      coachCallIndex - lastTimeoutCallIndex.away >= 5;
    if (homeNeedsTimeout && awayNeedsTimeout) {
      timeoutSide = awayWindowPoints >= homeWindowPoints ? 0 : 1;
    } else if (homeNeedsTimeout) timeoutSide = 0;
    else if (awayNeedsTimeout) timeoutSide = 1;
    if (timeoutSide !== null) {
      const sideKey = sideOf(timeoutSide);
      const identity = coachingOf(timeoutSide).identity;
      // Contenders save a late timeout when possible; mad scientists burn them.
      const saveForLate =
        identity.closingTightness >= 75 && context.period < 3 && timeoutsRemaining[sideKey] <= 1;
      if (!saveForLate) {
        timeoutsRemaining[sideKey] -= 1;
        lastTimeoutCallIndex[sideKey] = coachCallIndex;
        composureUntilSeconds[sideKey] = context.globalSeconds + 180;
        input.stats.timeoutsCalled += 1;
        input.stats.timeoutsByTeam.set(
          teamIdOf(timeoutSide),
          (input.stats.timeoutsByTeam.get(teamIdOf(timeoutSide)) ?? 0) + 1,
        );
        if (timeoutSide === 0) decision.homeTimeout = true;
        else decision.awayTimeout = true;
        const conceded = timeoutSide === 0 ? awayWindowPoints : homeWindowPoints;
        const scored = timeoutSide === 0 ? homeWindowPoints : awayWindowPoints;
        const clockMinutes = Math.floor(Math.max(0, context.secondsRemaining) / 60);
        const clockSeconds = Math.floor(Math.max(0, context.secondsRemaining) % 60);
        input.emit({
          kind: 'coaching-timeout',
          teamId: teamIdOf(timeoutSide),
          headline: `${teamNameOf(timeoutSide)} calls timeout to stop the run`,
          detail: `Opponent had a ${String(conceded)}-${String(scored)} stretch in the last six scoring trips; composure steadied with ${String(timeoutsRemaining[sideKey])} timeouts left at Q${String(context.period + 1)} ${String(clockMinutes)}:${String(clockSeconds).padStart(2, '0')}.`,
          importance: 2,
        });
      }
    }

    // Closing-lineup duel in crunch time.
    const crunch =
      (context.period >= 4 && Math.abs(marginHome) <= 12) ||
      (context.period === 3 && context.secondsRemaining <= 240 && Math.abs(marginHome) <= 9);
    if (crunch) {
      for (const side of [0, 1] as const) {
        const sideKey = sideOf(side);
        const style = pickStyleForLive(side, context);
        if (currentClosingStyle[sideKey] === style) continue;
        if (
          currentClosingStyle[sideKey] !== null &&
          context.globalSeconds - lastClosingSwitchSeconds[sideKey] < 120
        ) {
          continue;
        }
        const available = rosterForContext(context, side);
        if (available.length < 5) continue;
        const closing = pickClosingFive(available, style);
        if (closing.length !== 5) continue;
        currentClosingStyle[sideKey] = style;
        lastClosingSwitchSeconds[sideKey] = context.globalSeconds;
        input.stats.closingSwitches += 1;
        if (side === 0) decision.homeClosingFive = closing;
        else decision.awayClosingFive = closing;
        const rosterNames = new Map<string, string>();
        for (const candidate of available)
          rosterNames.set(candidate.playerId, candidate.displayName);
        input.emit({
          kind: 'coaching-closing-lineup',
          teamId: teamIdOf(side),
          headline: `${teamNameOf(side)} switches to ${closingStyleLabel(style)} closing five`,
          detail: `Clutch margin ${String(marginHome >= 0 ? '+' : '')}${String(marginHome)} (home) · closing unit: ${closing.map((id) => rosterNames.get(id) ?? id).join(', ')}.`,
          importance: 2,
        });
      }
    }

    // Coach's challenge: late, high-leverage, star foul trouble.
    for (const side of [0, 1] as const) {
      const sideKey = sideOf(side);
      if (challengeUsed[sideKey] || timeoutsRemaining[sideKey] <= 0) continue;
      if (context.period < 3) continue;
      const margin = side === 0 ? marginHome : -marginHome;
      if (Math.abs(margin) > 9) continue;
      const fouls = side === 0 ? context.homeFouls : context.awayFouls;
      const roster = rosterForContext(context, side);
      if (roster.length === 0) continue;
      const keyPlayers = [...roster].sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          right.tendencies.usageRate - left.tendencies.usageRate ||
          compareIds(left.playerId, right.playerId),
      );
      const target =
        keyPlayers.find((player) => (fouls[player.playerId] ?? 0) >= 5) ??
        (Math.abs(margin) <= 6
          ? keyPlayers.find((player) => (fouls[player.playerId] ?? 0) >= 4)
          : undefined);
      if (target === undefined) continue;
      const identity = coachingOf(side).identity;
      const successChance = clamp(
        0.3 + identity.leverIq / 170 + (identity.ego >= 70 ? -0.05 : 0.04),
        0.2,
        0.88,
      );
      const upheld = challengeRng.chance(successChance);
      challengeUsed[sideKey] = true;
      timeoutsRemaining[sideKey] -= 1;
      input.stats.challengesAttempted += 1;
      if (upheld) {
        input.stats.challengesWon += 1;
        challengeBoostUntil[sideKey] = context.globalSeconds + 150;
      }
      if (side === 0) decision.homeChallenge = { playerId: target.playerId, upheld };
      else decision.awayChallenge = { playerId: target.playerId, upheld };
      input.emit({
        kind: 'coaching-challenge',
        teamId: teamIdOf(side),
        playerId: target.playerId,
        headline: `${teamNameOf(side)} challenges the call on ${target.displayName} — ${upheld ? 'overturned' : 'stands'}`,
        detail: upheld
          ? `${target.displayName} gets a foul back (${String(Math.max(0, (fouls[target.playerId] ?? 1) - 1))} fouls); timeout spent, ${String(timeoutsRemaining[sideKey])} left.`
          : `Challenge lost on ${target.displayName}; timeout burned, ${String(timeoutsRemaining[sideKey])} left.`,
        importance: 3,
      });
    }

    return Object.keys(decision).length === 0 ? undefined : decision;
  };

  const labGame: HotSeatRuntimeGameExperiment = {
    effects,
    teamPlan,
    coach,
  };
  return labGame;
}

export function summarizeCoachingStats(stats: CoachingRuntimeStats): {
  prepPicks: number;
  prepHits: number;
  prepHitRate: number;
  timeoutsCalled: number;
  challengesAttempted: number;
  challengesWon: number;
  closingSwitches: number;
  schemeAssignments: number;
} {
  return {
    prepPicks: stats.prepPicks,
    prepHits: stats.prepHits,
    prepHitRate: stats.prepPicks === 0 ? 0 : round1((stats.prepHits / stats.prepPicks) * 100),
    timeoutsCalled: stats.timeoutsCalled,
    challengesAttempted: stats.challengesAttempted,
    challengesWon: stats.challengesWon,
    closingSwitches: stats.closingSwitches,
    schemeAssignments: stats.schemeAssignments,
  };
}
