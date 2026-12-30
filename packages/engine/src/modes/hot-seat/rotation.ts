import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  HOT_SEAT_MINUTE_TOTAL,
  HOT_SEAT_STARTING_FIVE_SIZE,
  LINEUP_STRUCTURE,
  hotSeatRotationProjectionSchema,
  type HotSeatCoaching,
  type HotSeatPlayer,
  type HotSeatRotationProjection,
  type HotSeatTeamHealth,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  allocateMinutes,
  minutesBaselineOf,
  pickStarters,
  rotationForPlayers,
} from '../../league/rotation.ts';
import { canPlay } from '../../domain/positions.ts';
import { compareIds } from './util.ts';

export interface HotSeatRotationInput {
  readonly startingFive?: readonly PlayerId[] | undefined;
  readonly minuteTargets?: Readonly<Record<string, number>> | undefined;
  readonly developmentPlayerId?: string | null | undefined;
}

export interface HotSeatRotationResolution {
  /** Resolved starters in slot order (PG, SG, SF, PF, C), after safe availability fallback. */
  readonly starters: readonly PlayerId[];
  /** Available players with at least one resolved minute, in roster order. */
  readonly selected: readonly HotSeatPlayer[];
  /** Resolved in-game minute targets for every player on the roster (unavailable players get 0). */
  readonly minuteTargets: Readonly<Record<string, number>>;
  /** Injured players promoted into the available pool because fewer than five teammates are healthy. */
  readonly forcedIds: readonly string[];
  /** Saved starters that could not start (injury or no longer on roster). */
  readonly fallbackStarterIds: readonly PlayerId[];
  /** Saved starter ids that are no longer on the roster. */
  readonly invalidStarterIds: readonly PlayerId[];
  /** Whether the saved starting five had to be filled from the bench. */
  readonly starterFallbackUsed: boolean;
}

export function clampHotSeatPlayerMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(HOT_SEAT_MAX_PLAYER_MINUTES, Math.round(minutes)));
}

export function hotSeatMinuteTargetTotal(
  targets: Readonly<Record<string, number>> | undefined,
  rosterIds?: readonly string[],
): number {
  if (targets === undefined) return 0;
  if (rosterIds === undefined) {
    return Object.values(targets).reduce(
      (sum, minutes) => sum + clampHotSeatPlayerMinutes(minutes),
      0,
    );
  }
  return rosterIds.reduce(
    (sum, playerId) => sum + clampHotSeatPlayerMinutes(targets[playerId] ?? 0),
    0,
  );
}

export interface HotSeatRotationDraftPlayer {
  readonly playerId: string;
  readonly displayName?: string | undefined;
  readonly summaryRatings: { readonly overallRating: number };
  readonly anchors?: { readonly minutesPerGame?: number } | undefined;
  readonly stamina: { readonly historicalMpg: number };
}

function starterMinuteFloor(playerId: string, starterIds: ReadonlySet<string> | undefined): number {
  return starterIds?.has(playerId) === true ? 1 : 0;
}

/**
 * Full Court-style minute rebalance for Hot Seat: adjust every unlocked player
 * until the roster totals 240 minutes, preserving locked values and keeping
 * starters at one minute or more. Players are visited by baseline workload
 * (with the last-edited player protected) so the result is deterministic.
 */
export function rebalanceHotSeatMinuteTargets(
  roster: readonly HotSeatRotationDraftPlayer[],
  current: Readonly<Record<string, number>>,
  lockedIds: ReadonlySet<string>,
  options: {
    readonly starterIds?: readonly string[] | undefined;
    readonly lastEditedId?: string | null | undefined;
    readonly developmentPlayerId?: string | null | undefined;
  } = {},
): Record<string, number> {
  const rosterIds = roster.map((player) => player.playerId);
  const playerById = new Map(roster.map((player) => [player.playerId, player]));
  const lockedSet = new Set([...lockedIds].filter((id) => playerById.has(id)));
  const starterSet = new Set((options.starterIds ?? []).filter((id) => playerById.has(id)));
  const target: Record<string, number> = {};
  for (const playerId of rosterIds) {
    target[playerId] = clampHotSeatPlayerMinutes(current[playerId] ?? 0);
  }
  for (const playerId of rosterIds) {
    if (lockedSet.has(playerId)) continue;
    const floor = starterMinuteFloor(playerId, starterSet);
    if ((target[playerId] ?? 0) < floor) target[playerId] = floor;
  }
  const lastEditedId =
    options.lastEditedId !== undefined &&
    options.lastEditedId !== null &&
    playerById.has(options.lastEditedId)
      ? options.lastEditedId
      : null;
  const weightOf = (playerId: string): number => {
    const player = playerById.get(playerId);
    if (player === undefined) return 0;
    const baseline = minutesBaselineOf(player);
    const focusBoost = options.developmentPlayerId === playerId ? 1.18 : 1;
    return Math.max(0, baseline) * focusBoost;
  };
  const order = rosterIds
    .filter((playerId) => !lockedSet.has(playerId))
    .sort(
      (left, right) =>
        Number(left === lastEditedId) - Number(right === lastEditedId) ||
        weightOf(right) - weightOf(left) ||
        compareIds(left, right),
    );
  let remaining =
    HOT_SEAT_MINUTE_TOTAL - rosterIds.reduce((sum, playerId) => sum + (target[playerId] ?? 0), 0);
  const step = Math.sign(remaining);
  while (remaining !== 0) {
    let changed = false;
    for (const playerId of order) {
      if (remaining === 0) break;
      const next = (target[playerId] ?? 0) + step;
      const floor = starterMinuteFloor(playerId, starterSet);
      if (next < floor || next > HOT_SEAT_MAX_PLAYER_MINUTES) continue;
      if (playerId === lastEditedId && changed) continue;
      target[playerId] = next;
      remaining -= step;
      changed = true;
    }
    if (!changed) break;
  }
  return target;
}

