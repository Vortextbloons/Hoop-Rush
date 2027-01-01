import type {
  FranchiseUniverseCoaching,
  PlayerId,
  UniverseOffseasonProgram,
  UniversePlayer,
  UniverseState,
  UniverseTrainingFocus,
} from '@hoop-rush/data-contracts';
import { UNIVERSE_MAX_PLAYER_MINUTES, UNIVERSE_STARTING_FIVE_SIZE } from '@hoop-rush/data-contracts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { PROGRESSION_GROWTH_FAMILIES, growthFamilyScores, type GrowthFamily } from '../progression/families.ts';
import { ROLE_PROMISE_TEMPLATES } from '../offseason/motivation.ts';
import { universeLoadProfileFor, universeRestingForDay, universeTrainingIntensityOf } from './health.ts';
import { recommendedUniverseSchemeForStaff } from './game-plan.ts';
import { nextUserGameDayOffset } from './commands/roster.ts';
import { scheduleForState } from './phases/game-sim.ts';
import { twoWayGamesPlayedForTeam } from './roster.ts';
import { resolveUniverseRotation, universeTwoWayLockedIds } from './rotation.ts';
import { staffAggressivenessOf, universeAutomationSettingsOf, type StaffAggressivenessPreset } from './automation-settings.ts';
import { compareIds } from './util.ts';
import { applyRebuildRushRotationSafeguards } from './variants/rebuild-rush/restrictions.ts';

const LOW_LOAD_THRESHOLD = 70;
const MIN_AVAILABLE_AFTER_REST = 5;
/** Baseline minutes (or overall) at which a player is a real rotation body worth resting. */
const ROTATION_BASELINE_MIN = 16;
const ROTATION_OVERALL_MIN = 76;
const DENSE_WINDOW_DAYS = 4;
const DENSE_GAMES_MIN = 3;
/** Absolute staff minute caps for gassed regulars; absolute ceilings cannot ratchet down over repeat runs. */
const ALL_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function isRotationPlayer(player: UniversePlayer): boolean {
  return minutesBaselineOf(player) >= ROTATION_BASELINE_MIN || player.summaryRatings.overallRating >= ROTATION_OVERALL_MIN;
}

interface UpcomingUserGame {
  readonly slot: number;
  readonly dayOffset: number;
}

/** Unplayed user fixtures in schedule order (regular season; slot-gated like the sim loop). */
function upcomingUserGames(state: UniverseState): UpcomingUserGame[] {
  if (state.phase !== 'regular-season') return [];
  return scheduleForState(state)
    .filter(
      (game) =>
        game.slot > state.season.completedRegularSlots && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    )
    .map((game) => ({ slot: game.slot, dayOffset: game.dayOffset }))
    .sort((left, right) => left.slot - right.slot || left.dayOffset - right.dayOffset);
}

function userRosterOf(state: UniverseState): UniversePlayer[] {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function sameNumberRecord(
  left: Readonly<Record<string, number>> | undefined,
  right: Readonly<Record<string, number>> | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => left[key] === right[key]);
}

