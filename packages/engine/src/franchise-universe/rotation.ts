import {
  FULL_COURT_MAX_ROTATION_PLAYERS,
  UNIVERSE_MAX_PLAYER_MINUTES,
  UNIVERSE_MINUTE_TOTAL,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_STARTING_FIVE_SIZE,
  UNIVERSE_TWO_WAY_GAME_LIMIT,
  LINEUP_STRUCTURE,
  universeRotationProjectionSchema,
  type FranchiseUniverseCoaching,
  type UniversePlayer,
  type UniverseRotationProjection,
  type UniverseTeamHealth,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  allocateMinutes,
  ensurePositiveMinutes,
  minutesBaselineOf,
  pickStarters,
  rotationForPlayers,
  type RotationTier,
} from '../league/rotation.ts';
import { canPlay } from '../domain/positions.ts';
import { universeInjurySeverityOf, universeRestingForDay } from './health.ts';
import { compareIds } from './util.ts';

interface UniverseRotationInput {
  readonly startingFive?: readonly PlayerId[] | undefined;
  readonly minuteTargets?: Readonly<Record<string, number>> | undefined;
  readonly developmentPlayerId?: string | null | undefined;
}

interface UniverseRotationResolution {
  /** Resolved starters in slot order (PG, SG, SF, PF, C), after safe availability fallback. */
  readonly starters: readonly PlayerId[];
  /** Available players with at least one resolved minute, in roster order. */
  readonly selected: readonly UniversePlayer[];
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

function clampUniversePlayerMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, Math.round(minutes)));
}
interface UniverseRotationDraftPlayer {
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
export function rebalanceUniverseMinuteTargets(
  roster: readonly UniverseRotationDraftPlayer[],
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
    target[playerId] = clampUniversePlayerMinutes(current[playerId] ?? 0);
  }
  for (const playerId of rosterIds) {
    if (lockedSet.has(playerId)) continue;
    const floor = starterMinuteFloor(playerId, starterSet);
    if ((target[playerId] ?? 0) < floor) target[playerId] = floor;
  }
  const lastEditedId =
    options.lastEditedId !== undefined && options.lastEditedId !== null && playerById.has(options.lastEditedId)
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
        Number(left === lastEditedId) - Number(right === lastEditedId) || weightOf(right) - weightOf(left) || compareIds(left, right),
    );
  let remaining = UNIVERSE_MINUTE_TOTAL - rosterIds.reduce((sum, playerId) => sum + (target[playerId] ?? 0), 0);
  const step = Math.sign(remaining);
  while (remaining !== 0) {
    let changed = false;
    for (const playerId of order) {
      if (remaining === 0) break;
      const next = (target[playerId] ?? 0) + step;
      const floor = starterMinuteFloor(playerId, starterSet);
      if (next < floor || next > UNIVERSE_MAX_PLAYER_MINUTES) continue;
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
  roster: readonly UniversePlayer[],
  source: Readonly<Record<string, number>>,
  developmentPlayerId: string | null | undefined,
): Map<string, number> {
  let values = roster.map((player) => clampUniversePlayerMinutes(source[player.playerId] ?? 0));
  let sum = values.reduce((total, minutes) => total + minutes, 0);
  if (sum === 0) {
    const selection = rotationForPlayers(roster, {
      tiers: {},
      overallMinuteFloor: true,
      ...(developmentPlayerId ? { developmentPlayerId } : {}),
    });
    values = roster.map((player) => clampUniversePlayerMinutes(selection.minuteTargets[player.playerId] ?? 0));
    sum = values.reduce((total, minutes) => total + minutes, 0);
  }
  if (sum !== UNIVERSE_MINUTE_TOTAL) {
    values = allocateMinutes(values, UNIVERSE_MINUTE_TOTAL, UNIVERSE_MAX_PLAYER_MINUTES);
  }
  return new Map(roster.map((player, index) => [player.playerId, values[index] ?? 0]));
}

/**
 * Auto-rotation concentration + ironman clamp (Universe layer only; the
 * shared allocator and user-pinned plans are untouched).
 *
 * The allocator alone spreads 240 minutes over ~11 players at ~27 MPG for
 * starters — flatter than any real NBA rotation. This rank-based curve
 * shifts tail minutes into the top 5 (regular season) / top 8 (playoffs),
 * lifting starter targets into the low-30s and trimming the active
 * rotation toward ~9–10, while the allocation caps (38 regular / 41
 * playoffs) keep any single target from becoming a 44+ MPG ironman plan.
 * Players the allocator already zeroed stay zeroed.
 */
export function concentrateAutoMinutes(values: readonly number[], roster: readonly UniversePlayer[], phase?: string): number[] {
  const playoffs = phase === 'playoffs';
  const rankOf = new Map<string, number>();
  [...roster]
    .map((player, index) => ({ player, index, value: values[index] ?? 0 }))
    .sort(
      (a, b) =>
        b.value - a.value ||
        b.player.summaryRatings.overallRating - a.player.summaryRatings.overallRating ||
        compareIds(a.player.playerId, b.player.playerId),
    )
    .forEach((entry, rank) => rankOf.set(entry.player.playerId, rank));
  const multiplierFor = (rank: number): number => {
    if (playoffs) return rank <= 4 ? 1.85 : rank <= 7 ? 1.3 : rank <= 9 ? 0.65 : 0.3;
    return rank <= 4 ? 1.55 : rank <= 6 ? 1.2 : rank <= 8 ? 0.75 : 0.4;
  };
  const weighted = roster.map((player, index) => {
    const value = values[index] ?? 0;
    return value > 0 ? value * multiplierFor(rankOf.get(player.playerId) ?? 99) : 0;
  });
  const concentrated = allocateMinutes(weighted, UNIVERSE_MINUTE_TOTAL, playoffs ? 41 : 38);
  // Keep every allocator-active player at ≥1 minute without resurrecting
  // players the allocator zeroed (roster-length array includes both).
  const activeIndices = weighted.map((weight, index) => (weight > 0 ? index : -1)).filter((index) => index >= 0);
  const activeValues = activeIndices.map((index) => concentrated[index] ?? 0);
  ensurePositiveMinutes(activeValues);
  activeIndices.forEach((rosterIndex, activeIndex) => {
    concentrated[rosterIndex] = activeValues[activeIndex] ?? 0;
  });
  return concentrated;
}

function automaticMinutes(
  roster: readonly UniversePlayer[],
  developmentPlayerId: string | null | undefined,
  phase?: string,
  concentrate = true,
): Map<string, number> {
  const selection = rotationForPlayers(roster, {
    tiers: autoTiersFor(roster, phase),
    overallMinuteFloor: true,
    ...(developmentPlayerId ? { developmentPlayerId } : {}),
  });
  const values = roster.map((player) => clampUniversePlayerMinutes(selection.minuteTargets[player.playerId] ?? 0));
  if (!concentrate) {
    const total = values.reduce((sum, minutes) => sum + minutes, 0);
    const normalised =
      total === UNIVERSE_MINUTE_TOTAL ? values : allocateMinutes(values, UNIVERSE_MINUTE_TOTAL, UNIVERSE_MAX_PLAYER_MINUTES);
    return new Map(roster.map((player, index) => [player.playerId, normalised[index] ?? 0]));
  }
  const concentrated = concentrateAutoMinutes(values, roster, phase);
  return new Map(roster.map((player, index) => [player.playerId, concentrated[index] ?? 0]));
}

/**
 * Auto-rotation tiers from *current* roster strength (Franchise Universe
 * only; the shared allocator itself is unchanged so other modes keep their
 * seeded rotations). Contenders concentrate on their best 5–7; rebuilders
 * promote young high-ceiling players into real minutes. Combined with the
 * offseason-thawed minutes baseline, a ±15 OVR swing actually moves
 * automatic minute targets instead of replaying the frozen import baseline.
 */
function autoTiersFor(roster: readonly UniversePlayer[], phase?: string): Record<string, RotationTier> {
  const ranked = [...roster].sort(
    (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating || compareIds(a.playerId, b.playerId),
  );
  const top5 = ranked.slice(0, 5);
  const top5Avg = top5.length === 0 ? 0 : top5.reduce((sum, p) => sum + p.summaryRatings.overallRating, 0) / top5.length;
  const contender = top5Avg >= 82;
  // Playoff rotations tighten: stars absorb bench minutes, developmental
  // minutes stop, and rebuild boosts switch off (win now, every game).
  const playoffs = phase === 'playoffs';
  const rebuild = !playoffs && top5Avg < 79;
  const tiers: Record<string, RotationTier> = {};
  ranked.forEach((player, index) => {
    const ovr = player.summaryRatings.overallRating;
    let tier: RotationTier = 'bench';
    if (playoffs) {
      if (index <= 2 && ovr >= 78) tier = 'star';
      else if (index <= 5 && ovr >= 72) tier = 'rotation';
    } else if (index <= 1 && ovr >= 78) tier = 'star';
    else if (index <= 4) tier = contender ? (ovr >= 74 ? 'rotation' : 'bench') : 'rotation';
    else if (index <= 7 && ovr >= 70) tier = 'rotation';
    if (
      rebuild &&
      tier === 'bench' &&
      index <= 9 &&
      player.age <= 23 &&
      player.potentialOverall - player.summaryRatings.overallRating >= 6
    ) {
      tier = 'rotation';
    }
    // Lottery-rookie runway: rebuilding teams prioritize minutes for
    // high-pick rookies (Day-1 readiness) instead of burying them behind
    // replacement vets — this is what lets ROY winners post real lines.
    if (rebuild && tier === 'bench' && player.isRookie && index <= 9 && ovr >= 70) {
      tier = 'rotation';
    }
    tiers[player.playerId] = tier;
  });
  return tiers;
}

function legacyPinnedMinutes(
  roster: readonly UniversePlayer[],
  stored: Readonly<Record<string, number>>,
  developmentPlayerId: string | null | undefined,
  phase?: string,
): Map<string, number> {
  const selection = rotationForPlayers(roster, {
    tiers: autoTiersFor(roster, phase),
    minuteTargets: stored,
    overallMinuteFloor: true,
    ...(developmentPlayerId ? { developmentPlayerId } : {}),
  });
  const values = roster.map((player) => clampUniversePlayerMinutes(selection.minuteTargets[player.playerId] ?? 0));
  const total = values.reduce((sum, minutes) => sum + minutes, 0);
  // Legacy pinned plans are renormalized under the same ironman ceiling as
  // auto rotations (39); only a fully user-specified plan (normalisedFullPlan)
  // may exceed it, since those targets are the user's explicit choice.
  const normalised = total === UNIVERSE_MINUTE_TOTAL ? values : allocateMinutes(values, UNIVERSE_MINUTE_TOTAL, 39);
  return new Map(roster.map((player, index) => [player.playerId, normalised[index] ?? 0]));
}

function defaultStartersFor(available: readonly UniversePlayer[], minutes: ReadonlyMap<string, number>): PlayerId[] {
  if (available.length === 0) return [];
  const ranked = [...available].sort(
    (left, right) =>
      (minutes.get(right.playerId) ?? 0) - (minutes.get(left.playerId) ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  return pickStarters(ranked).slice(0, UNIVERSE_STARTING_FIVE_SIZE) as PlayerId[];
}

function resolveStarters(
  roster: readonly UniversePlayer[],
  available: readonly UniversePlayer[],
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
    return { starters: defaultFive, fallbackStarterIds: [], invalidStarterIds: [], starterFallbackUsed: false };
  }
  const requested = requestedInput.slice(0, UNIVERSE_STARTING_FIVE_SIZE);
  const slots: Array<PlayerId | undefined> = Array.from({ length: UNIVERSE_STARTING_FIVE_SIZE }, () => undefined);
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
  return { starters, fallbackStarterIds, invalidStarterIds, starterFallbackUsed: fallbackStarterIds.length > 0 };
}

function ensureStartersHaveMinutes(available: readonly UniversePlayer[], minutes: Map<string, number>, starters: readonly string[]): void {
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

export function applyUniverseReturnMinuteLimits(
  available: readonly UniversePlayer[],
  minutes: Map<string, number>,
  health: UniverseTeamHealth | null | undefined,
  starterIds: ReadonlySet<string>,
): void {
  const ordered = [...available].sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const player of ordered) {
    const entry = health?.players[player.playerId];
    if (entry === undefined || (entry.returnGamesRemaining ?? 0) <= 0) continue;
    if (entry.minutesLimit === null || entry.minutesLimit === undefined) continue;
    const cap = clampUniversePlayerMinutes(entry.minutesLimit);
    const current = minutes.get(player.playerId) ?? 0;
    if (current <= cap) continue;
    const floor = starterIds.has(player.playerId) && cap >= 1 ? 1 : 0;
    const target = Math.max(floor, cap);
    let excess = current - target;
    minutes.set(player.playerId, target);
    const activeRotation = ordered.filter(
      (candidate) =>
        candidate.playerId !== player.playerId &&
        !(health?.players[candidate.playerId]?.returnGamesRemaining ?? 0) &&
        (minutes.get(candidate.playerId) ?? 0) > 0 &&
        (minutes.get(candidate.playerId) ?? 0) < UNIVERSE_MAX_PLAYER_MINUTES,
    );
    const activeCount = ordered.filter((candidate) => (minutes.get(candidate.playerId) ?? 0) > 0).length;
    const benchSlotsLeft = Math.max(0, 12 - activeCount);
    const benchFill =
      benchSlotsLeft > 0
        ? ordered
            .filter(
              (candidate) =>
                candidate.playerId !== player.playerId &&
                !(health?.players[candidate.playerId]?.returnGamesRemaining ?? 0) &&
                (minutes.get(candidate.playerId) ?? 0) === 0,
            )
            .sort(
              (left, right) =>
                right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
            )
            .slice(0, benchSlotsLeft)
        : [];
    const receivers = [...activeRotation, ...benchFill].sort(
      (left, right) =>
        Number(starterIds.has(right.playerId)) - Number(starterIds.has(left.playerId)) ||
        (minutes.get(right.playerId) ?? 0) - (minutes.get(left.playerId) ?? 0) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
    let guard = 0;
    while (excess > 0 && receivers.length > 0 && guard < 2000) {
      let changed = false;
      for (const receiver of receivers) {
        if (excess <= 0) break;
        const currentReceiver = minutes.get(receiver.playerId) ?? 0;
        if (currentReceiver >= UNIVERSE_MAX_PLAYER_MINUTES) continue;
        minutes.set(receiver.playerId, currentReceiver + 1);
        excess -= 1;
        changed = true;
      }
      if (!changed) break;
      guard += 1;
    }
  }
}

/**
 * Raise promised players to their minute floors, taking the minutes back
 * round-robin from the highest-minute unpromised rotation players so the
 * 240 total holds. Infeasible floors (promises alone exceed the takeable
 * pool) are granted in player-id order as far as donors allow.
 */
function applyMinuteFloors(
  available: readonly UniversePlayer[],
  minutes: Map<string, number>,
  floors: Readonly<Record<string, number>> | undefined,
): void {
  if (floors === undefined) return;
  const availableIds = new Set(available.map((player) => String(player.playerId)));
  const floorOf = new Map<string, number>();
  for (const [playerId, raw] of Object.entries(floors)) {
    if (!availableIds.has(playerId)) continue;
    floorOf.set(playerId, Math.max(1, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, Math.round(raw))));
  }
  if (floorOf.size === 0) return;
  const deficits = [...floorOf.entries()]
    .map(([playerId, floor]) => ({ playerId, need: Math.max(0, floor - (minutes.get(playerId) ?? 0)) }))
    .filter((entry) => entry.need > 0)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  let totalDeficit = deficits.reduce((sum, entry) => sum + entry.need, 0);
  if (totalDeficit === 0) return;
  const donors = available
    .filter((player) => !floorOf.has(String(player.playerId)))
    .sort(
      (left, right) =>
        (minutes.get(String(right.playerId)) ?? 0) - (minutes.get(String(left.playerId)) ?? 0) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  let guard = 0;
  while (totalDeficit > 0 && donors.length > 0 && guard < 1000) {
    guard += 1;
    let changed = false;
    for (const donor of donors) {
      if (totalDeficit <= 0) break;
      const current = minutes.get(String(donor.playerId)) ?? 0;
      if (current <= 0) continue;
      minutes.set(String(donor.playerId), current - 1);
      totalDeficit -= 1;
      changed = true;
    }
    if (!changed) break;
  }
  let budget = deficits.reduce((sum, entry) => sum + entry.need, 0) - totalDeficit;
  for (const entry of deficits) {
    if (budget <= 0) break;
    const grant = Math.min(entry.need, budget, UNIVERSE_MAX_PLAYER_MINUTES - (minutes.get(entry.playerId) ?? 0));
    if (grant <= 0) continue;
    minutes.set(entry.playerId, (minutes.get(entry.playerId) ?? 0) + grant);
    budget -= grant;
  }
}

export interface UniverseRotationOptions {
  /** Appearances per player id, used to lock two-way players at the game limit. */
  readonly twoWayGamesPlayed?: ReadonlyMap<string, number> | undefined;
  readonly phase?: string | undefined;
  /** Fixture day for rest-day plans; omitted previews the next game. */
  readonly dayOffset?: number | undefined;
  /** Promised-minute floors per player id (staff role promises); medical return limits still win. */
  readonly minuteFloors?: Readonly<Record<string, number>> | undefined;
  /**
   * Apply the auto-rotation concentration curve. Default true; Rebuild
   * Rush challenge states opt out (hand-balanced authored scenarios keep
   * their seeded identity instead of silently re-balancing).
   */
  readonly concentrate?: boolean | undefined;
}

/** Two-way players who have used every regular-season appearance. */
export function universeTwoWayLockedIds(roster: readonly UniversePlayer[], options?: UniverseRotationOptions): Set<string> {
  const locked = new Set<string>();
  if (options?.phase !== 'regular-season' || options.twoWayGamesPlayed === undefined) {
    return locked;
  }
  for (const player of roster) {
    if (player.rosterSlot !== 'two-way') continue;
    if ((options.twoWayGamesPlayed.get(player.playerId) ?? 0) >= UNIVERSE_TWO_WAY_GAME_LIMIT) {
      locked.add(player.playerId);
    }
  }
  return locked;
}

export function resolveUniverseRotation(
  rosterInput: readonly UniversePlayer[],
  coaching: UniverseRotationInput,
  health?: UniverseTeamHealth | null,
  options?: UniverseRotationOptions,
): UniverseRotationResolution {
  const roster = [...rosterInput];
  const rosterIds = new Set<string>(roster.map((player) => player.playerId));
  const injuredIds = new Set(
    roster.filter((player) => (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0).map((player) => player.playerId),
  );
  const restingIds = new Set(
    roster.filter((player) => universeRestingForDay(health?.players[player.playerId], options?.dayOffset)).map((player) => player.playerId),
  );
  const lockedIds = universeTwoWayLockedIds(roster, options);
  const healthy = roster.filter(
    (player) => !injuredIds.has(player.playerId) && !restingIds.has(player.playerId) && !lockedIds.has(player.playerId),
  );
  const forcedIds: string[] = [];
  const available: UniversePlayer[] = [...healthy];
  if (available.length < UNIVERSE_STARTING_FIVE_SIZE) {
    const injured = roster
      .filter((player) => injuredIds.has(player.playerId) || restingIds.has(player.playerId) || lockedIds.has(player.playerId))
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
      );
    for (const player of injured) {
      if (available.length >= UNIVERSE_STARTING_FIVE_SIZE) break;
      forcedIds.push(player.playerId);
      available.push(player);
    }
  }
  const storedTargets = coaching.minuteTargets;
  const hasTargets = storedTargets !== undefined && Object.keys(storedTargets).length > 0;
  const storedEntries = Object.entries(storedTargets ?? {}).filter(([playerId]) => rosterIds.has(playerId));
  const fullPlan = hasTargets && roster.length > 0 && roster.every((player) => Object.hasOwn(storedTargets, player.playerId));
  let resolvedForAvailable: Map<string, number>;
  if (available.length === 0) {
    resolvedForAvailable = new Map();
  } else if (fullPlan) {
    const explicit = new Map<string, number>();
    for (const entry of storedEntries) explicit.set(entry[0], entry[1]);
    resolvedForAvailable = normalisedFullPlan(available, Object.fromEntries(explicit), coaching.developmentPlayerId);
  } else if (hasTargets) {
    resolvedForAvailable = legacyPinnedMinutes(available, Object.fromEntries(storedEntries), coaching.developmentPlayerId, options?.phase);
  } else {
    resolvedForAvailable = automaticMinutes(available, coaching.developmentPlayerId, options?.phase, options?.concentrate !== false);
  }
  const starterResult = resolveStarters(roster, available, resolvedForAvailable, coaching.startingFive);
  ensureStartersHaveMinutes(available, resolvedForAvailable, starterResult.starters);
  applyMinuteFloors(available, resolvedForAvailable, options?.minuteFloors);
  applyUniverseReturnMinuteLimits(available, resolvedForAvailable, health, new Set(starterResult.starters));
  const minuteTargets: Record<string, number> = {};
  for (const player of roster) {
    minuteTargets[player.playerId] = clampUniversePlayerMinutes(resolvedForAvailable.get(player.playerId) ?? 0);
  }
  const selectedWithMinutes = available.filter((player) => (resolvedForAvailable.get(player.playerId) ?? 0) > 0);
  // The full-court game accepts at most FULL_COURT_MAX_ROTATION_PLAYERS on
  // a game roster. A deep roster (15 standard + two-ways) can resolve
  // positive minutes for more than that — keep the starters and the
  // highest-minute players, and zero the rest so the game input is legal.
  let selected = selectedWithMinutes;
  if (selectedWithMinutes.length > FULL_COURT_MAX_ROTATION_PLAYERS) {
    const ranked = [...selectedWithMinutes].sort(
      (left, right) =>
        (resolvedForAvailable.get(right.playerId) ?? 0) - (resolvedForAvailable.get(left.playerId) ?? 0) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
    const keep = new Set<string>();
    for (const starterId of starterResult.starters) {
      if (selectedWithMinutes.some((player) => player.playerId === starterId)) {
        keep.add(starterId);
      }
    }
    // Promised players (floors honored above) keep their slot over pure
    // minute rank when a deep roster must be trimmed to a legal game roster.
    for (const player of selectedWithMinutes) {
      if (keep.size >= FULL_COURT_MAX_ROTATION_PLAYERS) break;
      if ((options?.minuteFloors?.[String(player.playerId)] ?? 0) > 0) keep.add(String(player.playerId));
    }
    for (const player of ranked) {
      if (keep.size >= FULL_COURT_MAX_ROTATION_PLAYERS) break;
      keep.add(player.playerId);
    }
    selected = selectedWithMinutes.filter((player) => keep.has(player.playerId));
    for (const player of selectedWithMinutes) {
      if (!keep.has(player.playerId)) minuteTargets[player.playerId] = 0;
    }
  }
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

export function defaultUniverseStartingFive(roster: readonly UniversePlayer[]): PlayerId[] {
  return [...resolveUniverseRotation(roster, {}, null).starters];
}

export function universeRotationProjectionFor(
  rosterInput: readonly UniversePlayer[],
  coaching: FranchiseUniverseCoaching,
  health?: UniverseTeamHealth | null,
  options?: UniverseRotationOptions,
): UniverseRotationProjection {
  const roster = [...rosterInput].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
  const resolution = resolveUniverseRotation(roster, coaching, health, options);
  const starterSet = new Set(resolution.starters);
  const savedStarterSet = new Set(coaching.startingFive ?? []);
  const players = roster.map((player) => {
    const entry = health?.players[player.playerId];
    const injurySeverity = entry === undefined ? null : universeInjurySeverityOf(entry);
    return {
      playerId: player.playerId,
      teamId: player.teamId,
      displayName: player.displayName,
      overall: Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))),
      projectedMinutes: Math.max(0, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, Math.round(resolution.minuteTargets[player.playerId] ?? 0))),
      starter: starterSet.has(player.playerId),
      injured: (entry?.injuryGamesRemaining ?? 0) > 0,
      fatigue: Math.max(0, Math.min(100, entry?.fatigue ?? 0)),
      developmentFocus: coaching.developmentPlayerId === player.playerId,
      resting: universeRestingForDay(entry, options?.dayOffset),
      injurySeverity,
      returnGamesRemaining: entry?.returnGamesRemaining ?? 0,
      returnRust: entry?.returnRust ?? 0,
      minutesLimit: entry?.minutesLimit ?? null,
      ...(player.appearance === undefined ? {} : { appearance: player.appearance }),
    };
  });
  const minuteTotal = players.reduce((sum, player) => sum + player.projectedMinutes, 0);
  const warnings: string[] = [];
  const standardSlotsUsed = roster.filter((player) => player.rosterSlot !== 'two-way').length;
  if (standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE) {
    warnings.push(
      `Standard roster has ${String(standardSlotsUsed)} players; minimum is ${String(UNIVERSE_MIN_ROSTER_SIZE)}. Sign a standard or 10-day deal to fill the slot.`,
    );
  }
  const lockedTwoWay = roster.filter((player) => universeTwoWayLockedIds(roster, options).has(player.playerId));
  if (lockedTwoWay.length > 0) {
    warnings.push(
      `Two-way appearance limit reached: ${lockedTwoWay.map((player) => player.displayName).join(', ')} ${lockedTwoWay.length === 1 ? 'is' : 'are'} no longer rotation-eligible this regular season.`,
    );
  }
  const activeCount = players.filter((player) => player.projectedMinutes > 0).length;
  if (activeCount < 5) {
    warnings.push('Fewer than five players are projected for minutes.');
  }
  const injuredStarters = players.filter((player) => savedStarterSet.has(player.playerId) && player.injured);
  if (injuredStarters.length > 0) {
    warnings.push(`Injured projected starter(s): ${injuredStarters.map((player) => player.displayName).join(', ')}.`);
  }
  const restingStarters = players.filter((player) => savedStarterSet.has(player.playerId) && player.resting);
  if (restingStarters.length > 0) {
    warnings.push(`Resting projected starter(s): ${restingStarters.map((player) => player.displayName).join(', ')}.`);
  }
  const returningRestricted = players.filter((player) => player.returnGamesRemaining > 0 && player.minutesLimit !== null);
  if (returningRestricted.length > 0) {
    warnings.push(
      `Returning from injury on minutes limits: ${returningRestricted
        .map((player) => `${player.displayName} (${String(player.minutesLimit ?? 0)}m, ${String(player.returnGamesRemaining)}G rust)`)
        .join(', ')}.`,
    );
  }
  if (
    coaching.developmentPlayerId !== undefined &&
    coaching.developmentPlayerId !== null &&
    !roster.some((player) => player.playerId === coaching.developmentPlayerId)
  ) {
    warnings.push('Development focus player is no longer on the roster.');
  }
  if (minuteTotal > UNIVERSE_MINUTE_TOTAL) {
    warnings.push('Projected minutes exceed 240; rotation will be normalized in game.');
  }
  return universeRotationProjectionSchema.parse({
    starters: resolution.starters.slice(0, UNIVERSE_STARTING_FIVE_SIZE),
    players,
    minuteTotal,
    trainingIntensity: coaching.trainingIntensity ?? 'standard',
    warnings,
  });
}
