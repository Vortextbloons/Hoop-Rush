import { LINEUP_STRUCTURE, type SimulationPlayer } from '@hoop-rush/data-contracts';
import { canPlay } from '../../domain/positions.ts';
import {
  FULL_COURT_MAX_ROSTER,
  FULL_COURT_MIN_ROSTER,
  FullCourtSetupError,
  type FullCourtAvailabilityEntry,
} from '../full-court/rotation.ts';

/** Active players a modern universe roster can dress for one fixture. */
export const HOOP_LEGACY_MIN_GAME_DAY_ROSTER = FULL_COURT_MIN_ROSTER;
export const HOOP_LEGACY_MAX_GAME_DAY_ROSTER = FULL_COURT_MAX_ROSTER;

export interface HoopLegacyGameDayRosterInput {
  readonly teamId: string;
  /** Active universe roster; a modern team carries 16–18 players. */
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  /**
   * Explicit active list of 5..12 player ids. Omit it to dress the best legal
   * group from the available roster.
   */
  readonly activePlayerIds?: readonly string[];
}

export interface HoopLegacyGameDayRoster {
  readonly teamId: string;
  /** Dressed players in their source roster order; player ids are unchanged. */
  readonly players: readonly SimulationPlayer[];
  /** Availability rows for the dressed players, in the same order. */
  readonly availability: readonly FullCourtAvailabilityEntry[];
  /** Every source roster player left off the active list, in roster order. */
  readonly inactivePlayerIds: readonly string[];
}

function rosterIndex(roster: readonly SimulationPlayer[]): Map<string, number> {
  const index = new Map<string, number>();
  for (const player of roster) {
    if (index.has(player.playerId)) {
      throw new FullCourtSetupError(
        'duplicate-player',
        `hoop legacy roster repeats player ${player.playerId}`,
      );
    }
    index.set(player.playerId, index.size);
  }
  return index;
}

function availabilityIndex(
  index: ReadonlyMap<string, number>,
  availability: readonly FullCourtAvailabilityEntry[],
): Map<string, FullCourtAvailabilityEntry> {
  const byId = new Map<string, FullCourtAvailabilityEntry>();
  for (const entry of availability) {
    if (!index.has(entry.playerId)) {
      throw new FullCourtSetupError(
        'unknown-player',
        `availability names ${entry.playerId}, which is not on the roster`,
      );
    }
    byId.set(entry.playerId, entry);
  }
  return byId;
}

/**
 * Seed-order score for cutting a 16–18 man roster to the game-day limit. It is
 * only a selection weight; the Full Court rotation still owns playing time.
 */
function selectionScore(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const canonical = player.ratingProfile?.canonicalOverall;
  if (canonical !== undefined) return canonical;
  const ratings = Object.values(player.ratings);
  return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
}

function selectionMinutes(player: SimulationPlayer): number {
  return player.anchors?.minutesPerGame ?? 0;
}

function playerAt(roster: readonly SimulationPlayer[], index: number): SimulationPlayer {
  const player = roster[index];
  if (player === undefined) {
    throw new FullCourtSetupError(
      'unknown-player',
      `hoop legacy roster lost roster index ${String(index)}`,
    );
  }
  return player;
}

interface RankedPlayer {
  readonly index: number;
  readonly playerId: string;
  readonly score: number;
  readonly minutes: number;
}

function rankedAvailablePlayers(
  roster: readonly SimulationPlayer[],
  availabilityById: ReadonlyMap<string, FullCourtAvailabilityEntry>,
): readonly RankedPlayer[] {
  const ranked: RankedPlayer[] = [];
  roster.forEach((player, index) => {
    if (availabilityById.get(player.playerId)?.available === false) return;
    ranked.push({
      index,
      playerId: player.playerId,
      score: selectionScore(player),
      minutes: selectionMinutes(player),
    });
  });
  ranked.sort((left, right) => {
    if (left.score !== right.score) return right.score - left.score;
    if (left.minutes !== right.minutes) return right.minutes - left.minutes;
    if (left.playerId !== right.playerId) return left.playerId < right.playerId ? -1 : 1;
    return left.index - right.index;
  });
  return ranked;
}