function samePlayerList(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  if (left === undefined || right === undefined || left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
}

/** Promised-minute floors for your roster, from role promises (explicit minutes or the role expectation). */
function rolePromiseFloorsOf(state: UniverseState, roster: readonly UniversePlayer[]): Record<string, number> | undefined {
  const promises = state.rolePromises;
  if (promises === undefined) return undefined;
  const rosterIds = new Set(roster.map((player) => String(player.playerId)));
  const floors: Record<string, number> = {};
  for (const [playerId, promise] of Object.entries(promises)) {
    if (String(promise.teamId) !== String(state.userTeamId) || !rosterIds.has(playerId)) continue;
    if (promise.expiresSeasonYear !== undefined && state.seasonYear > promise.expiresSeasonYear) continue;
    floors[playerId] = promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
  }
  return Object.keys(floors).length > 0 ? floors : undefined;
}

/**
 * Deterministic staff rotation and game-plan sync: auto starters, normalized
 * minute targets, and the best-fit system. Preserves the player's development
 * focus and clears a manual opponent prep so staff picks it per game.
 */
export function applyUniverseAutoRotation(state: UniverseState): string | null {
  if (state.status !== 'active' && state.status !== 'continued') return null;
  const roster = userRosterOf(state);
  if (roster.length === 0) return null;
  const teamHealth = state.season.health[state.userTeamId] ?? null;
  const dayOffset = nextUserGameDayOffset(state);
  const minuteFloors = universeAutomationSettingsOf(state).respectRolePromises ? rolePromiseFloorsOf(state, roster) : undefined;
  const resolution = resolveUniverseRotation(
    roster,
    state.coaching.developmentPlayerId === undefined || state.coaching.developmentPlayerId === null
      ? {}
      : { developmentPlayerId: state.coaching.developmentPlayerId },
    teamHealth,
    {
      phase: state.phase,
      ...(dayOffset === null ? {} : { dayOffset }),
      twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, state.userTeamId),
      ...(minuteFloors === undefined ? {} : { minuteFloors }),
    },
  );
  const startingFive = resolution.starters.slice(0, UNIVERSE_STARTING_FIVE_SIZE);
  const minuteTargets = applyStaffFatigueMinuteCaps(
    roster,
    { ...resolution.minuteTargets },
    teamHealth?.players ?? {},
    staffAggressivenessOf(state).minuteCaps,
  );
  const schemeId = recommendedUniverseSchemeForStaff(state, state.userTeamId);
  const current: FranchiseUniverseCoaching = state.coaching;
  state.coaching = { ...current, startingFive: [...startingFive], minuteTargets };
  applyRebuildRushRotationSafeguards(state);
  const finalStarters = state.coaching.startingFive ?? startingFive;
  const finalMinutes = state.coaching.minuteTargets ?? minuteTargets;
  if (
    samePlayerList(current.startingFive, finalStarters) &&
    sameNumberRecord(current.minuteTargets, finalMinutes) &&
    current.schemeId === schemeId &&
    current.prepId === undefined
  ) {
    state.coaching = current;
    return null;
  }
  const next: FranchiseUniverseCoaching = { ...current, startingFive: [...finalStarters], minuteTargets: finalMinutes, schemeId };
  delete next.prepId;
  state.coaching = next;
  return 'Staff set the rotation, minutes, and best-fit system.';
}

/**
 * Staff minute caps for gassed regulars: a player at 88+ fatigue does not
 * play starter minutes tonight no matter what the baseline says. Freed
 * minutes flow to fresher rotation-mates (35+ fatigue keeps its share),
 * capped at the human max, so the plan still totals 240 when legs allow.
 */
function applyStaffFatigueMinuteCaps(
  roster: readonly UniversePlayer[],
  targets: Record<string, number>,
  healthPlayers: Readonly<Record<string, { readonly fatigue?: number } | undefined>>,
  minuteCaps: StaffAggressivenessPreset['minuteCaps'],
): Record<string, number> {
  let freed = 0;
  for (const player of roster) {
    const fatigue = healthPlayers[player.playerId]?.fatigue ?? 0;
    const capRule = minuteCaps.find((rule) => fatigue >= rule.fatigueMin);
    if (capRule === undefined) continue;
    const current = targets[player.playerId] ?? 0;
    if (current > capRule.cap) {
      freed += current - capRule.cap;
      targets[player.playerId] = capRule.cap;
    }
  }
  if (freed <= 0) return targets;
  const recipients = roster
    .filter((player) => (targets[player.playerId] ?? 0) > 0 && (healthPlayers[player.playerId]?.fatigue ?? 0) < 70)
    .sort(
      (left, right) =>
        (targets[right.playerId] ?? 0) - (targets[left.playerId] ?? 0) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  let cursor = 0;
  let guard = 0;
  while (freed > 0 && recipients.length > 0 && guard < 1000) {
    guard += 1;
    const player = recipients[cursor % recipients.length];
    cursor += 1;
    if (player === undefined) break;
    const current = targets[player.playerId] ?? 0;
    if (current >= UNIVERSE_MAX_PLAYER_MINUTES) continue;
    targets[player.playerId] = current + 1;
    freed -= 1;
  }
  return targets;
}

/** Whether a two-way player is locked out by the regular-season appearance limit. */
function lockedTwoWayIdsFor(state: UniverseState, roster: readonly UniversePlayer[]): Set<string> {
  return universeTwoWayLockedIds(roster, { phase: state.phase, twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, state.userTeamId) });
}

