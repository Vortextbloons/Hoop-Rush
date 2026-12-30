import { POSITION_SLOTS, type Position } from '@hoop-rush/data-contracts';
import { canPlay } from '../domain/positions.ts';
import { clamp } from '../domain/math.ts';

export type RotationTier = 'star' | 'rotation' | 'bench';

const TIER_RANK: Readonly<Record<RotationTier, number>> = { star: 0, rotation: 1, bench: 2 };
const TIER_FACTOR: Readonly<Record<RotationTier, number>> = {
  star: 1.22,
  rotation: 1,
  bench: 0.62,
};

export interface LeagueRotationPlayer {
  readonly playerId: string;
  readonly positions: { readonly playable: readonly Position[]; readonly primary?: string };
  readonly summaryRatings: { readonly overallRating: number };
  readonly anchors?:
    { readonly minutesPerGame?: number; readonly gamesPlayed?: number } | undefined;
  readonly stamina: { readonly historicalMpg: number };
}

export interface LeagueRotationSelection {
  starters: string[];
  minuteTargets: Record<string, number>;
}

export function minutesBaselineOf(player: {
  readonly anchors?: { readonly minutesPerGame?: number } | undefined;
  readonly stamina: { readonly historicalMpg: number };
}): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg;
}

export function overallOfPlayer(player: {
  readonly summaryRatings: { readonly overallRating: number };
}): number {
  return player.summaryRatings.overallRating;
}

/**
 * Proportional integer allocation summing exactly to `total`, capped per
 * player. Excess over the cap is redistributed to uncapped players.
 *
 * This is deliberately not Full Court's `allocateSeconds`: that allocator
 * floors each pass and throws when the cap cannot fit the total, while this
 * allocator lifts the effective cap to fit and settles remainders by largest
 * fractional part — different projections for the same weights.
 */
