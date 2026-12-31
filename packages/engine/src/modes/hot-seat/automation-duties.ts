import type { HotSeatCoaching, HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
import { HOT_SEAT_STARTING_FIVE_SIZE } from '@hoop-rush/data-contracts';
import { hotSeatRestingForDay, hotSeatTrainingIntensityOf } from './health.ts';
import { recommendedHotSeatScheme } from './game-plan.ts';
import { scheduleForState } from './phases/game-sim.ts';
import { resolveHotSeatRotation, hotSeatTwoWayLockedIds } from './rotation.ts';
import { compareIds } from './util.ts';

const LOW_LOAD_THRESHOLD = 70;
const HIGH_AVERAGE_FATIGUE = 60;
const REST_FATIGUE_THRESHOLD = 75;
const MAX_AUTO_RESTS = 2;
const MIN_AVAILABLE_AFTER_REST = 5;

function userRosterOf(state: HotSeatState): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function nextUserGameDayOffset(state: HotSeatState): number | null {
  if (state.phase === 'regular-season') {
    const next = scheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots &&
        (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    return next?.dayOffset ?? null;
  }
  if (state.phase === 'playoffs') {
    const last = state.season.games.findLast(
      (game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId,
    );
    return last === undefined ? 249 : last.dayOffset + 3;
  }
  return null;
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
export function applyHotSeatAutoRotation(state: HotSeatState): string | null {
  if (state.status !== 'active' && state.status !== 'continued') return null;
  const roster = userRosterOf(state);
  if (roster.length === 0) return null;
  const teamHealth = state.season.health[state.userTeamId] ?? null;
  const dayOffset = nextUserGameDayOffset(state);
  const resolution = resolveHotSeatRotation(
    roster,
    state.coaching.developmentPlayerId === undefined || state.coaching.developmentPlayerId === null
      ? {}
      : { developmentPlayerId: state.coaching.developmentPlayerId },
    teamHealth,
    {
      phase: state.phase,
      ...(dayOffset === null ? {} : { dayOffset }),
      twoWayGamesPlayed: new Map(
        Object.entries(teamHealth?.players ?? {}).map(([playerId, entry]) => [
          playerId,
          entry.gamesPlayed,
        ]),
      ),
    },
  );
  const startingFive = resolution.starters.slice(0, HOT_SEAT_STARTING_FIVE_SIZE);
  const minuteTargets = { ...resolution.minuteTargets };
  const schemeId = recommendedHotSeatScheme(roster);
  const current: HotSeatCoaching = state.coaching;
  if (
    samePlayerList(current.startingFive, startingFive) &&
    sameNumberRecord(current.minuteTargets, minuteTargets) &&
    current.schemeId === schemeId &&
    current.prepId === undefined
  ) {
    return null;
  }
  const next: HotSeatCoaching = {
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
function lockedTwoWayIdsFor(state: HotSeatState, roster: readonly HotSeatPlayer[]): Set<string> {
  const teamHealth = state.season.health[state.userTeamId];
  return hotSeatTwoWayLockedIds(roster, {
    phase: state.phase,
    twoWayGamesPlayed: new Map(
      Object.entries(teamHealth?.players ?? {}).map(([playerId, entry]) => [
        playerId,
        entry.gamesPlayed,
      ]),
    ),
  });
}

/**
 * Conservative deterministic health staff: lightens training when team load or
 * average fatigue is high, and rests heavily fatigued players for the next
 * game only when enough healthy bodies remain.
 */
export function applyHotSeatAutoHealth(state: HotSeatState): { notes: string[] } {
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
  if (hotSeatTrainingIntensityOf(state) !== targetIntensity) {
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
      !hotSeatRestingForDay(health, nextDay)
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
      if (hotSeatRestingForDay(health, nextDay)) return false;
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