/**
 * Dresses a legal game-day group. Two coverage passes keep starter and reserve
 * depth at every lineup slot before the best remaining players fill the limit,
 * so a star-heavy perimeter cannot leave the team without a center.
 */
function selectAutoGameDay(
  roster: readonly SimulationPlayer[],
  ranked: readonly RankedPlayer[],
  limit: number,
): number[] {
  const selected = new Set<number>();
  const order: number[] = [];
  const add = (index: number): void => {
    if (selected.has(index) || order.length >= limit) return;
    selected.add(index);
    order.push(index);
  };
  for (let pass = 0; pass < 2; pass += 1) {
    for (const requirement of LINEUP_STRUCTURE) {
      if (order.length >= limit) break;
      const candidate = ranked.find(
        (entry) =>
          !selected.has(entry.index) &&
          canPlay(playerAt(roster, entry.index).positions, requirement),
      );
      if (candidate !== undefined) add(candidate.index);
    }
  }
  for (const entry of ranked) {
    if (order.length >= limit) break;
    add(entry.index);
  }
  return order.sort((left, right) => left - right);
}

export function resolveHoopLegacyGameDayRoster(
  input: HoopLegacyGameDayRosterInput,
): HoopLegacyGameDayRoster {
  const index = rosterIndex(input.roster);
  const availabilityById = availabilityIndex(index, input.availability ?? []);
  const activePlayerIds = input.activePlayerIds;

  let chosen: number[];
  if (activePlayerIds === undefined) {
    const ranked = rankedAvailablePlayers(input.roster, availabilityById);
    if (ranked.length < HOOP_LEGACY_MIN_GAME_DAY_ROSTER) {
      throw new FullCourtSetupError(
        'insufficient-available',
        `hoop legacy needs ${String(HOOP_LEGACY_MIN_GAME_DAY_ROSTER)} available players, got ${String(ranked.length)}`,
      );
    }
    chosen = selectAutoGameDay(input.roster, ranked, HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
  } else {
    if (
      activePlayerIds.length < HOOP_LEGACY_MIN_GAME_DAY_ROSTER ||
      activePlayerIds.length > HOOP_LEGACY_MAX_GAME_DAY_ROSTER
    ) {
      throw new FullCourtSetupError(
        'roster-size',
        `hoop legacy game-day roster must hold ${String(HOOP_LEGACY_MIN_GAME_DAY_ROSTER)}..${String(HOOP_LEGACY_MAX_GAME_DAY_ROSTER)} players, got ${String(activePlayerIds.length)}`,
      );
    }
    const seen = new Set<string>();
    const explicit: number[] = [];
    for (const playerId of activePlayerIds) {
      const playerIndex = index.get(playerId);
      if (playerIndex === undefined) {
        throw new FullCourtSetupError(
          'unknown-player',
          `game-day roster names ${playerId}, which is not on the roster`,
        );
      }
      if (seen.has(playerId)) {
        throw new FullCourtSetupError(
          'invalid-lineup',
          `game-day roster repeats player ${playerId}`,
        );
      }
      seen.add(playerId);
      if (availabilityById.get(playerId)?.available === false) {
        throw new FullCourtSetupError(
          'insufficient-available',
          `game-day roster names ${playerId}, who is unavailable`,
        );
      }
      explicit.push(playerIndex);
    }
    chosen = explicit.sort((left, right) => left - right);
  }

  const players = chosen.map((playerIndex) => playerAt(input.roster, playerIndex));
  const dressed = new Set(players.map((player) => player.playerId));
  const availability: FullCourtAvailabilityEntry[] = [];
  for (const player of players) {
    const entry = availabilityById.get(player.playerId);
    if (entry !== undefined) availability.push(entry);
  }
  return {
    teamId: input.teamId,
    players,
    availability,
    inactivePlayerIds: input.roster
      .filter((player) => !dressed.has(player.playerId))
      .map((player) => player.playerId),
  };
}