export function allocateMinutes(weights: readonly number[], total = 240, cap = 36): number[] {
  const result = weights.map(() => 0);
  const active = weights
    .map((weight, index) => (weight > 0 ? index : -1))
    .filter((index) => index >= 0);
  if (active.length === 0) return result;
  const effectiveCap = Math.max(cap, Math.ceil(total / active.length));
  const raw = weights.map(() => 0);
  let remaining = total;
  let pool = [...active];
  for (let pass = 0; pass < active.length + 2 && remaining > 0 && pool.length > 0; pass += 1) {
    const weightTotal = pool.reduce((sum, index) => sum + (weights[index] ?? 0), 0);
    if (weightTotal <= 0) break;
    const capped: number[] = [];
    let assignedThisPass = 0;
    for (const index of pool) {
      const share = (remaining * (weights[index] ?? 0)) / weightTotal;
      raw[index] = (raw[index] ?? 0) + share;
      assignedThisPass += share;
      if ((raw[index] ?? 0) >= effectiveCap) capped.push(index);
    }
    remaining = total - raw.reduce((sum, value) => sum + value, 0);
    if (capped.length === 0) break;
    // Clamp capped players and redistribute the overflow next pass.
    let overflow = 0;
    for (const index of capped) {
      const excess = (raw[index] ?? 0) - effectiveCap;
      if (excess > 0) {
        raw[index] = effectiveCap;
        overflow += excess;
      }
    }
    remaining = overflow;
    pool = pool.filter((index) => !capped.includes(index));
    if (assignedThisPass <= 0) break;
  }
  for (let index = 0; index < result.length; index += 1) {
    result[index] = Math.floor(raw[index] ?? 0);
  }
  let assigned = result.reduce((sum, value) => sum + value, 0);
  const order = active
    .map((index) => ({ index, fraction: (raw[index] ?? 0) - Math.floor(raw[index] ?? 0) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (const { index } of order) {
    if (assigned >= total) break;
    if ((result[index] ?? 0) >= effectiveCap) continue;
    result[index] = (result[index] ?? 0) + 1;
    assigned += 1;
  }
  while (assigned < total) {
    let best = -1;
    for (const index of active) {
      if ((result[index] ?? 0) >= effectiveCap) continue;
      if (best === -1 || (weights[index] ?? 0) > (weights[best] ?? 0)) best = index;
    }
    if (best === -1) break;
    result[best] = (result[best] ?? 0) + 1;
    assigned += 1;
  }
  return result;
}

/** Lifts zero-minute players to one minute, taken from the largest donor. */
export function ensurePositiveMinutes(targets: number[]): void {
  for (let index = 0; index < targets.length; index += 1) {
    if ((targets[index] ?? 0) > 0) continue;
    let donor = -1;
    for (let candidate = 0; candidate < targets.length; candidate += 1) {
      if (
        (targets[candidate] ?? 0) > 1 &&
        (donor === -1 || (targets[candidate] ?? 0) > (targets[donor] ?? 0))
      ) {
        donor = candidate;
      }
    }
    if (donor === -1) break;
    targets[donor] = (targets[donor] ?? 0) - 1;
    targets[index] = 1;
  }
}

/**
 * Optimal positional five from a ranked list (best first), slots PG..C.
 * Maximizes the summed rank weight of the five starters (so heavy-minute
 * players start whenever a legal assignment includes them), then primary-
 * position fits. A greedy PG-first pass could bench a 31-MPG guard because a
 * higher-minute wing with SG eligibility filled the slot first; the DP over
 * slot masks picks the best legal assignment instead. Falls back to the
 * greedy pass when no legal assignment exists.
 */
export function pickStarters(
  ranked: readonly {
    playerId: string;
    positions: { playable: readonly string[]; primary?: string };
  }[],
): string[] {
  interface State {
    value: number;
    fits: number;
    slots: number[];
  }
  const slotCount = POSITION_SLOTS.length;
  let dp: (State | undefined)[] = Array.from({ length: 1 << slotCount }, () => undefined);
  dp[0] = { value: 0, fits: 0, slots: [] };
  for (let index = 0; index < ranked.length; index += 1) {
    const player = ranked[index];
    if (player === undefined) continue;
    const weight = ranked.length - index;
    const next = [...dp];
    for (let mask = 0; mask < dp.length; mask += 1) {
      const current = dp[mask];
      if (current === undefined) continue;
      for (let slot = 0; slot < slotCount; slot += 1) {
        if ((mask & (1 << slot)) !== 0) continue;
        const position = POSITION_SLOTS[slot];
        if (position === undefined || !canPlay(player.positions.playable as never, position)) {
          continue;
        }
        const slots = [...current.slots];
        slots[slot] = index;
        const candidate: State = {
          value: current.value + weight,
          fits: current.fits + (player.positions.primary === position ? 1 : 0),
          slots,
        };
        const previous = next[mask | (1 << slot)];
        if (
          previous === undefined ||
          candidate.value > previous.value ||
          (candidate.value === previous.value && candidate.fits > previous.fits)
        ) {
          next[mask | (1 << slot)] = candidate;
        }
      }
    }
    dp = next;
  }
  const best = dp[(1 << slotCount) - 1];
  if (best !== undefined) {
    return POSITION_SLOTS.map((_, slot) => {
      const player = ranked[best.slots[slot] ?? -1];
      if (player === undefined)
        throw new Error('league rotation: starter assignment missing a slot');
      return player.playerId;
    });
  }
  const used = new Set<string>();
  const starters: string[] = [];
  for (const slot of POSITION_SLOTS) {
    const pick =
      ranked.find(
        (player) => !used.has(player.playerId) && canPlay(player.positions.playable as never, slot),
      ) ?? ranked.find((player) => !used.has(player.playerId));
    if (pick !== undefined) {
      starters.push(pick.playerId);
      used.add(pick.playerId);
    }
  }
  return starters;
}

export function cpuRotationFor<T extends LeagueRotationPlayer>(
  eligible: readonly T[],
): { selected: T[]; allocation: number[] } {
  const rotation = eligible
    .map((player) => {
      // A handful of spot starts should not establish a season-long starter role.
      const games = player.anchors?.gamesPlayed ?? 20;
      const confidence = Math.sqrt(clamp(games / 20, 0, 1));
      return { player, minutes: clamp(minutesBaselineOf(player) * confidence, 1, 44) };
    })
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        overallOfPlayer(right.player) - overallOfPlayer(left.player) ||
        (left.player.playerId < right.player.playerId ? -1 : 1),
    )
    .slice(0, 10);
  const weights = rotation.map(({ minutes }) => minutes);
  const total = weights.reduce((sum, minutes) => sum + minutes, 0);
  const cap = Math.max(38, Math.ceil(weights[0] ?? 0));
  // Full-season averages include games where teammates were missing. When all
  // are available, fit the bench into the minutes left by the five main roles.
  const core = weights.slice(0, 5);
  const coreMinutes = Math.round(core.reduce((sum, minutes) => sum + minutes, 0));
  const allocation =
    total > 240
      ? [
          ...allocateMinutes(core, coreMinutes, cap),
          ...allocateMinutes(weights.slice(5), 240 - coreMinutes, cap),
        ]
      : allocateMinutes(weights, 240, cap);
  return { selected: rotation.map(({ player }) => player), allocation };
}

function minuteWeight(player: LeagueRotationPlayer, options: RotationPlanOptions): number {
  const tier = options.tiers[player.playerId] ?? 'bench';
  const developmentBoost = options.developmentPlayerId === player.playerId ? 1.18 : 1;
  return minutesBaselineOf(player) * TIER_FACTOR[tier] * developmentBoost;
}

export interface RotationPlanOptions {
  readonly tiers: Readonly<Record<string, RotationTier>>;
  readonly minuteTargets?: Readonly<Record<string, number>> | undefined;
  readonly developmentPlayerId?: string | null | undefined;
}

/**
 * Rotation for a specific available player pool: the top twelve by tier and
 * minute baseline share 240 minutes proportionally (capped), starters are
 * picked positionally from the highest-minute players. The twelve-man base
 * keeps rotation players (11th/12th men) on the floor instead of zeroing them
 * out whenever nobody is injured.
 */
export function rotationForPlayers<T extends LeagueRotationPlayer>(
  players: readonly T[],
  options: RotationPlanOptions,
): LeagueRotationSelection {
  const overrides = options.minuteTargets;
  const hasOverrides = overrides !== undefined && Object.keys(overrides).length > 0;
  const prioritized = [...players].sort(
    (left, right) =>
      Number(
        hasOverrides &&
          overrides[right.playerId] !== undefined &&
          (overrides[right.playerId] ?? 0) > 0,
      ) -
        Number(
          hasOverrides &&
            overrides[left.playerId] !== undefined &&
            (overrides[left.playerId] ?? 0) > 0,
        ) ||
      TIER_RANK[options.tiers[left.playerId] ?? 'bench'] -
        TIER_RANK[options.tiers[right.playerId] ?? 'bench'] ||
      minutesBaselineOf(right) - minutesBaselineOf(left) ||
      overallOfPlayer(right) - overallOfPlayer(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const active = prioritized.slice(0, 12);
  let allocation: number[];
  if (hasOverrides) {
    // Honor manually pinned minute targets (clamped 0..40), then distribute remaining
    // minutes proportionally among unpinned active players so the team always totals 240.
    const pinned: Array<number | null> = active.map((player) => {
      const value = overrides[player.playerId];
      if (value === undefined || !Number.isFinite(value)) return null;
      return Math.round(clamp(value, 0, 40));
    });
    const pinnedSum = pinned.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const unlockedIndices = active
      .map((_, index) => index)
      .filter((index) => pinned[index] === null);
    if (pinnedSum >= 240 || unlockedIndices.length === 0) {
      // Normalize proportionally so team minutes stay exact at 240.
      const targetWeights = active.map((player, index) => {
        const pin = pinned[index] ?? null;
        if (pin !== null) return pin;
        return minuteWeight(player, options);
      });
      allocation = allocateMinutes(targetWeights, 240, 40);
    } else {
      const remaining = 240 - pinnedSum;
      const unlockedWeights = unlockedIndices.map((index) => {
        const player = active[index];
        return player ? minuteWeight(player, options) : 1;
      });
      const unlockedAlloc = allocateMinutes(unlockedWeights, remaining, 38);
      allocation = pinned.map((value) => value ?? 0);
      unlockedIndices.forEach((slotIndex, allocIndex) => {
        allocation[slotIndex] = unlockedAlloc[allocIndex] ?? 0;
      });
    }
  } else {
    const weights = active.map((player) => minuteWeight(player, options));
    allocation = allocateMinutes(weights, 240, 38);
    // Every active player must project for at least one minute.
    ensurePositiveMinutes(allocation);
  }
  const minuteTargets: Record<string, number> = {};
  for (const player of players) minuteTargets[player.playerId] = 0;
  active.forEach((player, index) => {
    minuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const rankedByMinutes = [...active].sort(
    (left, right) =>
      (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
      overallOfPlayer(right) - overallOfPlayer(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  return { starters: pickStarters(rankedByMinutes), minuteTargets };
}
