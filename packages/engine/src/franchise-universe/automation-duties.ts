import type {
  FranchiseUniverseCoaching,
  UniversePlayer,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { UNIVERSE_STARTING_FIVE_SIZE } from '@hoop-rush/data-contracts';
import { universeRestingForDay, universeTrainingIntensityOf } from './health.ts';
import { recommendedUniverseScheme } from './game-plan.ts';
import { nextUserGameDayOffset } from './commands/roster.ts';
import { twoWayGamesPlayedForTeam } from './roster.ts';
import { resolveUniverseRotation, universeTwoWayLockedIds } from './rotation.ts';
import { compareIds } from './util.ts';

const LOW_LOAD_THRESHOLD = 70;
const HIGH_AVERAGE_FATIGUE = 60;
const REST_FATIGUE_THRESHOLD = 75;
const MAX_AUTO_RESTS = 2;
const MIN_AVAILABLE_AFTER_REST = 5;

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

function samePlayerList(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  if (left === undefined || right === undefined || left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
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
    },
  );
  const startingFive = resolution.starters.slice(0, UNIVERSE_STARTING_FIVE_SIZE);
  const minuteTargets = { ...resolution.minuteTargets };
  const schemeId = recommendedUniverseScheme(roster);
  const current: FranchiseUniverseCoaching = state.coaching;
  if (
    samePlayerList(current.startingFive, startingFive) &&
    sameNumberRecord(current.minuteTargets, minuteTargets) &&
    current.schemeId === schemeId &&
    current.prepId === undefined
  ) {
    return null;
  }
  const next: FranchiseUniverseCoaching = {
    ...current,
    startingFive: [...startingFive],
    minuteTargets,
    schemeId,
  };
  delete next.prepId;
  state.coaching = next;
  return 'Staff set the rotation, minutes, and best-fit system.';
}

/** Whether a two-way player is locked out by the regular-season appearance limit. */
function lockedTwoWayIdsFor(state: UniverseState, roster: readonly UniversePlayer[]): Set<string> {
  return universeTwoWayLockedIds(roster, {
    phase: state.phase,
    twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, state.userTeamId),
  });
}

/**
 * Conservative deterministic health staff: lightens training when team load or
 * average fatigue is high, and rests heavily fatigued players for the next
 * game only when enough healthy bodies remain.
 */
export function applyUniverseAutoHealth(state: UniverseState): { notes: string[] } {
  if (state.status !== 'active' && state.status !== 'continued') return { notes: [] };
  const notes: string[] = [];
  const roster = userRosterOf(state);
  if (roster.length === 0) return { notes };
  const existingHealth = state.season.health[state.userTeamId];
  const healthPlayers = existingHealth?.players ?? {};
  const averageFatigue =
    roster.reduce((sum, player) => sum + (healthPlayers[player.playerId]?.fatigue ?? 0), 0) /
    roster.length;
  const trainingLoad = existingHealth?.trainingLoad ?? 20;
  const targetIntensity =
    trainingLoad >= LOW_LOAD_THRESHOLD || averageFatigue >= HIGH_AVERAGE_FATIGUE
      ? 'light'
      : 'standard';
  if (universeTrainingIntensityOf(state) !== targetIntensity) {
    state.coaching = { ...state.coaching, trainingIntensity: targetIntensity };
    notes.push(
      targetIntensity === 'light'
        ? 'Staff lightened training to manage team load.'
        : 'Staff set training back to standard load.',
    );
  }
  const nextDay = nextUserGameDayOffset(state);
  if (nextDay === null) return { notes };
  const lockedTwoWay = lockedTwoWayIdsFor(state, roster);
  const available = roster.filter((player) => {
    const health = healthPlayers[player.playerId];
    return (
      (health?.injuryGamesRemaining ?? 0) <= 0 &&
      !lockedTwoWay.has(player.playerId) &&
      !universeRestingForDay(health, nextDay)
    );
  });
  const restSlots = Math.min(
    MAX_AUTO_RESTS,
    Math.max(0, available.length - MIN_AVAILABLE_AFTER_REST),
  );
  if (restSlots <= 0) return { notes };
  const candidates = roster
    .filter((player) => {
      const health = healthPlayers[player.playerId];
      if (health === undefined) return false;
      if ((health.injuryGamesRemaining ?? 0) > 0) return false;
      if (lockedTwoWay.has(player.playerId)) return false;
      if (universeRestingForDay(health, nextDay)) return false;
      return health.fatigue >= REST_FATIGUE_THRESHOLD;
    })
    .sort(
      (left, right) =>
        (healthPlayers[right.playerId]?.fatigue ?? 0) -
          (healthPlayers[left.playerId]?.fatigue ?? 0) || compareIds(left.playerId, right.playerId),
    )
    .slice(0, restSlots);
  if (candidates.length === 0) return { notes };
  let teamHealth = existingHealth;
  if (teamHealth === undefined) {
    teamHealth = { teamId: state.userTeamId, players: {}, trainingLoad: 20 };
    state.season.health[state.userTeamId] = teamHealth;
  }
  const names: string[] = [];
  for (const player of candidates) {
    const health = teamHealth.players[player.playerId];
    if (health === undefined) continue;
    health.restUntilDay = nextDay;
    names.push(player.displayName);
  }
  if (names.length > 0) {
    notes.push(`Staff scheduled rest for ${names.join(', ')} for the next game.`);
  }
  return { notes };
}
