import type {
  FranchiseTimeline,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTrainingFocus,
  HotSeatTrainingIntensity,
  PlayerId,
  ProgressionSkillFamily,
  Seed,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { allocateMinutes, minutesBaselineOf, pickStarters } from '../league/rotation.ts';
import { createHotSeatReplacementPlayer } from '../modes/hot-seat/replacement-player.ts';
import { rosterCountsForTeam, signFreeAgentToTeam } from '../modes/hot-seat/roster.ts';
import { toTradeLeagueIndex } from '../modes/hot-seat/projections.ts';
import { shopTradePlayer } from '../trade/finder.ts';
import { _findProposalForCandidate } from '../modes/hot-seat/ai-gm-search.ts';
import { _executeAiTrade } from '../modes/hot-seat/ai-gm-support.ts';
import { _dealSummary } from '../modes/hot-seat/ai-gm-rumors.ts';
import type { _MarketCandidate } from '../modes/hot-seat/ai-gm-market.ts';
import type {
  HotSeatLabRotationPlan,
  HotSeatLabRotationRequest,
} from '../modes/hot-seat/lab-hooks.ts';
import type { LabEventSink } from './events.ts';
import {
  clamp,
  compareIds,
  labSeed,
  recentTeamRecord,
  rosterAverageAge,
  rosterTopTalent,
  round1,
  teamGamesPlayed,
  teamRoster,
} from './util.ts';

export interface LivingTeamState {
  readonly teamId: string;
  timeline: FranchiseTimeline;
  baseTimeline: FranchiseTimeline;
  readonly gmPersonality: string;
  trainingFocus: HotSeatTrainingFocus;
  trainingFamily: ProgressionSkillFamily;
  trainingIntensity: HotSeatTrainingIntensity;
  developmentPlayerId: string | null;
  lastTrainingSlot: number;
  lastPivotSlot: number;
  pivots: number;
  starRestGames: number;
  restEvents: number;
  injuryCoverSignings: number;
  injuryCoverPromotions: number;
  deadlineMoves: number;
  deadlineMovesBySeason: Map<number, number>;
  coveredInjuryKeys: Set<string>;
  promotedPlayerIds: Set<string>;
  currentSeasonFocusLog: Array<{
    slot: number;
    focus: HotSeatTrainingFocus;
    intensity: HotSeatTrainingIntensity;
  }>;
}

export interface LivingAiState {
  readonly runSeed: Seed;
  readonly teams: Map<string, LivingTeamState>;
  readonly timelines: Map<string, FranchiseTimeline>;
  injuryCoverCandidatesGenerated: number;
  readonly takenNames: Set<string>;
  totalStarRests: number;
  totalPivots: number;
  totalInjuryCover: number;
  totalDeadlineMoves: number;
  totalTrades: number;
  weeklyFocusChanges: number;
}

const TIMELINE_ORDER: readonly FranchiseTimeline[] = [
  'all-in-contender',
  'playoff-hopeful',
  'stuck-in-the-middle',
  'soft-retool',
  'full-tank',
];

const FOCUS_LABELS: Readonly<Record<HotSeatTrainingFocus, string>> = {
  shooting: 'shooting',
  defense: 'defense',
  playmaking: 'playmaking',
  rebounding: 'rebounding',
  athleticism: 'athleticism',
  iq: 'IQ',
};

export function timelineLabel(timeline: FranchiseTimeline): string {
  switch (timeline) {
    case 'all-in-contender':
      return 'All-In Contender';
    case 'playoff-hopeful':
      return 'Playoff Hopeful';
    case 'stuck-in-the-middle':
      return 'Stuck in the Middle';
    case 'soft-retool':
      return 'Soft Retool';
    case 'full-tank':
      return 'Full Tank';
  }
}

function shiftTimeline(timeline: FranchiseTimeline, delta: number): FranchiseTimeline {
  const index = TIMELINE_ORDER.indexOf(timeline);
  const next = clamp(index + delta, 0, TIMELINE_ORDER.length - 1);
  return TIMELINE_ORDER[next] ?? timeline;
}

export function chaosGmPanicEligible(input: {
  readonly recentWins: number;
  readonly recentLosses: number;
  readonly recent4Wins: number;
  readonly recent4Losses: number;
}): boolean {
  const recentTotal = input.recentWins + input.recentLosses;
  const recentPct = recentTotal === 0 ? 0.5 : input.recentWins / recentTotal;
  const recent4Total = input.recent4Wins + input.recent4Losses;
  const fourGameSkid = recent4Total >= 4 && input.recent4Losses >= 4;
  const sub500Slump = recentTotal >= 4 && recentPct < 0.5;
  return fourGameSkid || sub500Slump;
}

export function inferInitialTimelines(state: HotSeatState): Map<string, FranchiseTimeline> {
  const ranked = [...state.teams]
    .map((team) => {
      const roster = teamRoster(state, team.teamId);
      const talent = rosterTopTalent(roster, 5);
      const depth = rosterTopTalent(roster, 9) * 0.35;
      const age = rosterAverageAge(roster);
      const youthBonus = age <= 25 ? 2.5 : age <= 27 ? 1 : 0;
      return {
        teamId: team.teamId,
        gmPersonality: team.gmPersonality ?? 'balanced',
        score: talent + depth + youthBonus,
      };
    })
    .sort((left, right) => right.score - left.score || compareIds(left.teamId, right.teamId));
  const count = ranked.length;
  const result = new Map<string, FranchiseTimeline>();
  ranked.forEach((entry, index) => {
    const share = count === 0 ? 0 : index / count;
    let timeline: FranchiseTimeline;
    if (count <= 6) {
      timeline =
        index === 0
          ? 'all-in-contender'
          : index <= Math.floor(count / 2)
            ? 'playoff-hopeful'
            : index >= count - 1
              ? 'full-tank'
              : index === count - 2
                ? 'soft-retool'
                : 'stuck-in-the-middle';
    } else {
      timeline =
        share < 0.14
          ? 'all-in-contender'
          : share < 0.4
            ? 'playoff-hopeful'
            : share < 0.65
              ? 'stuck-in-the-middle'
              : share < 0.85
                ? 'soft-retool'
                : 'full-tank';
    }
    if (entry.gmPersonality === 'tank-commander') timeline = 'full-tank';
    else if (entry.gmPersonality === 'win-now-desperate' && timeline === 'playoff-hopeful') {
      timeline = 'all-in-contender';
    } else if (entry.gmPersonality === 'win-now-desperate' && timeline === 'stuck-in-the-middle') {
      timeline = 'playoff-hopeful';
    } else if (entry.gmPersonality === 'chaos-gm') {
      const rng = createRng(labSeed(state.runSeed, 'chaos-timeline', entry.teamId));
      timeline = shiftTimeline(timeline, rng.nextInt(-1, 1));
    }
    result.set(entry.teamId, timeline);
  });
  return result;
}

function pickTrainingFocus(roster: readonly HotSeatPlayer[]): HotSeatTrainingFocus {
  const rotation = [...roster]
    .sort((left, right) => minutesBaselineOf(right) - minutesBaselineOf(left))
    .slice(0, 8);
  if (rotation.length === 0) return 'defense';
  const avg = (fn: (player: HotSeatPlayer) => number): number =>
    rotation.reduce((sum, player) => sum + fn(player), 0) / rotation.length;
  const scores: Array<[HotSeatTrainingFocus, number]> = [
    [
      'shooting',
      avg((player) => player.detailedRatings.threePoint) * 0.7 +
        avg((player) => player.tendencies.threePointRate) * 0.3,
    ],
    [
      'defense',
      avg(
        (player) =>
          (player.detailedRatings.perimeterDefense +
            player.detailedRatings.interiorDefense +
            player.detailedRatings.defensiveIq) /
          3,
      ),
    ],
    [
      'playmaking',
      avg((player) => (player.detailedRatings.passing + player.detailedRatings.offensiveIq) / 2),
    ],
    [
      'rebounding',
      avg(
        (player) =>
          (player.detailedRatings.offensiveRebound + player.detailedRatings.defensiveRebound) / 2,
      ),
    ],
    [
      'athleticism',
      avg(
        (player) =>
          (player.detailedRatings.speed +
            player.detailedRatings.vertical +
            player.detailedRatings.strength) /
          3,
      ),
    ],
    [
      'iq',
      avg(
        (player) => (player.detailedRatings.offensiveIq + player.detailedRatings.defensiveIq) / 2,
      ),
    ],
  ];
  const weakest = scores.sort((left, right) => left[1] - right[1])[0];
  return weakest?.[0] ?? 'defense';
}

function focusFamilyFor(focus: HotSeatTrainingFocus): ProgressionSkillFamily {
  if (focus === 'playmaking') return 'iq';
  if (focus === 'shooting') return 'shooting';
  if (focus === 'defense') return 'defense';
  if (focus === 'rebounding') return 'rebounding';
  return 'athleticism';
}

function avgRotationFatigue(state: HotSeatState, teamId: string): number {
  const roster = teamRoster(state, teamId)
    .sort((left, right) => minutesBaselineOf(right) - minutesBaselineOf(left))
    .slice(0, 8);
  if (roster.length === 0) return 0;
  const health = state.season.health[teamId]?.players ?? {};
  const values = roster.map((player) => health[player.playerId]?.fatigue ?? 0);
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function pickDevelopmentPlayer(roster: readonly HotSeatPlayer[]): string | null {
  const young = [...roster]
    .filter((player) => player.age <= 23)
    .sort(
      (left, right) =>
        right.potentialOverall - left.potentialOverall ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )[0];
  return young?.playerId ?? null;
}

export function createLivingAiState(input: {
  readonly state: HotSeatState;
  readonly runSeed: Seed;
  readonly emit: LabEventSink;
}): LivingAiState {
  const timelines = inferInitialTimelines(input.state);
  const teams = new Map<string, LivingTeamState>();
  const takenNames = new Set<string>([
    ...input.state.players.map((player) => player.displayName),
    ...input.state.freeAgentPlayers.map((player) => player.displayName),
  ]);
  for (const team of [...input.state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    const roster = teamRoster(input.state, team.teamId);
    const timeline = timelines.get(team.teamId) ?? 'stuck-in-the-middle';
    const focus =
      timeline === 'full-tank' || timeline === 'soft-retool'
        ? pickTrainingFocus(roster) === 'defense'
          ? 'shooting'
          : pickTrainingFocus(roster)
        : pickTrainingFocus(roster);
    const teamState: LivingTeamState = {
      teamId: team.teamId,
      timeline,
      baseTimeline: timeline,
      gmPersonality: team.gmPersonality ?? 'balanced',
      trainingFocus: focus,
      trainingFamily: focusFamilyFor(focus),
      trainingIntensity: timeline === 'full-tank' ? 'light' : 'standard',
      developmentPlayerId:
        timeline === 'full-tank' || timeline === 'soft-retool'
          ? pickDevelopmentPlayer(roster)
          : null,
      lastTrainingSlot: 0,
      lastPivotSlot: -99,
      pivots: 0,
      starRestGames: 0,
      restEvents: 0,
      injuryCoverSignings: 0,
      injuryCoverPromotions: 0,
      deadlineMoves: 0,
      deadlineMovesBySeason: new Map(),
      coveredInjuryKeys: new Set(),
      promotedPlayerIds: new Set(),
      currentSeasonFocusLog: [],
    };
    teams.set(team.teamId, teamState);
    input.emit({
      kind: 'living-timeline',
      teamId: team.teamId,
      headline: `${team.displayName} timeline: ${timelineLabel(timeline)}`,
      detail: `GM ${teamState.gmPersonality} · ${String(roster.length)} players · top-5 talent ${round1(rosterTopTalent(roster, 5))} · avg age ${round1(rosterAverageAge(roster))}.`,
      importance: timeline === 'all-in-contender' || timeline === 'full-tank' ? 2 : 1,
    });
  }
  return {
    runSeed: input.runSeed,
    teams,
    timelines: new Map(timelines),
    injuryCoverCandidatesGenerated: 0,
    takenNames,
    totalStarRests: 0,
    totalPivots: 0,
    totalInjuryCover: 0,
    totalDeadlineMoves: 0,
    totalTrades: 0,
    weeklyFocusChanges: 0,
  };
}

export function ensureLivingTeam(
  livingState: LivingAiState,
  state: HotSeatState,
  teamId: string,
): LivingTeamState {
  const existing = livingState.teams.get(teamId);
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (existing !== undefined) return existing;
  const roster = teamRoster(state, teamId);
  const timeline = livingState.timelines.get(teamId) ?? 'stuck-in-the-middle';
  const focus = pickTrainingFocus(roster);
  const created: LivingTeamState = {
    teamId,
    timeline,
    baseTimeline: timeline,
    gmPersonality: team?.gmPersonality ?? 'balanced',
    trainingFocus: focus,
    trainingFamily: focusFamilyFor(focus),
    trainingIntensity: 'standard',
    developmentPlayerId: null,
    lastTrainingSlot: 0,
    lastPivotSlot: -99,
    pivots: 0,
    starRestGames: 0,
    restEvents: 0,
    injuryCoverSignings: 0,
    injuryCoverPromotions: 0,
    deadlineMoves: 0,
    deadlineMovesBySeason: new Map(),
    coveredInjuryKeys: new Set(),
    promotedPlayerIds: new Set(),
    currentSeasonFocusLog: [],
  };
  livingState.teams.set(teamId, created);
  return created;
}

export function assignWeeklyTrainingFocus(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly slot: number;
  readonly emit: LabEventSink;
  readonly force?: boolean;
}): void {
  const { state, livingState, slot, emit } = input;
  if (state.phase !== 'regular-season') return;
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const teamState = ensureLivingTeam(livingState, state, team.teamId);
    if (!input.force && slot - teamState.lastTrainingSlot < 10 && slot !== 1) continue;
    const roster = teamRoster(state, team.teamId);
    if (roster.length === 0) continue;
    const avgFatigue = avgRotationFatigue(state, team.teamId);
    const exhausted = avgFatigue >= 48;
    const gamesLeft = 82 - state.season.completedRegularSlots;
    let focus: HotSeatTrainingFocus;
    let intensity: HotSeatTrainingIntensity;
    let developmentFocus: string | null = null;
    if (teamState.timeline === 'full-tank' || teamState.timeline === 'soft-retool') {
      focus = pickTrainingFocus(roster);
      if (focus === 'defense' && teamState.timeline === 'soft-retool') focus = 'shooting';
      if (teamState.timeline === 'full-tank') {
        const youngThree = roster
          .filter((player) => player.age <= 23)
          .map((player) => player.detailedRatings.threePoint);
        if (
          youngThree.length > 0 &&
          youngThree.reduce((sum, value) => sum + value, 0) / youngThree.length < 68
        ) {
          focus = 'shooting';
        }
      }
      developmentFocus = pickDevelopmentPlayer(roster);
      intensity = exhausted ? 'light' : 'standard';
    } else if (
      teamState.timeline === 'all-in-contender' ||
      teamState.timeline === 'playoff-hopeful'
    ) {
      const playoffPush = gamesLeft <= 24 || slot >= 58;
      focus = playoffPush
        ? 'defense'
        : roster.some((player) => player.detailedRatings.defensiveIq < 68)
          ? 'defense'
          : 'iq';
      intensity = exhausted ? 'light' : playoffPush && avgFatigue < 38 ? 'heavy' : 'standard';
    } else {
      focus = pickTrainingFocus(roster);
      developmentFocus = pickDevelopmentPlayer(roster);
      intensity = exhausted ? 'light' : 'standard';
    }
    if (exhausted) {
      intensity = 'light';
    }
    const changed =
      focus !== teamState.trainingFocus ||
      intensity !== teamState.trainingIntensity ||
      developmentFocus !== teamState.developmentPlayerId;
    teamState.trainingFocus = focus;
    teamState.trainingFamily = focusFamilyFor(focus);
    teamState.trainingIntensity = intensity;
    teamState.developmentPlayerId = developmentFocus;
    teamState.lastTrainingSlot = slot;
    teamState.currentSeasonFocusLog.push({ slot, focus, intensity });
    if (changed) livingState.weeklyFocusChanges += 1;
    if (changed && (slot === 1 || slot % 20 < 10)) {
      emit({
        kind: 'living-training-focus',
        teamId: team.teamId,
        headline: `${team.displayName} weekly plan: ${FOCUS_LABELS[focus]} · ${intensity} load`,
        detail: `Fatigue ${round1(avgFatigue)} · ${exhausted ? 'easing off load' : teamState.timeline === 'full-tank' ? 'young-player development' : teamState.timeline === 'all-in-contender' ? 'pre-playoff sharpening' : 'situational focus'}${developmentFocus === null ? '' : ` · development rep: ${roster.find((player) => player.playerId === developmentFocus)?.displayName ?? developmentFocus}`}.`,
        importance: 1,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Role-matched injury cover & roster maintenance
// ---------------------------------------------------------------------------

export type RoleNeed =
  | 'rim-protector'
  | 'guard-creator'
  | 'wing-shooter'
  | 'wing-defender'
  | 'rebounder'
  | 'best-available';

export function roleNeedLabel(need: RoleNeed): string {
  switch (need) {
    case 'rim-protector':
      return 'rim protector';
    case 'guard-creator':
      return 'guard creator';
    case 'wing-shooter':
      return 'wing shooter';
    case 'wing-defender':
      return 'wing defender';
    case 'rebounder':
      return 'glass cleaner';
    case 'best-available':
      return 'best available';
  }
}

export function roleScore(player: HotSeatPlayer, need: RoleNeed): number {
  const r = player.detailedRatings;
  const primary = player.positions.primary;
  const big = primary === 'C' || primary === 'PF';
  const guard = primary === 'PG' || primary === 'SG';
  const wing = primary === 'SF' || primary === 'SG';
  switch (need) {
    case 'rim-protector':
      return (
        (big ? 18 : -15) +
        r.block * 0.35 +
        r.interiorDefense * 0.25 +
        r.defensiveRebound * 0.2 +
        r.strength * 0.1 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'guard-creator':
      return (
        (guard ? 16 : -12) +
        r.passing * 0.3 +
        r.ballHandling * 0.25 +
        r.offensiveIq * 0.2 +
        r.threePoint * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'wing-shooter':
      return (
        (wing ? 12 : -10) +
        r.threePoint * 0.4 +
        player.tendencies.spotUpRate * 0.15 +
        r.perimeterDefense * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'wing-defender':
      return (
        (wing || big ? 8 : -8) +
        r.perimeterDefense * 0.3 +
        r.defensiveIq * 0.25 +
        r.steal * 0.2 +
        r.speed * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'rebounder':
      return (
        (big ? 12 : -8) +
        r.defensiveRebound * 0.35 +
        r.offensiveRebound * 0.25 +
        r.strength * 0.2 +
        r.interiorDefense * 0.1
      );
    case 'best-available':
      return player.summaryRatings.overallRating;
  }
}

export function needForInjuredPlayer(player: HotSeatPlayer): RoleNeed {
  const r = player.detailedRatings;
  const primary = player.positions.primary;
  const big = primary === 'C' || primary === 'PF';
  const guard = primary === 'PG' || primary === 'SG';
  if (big) {
    return r.block >= 66 || r.interiorDefense >= 68 ? 'rim-protector' : 'rebounder';
  }
  if (guard) {
    return r.passing >= 68 || r.ballHandling >= 68 ? 'guard-creator' : 'wing-shooter';
  }
  return r.threePoint >= 68 ? 'wing-shooter' : 'wing-defender';
}

function teamRoleNeed(
  state: HotSeatState,
  teamId: string,
): { need: RoleNeed; injured: HotSeatPlayer | null } {
  const roster = teamRoster(state, teamId);
  const rotation = [...roster]
    .sort(
      (left, right) =>
        minutesBaselineOf(right) - minutesBaselineOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 8);
  const health = state.season.health[teamId]?.players ?? {};
  const injuredRotation = rotation
    .map((player) => ({ player, games: health[player.playerId]?.injuryGamesRemaining ?? 0 }))
    .filter((entry) => entry.games >= 3)
    .sort(
      (left, right) =>
        right.games - left.games ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating,
    )[0];
  if (injuredRotation !== undefined) {
    return { need: needForInjuredPlayer(injuredRotation.player), injured: injuredRotation.player };
  }
  // No injury: fill the weakest rotation hole (big protection, guard depth, or shooting).
  const starters = rotation.slice(0, 5);
  const bigProtection = starters
    .filter(
      (player) =>
        player.positions.playable.includes('C') || player.positions.playable.includes('PF'),
    )
    .map(
      (player) => player.detailedRatings.block * 0.5 + player.detailedRatings.interiorDefense * 0.5,
    );
  const avgBig =
    bigProtection.length === 0
      ? 40
      : bigProtection.reduce((sum, value) => sum + value, 0) / bigProtection.length;
  if (avgBig < 66) return { need: 'rim-protector', injured: null };
  const avgThree =
    rotation.reduce((sum, player) => sum + player.detailedRatings.threePoint, 0) /
    Math.max(1, rotation.length);
  if (avgThree < 64) return { need: 'wing-shooter', injured: null };
  const guardCount = roster.filter((player) => player.positions.playable.includes('PG')).length;
  if (guardCount <= 1) return { need: 'guard-creator', injured: null };
  return { need: 'best-available', injured: null };
}

function generateCoverCandidate(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly teamId: string;
}): HotSeatPlayer {
  const existingIds = new Set([
    ...input.state.players.map((player) => player.playerId as string),
    ...input.state.freeAgentPlayers.map((player) => player.playerId as string),
  ]);
  let index = input.livingState.injuryCoverCandidatesGenerated + 1;
  let candidate: HotSeatPlayer | null = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    index = input.livingState.injuryCoverCandidatesGenerated + 1;
    input.livingState.injuryCoverCandidatesGenerated = index;
    const playerId =
      `hs-lab-cover-${String(input.state.seasonYear)}-${input.teamId}-${String(index)}` as PlayerId;
    if (existingIds.has(playerId)) continue;
    const generated = createHotSeatReplacementPlayer({
      runSeed: input.state.runSeed,
      seasonYear: input.state.seasonYear,
      seasonKey: input.state.seasonKey,
      teamId: input.teamId as HotSeatPlayer['teamId'],
      index,
      playerId,
      takenNames: input.livingState.takenNames,
      baseSeasonYear: input.state.header.startedSeasonYear,
      capSeasonYear: input.state.seasonYear,
    });
    existingIds.add(generated.playerId);
    input.livingState.takenNames.add(generated.displayName);
    candidate = generated;
    break;
  }
  if (candidate === null) {
    throw new Error(
      `franchise lab living ai: could not generate cover candidate for ${input.teamId}`,
    );
  }
  return candidate;
}

function bestCoverCandidate(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly teamId: string;
  readonly need: RoleNeed;
}): HotSeatPlayer {
  const pool = [...input.state.freeAgentPlayers].sort(
    (left, right) =>
      roleScore(right, input.need) - roleScore(left, input.need) ||
      compareIds(left.playerId, right.playerId),
  );
  const bestPool = pool[0];
  if (bestPool !== undefined && roleScore(bestPool, input.need) >= 48) return bestPool;
  // Generate a few deterministic candidates and pick the best role fit.
  let bestGenerated: HotSeatPlayer | null = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const generated = generateCoverCandidate(input);
    const score = roleScore(generated, input.need);
    if (score > bestScore) {
      bestScore = score;
      bestGenerated = generated;
    } else {
      // Keep the unused candidate in the unsigned pool as future depth.
      input.state.freeAgentPlayers.push({
        ...generated,
        contract: { ...generated.contract, signedSeasonKey: input.state.seasonKey },
      });
    }
  }
  if (bestGenerated === null) {
    throw new Error('franchise lab living ai: no cover candidate generated');
  }
  return bestGenerated;
}

function ensureCandidateInPool(state: HotSeatState, candidate: HotSeatPlayer): void {
  if (!state.freeAgentPlayers.some((player) => player.playerId === candidate.playerId)) {
    state.freeAgentPlayers.push(candidate);
    state.freeAgentPlayers.sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
    if (state.freeAgentPlayers.length > 400)
      state.freeAgentPlayers = state.freeAgentPlayers.slice(0, 400);
  }
}

export function maintainLivingRoster(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly slot: number;
  readonly emit: LabEventSink;
}): void {
  const { state, livingState, emit } = input;
  if (state.phase !== 'regular-season') return;
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const teamState = ensureLivingTeam(livingState, state, team.teamId);
    const roster = teamRoster(state, team.teamId);
    const health = state.season.health[team.teamId]?.players ?? {};
    const rotation = [...roster]
      .sort(
        (left, right) =>
          minutesBaselineOf(right) - minutesBaselineOf(left) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )
      .slice(0, 8);
    const injuredRotation = rotation
      .filter((player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) >= 3)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );

    // 1) Cover significant injuries: promote an in-house fit or sign role-matched depth.
    for (const injured of injuredRotation.slice(0, 2)) {
      const injuryKey = `${String(state.seasonYear)}:${injured.playerId}:${health[injured.playerId]?.injuryLabel ?? 'injury'}`;
      if (teamState.coveredInjuryKeys.has(injuryKey)) continue;
      teamState.coveredInjuryKeys.add(injuryKey);
      const need = needForInjuredPlayer(injured);
      const healthyRoster = roster.filter(
        (player) =>
          player.playerId !== injured.playerId &&
          (health[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
      );
      const topRotationIds = new Set(rotation.map((player) => player.playerId));
      const internalCandidates = healthyRoster
        .filter(
          (player) =>
            !topRotationIds.has(player.playerId) ||
            (player.age <= 24 && roleScore(player, need) >= 60),
        )
        .sort(
          (left, right) =>
            roleScore(right, need) - roleScore(left, need) ||
            compareIds(left.playerId, right.playerId),
        );
      const internal = internalCandidates[0];
      if (internal !== undefined && roleScore(internal, need) >= 56) {
        teamState.promotedPlayerIds.add(internal.playerId);
        teamState.injuryCoverPromotions += 1;
        livingState.totalInjuryCover += 1;
        const severity = health[injured.playerId]?.injuryLabel ?? 'injury';
        emit({
          kind: 'living-injury-cover',
          teamId: team.teamId,
          playerId: internal.playerId,
          headline: `${team.displayName} promote ${internal.displayName} as ${roleNeedLabel(need)} cover`,
          detail: `${injured.displayName} out with ${severity} (${String(health[injured.playerId]?.injuryGamesRemaining ?? 0)} games) — internal ${roleNeedLabel(need)} fit ${String(Math.round(roleScore(internal, need)))} steps into the rotation instead of a random guard.`,
          importance: 2,
        });
        continue;
      }
      const counts = rosterCountsForTeam(state, team.teamId);
      if (counts.standardSlotsUsed >= 15) continue;
      const candidate = bestCoverCandidate({ state, livingState, teamId: team.teamId, need });
      ensureCandidateInPool(state, candidate);
      try {
        const outcome = signFreeAgentToTeam({
          state,
          teamId: team.teamId,
          playerId: candidate.playerId,
          contractKind: 'standard-minimum',
          years: 1,
        });
        teamState.injuryCoverSignings += 1;
        livingState.totalInjuryCover += 1;
        const severity = health[injured.playerId]?.injuryLabel ?? 'injury';
        emit({
          kind: 'living-injury-cover',
          teamId: team.teamId,
          playerId: candidate.playerId,
          headline: `${team.displayName} sign ${roleNeedLabel(need)} ${outcome.playerName} to cover ${injured.displayName}`,
          detail: `${injured.displayName} out with ${severity} (${String(health[injured.playerId]?.injuryGamesRemaining ?? 0)} games); role fit ${String(Math.round(roleScore(candidate, need)))} beats the generic best-overall queue.`,
          importance: 2,
        });
      } catch {
        // Roster/cap edge case: leave the hole for the rotation to absorb.
      }
    }

    // 2) Fill a genuine roster hole below the 12-man minimum from the unsigned
    // pool by role fit (the baseline's front-of-queue order is the gap here).
    let guardLoop = 0;
    while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < 12 && guardLoop < 6) {
      guardLoop += 1;
      const { need, injured } = teamRoleNeed(state, team.teamId);
      const pool = [...state.freeAgentPlayers].sort(
        (left, right) =>
          roleScore(right, need) - roleScore(left, need) ||
          compareIds(left.playerId, right.playerId),
      );
      const candidate = pool[0];
      if (candidate === undefined) break;
      try {
        const outcome = signFreeAgentToTeam({
          state,
          teamId: team.teamId,
          playerId: candidate.playerId,
          contractKind: 'standard-minimum',
          years: 1,
        });
        teamState.injuryCoverSignings += 1;
        livingState.totalInjuryCover += 1;
        emit({
          kind: 'living-injury-cover',
          teamId: team.teamId,
          playerId: candidate.playerId,
          headline: `${team.displayName} fill roster hole with ${roleNeedLabel(need)} ${outcome.playerName}`,
          detail:
            injured === null
              ? `Minimum roster fill chosen by role fit (${String(Math.round(roleScore(candidate, need)))}) rather than front-of-queue overall.`
              : `Covering ${injured.displayName} with a ${roleNeedLabel(need)} instead of a generic filler.`,
          importance: 1,
        });
      } catch {
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Timeline-driven rotation & star rest
// ---------------------------------------------------------------------------

function previousGameDay(state: HotSeatState, teamId: string): number | null {
  const previous = state.season.games.findLast(
    (game) =>
      game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId),
  );
  return previous?.dayOffset ?? null;
}

export function livingRotationForTeam(
  request: HotSeatLabRotationRequest,
  livingState: LivingAiState,
  emit: LabEventSink,
): HotSeatLabRotationPlan | null {
  if (request.isUser) return null;
  const teamState = livingState.teams.get(request.teamId);
  if (teamState === undefined) return null;
  const eligible = request.eligible;
  if (eligible.length < 5) return null;
  const health = request.teamHealth.players;
  const slot = request.state.season.completedRegularSlots + 1;
  const lastDay = previousGameDay(request.state, request.teamId);
  const backToBack =
    request.phase === 'regular' &&
    lastDay !== null &&
    request.dayOffset - lastDay <= 1 &&
    request.dayOffset > lastDay;
  const weights = new Map<string, number>();
  for (const player of eligible) {
    const games = player.anchors?.gamesPlayed ?? 20;
    const confidence = Math.sqrt(clamp(games / 20, 0, 1));
    let weight = clamp(minutesBaselineOf(player) * confidence, 1, 44);
    const entry = health[player.playerId];
    const fatigue = entry?.fatigue ?? 0;
    const returning = (entry?.returnGamesRemaining ?? 0) > 0;
    const young = player.age <= 23;
    const old = player.age >= 30;
    const star = player.summaryRatings.overallRating >= 80;
    const timeline = teamState.timeline;
    if (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') {
      if (player.age >= 28 && player.summaryRatings.overallRating >= 76) weight *= 1.1;
      if (player.age <= 21 && player.summaryRatings.overallRating < 74) weight *= 0.82;
    } else if (timeline === 'soft-retool') {
      if (young) weight *= 1.22;
      if (old && player.summaryRatings.overallRating < 82) weight *= 0.82;
    } else if (timeline === 'full-tank') {
      if (young)
        weight *=
          1.45 + Math.max(0, player.potentialOverall - player.summaryRatings.overallRating) * 0.025;
      if (old) weight *= 0.5;
      const shutDown =
        request.phase === 'regular' &&
        old &&
        (slot >= 42 || fatigue >= 30 || (player.durability.rating < 65 && slot >= 20));
      if (shutDown) weight *= 0.1;
    }
    if (teamState.promotedPlayerIds.has(player.playerId)) weight *= 1.55;
    if (returning) {
      const limit = entry?.minutesLimit;
      weight = limit === null || limit === undefined ? weight * 0.9 : Math.min(weight, limit);
    }
    // Aging/loaded stars rest on back-to-backs for competitive teams.
    const restCandidate =
      request.phase === 'regular' &&
      backToBack &&
      (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') &&
      (player.age >= 32 ||
        (player.age >= 29 && minutesBaselineOf(player) >= 32) ||
        fatigue >= 52) &&
      (star || player.age >= 33);
    if (restCandidate) {
      const otherHealthy = eligible.filter(
        (candidate) => candidate.playerId !== player.playerId,
      ).length;
      if (otherHealthy >= 8) {
        weight = 0;
        if (!teamState.coveredInjuryKeys.has(`rest:${player.playerId}:${String(slot)}`)) {
          teamState.coveredInjuryKeys.add(`rest:${player.playerId}:${String(slot)}`);
          teamState.starRestGames += 1;
          teamState.restEvents += 1;
          livingState.totalStarRests += 1;
          emit({
            kind: 'living-star-rest',
            teamId: request.teamId,
            playerId: player.playerId,
            headline: `${request.state.teams.find((team) => team.teamId === request.teamId)?.displayName ?? request.teamId} rest ${player.displayName} on back-to-back`,
            detail: `${player.age}-year-old · fatigue ${String(Math.round(fatigue))} · ${timelineLabel(timeline)} load management; ${String(eligible.length - 1)} healthy bodies available.`,
            importance: 2,
          });
        }
      }
    }
    weights.set(player.playerId, weight);
  }
  // Tankers experiment with weird youth lineups periodically.
  if (teamState.timeline === 'full-tank' && request.phase === 'regular' && slot % 9 === 0) {
    const rng = createRng(
      labSeed(
        request.state.runSeed,
        'weird-lineup',
        request.teamId,
        request.state.seasonYear,
        slot,
      ),
    );
    const youngest = [...eligible].filter((player) => player.age <= 23);
    const pick = youngest.length > 0 ? youngest[rng.nextInt(0, youngest.length - 1)] : undefined;
    if (pick !== undefined) {
      weights.set(pick.playerId, Math.min(40, (weights.get(pick.playerId) ?? 12) * 1.7));
    }
  }
  const positives = eligible.filter((player) => (weights.get(player.playerId) ?? 0) > 0);
  if (positives.length < 5) return null;
  const ordered = [...positives].sort(
    (left, right) =>
      (weights.get(right.playerId) ?? 0) - (weights.get(left.playerId) ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const active = ordered.slice(0, 12);
  const allocation = allocateMinutes(
    active.map((player) => weights.get(player.playerId) ?? 1),
    240,
    42,
  );
  const minuteTargets: Record<string, number> = {};
  for (const player of eligible) minuteTargets[player.playerId] = 0;
  active.forEach((player, index) => {
    minuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const ranked = active
    .map((player) => ({ player, minutes: minuteTargets[player.playerId] ?? 0 }))
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    );
  const starters = pickStarters(ranked.map((entry) => entry.player));
  return { minuteTargets, starters };
}

// ---------------------------------------------------------------------------
// Timeline pivots & deadline drama
// ---------------------------------------------------------------------------

export function deadlineBuyerOverpays(input: {
  readonly buyerTeamId: string;
  readonly proposal: TradeProposal;
  readonly target: {
    readonly overall: number;
    readonly age: number;
    readonly contract: { readonly yearsRemaining: number };
  };
  readonly state: HotSeatState;
}): boolean {
  const side = input.proposal.sides.find((entry) => entry.teamId === input.buyerTeamId);
  if (side === undefined) return true;
  if (input.target.overall >= 82) return false;
  const outgoingPlayers = side.playerIds
    .map((playerId) => input.state.players.find((player) => player.playerId === playerId))
    .filter((player): player is HotSeatPlayer => player !== undefined);
  const bestOutgoingOverall = outgoingPlayers.reduce(
    (best, player) => Math.max(best, player.summaryRatings.overallRating),
    0,
  );
  const givesComparableOrBetter = outgoingPlayers.some(
    (player) =>
      player.summaryRatings.overallRating >= input.target.overall - 1 &&
      player.age <= input.target.age + 1 &&
      player.contract.yearsRemaining >= input.target.contract.yearsRemaining,
  );
  const givesStarterPlusExtras =
    outgoingPlayers.some(
      (player) => player.summaryRatings.overallRating >= 72 && player.age <= 29,
    ) &&
    (side.assetIds.length > 0 || outgoingPlayers.length > 1);
  const tradeForRental = input.target.contract.yearsRemaining <= 1;
  const attachedPicksToComparablePlayer =
    side.assetIds.length > 0 && bestOutgoingOverall >= input.target.overall - 2;
  return (
    givesComparableOrBetter ||
    (tradeForRental && givesStarterPlusExtras) ||
    attachedPicksToComparablePlayer
  );
}

function executeDeadlineTrade(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly teamId: string;
  readonly mode: 'buy-rental' | 'dump-expiring' | 'panic-overpay';
  readonly slot: number;
  readonly emit: LabEventSink;
  readonly slotStartRosterIds?: ReadonlyMap<string, ReadonlySet<string>>;
}): boolean {
  const { state, livingState, teamId, mode, slot, emit } = input;
  const ownedAtSlotStart = (playerId: string, ownerTeamId: string): boolean => {
    const set = input.slotStartRosterIds?.get(ownerTeamId);
    return set === undefined || set.has(playerId);
  };
  const teamName = state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const index = toTradeLeagueIndex(state);
  const aiTeams = [...state.teams]
    .filter((team) => team.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const rng = createRng(
    labSeed(state.runSeed, 'deadline-drama', state.seasonYear, slot, teamId, mode),
  );
  let proposal: TradeProposal | null = null;
  let reason = '';
  if (mode === 'dump-expiring') {
    const expiring = [...(index.playersByTeam.get(teamId) ?? [])]
      .filter(
        (player) =>
          player.contract.yearsRemaining <= 1 &&
          player.age >= 27 &&
          ownedAtSlotStart(player.playerId, teamId),
      )
      .sort(
        (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
      )[0];
    if (expiring === undefined) return false;
    const candidate: _MarketCandidate = {
      sellerTeamId: expiring.teamId,
      playerId: expiring.playerId,
      assetId: null,
      kind: 'seller-window',
    };
    const found = _findProposalForCandidate(state, candidate, rng, { allowThreeTeam: false });
    if (found === null) return false;
    proposal = found.proposal;
    reason = `${teamName} dump expiring ${expiring.displayName} (${found.reason})`;
  } else {
    const sellers = aiTeams
      .filter((team) => team.teamId !== teamId)
      .filter((team) => {
        const timeline = livingState.timelines.get(team.teamId);
        return (
          timeline === 'soft-retool' ||
          timeline === 'full-tank' ||
          timeline === 'stuck-in-the-middle'
        );
      });
    const targets = sellers
      .flatMap((team) =>
        (index.playersByTeam.get(team.teamId) ?? []).map((player) => ({ player, team })),
      )
      .filter(
        ({ player, team }) =>
          player.contract.yearsRemaining <= 2 &&
          player.age >= 26 &&
          player.overall >= 72 &&
          ownedAtSlotStart(player.playerId, team.teamId),
      )
      .sort(
        (left, right) =>
          right.player.overall - left.player.overall ||
          compareIds(left.player.playerId, right.player.playerId),
      )
      .slice(0, 5);
    for (const { player: target } of targets) {
      const offers = shopTradePlayer(index, target.teamId, target.playerId, { maxOffers: 6 });
      const buyerOffer =
        offers.find((offer) => offer.partnerTeamId === teamId) ??
        (mode === 'panic-overpay'
          ? offers.find((offer) => {
              const side = offer.proposal.sides.find((entry) => entry.teamId === teamId);
              return side !== undefined && !side.playerIds.includes(target.playerId);
            })
          : undefined);
      if (buyerOffer === undefined) continue;
      // Ensure the buying team is actually the one paying (not selling).
      const buyerSide = buyerOffer.proposal.sides.find((side) => side.teamId === teamId);
      if (buyerSide === undefined || buyerSide.playerIds.includes(target.playerId)) continue;
      if (
        deadlineBuyerOverpays({
          buyerTeamId: teamId,
          proposal: buyerOffer.proposal,
          target: {
            overall: target.overall,
            age: target.age,
            contract: { yearsRemaining: target.contract.yearsRemaining },
          },
          state,
        })
      ) {
        continue;
      }
      proposal = buyerOffer.proposal;
      reason =
        mode === 'panic-overpay'
          ? `${teamName} panic-overpays for ${target.displayName} (${buyerOffer.reason})`
          : `${teamName} buys rental ${target.displayName} for a playoff push (${buyerOffer.reason})`;
      break;
    }
    if (proposal === null) {
      // Fall back to the shared star-demand search so surging teams still find a framework.
      const candidatePool = aiTeams
        .filter((team) => team.teamId !== teamId)
        .flatMap((team) =>
          (index.playersByTeam.get(team.teamId) ?? [])
            .filter(
              (player) =>
                player.contract.yearsRemaining <= 2 &&
                player.age >= 26 &&
                player.overall >= 74 &&
                ownedAtSlotStart(player.playerId, team.teamId),
            )
            .map((player) => player),
        )
        .sort(
          (left, right) =>
            right.overall - left.overall || compareIds(left.playerId, right.playerId),
        )
        .slice(0, 4);
      for (const target of candidatePool) {
        const candidate: _MarketCandidate = {
          sellerTeamId: target.teamId,
          playerId: target.playerId,
          assetId: null,
          kind: 'buyer-window',
        };
        const found = _findProposalForCandidate(state, candidate, rng, { allowThreeTeam: false });
        if (found === null) continue;
        const teamSide = found.proposal.sides.find((side) => side.teamId === teamId);
        if (teamSide === undefined || teamSide.playerIds.includes(target.playerId)) continue;
        if (
          deadlineBuyerOverpays({
            buyerTeamId: teamId,
            proposal: found.proposal,
            target: {
              overall: target.overall,
              age: target.age,
              contract: { yearsRemaining: target.contract.yearsRemaining },
            },
            state,
          })
        ) {
          continue;
        }
        proposal = found.proposal;
        reason = `${teamName} explores the rental market for ${target.displayName} (${found.reason})`;
        break;
      }
    }
  }
  if (proposal === null) return false;
  const applied = _executeAiTrade(state, proposal, slot, _dealSummary(state, proposal, reason));
  if (!applied) return false;
  livingState.totalDeadlineMoves += 1;
  livingState.totalTrades += 1;
  const incomingIds =
    mode === 'dump-expiring'
      ? []
      : proposal.sides.filter((side) => side.teamId !== teamId).flatMap((side) => side.playerIds);
  const incomingNames = incomingIds.map(
    (playerId) =>
      state.players.find((player) => player.playerId === playerId)?.displayName ?? playerId,
  );
  emit({
    kind: mode === 'panic-overpay' ? 'living-deadline-drama' : 'living-trade',
    teamId,
    headline:
      mode === 'dump-expiring'
        ? `${teamName} sell at the deadline`
        : mode === 'panic-overpay'
          ? `${teamName} make a volatile panic move`
          : `${teamName} buy a deadline rental`,
    detail: `${reason} · ${mode === 'dump-expiring' ? 'expiring money cleared for the future.' : `incoming: ${incomingNames.length === 0 ? 'package' : incomingNames.slice(0, 3).join(', ')}.`} Real trade engine accepted the framework; no draft or cap rules bypassed.`,
    importance: 3,
  });
  return true;
}

export function livingAfterSlot(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly slot: number;
  readonly phase: 'regular' | 'playoff';
  readonly emit: LabEventSink;
}): void {
  const { state, livingState, slot, phase, emit } = input;
  if (phase !== 'regular') return;
  if (state.phase !== 'regular-season') return;
  const deadline = state.header.tradeDeadlineSlot;
  const slotStartRosterIds = new Map<string, Set<string>>();
  for (const team of state.teams) {
    slotStartRosterIds.set(
      team.teamId,
      new Set(
        state.players
          .filter((player) => player.teamId === team.teamId)
          .map((player) => player.playerId),
      ),
    );
  }
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const teamState = ensureLivingTeam(livingState, state, team.teamId);
    const record = teamGamesPlayed(state, team.teamId);
    const total = record.wins + record.losses;
    if (total === 0) continue;
    const winPct = record.wins / total;
    const recent = recentTeamRecord(state, team.teamId, 10);
    const recentTotal = recent.wins + recent.losses;
    const recentPct = recentTotal === 0 ? 0.5 : recent.wins / recentTotal;
    const roster = teamRoster(state, team.teamId);
    const health = state.season.health[team.teamId]?.players ?? {};
    const stars = [...roster]
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )
      .slice(0, 2);
    const starOut = stars.find(
      (player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) >= 15,
    );
    let nextTimeline: FranchiseTimeline | null = null;
    let pivotReason = '';
    const current = teamState.timeline;
    if (current === 'all-in-contender') {
      if (starOut !== undefined) {
        nextTimeline = 'soft-retool';
        pivotReason = `${starOut.displayName} out ${String(health[starOut.playerId]?.injuryGamesRemaining ?? 0)} games (~6+ weeks); pivot from all-in to selling`;
      } else if (total >= 22 && winPct < 0.44) {
        nextTimeline = recentPct < 0.4 ? 'soft-retool' : 'playoff-hopeful';
        pivotReason = `contender collapsed to ${String(record.wins)}-${String(record.losses)} (${String(Math.round(winPct * 100))}%), recent ${String(recent.wins)}-${String(recent.losses)}`;
      }
    } else if (current === 'playoff-hopeful') {
      if (starOut !== undefined || (total >= 24 && winPct < 0.37)) {
        nextTimeline = 'soft-retool';
        pivotReason =
          starOut !== undefined
            ? `${starOut.displayName} faces a long absence; pivot toward seller mode`
            : `playoff hopes fading at ${String(record.wins)}-${String(record.losses)}`;
      } else if (total >= 20 && winPct >= 0.6 && recentPct >= 0.6) {
        nextTimeline = 'all-in-contender';
        pivotReason = `surging at ${String(record.wins)}-${String(record.losses)} (recent ${String(recent.wins)}-${String(recent.losses)}); buying rentals`;
      }
    } else if (current === 'stuck-in-the-middle') {
      if (total >= 22 && winPct >= 0.58) {
        nextTimeline = 'playoff-hopeful';
        pivotReason = `climbing into the race at ${String(record.wins)}-${String(record.losses)}`;
      } else if (total >= 22 && winPct < 0.37) {
        nextTimeline = 'soft-retool';
        pivotReason = `falling out of the race at ${String(record.wins)}-${String(record.losses)}`;
      }
    } else if (current === 'soft-retool') {
      if (total >= 30 && winPct >= 0.56 && recentPct >= 0.55) {
        nextTimeline = 'playoff-hopeful';
        pivotReason = `young core surging at ${String(record.wins)}-${String(record.losses)}; re-entering the race`;
      } else if (total >= 30 && winPct < 0.3) {
        nextTimeline = 'full-tank';
        pivotReason = `slide at ${String(record.wins)}-${String(record.losses)}; full rebuild mode`;
      }
    } else if (current === 'full-tank' && teamState.gmPersonality === 'chaos-gm') {
      const rng = createRng(
        labSeed(state.runSeed, 'chaos-pivot', state.seasonYear, team.teamId, slot),
      );
      if (total >= 20 && rng.chance(0.12)) {
        nextTimeline = 'soft-retool';
        pivotReason = 'volatile GM flips direction mid-season';
      }
    }
    if (teamState.gmPersonality === 'chaos-gm' && nextTimeline === null) {
      const rng = createRng(
        labSeed(state.runSeed, 'chaos-pivot', state.seasonYear, team.teamId, slot),
      );
      const recent4 = recentTeamRecord(state, team.teamId, 4);
      const panicking = chaosGmPanicEligible({
        recentWins: recent.wins,
        recentLosses: recent.losses,
        recent4Wins: recent4.wins,
        recent4Losses: recent4.losses,
      });
      if (total >= 15 && slot - teamState.lastPivotSlot >= 20 && panicking && rng.chance(0.1)) {
        nextTimeline = shiftTimeline(current, 1);
        const fourGameSkid = recent4.wins + recent4.losses >= 4 && recent4.losses >= 4;
        pivotReason = `volatile GM ${team.gmPersonality} panics after recent ${String(recent.wins)}-${String(recent.losses)} form${fourGameSkid ? ' (4-game skid)' : ''}`;
      }
    }
    if (nextTimeline !== null && nextTimeline !== current && slot - teamState.lastPivotSlot >= 12) {
      teamState.timeline = nextTimeline;
      teamState.lastPivotSlot = slot;
      teamState.pivots += 1;
      livingState.timelines.set(team.teamId, nextTimeline);
      livingState.totalPivots += 1;
      emit({
        kind: 'living-timeline-pivot',
        teamId: team.teamId,
        headline: `${team.displayName} pivot: ${timelineLabel(current)} -> ${timelineLabel(nextTimeline)}`,
        detail: `${pivotReason} (${String(record.wins)}-${String(record.losses)}, GM ${teamState.gmPersonality}).`,
        importance: 3,
      });
      assignWeeklyTrainingFocus({ state, livingState, slot, emit, force: true });
    }

    // Deadline drama: only in the window before the deadline, capped per team/season.
    const movesThisSeason = teamState.deadlineMovesBySeason.get(state.seasonYear) ?? 0;
    const inDeadlineWindow = slot >= deadline - 10 && slot <= deadline;
    if (inDeadlineWindow && movesThisSeason < 2) {
      const timeline = teamState.timeline;
      const shouldBuy =
        (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') &&
        (winPct >= 0.55 || recentPct >= 0.6 || teamState.gmPersonality === 'win-now-desperate');
      const shouldDump =
        (timeline === 'soft-retool' || timeline === 'full-tank') &&
        roster.some((player) => player.age >= 27 && player.contract.yearsRemaining <= 1);
      const panic =
        teamState.gmPersonality === 'chaos-gm' &&
        (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') &&
        slot >= deadline - 4;
      if (shouldBuy || shouldDump || panic) {
        const mode = shouldDump ? 'dump-expiring' : panic ? 'panic-overpay' : 'buy-rental';
        const did = executeDeadlineTrade({
          state,
          livingState,
          teamId: team.teamId,
          mode,
          slot,
          emit,
          slotStartRosterIds,
        });
        if (did) {
          teamState.deadlineMoves += 1;
          teamState.deadlineMovesBySeason.set(state.seasonYear, movesThisSeason + 1);
        } else {
          // Record the attempt once so the wire remembers interest even if no framework closed.
          if (movesThisSeason === 0 && (slot === deadline - 6 || shouldDump)) {
            teamState.deadlineMovesBySeason.set(state.seasonYear, movesThisSeason + 1);
            emit({
              kind: 'living-deadline-drama',
              teamId: team.teamId,
              headline:
                mode === 'dump-expiring'
                  ? `${team.displayName} shop expiring contracts`
                  : `${team.displayName} probe the rental market`,
              detail: `Timeline ${timelineLabel(teamState.timeline)} · ${String(record.wins)}-${String(record.losses)} · no framework passed the real trade engine's legality and acceptance checks at slot ${String(slot)}.`,
              importance: 1,
            });
          }
        }
      }
    }
  }
}

export function livingTrainingPlanFor(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
  readonly teamId: string;
  readonly player: HotSeatPlayer;
  readonly isUser: boolean;
  readonly developmentMultiplier?: number;
}): {
  intensity: HotSeatTrainingIntensity;
  focusFamily: ProgressionSkillFamily | null;
  developmentFocus: boolean;
  growthMultiplier?: number;
} | null {
  if (input.isUser) return null;
  const teamState = input.livingState.teams.get(input.teamId);
  if (teamState === undefined) return null;
  const developmentFocus = teamState.developmentPlayerId === input.player.playerId;
  const growthMultiplier = input.developmentMultiplier ?? 1;
  return {
    intensity: teamState.trainingIntensity,
    focusFamily: teamState.trainingFamily,
    developmentFocus,
    ...(growthMultiplier === 1 ? {} : { growthMultiplier }),
  };
}

export function livingSummary(input: {
  readonly state: HotSeatState;
  readonly livingState: LivingAiState;
}): {
  timelines: Record<FranchiseTimeline, number>;
  totalStarRests: number;
  totalPivots: number;
  totalInjuryCover: number;
  totalDeadlineMoves: number;
  totalTrades: number;
  weeklyFocusChanges: number;
  teamRows: Array<{
    teamId: string;
    teamName: string;
    timeline: FranchiseTimeline;
    gmPersonality: string;
    trainingFocus: HotSeatTrainingFocus;
    trainingIntensity: HotSeatTrainingIntensity;
    starRestGames: number;
    injuryCover: number;
    pivots: number;
    deadlineMoves: number;
  }>;
} {
  const timelines: Record<FranchiseTimeline, number> = {
    'all-in-contender': 0,
    'playoff-hopeful': 0,
    'stuck-in-the-middle': 0,
    'soft-retool': 0,
    'full-tank': 0,
  };
  const teamRows = [...input.state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const teamState = input.livingState.teams.get(team.teamId);
      const timeline = teamState?.timeline ?? 'stuck-in-the-middle';
      timelines[timeline] += 1;
      return {
        teamId: team.teamId,
        teamName: team.displayName,
        timeline,
        gmPersonality: teamState?.gmPersonality ?? 'balanced',
        trainingFocus: teamState?.trainingFocus ?? 'defense',
        trainingIntensity: teamState?.trainingIntensity ?? 'standard',
        starRestGames: teamState?.starRestGames ?? 0,
        injuryCover:
          (teamState?.injuryCoverSignings ?? 0) + (teamState?.injuryCoverPromotions ?? 0),
        pivots: teamState?.pivots ?? 0,
        deadlineMoves: teamState?.deadlineMoves ?? 0,
      };
    });
  return {
    timelines,
    totalStarRests: input.livingState.totalStarRests,
    totalPivots: input.livingState.totalPivots,
    totalInjuryCover: input.livingState.totalInjuryCover,
    totalDeadlineMoves: input.livingState.totalDeadlineMoves,
    totalTrades: input.livingState.totalTrades,
    weeklyFocusChanges: input.livingState.weeklyFocusChanges,
    teamRows,
  };
}