/**
 * Conservative deterministic health staff, reading the schedule the way a
 * real training staff does: training lightens when the *rotation's* legs
 * are gone (fresh bench legs do not drag the whole team down, tired
 * starters do), and rests go to rotation regulars whose fatigue is
 * compounded by acute-load risk — never to the twelfth man, never at the
 * cost of uncovering a position, and a truly gassed player (93+) ahead of
 * back-to-backs sits the whole dense pair instead of grinding through it.
 */
export function applyUniverseAutoHealth(state: UniverseState): { notes: string[] } {
  if (state.status !== 'active' && state.status !== 'continued') return { notes: [] };
  const notes: string[] = [];
  const roster = userRosterOf(state);
  if (roster.length === 0) return { notes };
  const existingHealth = state.season.health[state.userTeamId];
  const healthPlayers = existingHealth?.players ?? {};
  const upcoming = upcomingUserGames(state);
  const nextDay = nextUserGameDayOffset(state);
  const gamesInWindow = nextDay === null ? 0 : upcoming.filter((game) => game.dayOffset <= nextDay + DENSE_WINDOW_DAYS).length;
  const denseStretch = gamesInWindow >= DENSE_GAMES_MIN;

  const rotation = roster.filter(isRotationPlayer);
  const fatigueById = (playerId: string): number => healthPlayers[playerId]?.fatigue ?? 0;
  const rotationAverageFatigue =
    rotation.length === 0
      ? roster.reduce((sum, player) => sum + fatigueById(player.playerId), 0) / roster.length
      : rotation.reduce((sum, player) => sum + fatigueById(player.playerId), 0) / rotation.length;
  const preset = staffAggressivenessOf(state);
  const settings = universeAutomationSettingsOf(state);
  const trainingLoad = existingHealth?.trainingLoad ?? 20;
  const targetIntensity =
    trainingLoad >= LOW_LOAD_THRESHOLD ||
    rotationAverageFatigue >= preset.rotationFatigueLight ||
    (denseStretch && rotationAverageFatigue >= preset.rotationFatigueLightDense)
      ? 'light'
      : 'standard';
  if (universeTrainingIntensityOf(state) !== targetIntensity) {
    state.coaching = { ...state.coaching, trainingIntensity: targetIntensity };
    notes.push(targetIntensity === 'light' ? 'Staff lightened training to manage team load.' : 'Staff set training back to standard load.');
  }
  if (nextDay === null) return { notes };
  const lockedTwoWay = lockedTwoWayIdsFor(state, roster);
  const available = roster.filter((player) => {
    const health = healthPlayers[player.playerId];
    return (health?.injuryGamesRemaining ?? 0) <= 0 && !lockedTwoWay.has(player.playerId) && !universeRestingForDay(health, nextDay);
  });
  const restCeiling = denseStretch ? preset.maxRestsDense : preset.maxRests;
  // Rests already scheduled for this game (staff or manual) count against
  // the ceiling: re-running staff duties before the game must not stack a
  // new rest on top of each previous run.
  const alreadyResting = roster.filter((player) => universeRestingForDay(healthPlayers[player.playerId], nextDay)).length;
  const restSlots = Math.min(restCeiling - alreadyResting, Math.max(0, available.length - MIN_AVAILABLE_AFTER_REST));
  if (restSlots <= 0) return { notes };

  interface RestCandidate {
    readonly player: UniversePlayer;
    readonly fatigue: number;
    readonly score: number;
  }
  const scoreOf = (player: UniversePlayer): RestCandidate | null => {
    if (!isRotationPlayer(player)) return null;
    if (settings.playoffStarProtection && state.phase === 'playoffs' && player.summaryRatings.overallRating >= 82) return null;
    const health = healthPlayers[player.playerId];
    if (health === undefined) return null;
    if ((health.injuryGamesRemaining ?? 0) > 0) return null;
    if (lockedTwoWay.has(player.playerId)) return null;
    if (universeRestingForDay(health, nextDay)) return null;
    const load = universeLoadProfileFor(player, health, nextDay);
    const fatiguedEnough =
      health.fatigue >= preset.restFatigue ||
      (health.fatigue >= preset.restFatigueWithLoadRisk && load.riskMultiplier >= preset.restLoadRiskMin);
    if (!fatiguedEnough) return null;
    const score = health.fatigue + (load.riskMultiplier - 1) * 16 + (player.summaryRatings.overallRating >= 84 ? 2 : 0);
    return { player, fatigue: health.fatigue, score };
  };
  const candidates = roster
    .map(scoreOf)
    .filter((candidate): candidate is RestCandidate => candidate !== null)
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    );
  if (candidates.length === 0) return { notes };

  const secondGameDay = upcoming[1]?.dayOffset ?? null;
  const accepted: RestCandidate[] = [];
  const acceptedIds = new Set<string>();
  for (const candidate of candidates) {
    if (accepted.length >= restSlots) break;
    const remaining = available.filter((player) => player.playerId !== candidate.player.playerId && !acceptedIds.has(player.playerId));
    const covered = ALL_POSITIONS.every((position) => remaining.some((player) => player.positions.playable.includes(position)));
    if (!covered) continue;
    accepted.push(candidate);
    acceptedIds.add(candidate.player.playerId);
  }
  if (accepted.length === 0) return { notes };

  let teamHealth = existingHealth;
  if (teamHealth === undefined) {
    teamHealth = { teamId: state.userTeamId, players: {}, trainingLoad: 20 };
    state.season.health[state.userTeamId] = teamHealth;
  }
  const names: string[] = [];
  const twoGameNames: string[] = [];
  for (const candidate of accepted) {
    const health = teamHealth.players[candidate.player.playerId];
    if (health === undefined) continue;
    const sitsTwo = candidate.fatigue >= preset.restTwoGameFatigue && secondGameDay !== null && secondGameDay <= nextDay + 2;
    health.restUntilDay = sitsTwo ? secondGameDay : nextDay;
    names.push(candidate.player.displayName);
    if (sitsTwo) twoGameNames.push(candidate.player.displayName);
  }
  if (names.length > 0) {
    notes.push(`Staff scheduled rest for ${names.join(', ')} for the next game.`);
  }
  if (twoGameNames.length > 0) {
    notes.push(`Staff also held ${twoGameNames.join(', ')} out for the second game of the back-to-back.`);
  }
  return { notes };
}

