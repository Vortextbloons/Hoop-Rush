import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  type HotSeatLivingAiSnapshot,
  type HotSeatPlayer,
  type HotSeatState,
  type HotSeatTeamHealth,
  type HotSeatTrainingFocus,
  type HotSeatTrainingIntensity,
  type TradeGmPersonality,
  type TradeOffer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { canPlay } from '../../domain/positions.ts';
import {
  allocateMinutes,
  ensurePositiveMinutes,
  minutesBaselineOf,
  pickStarters,
} from '../../league/rotation.ts';
import { buildRoundRobinSeasonSchedule, type SeasonScheduleGame } from '../../league/schedule.ts';
import { createRng } from '../../sim/rng.ts';
import { shopTradePlayer } from '../../trade/finder.ts';
import { TRADE_GM_PERSONALITY_LABELS } from '../../trade/valuation.ts';
import { runProactiveAiTrades } from './ai-gm.ts';
import { _proposalPassesSafeguards } from './ai-gm-market.ts';
import {
  _baselineStandardCounts,
  _executeAiTrade,
  _proposalHardCapLegal,
  _proposalTotalPlayers,
  _rosterCountsAfter,
} from './ai-gm-support.ts';
import { hotSeatLoadProfileFor } from './health.ts';
import type {
  HotSeatRuntimeHooks,
  HotSeatRuntimeGameExperiment,
  HotSeatRuntimeProgressionPlan,
  HotSeatRuntimeProgressionRequest,
} from './runtime-hooks.ts';
import { computeHotSeatStandings, toTradeLeagueIndex } from './projections.ts';
import { hotSeatScheduleSeed } from './seeds.ts';
import {
  rosterCountsForTeam,
  rosterSlotOf,
  signFreeAgentToTeam,
  waivePlayerFromTeam,
} from './roster.ts';
import { compareIds, clamp, round1 } from './util.ts';
import { hotSeatTradeRosterBoundsForPhase } from './trade-tools.ts';
import { myNbaRunVariantOf } from './run-variant.ts';

export const HOT_SEAT_TEAM_TIMELINES = [
  'all-in-contender',
  'playoff-hopeful',
  'stuck-in-the-middle',
  'soft-retool',
  'full-tank',
] as const;
export type HotSeatTeamTimeline = (typeof HOT_SEAT_TEAM_TIMELINES)[number];

export const HOT_SEAT_TEAM_TIMELINE_LABELS: Readonly<Record<HotSeatTeamTimeline, string>> = {
  'all-in-contender': 'All-In Contender',
  'playoff-hopeful': 'Playoff Hopeful',
  'stuck-in-the-middle': 'Stuck in the Middle',
  'soft-retool': 'Soft Retool',
  'full-tank': 'Full Tank',
};

export const HOT_SEAT_PLAYER_ROLES = [
  'ballhandler',
  'wing-shooter',
  'wing-defender',
  'rim-protector',
  'glass-cleaner',
  'stretch-big',
] as const;
export type HotSeatPlayerRole = (typeof HOT_SEAT_PLAYER_ROLES)[number];

export const HOT_SEAT_PLAYER_ROLE_LABELS: Readonly<Record<HotSeatPlayerRole, string>> = {
  ballhandler: 'ballhandler',
  'wing-shooter': 'wing shooter',
  'wing-defender': 'wing defender',
  'rim-protector': 'rim protector',
  'glass-cleaner': 'glass cleaner',
  'stretch-big': 'stretch big',
};

export const HOT_SEAT_LIVING_AI_FLAG_IDS = [
  'rotations',
  'rest',
  'training',
  'injuryCover',
  'pivots',
  'trades',
] as const;
export type HotSeatLivingAiFlagId = (typeof HOT_SEAT_LIVING_AI_FLAG_IDS)[number];

export interface HotSeatLivingAiFlags {
  readonly rotations: boolean;
  readonly rest: boolean;
  readonly training: boolean;
  readonly injuryCover: boolean;
  readonly pivots: boolean;
  readonly trades: boolean;
}

export const DEFAULT_HOT_SEAT_LIVING_AI_FLAGS: HotSeatLivingAiFlags = {
  rotations: true,
  rest: true,
  training: true,
  injuryCover: true,
  pivots: true,
  trades: true,
};

export interface HotSeatTeamSeasonPlan {
  readonly teamId: string;
  readonly timeline: HotSeatTeamTimeline;
  readonly baseTimeline: HotSeatTeamTimeline;
  readonly timelineReason: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly trainingIntensity: HotSeatTrainingIntensity;
  readonly trainingFocus: HotSeatTrainingFocus | null;
  readonly developmentPlayerId: string | null;
  readonly rotationSize: number;
  readonly seller: boolean;
  readonly buyer: boolean;
  readonly wins: number;
  readonly losses: number;
  readonly winPct: number;
  readonly last10Pct: number;
}

export interface HotSeatExperimentPlayerSnapshot {
  readonly playerId: string | null;
  readonly displayName: string;
  readonly age: number | null;
  readonly overall: number | null;
  readonly role: HotSeatPlayerRole | null;
}

export interface HotSeatExperimentTradeSide {
  readonly teamId: string;
  readonly teamName: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly role: 'buyer' | 'seller' | 'broker' | 'other';
  readonly outgoingPlayers: readonly HotSeatExperimentPlayerSnapshot[];
  readonly outgoingAssets: readonly string[];
  readonly incomingPlayers: readonly HotSeatExperimentPlayerSnapshot[];
  readonly incomingAssets: readonly string[];
  readonly wins: number;
  readonly losses: number;
}

export interface HotSeatExperimentSigningEvent {
  readonly kind: 'signing';
  readonly arm: 'baseline' | 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly position: string;
  readonly role: HotSeatPlayerRole;
  readonly salaryDollars: number;
  readonly years: number;
  readonly fillKind: 'injury-cover' | 'roster-minimum';
  readonly injuredPlayerId: string | null;
  readonly injuredPlayerName: string | null;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number | null;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly waivedPlayerName: string | null;
  readonly why: string;
}

export interface HotSeatExperimentCallupEvent {
  readonly kind: 'callup';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly role: HotSeatPlayerRole;
  readonly injuredPlayerId: string;
  readonly injuredPlayerName: string;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly isRepeat: boolean;
  readonly repeatReason: string | null;
  readonly why: string;
}

export interface HotSeatExperimentRestEvent {
  readonly kind: 'rest' | 'shutdown';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly reason: string;
  readonly backToBack: boolean;
  readonly star: boolean;
  readonly controversy: boolean;
  readonly opponentTeamId: string;
  readonly opponentName: string;
  readonly opponentSeed: number | null;
  readonly opponentWinPct: number | null;
  readonly marquee: boolean;
  readonly heat: 'quiet' | 'notable' | 'prime-time';
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly why: string;
}

export interface HotSeatExperimentTimelinePivotEvent {
  readonly kind: 'timeline-pivot';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly from: HotSeatTeamTimeline;
  readonly to: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly wins: number;
  readonly losses: number;
  readonly why: string;
}

export interface HotSeatExperimentTrainingEvent {
  readonly kind: 'training-plan';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly timeline: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly intensity: HotSeatTrainingIntensity;
  readonly focus: HotSeatTrainingFocus | null;
  readonly developmentPlayerName: string | null;
  readonly why: string;
}

export interface HotSeatExperimentTradeEvent {
  readonly kind: 'trade';
  readonly arm: 'baseline' | 'living';
  readonly slot: number;
  readonly window: 'early' | 'ramp-up' | 'deadline-week' | 'deadline-day';
  readonly summary: string;
  readonly why: string;
  readonly sides: readonly HotSeatExperimentTradeSide[];
  readonly proposal: TradeProposal | null;
  readonly legal: boolean;
  readonly panicUpgrade: boolean;
  readonly demandDriven?: boolean;
  readonly injuryCover?: boolean;
}

export interface HotSeatExperimentLog {
  readonly signings: HotSeatExperimentSigningEvent[];
  readonly callups: HotSeatExperimentCallupEvent[];
  readonly rests: HotSeatExperimentRestEvent[];
  readonly trades: HotSeatExperimentTradeEvent[];
  readonly timelinePivots: HotSeatExperimentTimelinePivotEvent[];
  readonly trainingChanges: HotSeatExperimentTrainingEvent[];
  readonly trainingCounters: {
    teamSlotsByIntensity: Record<HotSeatTrainingIntensity, number>;
    teamSlotsByFocus: Record<HotSeatTrainingFocus, number>;
  };
  bossFightGames: number;
  bossUpsets: number;
  repeatCallups: number;
}

export interface HotSeatExperimentalRotationPlan {
  readonly starters: readonly string[];
  readonly selected: readonly HotSeatPlayer[];
  readonly minuteTargets: Readonly<Record<string, number>>;
}