function normalisedFullPlan(
  roster: readonly HotSeatPlayer[],
  source: Readonly<Record<string, number>>,
  developmentPlayerId: string | null | undefined,
): Map<string, number> {
  let values = roster.map((player) => clampHotSeatPlayerMinutes(source[player.playerId] ?? 0));
  let sum = values.reduce((total, minutes) => total + minutes, 0);
  if (sum === 0) {
    const selection = rotationForPlayers(roster, {
      tiers: {},
      ...(developmentPlayerId ? { developmentPlayerId } : {}),
    });
    values = roster.map((player) =>
      clampHotSeatPlayerMinutes(selection.minuteTargets[player.playerId] ?? 0),
    );
    sum = values.reduce((total, minutes) => total + minutes, 0);
  }
  if (sum !== HOT_SEAT_MINUTE_TOTAL) {
    values = allocateMinutes(values, HOT_SEAT_MINUTE_TOTAL, HOT_SEAT_MAX_PLAYER_MINUTES);
  }
  return new Map(roster.map((player, index) => [player.playerId, values[index] ?? 0]));
}

function automaticMinutes(
  roster: readonly HotSeatPlayer[],
  developmentPlayerId: string | null | undefined,
): Map<string, number> {
  const selection = rotationForPlayers(roster, {
    tiers: {},
    ...(developmentPlayerId ? { developmentPlayerId } : {}),
  });
  const values = roster.map((player) =>
    clampHotSeatPlayerMinutes(selection.minuteTargets[player.playerId] ?? 0),
  );
  const total = values.reduce((sum, minutes) => sum + minutes, 0);
  const normalised =
    total === HOT_SEAT_MINUTE_TOTAL
      ? values
      : allocateMinutes(values, HOT_SEAT_MINUTE_TOTAL, HOT_SEAT_MAX_PLAYER_MINUTES);
  return new Map(roster.map((player, index) => [player.playerId, normalised[index] ?? 0]));
}

function legacyPinnedMinutes(
  roster: readonly HotSeatPlayer[],
  stored: Readonly<Record<string, number>>,
  developmentPlayerId: string | null | undefined,
): Map<string, number> {
  const selection = rotationForPlayers(roster, {
    tiers: {},
    minuteTargets: stored,
    ...(developmentPlayerId ? { developmentPlayerId } : {}),
  });
  const values = roster.map((player) =>
    clampHotSeatPlayerMinutes(selection.minuteTargets[player.playerId] ?? 0),
  );
  const total = values.reduce((sum, minutes) => sum + minutes, 0);
  const normalised =
    total === HOT_SEAT_MINUTE_TOTAL
      ? values
      : allocateMinutes(values, HOT_SEAT_MINUTE_TOTAL, HOT_SEAT_MAX_PLAYER_MINUTES);
  return new Map(roster.map((player, index) => [player.playerId, normalised[index] ?? 0]));
}