/**
 * Staff development focus: the extra reps always chase the young regular
 * with the most untapped ceiling (largest potential-overall gap, then
 * overall). Clearing to nobody is a real answer on a veteran roster.
 */
export function applyUniverseAutoDevelopmentFocus(state: UniverseState): string | null {
  if (state.status !== 'active' && state.status !== 'continued') return null;
  if (!universeAutomationSettingsOf(state).autoDevelopmentFocus) return null;
  const roster = userRosterOf(state);
  if (roster.length === 0) return null;
  const candidate = roster
    .filter(
      (player) => player.age <= 23 && player.potentialOverall - player.summaryRatings.overallRating >= 5 && minutesBaselineOf(player) >= 8,
    )
    .sort(
      (left, right) =>
        right.potentialOverall - right.summaryRatings.overallRating - (left.potentialOverall - left.summaryRatings.overallRating) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )[0];
  const nextId: PlayerId | null = candidate?.playerId ?? null;
  const currentId: PlayerId | null = state.coaching.developmentPlayerId ?? null;
  if (nextId === currentId) return null;
  const nextCoaching: FranchiseUniverseCoaching = { ...state.coaching };
  if (nextId === null) delete nextCoaching.developmentPlayerId;
  else nextCoaching.developmentPlayerId = nextId;
  state.coaching = nextCoaching;
  return candidate === undefined
    ? 'Staff cleared the development focus — no young regulars qualify.'
    : `Staff made ${candidate.displayName} the development focus.`;
}