export interface HotSeatAiExperimentRuntime extends HotSeatRuntimeHooks {
  readonly mode: 'baseline' | 'living';
  readonly flags: HotSeatLivingAiFlags;
  readonly log: HotSeatExperimentLog;
  readonly baseTimelines: ReadonlyMap<string, HotSeatTeamTimeline>;
  readonly initialTalentRanks: ReadonlyMap<string, number>;
  readonly allTeamsAi: boolean;
  readonly skipDefaultAiMarket: true;
  beforeSlot(state: HotSeatState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot(state: HotSeatState, slot: number, phase: 'regular' | 'playoff'): void;
  gameExperimentFor(input: {
    readonly state: HotSeatState;
    readonly descriptor: {
      readonly phase: 'regular' | 'playoff';
    };
  }): HotSeatRuntimeGameExperiment | null;
  trainingPlanFor(request: HotSeatRuntimeProgressionRequest): HotSeatRuntimeProgressionPlan | null;
  rotationPlanFor(
    state: HotSeatState,
    teamId: string,
    eligible: readonly HotSeatPlayer[],
    dayOffset: number,
    teamHealth: HotSeatTeamHealth,
  ): HotSeatExperimentalRotationPlan | null;
  trainingIntensityFor(teamId: string): HotSeatTrainingIntensity | null;
  injuryRiskScaleFor(teamId: string): number | null;
  teamPlanFor(teamId: string): HotSeatTeamSeasonPlan | null;
  /** Serializable living-AI memory for in-game living-managed saves. */
  snapshot(): HotSeatLivingAiSnapshot;
}

export interface CreateHotSeatAiExperimentOptions {
  readonly initialState: HotSeatState;
  readonly mode: 'baseline' | 'living';
  readonly flags?: Partial<HotSeatLivingAiFlags>;
  /** Lab default true keeps the nominal user team AI-controlled; in-game runs set false. */
  readonly includeUserTeamAsAi?: boolean;
  /** Persist snapshot back onto `state.livingAi` (in-game living-managed runs). */
  readonly persistSnapshot?: boolean;
  /** Resume in-game living runtime from the saved snapshot. */
  readonly snapshot?: HotSeatLivingAiSnapshot | null;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function teamRoster(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function sortedByOverall(players: readonly HotSeatPlayer[]): HotSeatPlayer[] {
  return [...players].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
}

function teamNameOf(state: HotSeatState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

function gmOf(state: HotSeatState, teamId: string): TradeGmPersonality {
  return state.teams.find((team) => team.teamId === teamId)?.gmPersonality ?? 'balanced';
}

function gmLabel(personality: TradeGmPersonality): string {
  return TRADE_GM_PERSONALITY_LABELS[personality];
}

function injuryEntry(
  state: HotSeatState,
  teamId: string,
  playerId: string,
): HotSeatState['season']['health'][string]['players'][string] | undefined {
  return state.season.health[teamId]?.players[playerId];
}

export function classifyHotSeatPlayerRole(player: HotSeatPlayer): HotSeatPlayerRole {
  const ratings = player.detailedRatings;
  const big = canPlay(player.positions.playable, 'C') || player.positions.primary === 'PF';
  if (big) {
    const rim =
      (ratings.block + ratings.interiorDefense + ratings.defensiveRebound + ratings.strength) / 4;
    const stretch =
      (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
    const glass =
      (ratings.offensiveRebound +
        ratings.defensiveRebound +
        ratings.strength +
        ratings.interiorDefense) /
      4;
    if (stretch >= rim && stretch >= glass && ratings.threePoint >= 66) return 'stretch-big';
    if (rim >= glass) return 'rim-protector';
    return 'glass-cleaner';
  }
  const handle = (ratings.ballHandling + ratings.passing + ratings.offensiveIq + ratings.speed) / 4;
  const shoot =
    (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
  const defense =
    (ratings.perimeterDefense + ratings.steal + ratings.defensiveIq + ratings.speed) / 4;
  if (player.positions.primary === 'PG' || (handle >= 70 && handle >= shoot && handle >= defense)) {
    return 'ballhandler';
  }
  if (shoot >= defense && ratings.threePoint >= 64) return 'wing-shooter';
  if (defense >= shoot) return 'wing-defender';
  return 'wing-shooter';
}

export function roleNeedForHotSeatPlayer(player: HotSeatPlayer): HotSeatPlayerRole {
  const primary = player.positions.primary;
  const role = classifyHotSeatPlayerRole(player);
  if (primary === 'C' || primary === 'PF') {
    if (role === 'stretch-big' && player.detailedRatings.threePoint < 72) return 'rim-protector';
    return role;
  }
  if (primary === 'PG') return 'ballhandler';
  if (primary === 'SG' || primary === 'SF') {
    return role === 'ballhandler' ? 'wing-shooter' : role;
  }
  return role;
}

export function roleFitScoreFor(input: {
  readonly player: HotSeatPlayer;
  readonly need: HotSeatPlayerRole;
  readonly timeline: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
}): number {
  const { player, need, timeline, gmPersonality } = input;
  const ratings = player.detailedRatings;
  let positional = 0.2;
  if (need === 'rim-protector' || need === 'glass-cleaner' || need === 'stretch-big') {
    positional = canPlay(player.positions.playable, 'C')
      ? 1
      : canPlay(player.positions.playable, 'PF')
        ? 0.75
        : canPlay(player.positions.playable, 'SF')
          ? 0.25
          : 0.05;
  } else if (need === 'ballhandler') {
    positional = canPlay(player.positions.playable, 'PG')
      ? 1
      : canPlay(player.positions.playable, 'SG')
        ? 0.78
        : canPlay(player.positions.playable, 'SF')
          ? 0.3
          : 0.05;
  } else {
    positional = canPlay(player.positions.playable, 'SF')
      ? 1
      : canPlay(player.positions.playable, 'SG') || canPlay(player.positions.playable, 'PF')
        ? 0.68
        : 0.2;
  }
  let skill = 60;
  switch (need) {
    case 'ballhandler':
      skill =
        0.35 * ratings.ballHandling +
        0.25 * ratings.passing +
        0.2 * ratings.offensiveIq +
        0.1 * ratings.speed +
        0.1 * ratings.threePoint;
      break;
    case 'rim-protector':
      skill =
        0.32 * ratings.block +
        0.28 * ratings.interiorDefense +
        0.18 * ratings.defensiveRebound +
        0.12 * ratings.strength +
        0.1 * ratings.defensiveIq;
      break;
    case 'glass-cleaner':
      skill =
        0.3 * ratings.offensiveRebound +
        0.35 * ratings.defensiveRebound +
        0.15 * ratings.strength +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.vertical;
      break;
    case 'stretch-big':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.2 * ratings.defensiveRebound +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.freeThrow;
      break;
    case 'wing-shooter':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.15 * ratings.freeThrow +
        0.15 * ratings.perimeterDefense +
        0.1 * ratings.speed;
      break;
    case 'wing-defender':
      skill =
        0.35 * ratings.perimeterDefense +
        0.2 * ratings.steal +
        0.2 * ratings.defensiveIq +
        0.15 * ratings.speed +
        0.1 * ratings.threePoint;
      break;
  }
  const overall = player.summaryRatings.overallRating;
  let score = skill * 0.72 + overall * 0.18 + positional * 14;
  if (timeline === 'full-tank' || timeline === 'soft-retool') {
    score += Math.max(0, 27 - player.age) * 1.15;
    score += Math.max(0, player.potentialOverall - overall) * 0.45;
    score -= Math.max(0, player.age - 28) * 1.4;
  } else if (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') {
    score += player.age >= 25 && player.age <= 33 ? 4 : 0;
    score -= player.age <= 20 ? 3 : 0;
  }
  if (gmPersonality === 'win-now-desperate') {
    score += overall * 0.06;
    if (player.age >= 26 && player.age <= 33) score += 3;
  } else if (gmPersonality === 'tank-commander') {
    score += player.age <= 24 ? 4 : 0;
  } else if (gmPersonality === 'analytics-lab') {
    score += (ratings.threePoint + ratings.perimeterDefense) * 0.02;
    score += player.age <= 25 ? 2 : 0;
  }
  return round1(score);
}

type SpecialistKind = 'shot-blocker' | 'microwave-scorer' | 'defensive-pest';

interface SpecialistCandidate {
  readonly player: HotSeatPlayer;
  readonly kind: SpecialistKind;
  readonly score: number;
}

function rotationCoreOf(roster: readonly HotSeatPlayer[]): HotSeatPlayer[] {
  return [...roster]
    .sort(
      (left, right) =>
        minutesBaselineOf(right) - minutesBaselineOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 8);
}

function focusMetricsForPlayer(player: HotSeatPlayer): Record<HotSeatTrainingFocus, number> & {
  turnoverRate: number;
  postUpRate: number;
  isolationRate: number;
  transitionRate: number;
} {
  const r = player.detailedRatings;
  return {
    shooting: (r.threePoint + r.midrange + r.freeThrow) / 3,
    defense: (r.perimeterDefense + r.interiorDefense + r.defensiveIq + r.steal + r.block) / 5,
    playmaking: (r.ballHandling + r.passing + r.offensiveIq) / 3,
    rebounding: (r.offensiveRebound + r.defensiveRebound) / 2,
    athleticism: (r.speed + r.vertical + r.strength) / 3,
    iq: (r.offensiveIq + r.defensiveIq) / 2,
    turnoverRate: player.tendencies.turnoverRate,
    postUpRate: player.tendencies.postUpRate,
    isolationRate: player.tendencies.isolationRate,
    transitionRate: player.tendencies.transitionRate,
  };
}

interface FocusLeagueProfile {
  readonly mean: Record<HotSeatTrainingFocus, number>;
  readonly sd: Record<HotSeatTrainingFocus, number>;
  readonly tendencyMean: {
    readonly turnoverRate: number;
    readonly postUpRate: number;
    readonly isolationRate: number;
    readonly transitionRate: number;
  };
}

function buildFocusLeagueProfile(initialState: HotSeatState): FocusLeagueProfile {
  const samples: Array<ReturnType<typeof focusMetricsForPlayer>> = [];
  for (const team of initialState.teams) {
    for (const player of rotationCoreOf(teamRoster(initialState, team.teamId))) {
      samples.push(focusMetricsForPlayer(player));
    }
  }
  const keys: readonly HotSeatTrainingFocus[] = [
    'shooting',
    'defense',
    'playmaking',
    'rebounding',
    'athleticism',
    'iq',
  ];
  const mean = {} as Record<HotSeatTrainingFocus, number>;
  const sd = {} as Record<HotSeatTrainingFocus, number>;
  for (const key of keys) {
    const values = samples.map((sample) => sample[key]);
    const average = meanOf(values);
    mean[key] = average;
    const variance = meanOf(values.map((value) => (value - average) ** 2));
    sd[key] = Math.max(1, Math.sqrt(variance));
  }
  return {
    mean,
    sd,
    tendencyMean: {
      turnoverRate: meanOf(samples.map((sample) => sample.turnoverRate)),
      postUpRate: meanOf(samples.map((sample) => sample.postUpRate)),
      isolationRate: meanOf(samples.map((sample) => sample.isolationRate)),
      transitionRate: meanOf(samples.map((sample) => sample.transitionRate)),
    },
  };
}

function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function chooseTrainingFocusForTeam(input: {
  readonly roster: readonly HotSeatPlayer[];
  readonly timeline: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly runSeed: string;
  readonly seasonYear: number;
  readonly teamId: string;
  readonly week: number;
  readonly profile: FocusLeagueProfile;
  readonly focusShares: Readonly<Record<HotSeatTrainingFocus, number>>;
}): HotSeatTrainingFocus {
  const rotation = rotationCoreOf(input.roster);
  if (rotation.length === 0) return 'defense';
  const keys: readonly HotSeatTrainingFocus[] = [
    'shooting',
    'defense',
    'playmaking',
    'rebounding',
    'athleticism',
    'iq',
  ];
  const metrics = rotation.map((player) => focusMetricsForPlayer(player));
  const avg = {} as Record<HotSeatTrainingFocus, number> & {
    turnoverRate: number;
    postUpRate: number;
    isolationRate: number;
    transitionRate: number;
  };
  for (const key of keys) avg[key] = meanOf(metrics.map((metric) => metric[key]));
  avg.turnoverRate = meanOf(metrics.map((metric) => metric.turnoverRate));
  avg.postUpRate = meanOf(metrics.map((metric) => metric.postUpRate));
  avg.isolationRate = meanOf(metrics.map((metric) => metric.isolationRate));
  avg.transitionRate = meanOf(metrics.map((metric) => metric.transitionRate));
  const scores = {} as Record<HotSeatTrainingFocus, number>;
  for (const key of keys) {
    const deficiency = (input.profile.mean[key] - avg[key]) / input.profile.sd[key];
    scores[key] = deficiency;
  }
  const avgAge = meanOf(rotation.map((player) => player.age));
  const youngGuards = rotation.filter(
    (player) =>
      player.age <= 24 &&
      (player.positions.playable.includes('PG') || player.positions.playable.includes('SG')),
  ).length;
  const turnoverHeavy = avg.turnoverRate >= input.profile.tendencyMean.turnoverRate * 1.03;
  if (youngGuards >= 2 && turnoverHeavy) scores.playmaking += 0.55;
  else if (turnoverHeavy) scores.playmaking += 0.25;
  const veteranTeam = avgAge >= 27.5;
  if (veteranTeam) scores.iq += 0.45;
  const halfCourtTeam =
    avg.postUpRate >= input.profile.tendencyMean.postUpRate ||
    avg.isolationRate >= input.profile.tendencyMean.isolationRate * 1.04 ||
    avg.transitionRate <= input.profile.tendencyMean.transitionRate * 0.92;
  if (avgAge >= 25.5 && halfCourtTeam) scores.iq += 0.32;
  const contenderLike =
    input.timeline === 'all-in-contender' || input.timeline === 'playoff-hopeful';
  if (avgAge <= 24.5) scores.athleticism += contenderLike ? 0.2 : 0.45;
  if (input.timeline === 'full-tank' || input.timeline === 'soft-retool') {
    scores.shooting += 0.25;
    scores.playmaking += 0.2;
    scores.athleticism += 0.22;
    scores.defense -= 0.05;
    scores.iq -= 0.08;
  } else if (input.timeline === 'all-in-contender') {
    scores.shooting += 0.32;
    scores.defense += 0.32;
    scores.iq += 0.42;
    scores.athleticism -= 0.2;
    scores.playmaking -= 0.05;
  } else if (input.timeline === 'playoff-hopeful') {
    scores.shooting += 0.24;
    scores.defense += 0.26;
    scores.iq += 0.34;
    scores.athleticism -= 0.12;
  }
  if (input.gmPersonality === 'tank-commander') {
    scores.shooting += 0.18;
    scores.athleticism += 0.12;
  } else if (input.gmPersonality === 'analytics-lab') {
    scores.playmaking += 0.08;
    scores.iq += 0.08;
  } else if (input.gmPersonality === 'win-now-desperate') {
    if (scores.defense > 0.15) scores.defense += 0.12;
    if (scores.iq > 0.15) scores.iq += 0.12;
  } else if (input.gmPersonality === 'chaos-gm') {
    const rng = createRng(
      `${input.runSeed}:chaos-focus:${String(input.seasonYear)}:${input.teamId}:${String(input.week)}`,
    );
    scores[rng.pick(keys)] += 0.35;
  }
  const fairShare = 1 / keys.length;
  for (const key of keys) {
    const overuse = Math.max(0, (input.focusShares[key] ?? 0) - fairShare);
    scores[key] -= overuse * 1.6;
  }
  let best: HotSeatTrainingFocus = keys[0] ?? 'defense';
  let bestScore = -Infinity;
  for (const key of keys) {
    if (scores[key] > bestScore + 1e-9) {
      best = key;
      bestScore = scores[key];
    }
  }
  return best;
}

function specialistCandidatesFor(players: readonly HotSeatPlayer[]): SpecialistCandidate[] {
  const candidates: SpecialistCandidate[] = [];
  for (const player of players) {
    const r = player.detailedRatings;
    if (canPlay(player.positions.playable, 'C') || canPlay(player.positions.playable, 'PF')) {
      const score =
        0.45 * r.block + 0.25 * r.interiorDefense + 0.18 * r.defensiveRebound + 0.12 * r.strength;
      if (score >= 52) {
        candidates.push({ player, kind: 'shot-blocker', score });
      }
    }
    if (
      canPlay(player.positions.playable, 'PG') ||
      canPlay(player.positions.playable, 'SG') ||
      canPlay(player.positions.playable, 'SF')
    ) {
      const usage = player.tendencies.usageRate;
      const microwave =
        0.35 * r.threePoint +
        0.22 * r.midrange +
        0.15 * r.freeThrow +
        0.13 * r.offensiveIq +
        0.15 * Math.min(40, usage);
      if (
        (usage >= 20 || (r.threePoint >= 72 && (r.ballHandling >= 68 || r.offensiveIq >= 70))) &&
        microwave >= 56
      ) {
        candidates.push({ player, kind: 'microwave-scorer', score: microwave });
      }
      const pest = 0.35 * r.steal + 0.3 * r.perimeterDefense + 0.2 * r.defensiveIq + 0.15 * r.speed;
      if ((r.steal >= 65 || r.perimeterDefense >= 68) && pest >= 54) {
        candidates.push({ player, kind: 'defensive-pest', score: pest });
      }
    }
  }
  return candidates.sort(
    (left, right) =>
      right.score +
        right.player.summaryRatings.overallRating * 0.12 -
        (left.score + left.player.summaryRatings.overallRating * 0.12) ||
      compareIds(left.player.playerId, right.player.playerId),
  );
}

const BLOOD_RIVAL_PAIRS: ReadonlySet<string> = new Set(
  [
    ['lakers', 'celtics'],
    ['knicks', 'nets'],
    ['clippers', 'lakers'],
    ['warriors', 'cavaliers'],
    ['warriors', 'lakers'],
    ['celtics', 'sixers'],
    ['heat', 'knicks'],
    ['bulls', 'pistons'],
    ['spurs', 'rockets'],
    ['mavericks', 'spurs'],
    ['suns', 'spurs'],
    ['bucks', 'bulls'],
  ].map(([first, second]) => [first, second].sort().join('|')),
);

function areBloodRivals(leftTeamId: string, rightTeamId: string): boolean {
  return BLOOD_RIVAL_PAIRS.has([leftTeamId, rightTeamId].sort().join('|'));
}

function talentScoreOf(roster: readonly HotSeatPlayer[]): number {
  const overalls = roster
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left);
  const top5 = mean(overalls.slice(0, 5));
  const depth = mean(overalls.slice(5, Math.min(10, overalls.length)));
  const young = roster
    .filter((player) => player.age <= 23)
    .reduce((best, player) => Math.max(best, player.potentialOverall), 0);
  return 0.72 * top5 + 0.2 * (depth || top5) + 0.08 * (young || top5);
}

function timelineCountsFor(teamCount: number): {
  contender: number;
  hopeful: number;
  stuck: number;
  retool: number;
  tank: number;
} {
  const counts = {
    contender: Math.max(1, Math.round(teamCount * 0.17)),
    hopeful: Math.max(1, Math.round(teamCount * 0.27)),
    stuck: Math.max(1, Math.round(teamCount * 0.23)),
    retool: Math.max(1, Math.round(teamCount * 0.17)),
    tank: Math.max(1, Math.round(teamCount * 0.16)),
  };
  const keys: Array<keyof typeof counts> = ['hopeful', 'stuck', 'retool', 'contender', 'tank'];
  let total = counts.contender + counts.hopeful + counts.stuck + counts.retool + counts.tank;
  let cursor = 0;
  while (total > teamCount) {
    const key = keys[cursor % keys.length] ?? 'hopeful';
    if (counts[key] > 1) {
      counts[key] -= 1;
      total -= 1;
    }
    cursor += 1;
    if (cursor > 100) break;
  }
  cursor = 0;
  while (total < teamCount) {
    const key = keys[cursor % keys.length] ?? 'hopeful';
    counts[key] += 1;
    total += 1;
    cursor += 1;
  }
  return counts;
}

function tierForRank(
  rank: number,
  counts: ReturnType<typeof timelineCountsFor>,
): HotSeatTeamTimeline {
  if (rank <= counts.contender) return 'all-in-contender';
  if (rank <= counts.contender + counts.hopeful) return 'playoff-hopeful';
  if (rank <= counts.contender + counts.hopeful + counts.stuck) return 'stuck-in-the-middle';
  if (rank <= counts.contender + counts.hopeful + counts.stuck + counts.retool) {
    return 'soft-retool';
  }
  return 'full-tank';
}

function rankRangeForTier(
  timeline: HotSeatTeamTimeline,
  counts: ReturnType<typeof timelineCountsFor>,
): { min: number; max: number } {
  const contenderMin = 1;
  const contenderMax = counts.contender;
  const hopefulMin = contenderMax + 1;
  const hopefulMax = hopefulMin + counts.hopeful - 1;
  const stuckMin = hopefulMax + 1;
  const stuckMax = stuckMin + counts.stuck - 1;
  const retoolMin = stuckMax + 1;
  const retoolMax = retoolMin + counts.retool - 1;
  switch (timeline) {
    case 'all-in-contender':
      return { min: contenderMin, max: contenderMax };
    case 'playoff-hopeful':
      return { min: hopefulMin, max: hopefulMax };
    case 'stuck-in-the-middle':
      return { min: stuckMin, max: stuckMax };
    case 'soft-retool':
      return { min: retoolMin, max: retoolMax };
    case 'full-tank':
      return { min: retoolMax + 1, max: retoolMax + counts.tank };
  }
}

function timelineIndex(timeline: HotSeatTeamTimeline): number {
  return HOT_SEAT_TEAM_TIMELINES.indexOf(timeline);
}

function tradeWindowForSlot(
  slot: number,
  deadline: number,
): 'early' | 'ramp-up' | 'deadline-week' | 'deadline-day' {
  if (slot >= deadline) return 'deadline-day';
  if (slot >= deadline - 6) return 'deadline-week';
  if (slot >= deadline - 12) return 'ramp-up';
  return 'early';
}

function tradeCheckpointSlots(deadline: number): readonly number[] {
  const slots = new Set<number>([28, deadline - 12, deadline - 9, deadline - 6]);
  for (let slot = deadline - 4; slot <= deadline; slot += 1) slots.add(slot);
  return [...slots].filter((slot) => slot >= 1 && slot <= deadline).sort((a, b) => a - b);
}

function teamRecordFromGames(
  state: HotSeatState,
  teamId: string,
): { wins: number; losses: number } {
  let wins = 0;
  let losses = 0;
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    if (game.homeTeamId === teamId) {
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === teamId) {
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

function recentFormByTeam(state: HotSeatState): Map<string, { wins: number; games: number }> {
  const byTeam = new Map<string, Array<{ slot: number; dayOffset: number; won: boolean }>>();
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    const homeWon = game.homePoints > game.awayPoints;
    const entries: Array<[string, boolean]> = [
      [game.homeTeamId, homeWon],
      [game.awayTeamId, !homeWon],
    ];
    for (const [teamId, won] of entries) {
      const list = byTeam.get(teamId) ?? [];
      list.push({ slot: game.slot, dayOffset: game.dayOffset, won });
      byTeam.set(teamId, list);
    }
  }
  const form = new Map<string, { wins: number; games: number }>();
  for (const [teamId, games] of byTeam) {
    games.sort((left, right) => left.slot - right.slot || left.dayOffset - right.dayOffset);
    const window = games.slice(-10);
    form.set(teamId, {
      wins: window.filter((game) => game.won).length,
      games: window.length,
    });
  }
  return form;
}

function isYoungCorePlayer(player: HotSeatPlayer): boolean {
  const overall = player.summaryRatings.overallRating;
  return (
    overall >= 82 || (player.age <= 23 && (overall >= 78 || player.potentialOverall - overall >= 8))
  );
}

function playerSnapshot(player: HotSeatPlayer): HotSeatExperimentPlayerSnapshot {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    age: player.age,
    overall: Math.round(player.summaryRatings.overallRating),
    role: classifyHotSeatPlayerRole(player),
  };
}

function findPlayerByName(state: HotSeatState, displayName: string): HotSeatPlayer | undefined {
  return (
    state.players.find((player) => player.displayName === displayName) ??
    state.freeAgentPlayers.find((player) => player.displayName === displayName)
  );
}

function teamNeedRole(roster: readonly HotSeatPlayer[]): HotSeatPlayerRole {
  const countAt = (position: string): number =>
    roster.filter((player) => player.positions.primary === position).length;
  if (countAt('PG') === 0) return 'ballhandler';
  if (countAt('C') === 0) return 'rim-protector';
  if (countAt('SF') + countAt('SG') <= 3) return 'wing-shooter';
  if (countAt('PF') + countAt('C') <= 3) return 'glass-cleaner';
  const first = roster[0];
  return first === undefined ? 'wing-shooter' : classifyHotSeatPlayerRole(first);
}

function describeReturn(
  incomingPlayers: readonly HotSeatExperimentPlayerSnapshot[],
  incomingAssets: readonly string[],
): string {
  const parts: string[] = [];
  for (const asset of incomingAssets) parts.push(asset);
  for (const player of incomingPlayers) {
    parts.push(
      `${player.displayName}${player.age === null ? '' : ` (${String(player.age)}, ${String(player.overall ?? 0)} OVR)`}`,
    );
  }
  if (parts.length === 0) return 'no return';
  return (
    parts.slice(0, 4).join(' + ') + (parts.length > 4 ? ` + ${String(parts.length - 4)} more` : '')
  );
}

function proposalKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides.map((side) => ({
      teamId: side.teamId,
      players: [...side.playerIds].sort(),
      assets: [...side.assetIds].sort(),
    })),
  );
}

export function createHotSeatAiExperiment(
  options: CreateHotSeatAiExperimentOptions,
): HotSeatAiExperimentRuntime {
  const { initialState, mode } = options;
  const includeUserTeamAsAi = options.includeUserTeamAsAi !== false;
  const persistSnapshot = options.persistSnapshot === true;
  const resumeSnapshot =
    options.snapshot !== undefined &&
    options.snapshot !== null &&
    options.snapshot.version === 1 &&
    options.snapshot.seasonYear === initialState.seasonYear
      ? options.snapshot
      : null;
  const flags: HotSeatLivingAiFlags =
    mode === 'living'
      ? {
          rotations: options.flags?.rotations ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.rotations,
          rest: options.flags?.rest ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.rest,
          training: options.flags?.training ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.training,
          injuryCover: options.flags?.injuryCover ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.injuryCover,
          pivots: options.flags?.pivots ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.pivots,
          trades: options.flags?.trades ?? DEFAULT_HOT_SEAT_LIVING_AI_FLAGS.trades,
        }
      : {
          rotations: false,
          rest: false,
          training: false,
          injuryCover: false,
          pivots: false,
          trades: false,
        };

  const initialTeams = [...initialState.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  );
  const initialTalent = initialTeams.map((team) => {
    let score = talentScoreOf(teamRoster(initialState, team.teamId));
    if (team.gmPersonality === 'win-now-desperate') score += 2.5;
    else if (team.gmPersonality === 'tank-commander') score -= 2.5;
    else if (team.gmPersonality === 'chaos-gm') {
      score += createRng(`${initialState.runSeed}:base-timeline:${team.teamId}`).next() * 3 - 1.5;
    }
    return { teamId: team.teamId, score };
  });
  initialTalent.sort(
    (left, right) => right.score - left.score || compareIds(left.teamId, right.teamId),
  );
  const initialTalentRanks = new Map<string, number>();
  initialTalent.forEach((entry, index) => initialTalentRanks.set(entry.teamId, index + 1));
  const teamCount = initialTeams.length;
  const baseCounts = timelineCountsFor(teamCount);
  const baseTimelines = new Map<string, HotSeatTeamTimeline>();
  for (const [teamId, rank] of initialTalentRanks) {
    baseTimelines.set(teamId, tierForRank(rank, baseCounts));
  }
  if (resumeSnapshot !== null) {
    initialTalentRanks.clear();
    for (const entry of resumeSnapshot.initialTalentRanks) {
      initialTalentRanks.set(entry.teamId, entry.rank);
    }
    baseTimelines.clear();
    for (const entry of resumeSnapshot.baseTimelines) {
      baseTimelines.set(entry.teamId, entry.timeline);
    }
  }
  const initialRankPct = (teamId: string): number => {
    const rank = initialTalentRanks.get(teamId) ?? teamCount;
    if (teamCount <= 1) return 1;
    return 1 - (rank - 1) / (teamCount - 1);
  };

  const log: HotSeatExperimentLog = {
    signings: [],
    callups: [],
    rests: [],
    trades: [],
    timelinePivots: [],
    trainingChanges: [],
    trainingCounters: {
      teamSlotsByIntensity: { light: 0, standard: 0, heavy: 0 },
      teamSlotsByFocus: {
        shooting: 0,
        defense: 0,
        playmaking: 0,
        rebounding: 0,
        athleticism: 0,
        iq: 0,
      },
    },
    bossFightGames: 0,
    bossUpsets: 0,
    repeatCallups: 0,
  };

  let focusLeagueProfile = buildFocusLeagueProfile(initialState);
  if (resumeSnapshot !== null) focusLeagueProfile = resumeSnapshot.focusProfile;
  const signedPlayerIds = new Set<string>();
  const callupCountByPlayer = new Map<string, number>();
  let bossTeams = new Set<string>();
  const bossOpponentByTeam = new Map<string, string>();
  const bossPairsBySlot = new Map<number, Array<{ bossTeamId: string; rivalTeamId: string }>>();
  const plans = new Map<string, HotSeatTeamSeasonPlan>();
  const lastTimelineChangeSlot = new Map<string, number>();
  const lastTrainingKey = new Map<string, string>();
  const coveredInjuries = new Map<string, Set<string>>();
  const replacementForInjury = new Map<string, Map<string, string>>();
  const lastRestSlotByPlayer = new Map<string, number>();
  const tradePairs = new Set<string>();
  const proposalKeys = new Set<string>();
  const acquiredPlayerIds = new Set<string>();
  const teamTradeCounts = new Map<string, number>();
  const seenTransactions = new Set<string>(
    initialState.leagueTransactions.map((t) => t.transactionId),
  );
  const deadline = initialState.header.tradeDeadlineSlot;
  const checkpoints = new Set(tradeCheckpointSlots(deadline));
  const timelineReviewSlots = new Set<number>([
    1,
    14,
    28,
    Math.max(29, deadline - 12),
    Math.max(30, deadline - 6),
    deadline,
  ]);
  let seasonTradeCount = 0;
  const fixturesBySlot = new Map<number, SeasonScheduleGame[]>();
  for (const game of buildRoundRobinSeasonSchedule({
    teams: initialState.teams,
    runSeed: hotSeatScheduleSeed(initialState.runSeed, initialState.seasonYear),
    slots: 82,
    gameIdPrefix: 'hs',
  }).games) {
    const list = fixturesBySlot.get(game.slot);
    if (list === undefined) fixturesBySlot.set(game.slot, [game]);
    else list.push(game);
  }
  if (resumeSnapshot !== null) {
    plans.clear();
    for (const plan of resumeSnapshot.plans) plans.set(plan.teamId, plan);
    signedPlayerIds.clear();
    for (const playerId of resumeSnapshot.signedPlayerIds) signedPlayerIds.add(playerId);
    callupCountByPlayer.clear();
    for (const entry of resumeSnapshot.callupCounts) {
      callupCountByPlayer.set(entry.playerId, entry.count);
    }
    coveredInjuries.clear();
    for (const entry of resumeSnapshot.coveredInjuries) {
      coveredInjuries.set(entry.teamId, new Set(entry.playerIds));
    }
    replacementForInjury.clear();
    for (const entry of resumeSnapshot.replacementForInjury) {
      replacementForInjury.set(entry.teamId, new Map(entry.pairs));
    }
    lastRestSlotByPlayer.clear();
    for (const entry of resumeSnapshot.lastRestSlots) {
      lastRestSlotByPlayer.set(entry.playerId, entry.slot);
    }
    tradePairs.clear();
    for (const pair of resumeSnapshot.tradePairs) tradePairs.add(pair);
    proposalKeys.clear();
    for (const key of resumeSnapshot.proposalKeys) proposalKeys.add(key);
    acquiredPlayerIds.clear();
    for (const playerId of resumeSnapshot.acquiredPlayerIds) acquiredPlayerIds.add(playerId);
    teamTradeCounts.clear();
    for (const entry of resumeSnapshot.teamTradeCounts) {
      teamTradeCounts.set(entry.teamId, entry.count);
    }
    seasonTradeCount = resumeSnapshot.seasonTradeCount;
    lastTimelineChangeSlot.clear();
    for (const entry of resumeSnapshot.lastTimelineChangeSlots) {
      lastTimelineChangeSlot.set(entry.teamId, entry.slot);
    }
    lastTrainingKey.clear();
    for (const entry of resumeSnapshot.lastTrainingKeys) {
      lastTrainingKey.set(entry.teamId, entry.key);
    }
  }
  const buildSnapshot = (seasonYear: number): HotSeatLivingAiSnapshot => ({
    version: 1,
    seasonYear,
    baseTimelines: [...baseTimelines.entries()].map(([teamId, timeline]) => ({
      teamId,
      timeline,
    })),
    initialTalentRanks: [...initialTalentRanks.entries()].map(([teamId, rank]) => ({
      teamId,
      rank,
    })),
    focusProfile: focusLeagueProfile,
    plans: [...plans.values()],
    signedPlayerIds: [...signedPlayerIds],
    callupCounts: [...callupCountByPlayer.entries()].map(([playerId, count]) => ({
      playerId,
      count,
    })),
    coveredInjuries: [...coveredInjuries.entries()].map(([teamId, playerIds]) => ({
      teamId,
      playerIds: [...playerIds],
    })),
    replacementForInjury: [...replacementForInjury.entries()].map(([teamId, pairs]) => ({
      teamId,
      pairs: [...pairs.entries()],
    })),
    lastRestSlots: [...lastRestSlotByPlayer.entries()].map(([playerId, slot]) => ({
      playerId,
      slot,
    })),
    tradePairs: [...tradePairs],
    proposalKeys: [...proposalKeys],
    acquiredPlayerIds: [...acquiredPlayerIds],
    teamTradeCounts: [...teamTradeCounts.entries()].map(([teamId, count]) => ({
      teamId,
      count,
    })),
    seasonTradeCount,
    lastTimelineChangeSlots: [...lastTimelineChangeSlot.entries()].map(([teamId, slot]) => ({
      teamId,
      slot,
    })),
    lastTrainingKeys: [...lastTrainingKey.entries()].map(([teamId, key]) => ({
      teamId,
      key,
    })),
  });
  const persistStateSnapshot = (state: HotSeatState): void => {
    if (!persistSnapshot) return;
    state.livingAi = buildSnapshot(state.seasonYear);
  };

  const ensureCoveredSet = (teamId: string): Set<string> => {
    let set = coveredInjuries.get(teamId);
    if (set === undefined) {
      set = new Set<string>();
      coveredInjuries.set(teamId, set);
    }
    return set;
  };

  const addReplacement = (
    teamId: string,
    injuredPlayerId: string,
    replacementPlayerId: string,
  ): void => {
    let map = replacementForInjury.get(teamId);
    if (map === undefined) {
      map = new Map<string, string>();
      replacementForInjury.set(teamId, map);
    }
    map.set(injuredPlayerId, replacementPlayerId);
  };

  const cleanInjuryTracking = (state: HotSeatState): void => {
    for (const [teamId, set] of [...coveredInjuries.entries()]) {
      for (const playerId of [...set]) {
        const player = state.players.find(
          (entry) => entry.playerId === playerId && entry.teamId === teamId,
        );
        const health = injuryEntry(state, teamId, playerId);
        if (player === undefined || (health?.injuryGamesRemaining ?? 0) <= 0) {
          set.delete(playerId);
        }
      }
    }
    for (const [teamId, map] of [...replacementForInjury.entries()]) {
      for (const [injuredId, replacementId] of [...map.entries()]) {
        const injured = state.players.find(
          (entry) => entry.playerId === injuredId && entry.teamId === teamId,
        );
        const replacement = state.players.find(
          (entry) => entry.playerId === replacementId && entry.teamId === teamId,
        );
        const health = injuryEntry(state, teamId, injuredId);
        if (
          injured === undefined ||
          replacement === undefined ||
          (health?.injuryGamesRemaining ?? 0) <= 0
        ) {
          map.delete(injuredId);
        }
      }
    }
  };

  const keyInjuriesForTeam = (
    state: HotSeatState,
    teamId: string,
  ): Array<{
    player: HotSeatPlayer;
    gamesOut: number;
    label: string | null;
    rank: number;
  }> => {
    const ranked = sortedByOverall(teamRoster(state, teamId));
    const keyIds = new Set<string>();
    ranked.slice(0, 5).forEach((player) => keyIds.add(player.playerId));
    ranked
      .filter((player) => player.summaryRatings.overallRating >= 84)
      .forEach((player) => keyIds.add(player.playerId));
    const keyInjuries: Array<{
      player: HotSeatPlayer;
      gamesOut: number;
      label: string | null;
      rank: number;
    }> = [];
    ranked.forEach((player, index) => {
      if (!keyIds.has(player.playerId)) return;
      const health = injuryEntry(state, teamId, player.playerId);
      if (health === undefined) return;
      const gamesOut = health.injuryGamesRemaining ?? 0;
      if (gamesOut < 3) return;
      keyInjuries.push({
        player,
        gamesOut,
        label: health.injuryLabel ?? null,
        rank: index + 1,
      });
    });
    return keyInjuries.sort(
      (left, right) =>
        right.gamesOut - left.gamesOut ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    );
  };

  const signFreeAgent = (
    state: HotSeatState,
    teamId: string,
    candidate: HotSeatPlayer,
  ): { player: HotSeatPlayer; salaryDollars: number; years: number } | null => {
    try {
      const outcome = signFreeAgentToTeam({
        state,
        teamId,
        playerId: candidate.playerId,
        contractKind: 'standard-minimum',
        years: 1,
      });
      const signed = state.players.find((player) => player.playerId === candidate.playerId);
      if (signed === undefined) return null;
      return {
        player: signed,
        salaryDollars: outcome.salaryDollars,
        years: outcome.yearsRemaining,
      };
    } catch {
      return null;
    }
  };

  const makeRoomForSigning = (
    state: HotSeatState,
    teamId: string,
    slot: number,
  ): HotSeatPlayer | null => {
    if (rosterCountsForTeam(state, teamId).standardSlotsUsed < HOT_SEAT_MAX_ROSTER_SIZE) {
      return null;
    }
    const roster = teamRoster(state, teamId);
    const ranked = sortedByOverall(roster);
    const protectedIds = new Set(ranked.slice(0, 7).map((player) => player.playerId));
    const candidates = roster
      .filter((player) => !protectedIds.has(player.playerId))
      .filter(
        (player) => (injuryEntry(state, teamId, player.playerId)?.injuryGamesRemaining ?? 0) <= 0,
      )
      .sort((left, right) => {
        const keepScore = (player: HotSeatPlayer): number =>
          player.summaryRatings.overallRating +
          (player.age <= 23 ? 8 : 0) +
          Math.max(0, player.potentialOverall - player.summaryRatings.overallRating) * 0.4;
        return (
          keepScore(left) - keepScore(right) ||
          right.age - left.age ||
          compareIds(left.playerId, right.playerId)
        );
      });
    const waive = candidates[0];
    if (waive === undefined) return null;
    try {
      waivePlayerFromTeam({
        state,
        teamId,
        playerId: waive.playerId,
        negotiated: false,
      });
      void slot;
      return waive;
    } catch {
      return null;
    }
  };

  const refreshPlans = (state: HotSeatState, slot: number): void => {
    if (mode !== 'living') return;
    const teams = [...state.teams]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .filter((team) => includeUserTeamAsAi || team.teamId !== state.userTeamId);
    const standings = computeHotSeatStandings(state);
    const rowByTeam = new Map(
      [...standings.east, ...standings.west].map((row) => [row.teamId, row] as const),
    );
    const recent = recentFormByTeam(state);
    const currentTalents = teams.map((team) => ({
      teamId: team.teamId,
      score: talentScoreOf(teamRoster(state, team.teamId)),
    }));
    currentTalents.sort(
      (left, right) => right.score - left.score || compareIds(left.teamId, right.teamId),
    );
    const currentRank = new Map<string, number>();
    currentTalents.forEach((entry, index) => currentRank.set(entry.teamId, index + 1));
    const currentPct = (teamId: string): number => {
      const rank = currentRank.get(teamId) ?? teams.length;
      if (teams.length <= 1) return 1;
      return 1 - (rank - 1) / (teams.length - 1);
    };
    const week = Math.floor((slot - 1) / 7);
    const outlookRows: Array<{
      teamId: string;
      outlook: number;
      healthPenalty: number;
      wins: number;
      losses: number;
      winPct: number;
      last10Pct: number;
      seed: number;
      qualified: boolean;
      starInjury: { name: string; gamesOut: number } | null;
      reasonBase: string;
    }> = [];

    for (const team of teams) {
      const roster = teamRoster(state, team.teamId);
      const row = rowByTeam.get(team.teamId);
      const wins = row?.wins ?? 0;
      const losses = row?.losses ?? 0;
      const games = wins + losses;
      const winPct = games === 0 ? 0 : wins / games;
      const pointDiffPerGame = games === 0 ? 0 : (row?.pointDifferential ?? 0) / games;
      const form = recent.get(team.teamId) ?? { wins: 0, games: 0 };
      const last10Pct = form.games === 0 ? 0.5 : form.wins / form.games;
      const recordWeight = Math.min(1, games / 12);
      const rawPerformance = clamp(
        0.5 +
          (winPct - 0.5) * 0.9 +
          clamp(pointDiffPerGame / 10, -1.2, 1.2) * 0.08 +
          (last10Pct - 0.5) * 0.14,
        0,
        1,
      );
      const performance = 0.5 * (1 - recordWeight) + rawPerformance * recordWeight;

      let healthPenalty = 0;
      let starInjury: { name: string; gamesOut: number } | null = null;
      const topThree = sortedByOverall(roster).slice(0, 3);
      for (const player of topThree) {
        if (player.summaryRatings.overallRating < 78) continue;
        const health = injuryEntry(state, team.teamId, player.playerId);
        const gamesOut = health?.injuryGamesRemaining ?? 0;
        if (gamesOut <= 0) continue;
        healthPenalty += Math.min(0.09, 0.0035 * Math.min(gamesOut, 26));
        if (
          player.summaryRatings.overallRating >= 82 &&
          gamesOut >= 8 &&
          (starInjury === null || gamesOut > starInjury.gamesOut)
        ) {
          starInjury = { name: player.displayName, gamesOut };
        }
      }
      healthPenalty = Math.min(0.2, healthPenalty);
      const sortedRoster = sortedByOverall(roster);
      const rotationSlice = sortedRoster.slice(0, Math.min(7, sortedRoster.length));
      const avgAge = mean(rotationSlice.map((player) => player.age));
      let ageBias = 0;
      if (avgAge <= 24.5 && winPct < 0.45) ageBias -= 0.03;
      if (avgAge >= 27.5 && winPct > 0.55) ageBias += 0.02;
      let personalityBias = 0;
      if (team.gmPersonality === 'win-now-desperate') personalityBias += 0.05;
      else if (team.gmPersonality === 'tank-commander') personalityBias -= 0.1;
      else if (team.gmPersonality === 'chaos-gm') {
        const chaosRng = createRng(
          `${state.runSeed}:chaos-outlook:${String(state.seasonYear)}:${team.teamId}:${String(week)}`,
        );
        personalityBias += chaosRng.next() * 0.16 - 0.08;
      }
      const outlook =
        0.3 * initialRankPct(team.teamId) +
        0.25 * currentPct(team.teamId) +
        0.45 * performance -
        healthPenalty +
        ageBias +
        personalityBias;
      outlookRows.push({
        teamId: team.teamId,
        outlook,
        healthPenalty,
        wins,
        losses,
        winPct,
        last10Pct,
        seed: row?.seed ?? 99,
        qualified: row?.qualified ?? false,
        starInjury,
        reasonBase: `${String(wins)}-${String(losses)}`,
      });
    }

    const sortedOutlook = [...outlookRows].sort(
      (left, right) => right.outlook - left.outlook || compareIds(left.teamId, right.teamId),
    );
    const counts = timelineCountsFor(teams.length);
    const focusCounts: Record<HotSeatTrainingFocus, number> = {
      shooting: 0,
      defense: 0,
      playmaking: 0,
      rebounding: 0,
      athleticism: 0,
      iq: 0,
    };
    let focusPlanCount = 0;
    if (flags.training) {
      for (const existing of plans.values()) {
        if (existing.trainingFocus === null) continue;
        focusCounts[existing.trainingFocus] += 1;
        focusPlanCount += 1;
      }
    }
    for (let index = 0; index < sortedOutlook.length; index += 1) {
      const row = sortedOutlook[index];
      if (row === undefined) continue;
      const rank = index + 1;
      const targetTimeline = tierForRank(rank, counts);
      const previous = plans.get(row.teamId);
      const previousTimeline =
        previous?.timeline ?? baseTimelines.get(row.teamId) ?? targetTimeline;
      const team = teams.find((entry) => entry.teamId === row.teamId);
      if (team === undefined) continue;
      const gm = team.gmPersonality;
      const lastChange = lastTimelineChangeSlot.get(row.teamId) ?? 0;
      const tierDelta = Math.abs(timelineIndex(targetTimeline) - timelineIndex(previousTimeline));
      const reviewSlot = timelineReviewSlots.has(slot);
      const injuryTrigger =
        previous !== undefined && row.healthPenalty >= 0.06 && slot - lastChange >= 8;
      const collapseTrigger =
        previous !== undefined &&
        row.wins + row.losses >= 20 &&
        ((timelineIndex(previousTimeline) <= 1 &&
          row.winPct <= 0.38 &&
          timelineIndex(targetTimeline) > timelineIndex(previousTimeline)) ||
          (timelineIndex(previousTimeline) >= 3 &&
            row.winPct >= 0.62 &&
            timelineIndex(targetTimeline) < timelineIndex(previousTimeline)));
      const previousIndex = timelineIndex(previousTimeline);
      const targetIndex = timelineIndex(targetTimeline);
      const currentRange = rankRangeForTier(previousTimeline, counts);
      const crossedWithMargin =
        targetIndex > previousIndex ? rank >= currentRange.max + 2 : rank <= currentRange.min - 2;
      const canPivot =
        previous === undefined ||
        tierDelta >= 2 ||
        injuryTrigger ||
        collapseTrigger ||
        (reviewSlot && crossedWithMargin);
      let timeline = previousTimeline;
      let changed = false;
      if (flags.pivots) {
        if (previous === undefined) {
          timeline = baseTimelines.get(row.teamId) ?? targetTimeline;
        } else if (canPivot && targetTimeline !== previousTimeline) {
          timeline = targetTimeline;
          changed = true;
        }
      } else {
        timeline = baseTimelines.get(row.teamId) ?? targetTimeline;
      }
      if (previous === undefined) {
        lastTimelineChangeSlot.set(row.teamId, slot);
      }
      if (changed) {
        lastTimelineChangeSlot.set(row.teamId, slot);
        const direction = timelineIndex(timeline) > timelineIndex(previousTimeline) ? 'down' : 'up';
        let why: string;
        if (direction === 'down') {
          if (row.starInjury !== null) {
            why = `Star injury (${row.starInjury.name} out ${String(row.starInjury.gamesOut)}G) forces ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]} reassessment`;
          } else if (row.wins + row.losses >= 10 && row.winPct < 0.45) {
            why = `Record collapse (${row.reasonBase}) pivots to ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          } else if (gm === 'chaos-gm') {
            why = `Chaos GM volatility swings outlook to ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          } else {
            why = `Falls out of the race; pivots from ${HOT_SEAT_TEAM_TIMELINE_LABELS[previousTimeline]} to ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          }
        } else {
          if (row.wins + row.losses >= 10 && row.winPct >= 0.55) {
            why = `Surge (${row.reasonBase}) lifts outlook to ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          } else if (gm === 'win-now-desperate') {
            why = `Win-Now Desperate pushes in: ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          } else {
            why = `Outlook climbs from ${HOT_SEAT_TEAM_TIMELINE_LABELS[previousTimeline]} to ${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]}`;
          }
        }
        log.timelinePivots.push({
          kind: 'timeline-pivot',
          arm: 'living',
          slot,
          teamId: row.teamId,
          teamName: team.displayName,
          from: previousTimeline,
          to: timeline,
          gmPersonality: gm,
          wins: row.wins,
          losses: row.losses,
          why,
        });
      }

      const roster = teamRoster(state, row.teamId);
      const rosterSorted = sortedByOverall(roster);
      const rotationPlayers = rosterSorted.slice(0, Math.min(8, rosterSorted.length));
      const fatigues = rotationPlayers.map((player) => {
        const health = injuryEntry(state, row.teamId, player.playerId);
        return health?.fatigue ?? 0;
      });
      const avgFatigue = mean(fatigues);
      const avgAge = mean(rotationPlayers.map((player) => player.age));
      const highFatigueCount = fatigues.filter((value) => value >= 60).length;
      const injuredRotationCount = rotationPlayers.filter(
        (player) =>
          (injuryEntry(state, row.teamId, player.playerId)?.injuryGamesRemaining ?? 0) > 0,
      ).length;
      const taxed = avgFatigue >= 44 || highFatigueCount >= 2 || injuredRotationCount >= 3;
      const freshForHeavy = avgFatigue < 34 && injuredRotationCount === 0;
      const contenderLike = timeline === 'all-in-contender' || timeline === 'playoff-hopeful';
      const agingCore =
        avgAge >= 27 ||
        rotationPlayers
          .slice(0, 4)
          .some((player) => player.age >= 30 && player.summaryRatings.overallRating >= 76);
      const earlyRamp =
        slot <= 8 && freshForHeavy && avgAge <= 26.5 && !(contenderLike && agingCore);
      const playoffSafe =
        contenderLike && row.qualified && row.seed <= 6 && row.winPct >= 0.57 && slot >= 40;
      const contenderMaintenance = contenderLike && agingCore;
      let intensity: HotSeatTrainingIntensity = 'standard';
      if (flags.training) {
        if (taxed) {
          intensity = 'light';
        } else if (earlyRamp) {
          intensity = 'heavy';
        } else if (contenderLike) {
          intensity = contenderMaintenance || playoffSafe ? 'light' : 'standard';
        } else if (timeline === 'full-tank') {
          intensity = slot <= 40 && freshForHeavy ? 'heavy' : 'standard';
        } else if (timeline === 'soft-retool') {
          intensity = avgAge <= 24 && slot <= 32 && freshForHeavy ? 'heavy' : 'standard';
        } else {
          intensity = 'standard';
        }
        if (gm === 'analytics-lab' && taxed) intensity = 'light';
        if (gm === 'chaos-gm' && !taxed) {
          const chaosTraining = createRng(
            `${state.runSeed}:chaos-training:${String(state.seasonYear)}:${row.teamId}:${String(week)}`,
          );
          const roll = chaosTraining.next();
          if (
            timeline === 'full-tank' ||
            timeline === 'soft-retool' ||
            timeline === 'stuck-in-the-middle'
          ) {
            if (roll < 0.2) intensity = 'heavy';
            else if (roll < 0.4) intensity = 'light';
          } else if (roll < 0.25) {
            intensity = 'light';
          }
        }
      }
      let focus: HotSeatTrainingFocus | null = null;
      if (flags.training) {
        if (previous !== undefined && previous.trainingFocus !== null) {
          focusCounts[previous.trainingFocus] = Math.max(
            0,
            focusCounts[previous.trainingFocus] - 1,
          );
          focusPlanCount = Math.max(0, focusPlanCount - 1);
        }
        const focusShares = {} as Record<HotSeatTrainingFocus, number>;
        for (const key of Object.keys(focusCounts) as HotSeatTrainingFocus[]) {
          focusShares[key] = focusPlanCount === 0 ? 0 : focusCounts[key] / focusPlanCount;
        }
        focus = chooseTrainingFocusForTeam({
          roster,
          timeline,
          gmPersonality: gm,
          runSeed: state.runSeed,
          seasonYear: state.seasonYear,
          teamId: row.teamId,
          week,
          profile: focusLeagueProfile,
          focusShares,
        });
        focusCounts[focus] += 1;
        focusPlanCount += 1;
      }
      let developmentPlayerId: string | null = null;
      if (
        flags.training &&
        (timeline === 'full-tank' ||
          timeline === 'soft-retool' ||
          timeline === 'stuck-in-the-middle')
      ) {
        const young = roster
          .filter(
            (player) =>
              player.age <= 23 &&
              (injuryEntry(state, row.teamId, player.playerId)?.injuryGamesRemaining ?? 0) === 0,
          )
          .sort(
            (left, right) =>
              right.potentialOverall - left.potentialOverall ||
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              compareIds(left.playerId, right.playerId),
          )[0];
        if (
          young !== undefined &&
          (timeline === 'full-tank' ||
            timeline === 'soft-retool' ||
            young.potentialOverall - young.summaryRatings.overallRating >= 6)
        ) {
          developmentPlayerId = young.playerId;
        }
      }
      const rotationSize = timeline === 'full-tank' ? 11 : 10;

      const seller =
        timeline === 'full-tank' ||
        timeline === 'soft-retool' ||
        (timeline === 'stuck-in-the-middle' && row.winPct < 0.47 && slot >= 24) ||
        (timeline === 'playoff-hopeful' && row.winPct < 0.42 && slot >= 30) ||
        (gm === 'chaos-gm' &&
          slot >= deadline - 6 &&
          timeline !== 'all-in-contender' &&
          createRng(
            `${state.runSeed}:chaos-seller:${String(state.seasonYear)}:${row.teamId}:${String(slot)}`,
          ).chance(0.22));
      const buyer =
        !seller &&
        (timeline === 'all-in-contender' ||
          (timeline === 'playoff-hopeful' &&
            (row.winPct >= 0.47 ||
              row.last10Pct >= 0.6 ||
              (slot >= deadline - 10 && row.winPct >= 0.45) ||
              (gm === 'win-now-desperate' && row.winPct >= 0.42) ||
              (gm === 'chaos-gm' && row.winPct >= 0.45))) ||
          (timeline === 'stuck-in-the-middle' &&
            (row.winPct >= 0.5 ||
              row.last10Pct >= 0.7 ||
              (slot >= deadline - 6 &&
                row.winPct >= 0.46 &&
                (gm === 'win-now-desperate' || gm === 'chaos-gm')))));

      const timelineReason =
        changed || previous === undefined
          ? `Ranked outlook ${row.outlook.toFixed(2)}; record ${row.reasonBase}`
          : (previous.timelineReason ?? `Ranked outlook ${row.outlook.toFixed(2)}`);
      const plan: HotSeatTeamSeasonPlan = {
        teamId: row.teamId,
        timeline,
        baseTimeline: baseTimelines.get(row.teamId) ?? timeline,
        timelineReason,
        gmPersonality: gm,
        trainingIntensity: intensity,
        trainingFocus: focus,
        developmentPlayerId,
        rotationSize,
        seller,
        buyer,
        wins: row.wins,
        losses: row.losses,
        winPct: row.winPct,
        last10Pct: row.last10Pct,
      };
      plans.set(row.teamId, plan);

      if (flags.training) {
        const devPlayer =
          developmentPlayerId === null
            ? null
            : (roster.find((player) => player.playerId === developmentPlayerId) ?? null);
        const key = `${intensity}:${focus ?? 'none'}:${developmentPlayerId ?? 'none'}`;
        if (lastTrainingKey.get(row.teamId) !== key) {
          lastTrainingKey.set(row.teamId, key);
          log.trainingChanges.push({
            kind: 'training-plan',
            arm: 'living',
            slot,
            teamId: row.teamId,
            teamName: team.displayName,
            timeline,
            gmPersonality: gm,
            intensity,
            focus,
            developmentPlayerName: devPlayer?.displayName ?? null,
            why: taxed
              ? `Fatigue load (avg ${avgFatigue.toFixed(0)}); backs off to ${intensity} training`
              : contenderMaintenance
                ? `${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]} load management${agingCore ? ' (aging core)' : ''}: ${intensity} maintenance with ${focus ?? 'balanced'} focus`
                : playoffSafe
                  ? `${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]} playoff spot secure: ${intensity} maintenance with ${focus ?? 'balanced'} focus`
                  : `${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline]} plan: ${intensity} ${focus ?? 'balanced'} work${devPlayer === null ? '' : `, development focus ${devPlayer.displayName}`}`,
          });
        }
      }
    }
  };

  const queueFillBaseline = (state: HotSeatState, slot: number): void => {
    const teams = [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
    for (const team of teams) {
      while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE) {
        const candidate = state.freeAgentPlayers[0];
        if (candidate === undefined) break;
        const signed = signFreeAgent(state, team.teamId, candidate);
        if (signed === null) break;
        log.signings.push({
          kind: 'signing',
          arm: 'baseline',
          slot,
          teamId: team.teamId,
          teamName: team.displayName,
          playerId: signed.player.playerId,
          playerName: signed.player.displayName,
          age: signed.player.age,
          overall: Math.round(signed.player.summaryRatings.overallRating),
          position: signed.player.positions.primary,
          role: classifyHotSeatPlayerRole(signed.player),
          salaryDollars: signed.salaryDollars,
          years: signed.years,
          fillKind: 'roster-minimum',
          injuredPlayerId: null,
          injuredPlayerName: null,
          injuryLabel: null,
          injuryGamesOut: null,
          timeline: null,
          gmPersonality: gmOf(state, team.teamId),
          waivedPlayerName: null,
          why: 'Generic roster minimum: signs best available overall minimum contract',
        });
      }
    }
  };

  const baselineInjuryCover = (state: HotSeatState, slot: number): void => {
    cleanInjuryTracking(state);
    const teams = [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
    for (const team of teams) {
      const covered = ensureCoveredSet(team.teamId);
      const injuries = keyInjuriesForTeam(state, team.teamId).filter(
        (entry) => !covered.has(entry.player.playerId),
      );
      const injury = injuries[0];
      if (injury === undefined) continue;
      if (rosterCountsForTeam(state, team.teamId).standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
        continue;
      }
      const pool = state.freeAgentPlayers;
      let signed: { player: HotSeatPlayer; salaryDollars: number; years: number } | null = null;
      for (const candidate of pool.slice(0, 3)) {
        signed = signFreeAgent(state, team.teamId, candidate);
        if (signed !== null) break;
      }
      if (signed === null) continue;
      covered.add(injury.player.playerId);
      log.signings.push({
        kind: 'signing',
        arm: 'baseline',
        slot,
        teamId: team.teamId,
        teamName: team.displayName,
        playerId: signed.player.playerId,
        playerName: signed.player.displayName,
        age: signed.player.age,
        overall: Math.round(signed.player.summaryRatings.overallRating),
        position: signed.player.positions.primary,
        role: classifyHotSeatPlayerRole(signed.player),
        salaryDollars: signed.salaryDollars,
        years: signed.years,
        fillKind: 'injury-cover',
        injuredPlayerId: injury.player.playerId,
        injuredPlayerName: injury.player.displayName,
        injuryLabel: injury.label,
        injuryGamesOut: injury.gamesOut,
        timeline: null,
        gmPersonality: gmOf(state, team.teamId),
        waivedPlayerName: null,
        why: `Generic queue fill: signs top-overall minimum free agent for ${injury.player.displayName} (${injury.label ?? 'injury'}, ${String(injury.gamesOut)}G) with no role match`,
      });
    }
  };

  const livingRosterMoves = (state: HotSeatState, slot: number): void => {
    cleanInjuryTracking(state);
    const teams = [...state.teams]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .filter((team) => includeUserTeamAsAi || team.teamId !== state.userTeamId);

    // Always keep standard rosters legal; living teams prefer upside fits.
    for (const team of teams) {
      while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE) {
        const plan = plans.get(team.teamId);
        const roster = teamRoster(state, team.teamId);
        const needRole = teamNeedRole(roster);
        const candidates = [...state.freeAgentPlayers].sort((left, right) => {
          const leftScore = plan
            ? roleFitScoreFor({
                player: left,
                need: needRole,
                timeline: plan.timeline,
                gmPersonality: gmOf(state, team.teamId),
              })
            : left.summaryRatings.overallRating;
          const rightScore = plan
            ? roleFitScoreFor({
                player: right,
                need: needRole,
                timeline: plan.timeline,
                gmPersonality: gmOf(state, team.teamId),
              })
            : right.summaryRatings.overallRating;
          return rightScore - leftScore || compareIds(left.playerId, right.playerId);
        });
        const candidate = candidates[0];
        if (candidate === undefined) break;
        const signed = signFreeAgent(state, team.teamId, candidate);
        if (signed === null) break;
        const planNow = plans.get(team.teamId);
        const focusNeed = planNow?.trainingFocus ?? 'defense';
        signedPlayerIds.add(signed.player.playerId);
        log.signings.push({
          kind: 'signing',
          arm: 'living',
          slot,
          teamId: team.teamId,
          teamName: team.displayName,
          playerId: signed.player.playerId,
          playerName: signed.player.displayName,
          age: signed.player.age,
          overall: Math.round(signed.player.summaryRatings.overallRating),
          position: signed.player.positions.primary,
          role: classifyHotSeatPlayerRole(signed.player),
          salaryDollars: signed.salaryDollars,
          years: signed.years,
          fillKind: 'roster-minimum',
          injuredPlayerId: null,
          injuredPlayerName: null,
          injuryLabel: null,
          injuryGamesOut: null,
          timeline: planNow?.timeline ?? null,
          gmPersonality: gmOf(state, team.teamId),
          waivedPlayerName: null,
          why: `${planNow === undefined ? 'Living AI' : HOT_SEAT_TEAM_TIMELINE_LABELS[planNow.timeline]} fills open roster minimum with ${HOT_SEAT_PLAYER_ROLE_LABELS[classifyHotSeatPlayerRole(signed.player)]} (${focusNeed} context)`,
        });
      }
    }

    if (!flags.injuryCover) return;
    for (const team of teams) {
      const plan = plans.get(team.teamId);
      if (plan === undefined) continue;
      const covered = ensureCoveredSet(team.teamId);
      const injuries = keyInjuriesForTeam(state, team.teamId).filter(
        (entry) => !covered.has(entry.player.playerId),
      );
      const injury = injuries[0];
      if (injury === undefined) continue;
      const need = roleNeedForHotSeatPlayer(injury.player);
      const gm = gmOf(state, team.teamId);
      const roster = teamRoster(state, team.teamId);
      const ranked = sortedByOverall(roster);
      const benchAll = ranked
        .slice(5)
        .filter((player) => {
          if (player.playerId === injury.player.playerId) return false;
          const health = injuryEntry(state, team.teamId, player.playerId);
          if ((health?.injuryGamesRemaining ?? 0) > 0) return false;
          if (rosterSlotOf(player) === 'two-way' && (health?.gamesPlayed ?? 0) >= 50) return false;
          return true;
        })
        .map((player) => ({
          player,
          score: roleFitScoreFor({ player, need, timeline: plan.timeline, gmPersonality: gm }),
        }))
        .sort(
          (left, right) =>
            right.score - left.score || compareIds(left.player.playerId, right.player.playerId),
        );
      const benchFiltered = benchAll.filter(
        (entry) => entry.player.summaryRatings.overallRating >= 52,
      );
      const bench = benchFiltered.length > 0 ? benchFiltered : benchAll;
      const faAll = state.freeAgentPlayers
        .filter((player) => {
          if (
            (plan.timeline === 'full-tank' || plan.timeline === 'soft-retool') &&
            player.age >= 29
          ) {
            return false;
          }
          return true;
        })
        .map((player) => ({
          player,
          score: roleFitScoreFor({ player, need, timeline: plan.timeline, gmPersonality: gm }),
        }))
        .sort(
          (left, right) =>
            right.score - left.score || compareIds(left.player.playerId, right.player.playerId),
        );
      const faFiltered = faAll.filter((entry) => entry.player.summaryRatings.overallRating >= 60);
      const faCandidates = faFiltered.length > 0 ? faFiltered : faAll;
      const bestInternal = bench[0];
      const bestFa = faCandidates[0];
      const preferInternal =
        bestInternal !== undefined &&
        (bestFa === undefined ||
          bestInternal.score >= bestFa.score - 6 ||
          (plan.timeline === 'full-tank' && bestInternal.player.age <= 23) ||
          (plan.timeline === 'soft-retool' && bestInternal.player.age <= 23) ||
          (plan.timeline === 'stuck-in-the-middle' &&
            bestInternal.player.age <= 23 &&
            bestInternal.score >= bestFa.score - 10));
      const promote = (candidate: HotSeatPlayer, candidateScore: number): void => {
        covered.add(injury.player.playerId);
        addReplacement(team.teamId, injury.player.playerId, candidate.playerId);
        const priorCallups = callupCountByPlayer.get(candidate.playerId) ?? 0;
        const wasSigned = signedPlayerIds.has(candidate.playerId);
        const isRepeat = priorCallups > 0;
        const repeatReason = isRepeat
          ? `repeat promotion (#${String(priorCallups + 1)}) for a new injury`
          : null;
        callupCountByPlayer.set(candidate.playerId, priorCallups + 1);
        if (isRepeat) log.repeatCallups += 1;
        log.callups.push({
          kind: 'callup',
          arm: 'living',
          slot,
          teamId: team.teamId,
          teamName: team.displayName,
          playerId: candidate.playerId,
          playerName: candidate.displayName,
          age: candidate.age,
          overall: Math.round(candidate.summaryRatings.overallRating),
          role: need,
          injuredPlayerId: injury.player.playerId,
          injuredPlayerName: injury.player.displayName,
          injuryLabel: injury.label,
          injuryGamesOut: injury.gamesOut,
          timeline: plan.timeline,
          gmPersonality: gm,
          isRepeat,
          repeatReason,
          why: `${HOT_SEAT_TEAM_TIMELINE_LABELS[plan.timeline]} (${gmLabel(gm)}) ${isRepeat ? 're-promotes' : 'promotes'} ${candidate.displayName} (${HOT_SEAT_PLAYER_ROLE_LABELS[need]} fit ${candidateScore.toFixed(0)}) to cover ${injury.player.displayName} (${injury.label ?? 'injury'}, ${String(injury.gamesOut)}G) instead of a generic minimum filler${wasSigned && !isRepeat ? ' [midseason signing]' : ''}${repeatReason === null ? '' : ` [repeat: ${repeatReason}]`}`,
        });
      };
      if (preferInternal && bestInternal !== undefined) {
        promote(bestInternal.player, bestInternal.score);
        continue;
      }
      if (bestFa === undefined) {
        if (bestInternal !== undefined) {
          promote(bestInternal.player, bestInternal.score);
        }
        continue;
      }
      let waivedName: string | null = null;
      let signed = signFreeAgent(state, team.teamId, bestFa.player);
      if (
        signed === null &&
        rosterCountsForTeam(state, team.teamId).standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE
      ) {
        const waived = makeRoomForSigning(state, team.teamId, slot);
        if (waived !== null) {
          waivedName = waived.displayName;
          signed = signFreeAgent(state, team.teamId, bestFa.player);
        }
      }
      if (signed === null) {
        if (bestInternal !== undefined) {
          promote(bestInternal.player, bestInternal.score);
        }
        continue;
      }
      covered.add(injury.player.playerId);
      addReplacement(team.teamId, injury.player.playerId, signed.player.playerId);
      signedPlayerIds.add(signed.player.playerId);
      log.signings.push({
        kind: 'signing',
        arm: 'living',
        slot,
        teamId: team.teamId,
        teamName: team.displayName,
        playerId: signed.player.playerId,
        playerName: signed.player.displayName,
        age: signed.player.age,
        overall: Math.round(signed.player.summaryRatings.overallRating),
        position: signed.player.positions.primary,
        role: need,
        salaryDollars: signed.salaryDollars,
        years: signed.years,
        fillKind: 'injury-cover',
        injuredPlayerId: injury.player.playerId,
        injuredPlayerName: injury.player.displayName,
        injuryLabel: injury.label,
        injuryGamesOut: injury.gamesOut,
        timeline: plan.timeline,
        gmPersonality: gm,
        waivedPlayerName: waivedName,
        why: `${HOT_SEAT_TEAM_TIMELINE_LABELS[plan.timeline]} (${gmLabel(gm)}) signs ${signed.player.displayName} as a ${HOT_SEAT_PLAYER_ROLE_LABELS[need]} (fit ${bestFa.score.toFixed(0)}) to replace ${injury.player.displayName} (${injury.label ?? 'injury'}, ${String(injury.gamesOut)}G)${waivedName === null ? '' : `; waives ${waivedName} to open the slot`}`,
      });
    }
  };

  const bossFightEnabled = (): boolean =>
    mode === 'living' && flags.pivots && (flags.rest || flags.rotations);

  const updateBossMatchups = (
    state: HotSeatState,
    slot: number,
    fixtures: readonly SeasonScheduleGame[],
  ): void => {
    bossTeams = new Set<string>();
    bossOpponentByTeam.clear();
    const pairs: Array<{ bossTeamId: string; rivalTeamId: string }> = [];
    if (!bossFightEnabled()) {
      bossPairsBySlot.delete(slot);
      return;
    }
    const standings = computeHotSeatStandings(state);
    for (const row of [...standings.east, ...standings.west]) {
      const games = row.wins + row.losses;
      if (games >= 15 && (row.wins / games) * 82 >= 68) bossTeams.add(row.teamId);
    }
    for (const fixture of fixtures) {
      const homeBoss = bossTeams.has(fixture.homeTeamId);
      const awayBoss = bossTeams.has(fixture.awayTeamId);
      if (homeBoss && !awayBoss) {
        bossOpponentByTeam.set(fixture.awayTeamId, fixture.homeTeamId);
        pairs.push({ bossTeamId: fixture.homeTeamId, rivalTeamId: fixture.awayTeamId });
      } else if (awayBoss && !homeBoss) {
        bossOpponentByTeam.set(fixture.homeTeamId, fixture.awayTeamId);
        pairs.push({ bossTeamId: fixture.awayTeamId, rivalTeamId: fixture.homeTeamId });
      }
    }
    bossPairsBySlot.set(slot, pairs);
    log.bossFightGames += pairs.length;
  };

  const applyBossFightBoost = (state: HotSeatState): void => {
    if (!bossFightEnabled()) return;
    for (const rivalTeamId of bossOpponentByTeam.keys()) {
      if (bossTeams.has(rivalTeamId)) continue;
      if (!includeUserTeamAsAi && rivalTeamId === state.userTeamId) continue;
      const rotation = sortedByOverall(teamRoster(state, rivalTeamId)).slice(0, 8);
      for (const player of rotation) {
        const health = injuryEntry(state, rivalTeamId, player.playerId);
        if (health === undefined) continue;
        if ((health.injuryGamesRemaining ?? 0) > 0) continue;
        health.fatigue = Math.max(0, Math.round((health.fatigue - 8) * 10) / 10);
      }
    }
  };

  const applyLivingRest = (
    state: HotSeatState,
    slot: number,
    fixtures: readonly SeasonScheduleGame[],
  ): void => {
    if (!flags.rest) return;
    const teams = [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
    const standings = computeHotSeatStandings(state);
    const rowByTeam = new Map(
      [...standings.east, ...standings.west].map((row) => [row.teamId, row] as const),
    );
    const recentGamesByTeam = new Map<
      string,
      Array<{ slot: number; dayOffset: number; won: boolean }>
    >();
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      const homeWon = game.homePoints > game.awayPoints;
      const entries: Array<[string, boolean]> = [
        [game.homeTeamId, homeWon],
        [game.awayTeamId, !homeWon],
      ];
      for (const [teamId, won] of entries) {
        const list = recentGamesByTeam.get(teamId) ?? [];
        list.push({ slot: game.slot, dayOffset: game.dayOffset, won });
        recentGamesByTeam.set(teamId, list);
      }
    }
    const losingStreakByTeam = new Map<string, number>();
    for (const [teamId, list] of recentGamesByTeam) {
      list.sort((left, right) => right.slot - left.slot || right.dayOffset - left.dayOffset);
      let streak = 0;
      for (const game of list) {
        if (game.won) break;
        streak += 1;
      }
      losingStreakByTeam.set(teamId, streak);
    }
    for (const team of teams) {
      const plan = plans.get(team.teamId);
      if (plan === undefined) continue;
      const fixture =
        fixtures.find(
          (game) => game.homeTeamId === team.teamId || game.awayTeamId === team.teamId,
        ) ?? undefined;
      if (fixture === undefined) continue;
      const opponentTeamId =
        fixture.homeTeamId === team.teamId ? fixture.awayTeamId : fixture.homeTeamId;
      const opponentRow = rowByTeam.get(opponentTeamId);
      const opponentGames = opponentRow === undefined ? 0 : opponentRow.wins + opponentRow.losses;
      const opponentIsBoss = bossTeams.has(opponentTeamId) && !bossTeams.has(team.teamId);
      const marquee =
        opponentIsBoss ||
        areBloodRivals(team.teamId, opponentTeamId) ||
        (opponentRow !== undefined && opponentRow.seed <= 4 && opponentGames >= 10);
      const opponentPlayoffContender =
        opponentRow !== undefined &&
        opponentGames >= 10 &&
        (opponentRow.qualified || opponentRow.winPct >= 0.5);
      const teamOnSkid = (losingStreakByTeam.get(team.teamId) ?? 0) >= 2;
      const notableStarRest = !marquee && (opponentPlayoffContender || teamOnSkid);
      const facingBoss = bossOpponentByTeam.has(team.teamId);
      const roster = teamRoster(state, team.teamId);
      const ranked = sortedByOverall(roster);
      const starIds = new Set(
        ranked
          .slice(0, 2)
          .filter((player) => player.summaryRatings.overallRating >= 78)
          .map((player) => player.playerId),
      );
      ranked
        .filter(
          (player) =>
            player.summaryRatings.overallRating >= 84 ||
            (player.summaryRatings.overallRating >= 80 && player.age >= 27),
        )
        .forEach((player) => starIds.add(player.playerId));
      const previousGame = state.season.games.findLast(
        (game) =>
          game.phase === 'regular' &&
          (game.homeTeamId === team.teamId || game.awayTeamId === team.teamId),
      );
      const gapDays =
        previousGame === undefined ? null : fixture.dayOffset - previousGame.dayOffset;
      const backToBack = gapDays !== null && gapDays <= 1;
      const playerAvailability = (playerId: string): number => {
        const health = injuryEntry(state, team.teamId, playerId);
        if ((health?.injuryGamesRemaining ?? 0) > 0) return 0;
        if (health !== undefined && (health.restUntilDay ?? 0) >= fixture.dayOffset) return 0;
        if (
          state.phase === 'regular-season' &&
          roster.find((player) => player.playerId === playerId)?.rosterSlot === 'two-way' &&
          (health?.gamesPlayed ?? 0) >= 50
        ) {
          return 0;
        }
        return 1;
      };
      const targetRest: Array<{
        player: HotSeatPlayer;
        kind: 'rest' | 'shutdown';
        reason: string;
        backToBack: boolean;
        star: boolean;
        priority: number;
      }> = [];
      for (const player of ranked) {
        const health = injuryEntry(state, team.teamId, player.playerId);
        if (health === undefined) continue;
        if (
          health.restUntilDay !== null &&
          health.restUntilDay !== undefined &&
          health.restUntilDay >= fixture.dayOffset
        ) {
          continue;
        }
        const injured = (health.injuryGamesRemaining ?? 0) > 0;
        const overall = Math.round(player.summaryRatings.overallRating);
        const star =
          overall >= 84 || (overall >= 80 && player.age >= 27) || starIds.has(player.playerId);
        const load = hotSeatLoadProfileFor(player, health, fixture.dayOffset);
        const lastRest = lastRestSlotByPlayer.get(player.playerId) ?? -100;

        if (plan.timeline === 'full-tank') {
          const bangedUp = injured || health.fatigue >= 34 || load.riskMultiplier >= 1.15;
          if (player.age >= 28 && bangedUp && slot >= 12) {
            targetRest.push({
              player,
              kind: 'shutdown',
              reason: injured
                ? `banged-up veteran shutdown (${health.injuryLabel ?? 'injury'})`
                : `banged-up veteran shutdown (fatigue ${health.fatigue.toFixed(0)}, load x${load.riskMultiplier.toFixed(2)})`,
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
            continue;
          }
          if (!injured && player.age >= 30 && slot >= 50) {
            targetRest.push({
              player,
              kind: 'shutdown',
              reason: 'veteran shutdown (youth evaluation)',
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
            continue;
          }
          if (!injured && backToBack && player.age >= 28 && slot - lastRest >= 4) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'Full Tank youth evaluation rest (back-to-back)',
              backToBack,
              star,
              priority: player.age * 5 + health.fatigue,
            });
            continue;
          }
        } else if (plan.timeline === 'soft-retool') {
          if (
            !injured &&
            backToBack &&
            (player.age >= 30 || (player.age >= 28 && health.fatigue >= 40)) &&
            slot - lastRest >= 4
          ) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'Soft Retool veteran maintenance (back-to-back)',
              backToBack,
              star,
              priority: player.age * 5 + health.fatigue,
            });
          }
        } else if (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful') {
          if (injured) continue;
          const restTrigger =
            (backToBack &&
              star &&
              (player.age >= 32 ||
                (player.age >= 29 && (health.fatigue >= 32 || overall >= 84)) ||
                (player.age >= 28 && overall >= 86) ||
                (player.age >= 27 && minutesBaselineOf(player) >= 31 && health.fatigue >= 38) ||
                health.fatigue >= 50)) ||
            (star &&
              player.age >= 32 &&
              health.fatigue >= 65 &&
              slot >= 25 &&
              slot - lastRest >= 10);
          const lateMustWin = slot >= 70 && plan.winPct >= 0.5 && plan.winPct <= 0.62;
          if (restTrigger && slot <= 70 && !lateMustWin && slot - lastRest >= 6) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: backToBack
                ? player.age >= 32
                  ? 'aging star maintenance (back-to-back)'
                  : 'loaded star rest (back-to-back)'
                : `load management (fatigue ${health.fatigue.toFixed(0)})`,
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
          }
        } else if (plan.timeline === 'stuck-in-the-middle') {
          if (
            !injured &&
            backToBack &&
            star &&
            player.age >= 31 &&
            (health.fatigue >= 35 || player.age >= 34) &&
            slot - lastRest >= 6
          ) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'veteran maintenance (back-to-back)',
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
          }
        }
      }
      // Shut down at most two banged-up vets per slot; otherwise rest at most one
      // healthy player per team-game so rest remains a targeted lever.
      const shutdownTargets = targetRest
        .filter((target) => target.kind === 'shutdown')
        .sort(
          (left, right) =>
            right.priority - left.priority ||
            compareIds(left.player.playerId, right.player.playerId),
        )
        .slice(0, 2);
      const healthyRestTargets = facingBoss
        ? []
        : targetRest
            .filter((target) => target.kind === 'rest')
            .sort(
              (left, right) =>
                right.priority - left.priority ||
                compareIds(left.player.playerId, right.player.playerId),
            )
            .slice(0, 1);
      const chosenTargets = [...shutdownTargets, ...healthyRestTargets];
      // Never rest below the five-player game minimum.
      const availableCount = roster.filter(
        (player) => playerAvailability(player.playerId) === 1,
      ).length;
      const filteredTargets: typeof targetRest = [];
      let remainingAvailable = availableCount;
      for (const target of chosenTargets) {
        if (remainingAvailable <= 5 && playerAvailability(target.player.playerId) === 1) continue;
        if (playerAvailability(target.player.playerId) === 1) remainingAvailable -= 1;
        filteredTargets.push(target);
      }
      const starRestCount = filteredTargets.filter(
        (target) => target.star && target.kind === 'rest',
      ).length;
      for (const target of filteredTargets) {
        const health = injuryEntry(state, team.teamId, target.player.playerId);
        if (health === undefined) continue;
        health.restUntilDay = target.kind === 'shutdown' ? 400 : fixture.dayOffset;
        lastRestSlotByPlayer.set(target.player.playerId, slot);
        const isStarRest = target.star && target.kind === 'rest';
        const controversy = isStarRest && (marquee || starRestCount >= 2);
        const heat: HotSeatExperimentRestEvent['heat'] = isStarRest
          ? controversy
            ? 'prime-time'
            : notableStarRest
              ? 'notable'
              : 'quiet'
          : target.star && marquee
            ? 'notable'
            : 'quiet';
        const heatTag = marquee
          ? ` [national TV${opponentIsBoss ? ' / boss fight' : ''}]`
          : isStarRest && heat === 'notable'
            ? ` [notable${opponentPlayoffContender ? ' / playoff contender' : ''}${teamOnSkid ? ' / 2-game skid' : ''}]`
            : '';
        const opponentName = teamNameOf(state, opponentTeamId);
        log.rests.push({
          kind: target.kind,
          arm: 'living',
          slot,
          teamId: team.teamId,
          teamName: team.displayName,
          playerId: target.player.playerId,
          playerName: target.player.displayName,
          age: target.player.age,
          overall: Math.round(target.player.summaryRatings.overallRating),
          reason: target.reason,
          backToBack: target.backToBack,
          star: target.star,
          controversy,
          opponentTeamId,
          opponentName,
          opponentSeed: opponentGames >= 10 && opponentRow !== undefined ? opponentRow.seed : null,
          opponentWinPct:
            opponentGames >= 10 && opponentRow !== undefined ? round1(opponentRow.winPct) : null,
          marquee,
          heat,
          timeline: plan.timeline,
          gmPersonality: gmOf(state, team.teamId),
          why: `${HOT_SEAT_TEAM_TIMELINE_LABELS[plan.timeline]} (${gmLabel(gmOf(state, team.teamId))}): ${target.reason} vs ${opponentName}${heatTag}`,
        });
      }
    }
  };

  const baselineAfterSlotTrades = (
    state: HotSeatState,
    slot: number,
  ): { offersCreated: number } => {
    const outcome = runProactiveAiTrades(state, slot, {
      includeUserTeamAsAi: true,
      skipIncomingOffers: true,
    });
    for (const tx of state.leagueTransactions) {
      if (seenTransactions.has(tx.transactionId)) continue;
      seenTransactions.add(tx.transactionId);
      const participantIds: string[] = [tx.teamAId, tx.teamBId];
      if (tx.teamCId !== null) participantIds.push(tx.teamCId);
      const outgoingByTeam = new Map<string, { playerNames: string[]; assetLabels: string[] }>();
      outgoingByTeam.set(tx.teamAId, {
        playerNames: tx.teamAOutgoingPlayerNames,
        assetLabels: tx.teamAOutgoingAssetLabels,
      });
      outgoingByTeam.set(tx.teamBId, {
        playerNames: tx.teamBOutgoingPlayerNames,
        assetLabels: tx.teamBOutgoingAssetLabels,
      });
      if (tx.teamCId !== null) {
        outgoingByTeam.set(tx.teamCId, {
          playerNames: tx.teamCOutgoingPlayerNames,
          assetLabels: tx.teamCOutgoingAssetLabels,
        });
      }
      const sides: HotSeatExperimentTradeSide[] = participantIds.map((teamId) => {
        const teamName =
          teamId === tx.teamAId
            ? tx.teamAName
            : teamId === tx.teamBId
              ? tx.teamBName
              : (tx.teamCName ?? teamId);
        const outgoing = outgoingByTeam.get(teamId) ?? { playerNames: [], assetLabels: [] };
        const incomingPlayerNames: string[] = [];
        const incomingAssets: string[] = [];
        for (const otherId of participantIds) {
          if (otherId === teamId) continue;
          const other = outgoingByTeam.get(otherId);
          if (other === undefined) continue;
          incomingPlayerNames.push(...other.playerNames);
          incomingAssets.push(...other.assetLabels);
        }
        const outgoingPlayers = outgoing.playerNames.map((name) => {
          const player = findPlayerByName(state, name);
          return player === undefined
            ? {
                playerId: null,
                displayName: name,
                age: null,
                overall: null,
                role: null,
              }
            : playerSnapshot(player);
        });
        const incomingPlayers = incomingPlayerNames.map((name) => {
          const player = findPlayerByName(state, name);
          return player === undefined
            ? {
                playerId: null,
                displayName: name,
                age: null,
                overall: null,
                role: null,
              }
            : playerSnapshot(player);
        });
        const record = teamRecordFromGames(state, teamId);
        let role: HotSeatExperimentTradeSide['role'] = 'other';
        const bestOverall = (players: readonly HotSeatExperimentPlayerSnapshot[]): number =>
          players.reduce((best, player) => Math.max(best, player.overall ?? 0), 0);
        if (outgoing.assetLabels.length > 0 && incomingAssets.length === 0) {
          role = 'buyer';
        } else if (incomingAssets.length > 0 && outgoing.assetLabels.length === 0) {
          role = 'seller';
        } else if (incomingPlayers.length > 0 && outgoing.playerNames.length === 0) {
          role = 'buyer';
        } else if (outgoing.playerNames.length > 0 && incomingPlayers.length === 0) {
          role = 'seller';
        } else if (incomingPlayers.length > 0 && outgoing.playerNames.length > 0) {
          const incomingBest = bestOverall(incomingPlayers);
          const outgoingBest = bestOverall(outgoingPlayers);
          if (incomingBest > outgoingBest + 1) role = 'buyer';
          else if (outgoingBest > incomingBest + 1) role = 'seller';
        }
        return {
          teamId,
          teamName,
          gmPersonality: gmOf(state, teamId),
          timeline: null,
          role,
          outgoingPlayers,
          outgoingAssets: [...outgoing.assetLabels],
          incomingPlayers,
          incomingAssets,
          wins: record.wins,
          losses: record.losses,
        };
      });
      log.trades.push({
        kind: 'trade',
        arm: 'baseline',
        slot: tx.slot ?? slot,
        window: tradeWindowForSlot(slot, deadline),
        summary: tx.summary,
        why: tx.summary,
        sides,
        proposal: null,
        legal: true,
        panicUpgrade: false,
      });
    }
    return { offersCreated: outcome.offersCreated };
  };

  const livingAfterSlotTrades = (state: HotSeatState, slot: number): void => {
    if (!flags.trades || !checkpoints.has(slot)) return;
    const window = tradeWindowForSlot(slot, deadline);
    const maxPerSlot = window === 'early' ? 1 : window === 'ramp-up' ? 1 : 2;
    const totalCap = 16;
    const rng = createRng(
      `${state.runSeed}:living-ai-trade:${String(state.seasonYear)}:${String(slot)}`,
    );
    const attemptsBudget = window === 'deadline-day' ? 9 : window === 'deadline-week' ? 6 : 4;
    const maxAttemptsPerTrade = window === 'deadline-day' ? 4 : window === 'deadline-week' ? 3 : 2;
    let attempts = 0;
    for (let tradeNumber = 0; tradeNumber < maxPerSlot; tradeNumber += 1) {
      if (seasonTradeCount >= totalCap) break;
      if (attempts >= attemptsBudget) break;
      if (tradeNumber > 0) refreshPlans(state, slot);
      const index = toTradeLeagueIndex(state);
      const plansNow = plans;
      const injuryTradeNeedByTeam = new Map<
        string,
        { player: HotSeatPlayer; gamesOut: number; role: HotSeatPlayerRole }
      >();
      for (const team of state.teams) {
        const ranked = sortedByOverall(teamRoster(state, team.teamId));
        const rotationIds = new Set(ranked.slice(0, 8).map((player) => player.playerId));
        const hurt = ranked.find((player) => {
          if (!rotationIds.has(player.playerId)) return false;
          const health = injuryEntry(state, team.teamId, player.playerId);
          return (health?.injuryGamesRemaining ?? 0) >= 3;
        });
        if (hurt === undefined) continue;
        const health = injuryEntry(state, team.teamId, hurt.playerId);
        injuryTradeNeedByTeam.set(team.teamId, {
          player: hurt,
          gamesOut: health?.injuryGamesRemaining ?? 0,
          role: roleNeedForHotSeatPlayer(hurt),
        });
      }
      const buyers = new Map<string, HotSeatTeamSeasonPlan>();
      const sellers: Array<{ plan: HotSeatTeamSeasonPlan; gm: TradeGmPersonality }> = [];
      for (const team of state.teams) {
        if (!includeUserTeamAsAi && team.teamId === state.userTeamId) continue;
        const plan = plansNow.get(team.teamId);
        if (plan === undefined) continue;
        const tradeCount = teamTradeCounts.get(team.teamId) ?? 0;
        const buyerCap =
          team.gmPersonality === 'win-now-desperate' || team.gmPersonality === 'chaos-gm' ? 3 : 2;
        const isNormalBuyer = plan.buyer && tradeCount < buyerCap;
        const injury = injuryTradeNeedByTeam.get(team.teamId) ?? null;
        const isDesperateInjuryBuyer =
          !plan.seller &&
          injury !== null &&
          tradeCount < buyerCap + 1 &&
          (plan.timeline === 'all-in-contender' ||
            plan.timeline === 'playoff-hopeful' ||
            (plan.timeline === 'stuck-in-the-middle' && plan.winPct >= 0.45));
        if (isNormalBuyer || isDesperateInjuryBuyer) buyers.set(team.teamId, plan);
        if (plan.seller && tradeCount < 2) sellers.push({ plan, gm: team.gmPersonality });
      }
      if (buyers.size === 0) break;
      const injuredBuyerNeeds = new Set<HotSeatPlayerRole>();
      for (const buyerId of buyers.keys()) {
        const injury = injuryTradeNeedByTeam.get(buyerId);
        if (injury !== undefined) injuredBuyerNeeds.add(injury.role);
      }
      const demandStars: Array<{ player: HotSeatPlayer; teamId: string }> = [];
      for (const team of state.teams) {
        if (!includeUserTeamAsAi && team.teamId === state.userTeamId) continue;
        if ((teamTradeCounts.get(team.teamId) ?? 0) >= 3) continue;
        for (const player of teamRoster(state, team.teamId)) {
          const isFormalDemand = player.demandStage === 'formal-demand';
          const isPressLeak = player.demandStage === 'press-leak' && player.starPatience <= 22;
          if (!isFormalDemand && !isPressLeak) continue;
          if (player.summaryRatings.overallRating < (isFormalDemand ? 78 : 80)) continue;
          if (acquiredPlayerIds.has(player.playerId)) continue;
          if (player.contract.noTradeClause === true) continue;
          const health = injuryEntry(state, team.teamId, player.playerId);
          if ((health?.injuryGamesRemaining ?? 0) > 2) continue;
          demandStars.push({ player, teamId: team.teamId });
        }
      }
      if (sellers.length === 0 && demandStars.length === 0) break;
      sellers.sort(
        (left, right) =>
          timelineIndex(right.plan.timeline) - timelineIndex(left.plan.timeline) ||
          compareIds(left.plan.teamId, right.plan.teamId),
      );
      const targetCandidates: Array<{
        seller: HotSeatTeamSeasonPlan;
        player: HotSeatPlayer;
        priority: number;
        demandDriven: boolean;
      }> = [];
      for (const seller of sellers) {
        const roster = teamRoster(state, seller.plan.teamId);
        const ranked = sortedByOverall(roster);
        const sellable = ranked
          .filter((player) => {
            if (acquiredPlayerIds.has(player.playerId)) return false;
            if (isYoungCorePlayer(player)) return false;
            const health = injuryEntry(state, seller.plan.teamId, player.playerId);
            if ((health?.injuryGamesRemaining ?? 0) > 2) return false;
            if (player.contract.noTradeClause === true) return false;
            if (seller.plan.timeline === 'full-tank') {
              return (
                player.age >= 25 ||
                player.summaryRatings.overallRating >= 74 ||
                player.contract.yearsRemaining === 1
              );
            }
            return (
              (player.contract.yearsRemaining <= 2 &&
                player.age >= 27 &&
                player.summaryRatings.overallRating >= 70) ||
              (player.age >= 30 && player.summaryRatings.overallRating >= 70)
            );
          })
          .sort((left, right) => {
            const expiring = (player: HotSeatPlayer): number =>
              player.contract.yearsRemaining === 1 ? 1 : 0;
            return (
              expiring(right) - expiring(left) ||
              right.age - left.age ||
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              compareIds(left.playerId, right.playerId)
            );
          })
          .slice(0, 3);
        for (const player of sellable) {
          const injuryNeedBoost = injuredBuyerNeeds.has(classifyHotSeatPlayerRole(player))
            ? 2.5
            : 0;
          const priority =
            (seller.plan.timeline === 'full-tank'
              ? 3
              : seller.plan.timeline === 'soft-retool'
                ? 2
                : 1) +
            injuryNeedBoost +
            (player.contract.yearsRemaining === 1 ? 2 : 0) +
            (player.age >= 30 ? 1 : 0) +
            rng.next() * 1.5;
          targetCandidates.push({
            seller: seller.plan,
            player,
            priority,
            demandDriven: false,
          });
        }
      }
      const rankedDemandStars = [...demandStars].sort(
        (left, right) =>
          right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
          compareIds(left.player.playerId, right.player.playerId),
      );
      for (const demand of rankedDemandStars.slice(0, 2)) {
        const sellerPlan = plansNow.get(demand.teamId);
        if (sellerPlan === undefined) continue;
        targetCandidates.push({
          seller: sellerPlan,
          player: demand.player,
          priority: 9 + rng.next() * 1.5,
          demandDriven: true,
        });
      }
      targetCandidates.sort(
        (left, right) =>
          right.priority - left.priority ||
          compareIds(left.seller.teamId, right.seller.teamId) ||
          compareIds(left.player.playerId, right.player.playerId),
      );
      const attemptsForThisTrade = Math.min(
        attemptsBudget - attempts,
        targetCandidates.length,
        maxAttemptsPerTrade + (rankedDemandStars.length > 0 ? 1 : 0),
      );
      let executed = false;
      for (let targetIndex = 0; targetIndex < attemptsForThisTrade; targetIndex += 1) {
        const target = targetCandidates[targetIndex];
        if (target === undefined) break;
        attempts += 1;
        const sellerTeamId = target.seller.teamId;
        const sellerPlan = target.seller;
        const sellerGm = gmOf(state, sellerTeamId);
        const isDemandDeal = target.demandDriven;
        const buyable = buyers;
        const filterCandidate = (input: {
          readonly proposal: TradeProposal;
          readonly partnerTeamId: string;
          readonly target: {
            readonly kind: 'player' | 'draft-asset';
            readonly teamId: string;
            readonly playerId?: string;
          };
        }): boolean => {
          if (input.target.kind !== 'player') return false;
          const buyerId = input.partnerTeamId;
          const buyerPlan = buyable.get(buyerId);
          if (buyerPlan === undefined) return false;
          const pairKey = [sellerTeamId, buyerId].sort().join('|');
          if (tradePairs.has(pairKey)) return false;
          const proposal = input.proposal;
          const sellerSide = proposal.sides[0];
          const buyerSide = proposal.sides[1];
          if (sellerSide === undefined || buyerSide === undefined) return false;
          if (sellerSide.teamId !== sellerTeamId || buyerSide.teamId !== buyerId) return false;
          if (sellerSide.assetIds.length > 0) return false;
          const targetPlayer = index.playerById.get(target.player.playerId);
          if (targetPlayer === undefined) return false;
          const buyerGm = buyerPlan.gmPersonality;
          const buyerTimeline = buyerPlan.timeline;
          const maxAge = isDemandDeal
            ? 35
            : buyerTimeline === 'all-in-contender' ||
                buyerGm === 'win-now-desperate' ||
                buyerGm === 'chaos-gm'
              ? 34
              : 32;
          if (targetPlayer.age > maxAge) return false;
          const targetHealth = injuryEntry(state, targetPlayer.teamId, targetPlayer.playerId);
          if ((targetHealth?.injuryGamesRemaining ?? 0) > 2) return false;
          const minOvr =
            buyerTimeline === 'all-in-contender'
              ? 74
              : buyerTimeline === 'playoff-hopeful'
                ? 71
                : 69;
          if (targetPlayer.overall < minOvr) return false;

          for (const playerId of buyerSide.playerIds) {
            const outgoing = index.playerById.get(playerId);
            if (outgoing === undefined) return false;
            if (acquiredPlayerIds.has(playerId)) return false;
            const outgoingCore =
              outgoing.overall >= 80 ||
              (outgoing.age <= 23 && outgoing.overall >= 78) ||
              outgoing.overall >= 82;
            if (outgoingCore && !(isDemandDeal && targetPlayer.overall >= 82)) return false;
            const outgoingState = state.players.find((player) => player.playerId === playerId);
            if (
              outgoingState !== undefined &&
              (injuryEntry(state, buyerId, playerId)?.injuryGamesRemaining ?? 0) > 2
            ) {
              return false;
            }
          }
          const buyerSurging = buyerPlan.winPct >= 0.55 || buyerPlan.last10Pct >= 0.6;
          const mayShedYoungBlocks =
            buyerTimeline === 'all-in-contender' ||
            ((buyerGm === 'win-now-desperate' || buyerGm === 'chaos-gm') && buyerSurging);
          for (const playerId of buyerSide.playerIds) {
            const outgoing = index.playerById.get(playerId);
            if (outgoing === undefined) continue;
            if (
              outgoing.age <= 24 &&
              outgoing.overall >= 72 &&
              targetPlayer.age >= 25 &&
              !mayShedYoungBlocks
            ) {
              return false;
            }
          }
          const hasFirstRoundPick = buyerSide.assetIds.some((assetId) => {
            const asset = index.assetById.get(assetId);
            return asset !== undefined && asset.kind === 'pick' && asset.round === 1;
          });
          const allowedFirst =
            isDemandDeal ||
            buyerTimeline === 'all-in-contender' ||
            buyerGm === 'win-now-desperate' ||
            buyerGm === 'chaos-gm';
          if (hasFirstRoundPick && !allowedFirst) return false;
          if (hasFirstRoundPick && targetPlayer.age >= 33) return false;

          let hasAsset = false;
          let hasYoungPlayer = false;
          for (const assetId of buyerSide.assetIds) {
            const asset = index.assetById.get(assetId);
            if (asset !== undefined) hasAsset = true;
          }
          for (const playerId of buyerSide.playerIds) {
            const incoming = index.playerById.get(playerId);
            if (incoming === undefined) continue;
            if (
              (sellerPlan.timeline === 'full-tank' || sellerPlan.timeline === 'soft-retool') &&
              incoming.age >= 29
            ) {
              return false;
            }
            if (incoming.age <= 25) hasYoungPlayer = true;
          }
          if (!hasAsset && !hasYoungPlayer) return false;
          if (sellerPlan.timeline === 'full-tank' && !hasAsset && !hasYoungPlayer) return false;
          return true;
        };
        let offers: TradeOffer[] = [];
        try {
          offers = shopTradePlayer(index, sellerTeamId, target.player.playerId, {
            maxOffers: 5,
            filterCandidate: (input) =>
              filterCandidate({
                proposal: input.proposal,
                partnerTeamId: input.partnerTeamId,
                target: input.target,
              }),
          });
        } catch {
          offers = [];
        }
        if (offers.length === 0) continue;
        const rankedOffers = offers
          .map((offer) => {
            const proposal = offer.proposal;
            const buyerSide = proposal.sides[1];
            const buyerId = buyerSide?.teamId ?? offer.partnerTeamId;
            const buyerPlan = buyable.get(buyerId);
            if (buyerPlan === undefined) return null;
            if (!_proposalPassesSafeguards(index, proposal)) return null;
            if (!_proposalHardCapLegal(state, proposal)) return null;
            if (_proposalTotalPlayers(proposal) === 0) return null;
            const bounds = hotSeatTradeRosterBoundsForPhase(state.phase);
            const baseline = _baselineStandardCounts(state);
            for (const [teamId, count] of _rosterCountsAfter(state, proposal)) {
              const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
              if (count < effectiveMin || count > bounds.max) return null;
            }
            const pairKey = [sellerTeamId, buyerId].sort().join('|');
            if (tradePairs.has(pairKey)) return null;
            if (proposalKeys.has(proposalKey(proposal))) return null;
            const injuredNeed = injuryTradeNeedByTeam.get(buyerId);
            const needRole = injuredNeed?.role ?? null;
            const fit =
              needRole === null
                ? 0
                : roleFitScoreFor({
                    player: target.player,
                    need: needRole,
                    timeline: buyerPlan.timeline,
                    gmPersonality: buyerPlan.gmPersonality,
                  });
            const pickValue =
              buyerSide?.assetIds.reduce((sum, assetId) => {
                const asset = index.assetById.get(assetId);
                if (asset === undefined) return sum;
                return sum + (asset.kind === 'pick' ? (asset.round === 1 ? 22 : 8) : 6);
              }, 0) ?? 0;
            const score =
              target.player.summaryRatings.overallRating +
              fit * 0.35 +
              (buyerPlan.timeline === 'all-in-contender' ? 8 : 0) +
              (buyerPlan.gmPersonality === 'win-now-desperate' ? 6 : 0) +
              (isDemandDeal ? 6 : 0) +
              (injuredNeed !== undefined ? 6 : 0) -
              pickValue * 0.15 +
              rng.next() * 5;
            return { offer, buyerId, buyerPlan, score };
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
          .sort(
            (left, right) =>
              right.score - left.score || compareIds(left.offer.offerId, right.offer.offerId),
          );
        const chosen = rankedOffers[0];
        if (chosen === undefined) continue;
        const proposal = chosen.offer.proposal;
        const buyerId = chosen.buyerId;
        const buyerPlan = chosen.buyerPlan;
        const sellerSide = proposal.sides[0];
        const buyerSide = proposal.sides[1];
        if (sellerSide === undefined || buyerSide === undefined) continue;
        const outgoingFromSeller = sellerSide.playerIds
          .map((playerId) => index.playerById.get(playerId))
          .filter((player): player is NonNullable<typeof player> => player !== undefined);
        const outgoingFromBuyer = buyerSide.playerIds
          .map((playerId) => index.playerById.get(playerId))
          .filter((player): player is NonNullable<typeof player> => player !== undefined);
        const targetFull =
          state.players.find((player) => player.playerId === target.player.playerId) ??
          target.player;
        const sellerRecord = teamRecordFromGames(state, sellerTeamId);
        const buyerRecord = teamRecordFromGames(state, buyerId);
        const sellerOutgoingPlayers = outgoingFromSeller.map((player) => {
          const full = state.players.find((entry) => entry.playerId === player.playerId);
          return full === undefined
            ? {
                playerId: player.playerId,
                displayName: player.displayName,
                age: player.age,
                overall: player.overall,
                role: null,
              }
            : playerSnapshot(full);
        });
        const buyerOutgoingPlayers = outgoingFromBuyer.map((player) => {
          const full = state.players.find((entry) => entry.playerId === player.playerId);
          return full === undefined
            ? {
                playerId: player.playerId,
                displayName: player.displayName,
                age: player.age,
                overall: player.overall,
                role: null,
              }
            : playerSnapshot(full);
        });
        const sellerIncomingAssets = buyerSide.assetIds.map((assetId) => {
          const asset = index.assetById.get(assetId);
          if (asset === undefined) return assetId;
          const round = asset.round === 1 ? '1st' : '2nd';
          return `${String(asset.year)} ${round}-round ${asset.kind === 'swap' ? 'swap' : 'pick'} (${asset.protection})`;
        });
        const buyerIncomingAssets = sellerSide.assetIds.map((assetId) => assetId);
        const returnDesc = describeReturn(buyerOutgoingPlayers, sellerIncomingAssets);
        const injuredNeed = injuryTradeNeedByTeam.get(buyerId);
        const incomingRole = classifyHotSeatPlayerRole(targetFull);
        const buyerRoleNote =
          injuredNeed !== undefined
            ? `fills ${HOT_SEAT_PLAYER_ROLE_LABELS[incomingRole]} need after ${injuredNeed.player.displayName} injury (${String(injuredNeed.gamesOut)}G)`
            : `${HOT_SEAT_TEAM_TIMELINE_LABELS[buyerPlan.timeline]} adds ${HOT_SEAT_PLAYER_ROLE_LABELS[incomingRole]} for ${window === 'early' ? 'season push' : 'stretch run'}`;
        const sellerRoleNote = isDemandDeal
          ? `${targetFull.demandStage === 'press-leak' ? 'Star trade pressure (leaked)' : 'Star trade demand'} (${gmLabel(sellerGm)}): ${targetFull.displayName} ${targetFull.demandStage === 'press-leak' ? 'trade request leaked' : 'asked out'}; cashes out for ${returnDesc}`
          : sellerPlan.timeline === 'full-tank'
            ? `Full Tank (${gmLabel(sellerGm)}) cashes out ${String(targetFull.age)}-year-old for ${returnDesc}`
            : sellerPlan.timeline === 'soft-retool'
              ? `Soft Retool (${gmLabel(sellerGm)}) moves veteran for ${returnDesc}`
              : `Falling out of race; sells veteran for ${returnDesc}`;
        const buyerDesperate =
          buyerPlan.gmPersonality === 'win-now-desperate' || buyerPlan.gmPersonality === 'chaos-gm';
        const panicUpgrade =
          buyerDesperate &&
          window !== 'early' &&
          (buyerRecord.wins / Math.max(1, buyerRecord.wins + buyerRecord.losses) < 0.58 ||
            injuredNeed !== undefined ||
            buyerPlan.timeline === 'stuck-in-the-middle');
        const tradeTags = `${isDemandDeal ? '[STAR TRADE DEMAND] ' : ''}${injuredNeed !== undefined ? '[INJURY COVER] ' : ''}`;
        const why =
          `${tradeTags}${sellerRoleNote}; ${buyerRoleNote}${panicUpgrade ? ' (PANIC UPGRADE)' : ''}`.slice(
            0,
            320,
          );
        const summary = `${teamNameOf(state, sellerTeamId)} send ${outgoingFromSeller
          .map((player) => player.displayName)
          .join(' + ')} to ${teamNameOf(state, buyerId)} for ${returnDesc}`.slice(0, 320);
        const applied = _executeAiTrade(state, proposal, slot, summary, {
          demandDriven: isDemandDeal,
        });
        if (!applied) continue;
        const pairKey = [sellerTeamId, buyerId].sort().join('|');
        tradePairs.add(pairKey);
        proposalKeys.add(proposalKey(proposal));
        for (const playerId of sellerSide.playerIds) acquiredPlayerIds.add(playerId);
        for (const playerId of buyerSide.playerIds) acquiredPlayerIds.add(playerId);
        teamTradeCounts.set(sellerTeamId, (teamTradeCounts.get(sellerTeamId) ?? 0) + 1);
        teamTradeCounts.set(buyerId, (teamTradeCounts.get(buyerId) ?? 0) + 1);
        seasonTradeCount += 1;
        const sellerSideEvent: HotSeatExperimentTradeSide = {
          teamId: sellerTeamId,
          teamName: teamNameOf(state, sellerTeamId),
          gmPersonality: sellerGm,
          timeline: sellerPlan.timeline,
          role: 'seller',
          outgoingPlayers: sellerOutgoingPlayers,
          outgoingAssets: [],
          incomingPlayers: buyerOutgoingPlayers,
          incomingAssets: sellerIncomingAssets,
          wins: sellerRecord.wins,
          losses: sellerRecord.losses,
        };
        const buyerSideEvent: HotSeatExperimentTradeSide = {
          teamId: buyerId,
          teamName: teamNameOf(state, buyerId),
          gmPersonality: buyerPlan.gmPersonality,
          timeline: buyerPlan.timeline,
          role: 'buyer',
          outgoingPlayers: buyerOutgoingPlayers,
          outgoingAssets: sellerIncomingAssets,
          incomingPlayers: sellerOutgoingPlayers,
          incomingAssets: buyerIncomingAssets,
          wins: buyerRecord.wins,
          losses: buyerRecord.losses,
        };
        log.trades.push({
          kind: 'trade',
          arm: 'living',
          slot,
          window,
          summary,
          why,
          sides: [sellerSideEvent, buyerSideEvent],
          proposal,
          legal: true,
          panicUpgrade,
          demandDriven: isDemandDeal,
          injuryCover: injuredNeed !== undefined,
        });
        executed = true;
        break;
      }
      if (!executed) continue;
    }
  };

  const runtime: HotSeatAiExperimentRuntime = {
    mode,
    flags,
    log,
    baseTimelines,
    initialTalentRanks,
    allTeamsAi: includeUserTeamAsAi,
    skipDefaultAiMarket: true,
    beforeSlot(state, slot, phase) {
      if (phase !== 'regular') return;
      if (mode === 'baseline') {
        queueFillBaseline(state, slot);
        baselineInjuryCover(state, slot);
        return;
      }
      refreshPlans(state, slot);
      livingRosterMoves(state, slot);
      refreshPlans(state, slot);
      const fixtures = fixturesBySlot.get(slot) ?? [];
      updateBossMatchups(state, slot, fixtures);
      applyLivingRest(state, slot, fixtures);
      applyBossFightBoost(state);
      for (const team of state.teams) {
        const plan = plans.get(team.teamId);
        if (plan === undefined) continue;
        log.trainingCounters.teamSlotsByIntensity[plan.trainingIntensity] += 1;
        if (plan.trainingFocus !== null) {
          log.trainingCounters.teamSlotsByFocus[plan.trainingFocus] += 1;
        }
      }
      persistStateSnapshot(state);
    },
    afterSlot(state, slot, phase) {
      if (phase !== 'regular') return;
      if (mode === 'baseline') {
        baselineAfterSlotTrades(state, slot);
        return;
      }
      const bossPairs = bossPairsBySlot.get(slot) ?? [];
      if (bossPairs.length > 0) {
        const slotGames = state.season.games.filter(
          (game) => game.phase === 'regular' && game.slot === slot,
        );
        for (const pair of bossPairs) {
          const game = slotGames.find(
            (candidate) =>
              (candidate.homeTeamId === pair.bossTeamId &&
                candidate.awayTeamId === pair.rivalTeamId) ||
              (candidate.awayTeamId === pair.bossTeamId &&
                candidate.homeTeamId === pair.rivalTeamId),
          );
          if (game === undefined) continue;
          const bossHome = game.homeTeamId === pair.bossTeamId;
          const bossPoints = bossHome ? game.homePoints : game.awayPoints;
          const rivalPoints = bossHome ? game.awayPoints : game.homePoints;
          if (rivalPoints > bossPoints) log.bossUpsets += 1;
        }
        bossPairsBySlot.delete(slot);
      }
      refreshPlans(state, slot);
      livingAfterSlotTrades(state, slot);
      if (log.trades.length > 0) refreshPlans(state, slot);
      if (!includeUserTeamAsAi && flags.trades) {
        runProactiveAiTrades(state, slot, { onlyOffers: true });
      }
      persistStateSnapshot(state);
    },
    gameExperimentFor() {
      return {
        applyToUser: includeUserTeamAsAi,
        rotationFor: (request) => {
          const plan = runtime.rotationPlanFor(
            request.state,
            request.teamId,
            request.eligible,
            request.dayOffset,
            request.teamHealth,
          );
          if (plan === null) return null;
          return { minuteTargets: plan.minuteTargets, starters: plan.starters };
        },
      };
    },
    trainingPlanFor(request) {
      if (mode !== 'living' || !flags.training) return null;
      const plan = plans.get(request.teamId);
      if (plan === undefined) return null;
      const focus = plan.trainingFocus;
      const focusFamily: HotSeatRuntimeProgressionPlan['focusFamily'] =
        focus === null ? null : focus === 'playmaking' || focus === 'iq' ? 'iq' : focus;
      return {
        intensity: plan.trainingIntensity,
        focusFamily,
        developmentFocus: plan.developmentPlayerId === request.player.playerId,
      };
    },
    rotationPlanFor(state, teamId, eligible, dayOffset, teamHealth) {
      if (mode !== 'living' || !flags.rotations) return null;
      const plan = plans.get(teamId);
      if (plan === undefined) return null;
      void state;
      void dayOffset;
      void teamHealth;
      const available = sortedByOverall(eligible);
      if (available.length === 0) return null;
      const slot = state.season.completedRegularSlots + 1;
      const gm = gmOf(state, teamId);
      const replacements = replacementForInjury.get(teamId);
      const replacementIds = new Set(replacements === undefined ? [] : [...replacements.values()]);
      const scorePlayer = (player: HotSeatPlayer): number => {
        const overall = player.summaryRatings.overallRating;
        const baselineMpg = Math.max(8, minutesBaselineOf(player));
        let weight = baselineMpg;
        const isYoung = player.age <= 23;
        const isProvenVet = player.age >= 28 || (player.age >= 26 && overall >= 78);
        if (plan.timeline === 'all-in-contender') {
          weight *= isProvenVet ? 1.2 : isYoung ? 0.78 : 1;
          if (overall >= 84) weight *= 1.12;
          if (plan.rotationSize <= 8) weight *= isProvenVet ? 1.08 : 0.92;
        } else if (plan.timeline === 'playoff-hopeful') {
          weight *= isProvenVet ? 1.08 : isYoung ? 0.9 : 1;
        } else if (plan.timeline === 'stuck-in-the-middle') {
          weight *= isYoung ? 1.08 : 1;
        } else if (plan.timeline === 'soft-retool') {
          const headroom = Math.max(0, player.potentialOverall - overall);
          weight *=
            isYoung && overall >= 55
              ? 1.42 + headroom * 0.02
              : isYoung
                ? 1.05
                : player.age >= 30
                  ? 0.65
                  : 1;
        } else {
          const headroom = Math.max(0, player.potentialOverall - overall);
          weight *=
            isYoung && overall >= 55
              ? 1.85 + headroom * 0.03
              : isYoung
                ? 1.08
                : player.age >= 29
                  ? 0.35
                  : 0.78;
        }
        if (plan.developmentPlayerId === player.playerId) weight *= 1.25;
        if (replacementIds.has(player.playerId)) weight *= 1.35;
        if (gm === 'win-now-desperate') weight *= isProvenVet ? 1.08 : isYoung ? 0.86 : 1;
        if (
          gm === 'tank-commander' &&
          (plan.timeline === 'full-tank' || plan.timeline === 'soft-retool')
        ) {
          weight *= isYoung ? 1.12 : player.age >= 29 ? 0.8 : 1;
        }
        if (gm === 'analytics-lab') {
          weight *= 1 + (player.detailedRatings.defensiveIq - 60) * 0.002;
        }
        if (gm === 'chaos-gm') {
          const chaosRng = createRng(
            `${state.runSeed}:chaos-rotation:${String(state.seasonYear)}:${teamId}:${String(slot)}:${player.playerId}`,
          );
          weight *= 0.9 + chaosRng.next() * 0.2;
        }
        if (bossOpponentByTeam.has(teamId) && !bossTeams.has(teamId)) {
          if (overall >= 78 || isProvenVet) weight *= 1.12;
          else if (overall >= 70) weight *= 1.04;
        }
        return Math.max(0.5, weight);
      };
      const ranked = available
        .map((player) => ({ player, weight: scorePlayer(player) }))
        .sort(
          (left, right) =>
            right.weight - left.weight ||
            right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
            compareIds(left.player.playerId, right.player.playerId),
        );
      const contenderLike =
        plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful';
      const teamTopFiveIds = new Set(
        sortedByOverall(state.players.filter((player) => player.teamId === teamId))
          .slice(0, 5)
          .map((player) => player.playerId),
      );
      const availableIds = new Set(available.map((player) => player.playerId));
      const missingKeyPlayer = [...teamTopFiveIds].some((playerId) => !availableIds.has(playerId));
      const baseRotationTarget = Math.min(plan.rotationSize, available.length);
      const rotationTarget = Math.min(
        available.length,
        contenderLike && missingKeyPlayer
          ? Math.min(12, baseRotationTarget + 1)
          : baseRotationTarget,
      );
      const specialistSlots = rotationTarget >= 10 ? 2 : 1;
      const coreCount = Math.max(5, Math.min(rotationTarget - specialistSlots, ranked.length));
      const selected = ranked.slice(0, Math.max(1, coreCount));
      const selectedIds = new Set(selected.map((entry) => entry.player.playerId));
      const benchRolesCovered = new Set(
        selected.slice(5).map((entry) => classifyHotSeatPlayerRole(entry.player)),
      );
      const specialists = specialistCandidatesFor(
        available.filter((player) => !selectedIds.has(player.playerId)),
      ).sort((left, right) => {
        const leftNew = benchRolesCovered.has(classifyHotSeatPlayerRole(left.player)) ? 0 : 1;
        const rightNew = benchRolesCovered.has(classifyHotSeatPlayerRole(right.player)) ? 0 : 1;
        if (leftNew !== rightNew) return rightNew - leftNew;
        return (
          right.score +
            right.player.summaryRatings.overallRating * 0.12 -
            (left.score + left.player.summaryRatings.overallRating * 0.12) ||
          compareIds(left.player.playerId, right.player.playerId)
        );
      });
      const usedSpecialistKinds = new Set<SpecialistKind>();
      for (const candidate of specialists) {
        if (selected.length >= rotationTarget) break;
        if (usedSpecialistKinds.has(candidate.kind)) continue;
        if (selected.some((entry) => entry.player.playerId === candidate.player.playerId)) continue;
        const baseEntry = ranked.find(
          (entry) => entry.player.playerId === candidate.player.playerId,
        );
        usedSpecialistKinds.add(candidate.kind);
        benchRolesCovered.add(classifyHotSeatPlayerRole(candidate.player));
        selected.push({
          player: candidate.player,
          weight: Math.max(baseEntry?.weight ?? 16, 16 + (candidate.score - 50) * 0.3),
        });
        selectedIds.add(candidate.player.playerId);
      }
      if (missingKeyPlayer && contenderLike && selected.length < 12) {
        const youngFill = ranked.find(
          (entry) =>
            !selectedIds.has(entry.player.playerId) &&
            entry.player.age <= 24 &&
            entry.player.summaryRatings.overallRating >= 55,
        );
        if (youngFill !== undefined) {
          selected.push(youngFill);
          selectedIds.add(youngFill.player.playerId);
        }
      }
      for (const entry of ranked) {
        if (selected.length >= rotationTarget) break;
        if (selectedIds.has(entry.player.playerId)) continue;
        selected.push(entry);
        selectedIds.add(entry.player.playerId);
      }
      // Keep specialist bench roles: swap redundant bench archetypes for
      // uncovered roles from outside the rotation without cutting minutes.
      if (selected.length >= 10) {
        for (let swap = 0; swap < 2; swap += 1) {
          const benchEntries = selected.slice(5);
          const roleCounts = new Map<HotSeatPlayerRole, number>();
          for (const entry of benchEntries) {
            const role = classifyHotSeatPlayerRole(entry.player);
            roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
          }
          if (roleCounts.size >= 4) break;
          const incoming = ranked.find((entry) => {
            if (selectedIds.has(entry.player.playerId)) return false;
            const role = classifyHotSeatPlayerRole(entry.player);
            return (roleCounts.get(role) ?? 0) === 0;
          });
          if (incoming === undefined) break;
          let swapIndex = -1;
          let swapWeight = Number.POSITIVE_INFINITY;
          for (let index = 5; index < selected.length; index += 1) {
            const entry = selected[index];
            if (entry === undefined) continue;
            if (plan.developmentPlayerId === entry.player.playerId) continue;
            if (replacementIds.has(entry.player.playerId)) continue;
            const role = classifyHotSeatPlayerRole(entry.player);
            if ((roleCounts.get(role) ?? 0) <= 1) continue;
            if (entry.weight < swapWeight) {
              swapWeight = entry.weight;
              swapIndex = index;
            }
          }
          if (swapIndex < 0) break;
          const outgoing = selected[swapIndex];
          if (outgoing === undefined) break;
          selectedIds.delete(outgoing.player.playerId);
          selected[swapIndex] = {
            player: incoming.player,
            weight: Math.max(incoming.weight, outgoing.weight),
          };
          selectedIds.add(incoming.player.playerId);
        }
      }
      while (selected.length < Math.min(5, available.length)) {
        const next = ranked[selected.length];
        if (next === undefined) break;
        selected.push(next);
      }
      const weights = selected.map((entry) => entry.weight);
      const cap = Math.max(38, Math.min(44, Math.ceil(Math.max(...weights))));
      const allocation = allocateMinutes(weights, 240, cap);
      ensurePositiveMinutes(allocation);
      const contenderLoad =
        plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful';
      if (contenderLoad) {
        const caps = selected.map((entry) => {
          const age = entry.player.age;
          const base = minutesBaselineOf(entry.player);
          if (age >= 33) return Math.min(30, Math.max(18, base));
          if (age >= 30) return Math.min(33, Math.max(20, base + 1));
          if (age >= 28) return Math.min(35, Math.max(22, base + 2));
          return 38;
        });
        let excess = 0;
        for (let index = 0; index < allocation.length; index += 1) {
          const limit = caps[index] ?? 38;
          const current = allocation[index] ?? 0;
          if (current > limit) {
            excess += current - limit;
            allocation[index] = limit;
          }
        }
        let guard = 0;
        while (excess > 0 && guard < 2000) {
          let progressed = false;
          for (let index = 0; index < allocation.length && excess > 0; index += 1) {
            const limit = caps[index] ?? 38;
            const current = allocation[index] ?? 0;
            if (current < limit) {
              allocation[index] = current + 1;
              excess -= 1;
              progressed = true;
            }
          }
          if (!progressed) break;
          guard += 1;
        }
        let index = 0;
        while (excess > 0 && allocation.length > 0 && guard < 4000) {
          const slotIndex = index % allocation.length;
          const current = allocation[slotIndex] ?? 0;
          if (current < 44) {
            allocation[slotIndex] = current + 1;
            excess -= 1;
          }
          index += 1;
          guard += 1;
        }
      }
      const minuteTargets: Record<string, number> = {};
      const selectedPlayers: HotSeatPlayer[] = [];
      selected.forEach((entry, index) => {
        const minutes = allocation[index] ?? 1;
        minuteTargets[entry.player.playerId] = minutes;
        selectedPlayers.push(entry.player);
      });
      const rankedByMinutes = [...selectedPlayers].sort(
        (left, right) =>
          (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
      const starters = pickStarters(rankedByMinutes).slice(0, 5);
      return {
        starters,
        selected: selectedPlayers,
        minuteTargets,
      };
    },
    trainingIntensityFor(teamId) {
      if (mode !== 'living' || !flags.training) return null;
      return plans.get(teamId)?.trainingIntensity ?? null;
    },
    injuryRiskScaleFor(teamId) {
      if (mode !== 'living' || !flags.rest) return null;
      const plan = plans.get(teamId);
      if (plan === undefined) return null;
      return plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful'
        ? 0.74
        : null;
    },
    teamPlanFor(teamId) {
      return plans.get(teamId) ?? null;
    },
    snapshot() {
      return buildSnapshot(initialState.seasonYear);
    },
  };

  return runtime;
}

/**
 * In-game living-AI driver: manages the other franchises while the player's
 * team remains user-controlled across standard Hot Seat, Franchise, and
 * Fantasy Draft runs (including legacy saves with no explicit variant).
 * One-season Historical challenges keep canonical AI behavior. State is
 * persisted on `state.livingAi` so reloads resume the same league story.
 */
export function createHotSeatFranchiseAiDriver(
  initialState: HotSeatState,
): HotSeatAiExperimentRuntime | null {
  if (myNbaRunVariantOf(initialState) === 'historical') {
    return null;
  }
  return createHotSeatAiExperiment({
    initialState,
    mode: 'living',
    flags: DEFAULT_HOT_SEAT_LIVING_AI_FLAGS,
    includeUserTeamAsAi: false,
    persistSnapshot: true,
    snapshot: initialState.livingAi ?? null,
  });
}