function defaultStartersFor(
  available: readonly HotSeatPlayer[],
  minutes: ReadonlyMap<string, number>,
): PlayerId[] {
  if (available.length === 0) return [];
  const ranked = [...available].sort(
    (left, right) =>
      (minutes.get(right.playerId) ?? 0) - (minutes.get(left.playerId) ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  return pickStarters(ranked).slice(0, HOT_SEAT_STARTING_FIVE_SIZE) as PlayerId[];
}

function resolveStarters(
  roster: readonly HotSeatPlayer[],
  available: readonly HotSeatPlayer[],
  minutes: ReadonlyMap<string, number>,
  requestedInput: readonly PlayerId[] | undefined,
): {
  readonly starters: PlayerId[];
  readonly fallbackStarterIds: PlayerId[];
  readonly invalidStarterIds: PlayerId[];
  readonly starterFallbackUsed: boolean;
} {
  const availableById = new Map(available.map((player) => [player.playerId, player]));
  const rosterIds = new Set<string>(roster.map((player) => player.playerId));
  if (requestedInput === undefined || requestedInput.length === 0) {
    const defaultFive = defaultStartersFor(available, minutes);
    return {
      starters: defaultFive,
      fallbackStarterIds: [],
      invalidStarterIds: [],
      starterFallbackUsed: false,
    };
  }
  const requested = requestedInput.slice(0, HOT_SEAT_STARTING_FIVE_SIZE);
  const slots: Array<PlayerId | undefined> = Array.from(
    { length: HOT_SEAT_STARTING_FIVE_SIZE },
    () => undefined,
  );
  const used = new Set<string>();
  const fallbackStarterIds: PlayerId[] = [];
  const invalidStarterIds: PlayerId[] = [];
  for (let slot = 0; slot < requested.length; slot += 1) {
    const playerId = requested[slot];
    if (playerId === undefined) continue;
    if (!rosterIds.has(playerId)) {
      invalidStarterIds.push(playerId);
      fallbackStarterIds.push(playerId);
      continue;
    }
    if (!availableById.has(playerId)) {
      fallbackStarterIds.push(playerId);
      continue;
    }
    if (used.has(playerId)) {
      fallbackStarterIds.push(playerId);
      continue;
    }
    slots[slot] = playerId;
    used.add(playerId);
  }
  for (let slot = 0; slot < slots.length; slot += 1) {
    if (slots[slot] !== undefined) continue;
    const requirement = LINEUP_STRUCTURE[slot];
    const candidates = available
      .filter((player) => !used.has(player.playerId))
      .sort(
        (left, right) =>
          Number(requirement !== undefined && !canPlay(left.positions.playable, requirement)) -
            Number(requirement !== undefined && !canPlay(right.positions.playable, requirement)) ||
          (minutes.get(right.playerId) ?? 0) - (minutes.get(left.playerId) ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
    const pick = candidates[0];
    if (pick === undefined) break;
    slots[slot] = pick.playerId;
    used.add(pick.playerId);
  }
  const starters = slots.filter((playerId): playerId is PlayerId => playerId !== undefined);
  return {
    starters,
    fallbackStarterIds,
    invalidStarterIds,
    starterFallbackUsed: fallbackStarterIds.length > 0,
  };
}

function ensureStartersHaveMinutes(
  available: readonly HotSeatPlayer[],
  minutes: Map<string, number>,
  starters: readonly string[],
): void {
  const starterSet = new Set<string>(starters);
  for (const starterId of starters) {
    if ((minutes.get(starterId) ?? 0) >= 1) continue;
    const donor = available
      .filter((player) => player.playerId !== starterId && (minutes.get(player.playerId) ?? 0) > 1)
      .sort(
        (left, right) =>
          Number(starterSet.has(left.playerId)) - Number(starterSet.has(right.playerId)) ||
          (minutes.get(right.playerId) ?? 0) - (minutes.get(left.playerId) ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )[0];
    if (donor === undefined) continue;
    minutes.set(donor.playerId, (minutes.get(donor.playerId) ?? 0) - 1);
    minutes.set(starterId, 1);
  }
}

export function resolveHotSeatRotation(
  rosterInput: readonly HotSeatPlayer[],
  coaching: HotSeatRotationInput,
  health?: HotSeatTeamHealth | null,
): HotSeatRotationResolution {
  const roster = [...rosterInput];
  const rosterIds = new Set<string>(roster.map((player) => player.playerId));
  const injuredIds = new Set(
    roster
      .filter((player) => (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .map((player) => player.playerId),
  );
  const healthy = roster.filter((player) => !injuredIds.has(player.playerId));
  const forcedIds: string[] = [];
  const available: HotSeatPlayer[] = [...healthy];
  if (available.length < HOT_SEAT_STARTING_FIVE_SIZE) {
    const injured = roster
      .filter((player) => injuredIds.has(player.playerId))
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
    for (const player of injured) {
      if (available.length >= HOT_SEAT_STARTING_FIVE_SIZE) break;
      forcedIds.push(player.playerId);
      available.push(player);
    }
  }
  const storedTargets = coaching.minuteTargets;
  const hasTargets = storedTargets !== undefined && Object.keys(storedTargets).length > 0;
  const storedEntries = Object.entries(storedTargets ?? {}).filter(([playerId]) =>
    rosterIds.has(playerId),
  );
  const fullPlan =
    hasTargets &&
    roster.length > 0 &&
    roster.every(
      (player) => storedTargets !== undefined && Object.hasOwn(storedTargets, player.playerId),
    );
  let resolvedForAvailable: Map<string, number>;
  if (available.length === 0) {
    resolvedForAvailable = new Map();
  } else if (fullPlan) {
    const explicit = new Map<string, number>();
    for (const entry of storedEntries) explicit.set(entry[0], entry[1]);
    resolvedForAvailable = normalisedFullPlan(
      available,
      Object.fromEntries(explicit),
      coaching.developmentPlayerId,
    );
  } else if (hasTargets) {
    resolvedForAvailable = legacyPinnedMinutes(
      available,
      Object.fromEntries(storedEntries),
      coaching.developmentPlayerId,
    );
  } else {
    resolvedForAvailable = automaticMinutes(available, coaching.developmentPlayerId);
  }
  const starterResult = resolveStarters(
    roster,
    available,
    resolvedForAvailable,
    coaching.startingFive,
  );
  ensureStartersHaveMinutes(available, resolvedForAvailable, starterResult.starters);
  const minuteTargets: Record<string, number> = {};
  for (const player of roster) {
    minuteTargets[player.playerId] = clampHotSeatPlayerMinutes(
      resolvedForAvailable.get(player.playerId) ?? 0,
    );
  }
  const selected = available.filter(
    (player) => (resolvedForAvailable.get(player.playerId) ?? 0) > 0,
  );
  return {
    starters: starterResult.starters,
    selected,
    minuteTargets,
    forcedIds,
    fallbackStarterIds: starterResult.fallbackStarterIds,
    invalidStarterIds: starterResult.invalidStarterIds,
    starterFallbackUsed: starterResult.starterFallbackUsed,
  };
}

export function defaultHotSeatStartingFive(roster: readonly HotSeatPlayer[]): PlayerId[] {
  return [...resolveHotSeatRotation(roster, {}, null).starters];
}

export function hotSeatRotationProjectionFor(
  rosterInput: readonly HotSeatPlayer[],
  coaching: HotSeatCoaching,
  health?: HotSeatTeamHealth | null,
): HotSeatRotationProjection {
  const roster = [...rosterInput].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const resolution = resolveHotSeatRotation(roster, coaching, health);
  const starterSet = new Set(resolution.starters);
  const savedStarterSet = new Set(coaching.startingFive ?? []);
  const players = roster.map((player) => {
    const entry = health?.players[player.playerId];
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      overall: Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))),
      projectedMinutes: Math.max(
        0,
        Math.min(
          HOT_SEAT_MAX_PLAYER_MINUTES,
          Math.round(resolution.minuteTargets[player.playerId] ?? 0),
        ),
      ),
      starter: starterSet.has(player.playerId),
      injured: (entry?.injuryGamesRemaining ?? 0) > 0,
      fatigue: Math.max(0, Math.min(100, entry?.fatigue ?? 0)),
      developmentFocus: coaching.developmentPlayerId === player.playerId,
    };
  });
  const minuteTotal = players.reduce((sum, player) => sum + player.projectedMinutes, 0);
  const warnings: string[] = [];
  if (roster.length < 8) {
    warnings.push(`Roster has ${String(roster.length)} players; minimum is 8.`);
  }
  const activeCount = players.filter((player) => player.projectedMinutes > 0).length;
  if (activeCount < 5) {
    warnings.push('Fewer than five players are projected for minutes.');
  }
  const injuredStarters = players.filter(
    (player) => savedStarterSet.has(player.playerId) && player.injured,
  );
  if (injuredStarters.length > 0) {
    warnings.push(
      `Injured projected starter(s): ${injuredStarters.map((player) => player.displayName).join(', ')}.`,
    );
  }
  if (
    coaching.developmentPlayerId !== undefined &&
    coaching.developmentPlayerId !== null &&
    !roster.some((player) => player.playerId === coaching.developmentPlayerId)
  ) {
    warnings.push('Development focus player is no longer on the roster.');
  }
  if (minuteTotal > HOT_SEAT_MINUTE_TOTAL) {
    warnings.push('Projected minutes exceed 240; rotation will be normalized in game.');
  }
  return hotSeatRotationProjectionSchema.parse({
    starters: resolution.starters.slice(0, HOT_SEAT_STARTING_FIVE_SIZE),
    players,
    minuteTotal,
    trainingIntensity: coaching.trainingIntensity ?? 'standard',
    warnings,
  });
}