const FOCUS_BY_WEAKEST_FAMILY: Readonly<Record<GrowthFamily, UniverseTrainingFocus>> = {
  athleticism: 'athleticism',
  shooting: 'shooting',
  playmaking: 'playmaking',
  perimeterDefense: 'defense',
  rimProtection: 'defense',
  rebounding: 'rebounding',
};

/**
 * Staff practice plan: the training focus chases the young rotation core's
 * weakest growth family, and the offseason program follows the roster's
 * health and age (recovery for a banged-up room, skills for the young,
 * strength for veterans or a soft frontcourt). Practice intensity and the
 * development player stay with health staff / their own toggles. With no
 * young core to read, the current focus is left untouched.
 */
export function applyUniverseAutoCoachingPlan(state: UniverseState): string | null {
  if (state.status !== 'active' && state.status !== 'continued') return null;
  if (!universeAutomationSettingsOf(state).autoCoachingPlan) return null;
  const roster = userRosterOf(state);
  if (roster.length === 0) return null;

  const youngCore = roster.filter((player) => player.age <= 26 && minutesBaselineOf(player) >= 8);
  let focus: UniverseTrainingFocus | null = null;
  let weakestFamily: GrowthFamily | null = null;
  if (youngCore.length > 0) {
    const totals = new Map<GrowthFamily, number>(PROGRESSION_GROWTH_FAMILIES.map((family) => [family, 0]));
    for (const player of youngCore) {
      const scores = growthFamilyScores(player.detailedRatings);
      for (const family of PROGRESSION_GROWTH_FAMILIES) totals.set(family, (totals.get(family) ?? 0) + scores[family]);
    }
    weakestFamily =
      [...PROGRESSION_GROWTH_FAMILIES].sort(
        (left, right) =>
          (totals.get(left) ?? 0) / youngCore.length - (totals.get(right) ?? 0) / youngCore.length || compareIds(left, right),
      )[0] ?? null;
    if (weakestFamily !== null) focus = FOCUS_BY_WEAKEST_FAMILY[weakestFamily];
  }

  const rotation = roster.filter(isRotationPlayer);
  const pool = rotation.length > 0 ? rotation : roster;
  const averageAge = pool.reduce((sum, player) => sum + player.age, 0) / pool.length;
  const healthPlayers = state.season.health[state.userTeamId]?.players ?? {};
  const averageFatigue = pool.reduce((sum, player) => sum + (healthPlayers[player.playerId]?.fatigue ?? 0), 0) / pool.length;
  const injuredShare = roster.filter((player) => (healthPlayers[player.playerId]?.injuryGamesRemaining ?? 0) > 0).length / roster.length;
  let program: UniverseOffseasonProgram;
  if (injuredShare >= 0.25 || averageFatigue >= 62) program = 'recovery';
  else if (averageAge <= 25.5) program = 'skills';
  else if (averageAge >= 28) program = 'strength';
  else if (weakestFamily === 'athleticism' || weakestFamily === 'rebounding') program = 'strength';
  else program = 'skills';

  const currentFocus = state.coaching.trainingFocus ?? null;
  const currentProgram = state.coaching.offseasonProgram ?? null;
  const nextFocus = focus ?? currentFocus;
  if (nextFocus === currentFocus && program === currentProgram) return null;
  const next: FranchiseUniverseCoaching = { ...state.coaching, offseasonProgram: program };
  if (nextFocus === null) delete next.trainingFocus;
  else next.trainingFocus = nextFocus;
  state.coaching = next;
  return `Staff set the practice plan: ${nextFocus ?? 'balanced'} training focus, ${program} offseason program.`;
}
