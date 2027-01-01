import { POSITION_SLOTS, type Position } from '@hoop-rush/data-contracts';
import { canPlay } from '../domain/positions.ts';
import { clamp } from '../domain/math.ts';

export type RotationTier = 'star' | 'rotation' | 'bench';

const TIER_RANK: Readonly<Record<RotationTier, number>> = { star: 0, rotation: 1, bench: 2 };
const TIER_FACTOR: Readonly<Record<RotationTier, number>> = { star: 1.22, rotation: 1, bench: 0.62 };

export interface LeagueRotationPlayer {
  readonly playerId: string;
  readonly positions: { readonly playable: readonly Position[]; readonly primary?: string };
  readonly summaryRatings: { readonly overallRating: number };
  readonly anchors?: { readonly minutesPerGame?: number; readonly gamesPlayed?: number } | undefined;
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

export function overallOfPlayer(player: { readonly summaryRatings: { readonly overallRating: number } }): number {
  return player.summaryRatings.overallRating;
}

const LEGAL_MINUTE_CAP = 48;

export function allocateMinutes(weights: readonly number[], total = 240, cap = 36): number[] {
  const result = weights.map(() => 0);
  const poolWeights = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
  const active = poolWeights.map((weight, index) => (weight > 0 ? index : -1)).filter((index) => index >= 0);
  // A regulation game cannot give one player more than 48 minutes. When the
  // positive-weight pool is too small to absorb `total` under that cap
  // (e.g. zero-MPG players carry no weight), promote the remaining players
  // into the pool with a small fallback weight so the overflow capped
  // players shed is shared instead of concentrating illegal minutes.
  if (active.length === 0 || active.length * LEGAL_MINUTE_CAP < total) {
    const fallbackBase = active.length > 0 ? Math.min(...active.map((index) => poolWeights[index] ?? 1)) : 1;
    const promotedWeight = Math.max(1, fallbackBase * 0.2);
    for (let index = 0; index < poolWeights.length; index += 1) {
      if ((poolWeights[index] ?? 0) <= 0) {
        poolWeights[index] = promotedWeight;
        active.push(index);
      }
    }
  }
  if (active.length === 0) return result;
  const effectiveCap = Math.min(LEGAL_MINUTE_CAP, Math.max(cap, Math.ceil(total / active.length)));
  const raw = poolWeights.map(() => 0);
  let remaining = total;
  let pool = [...active];
  for (let pass = 0; pass < active.length + 2 && remaining > 0 && pool.length > 0; pass += 1) {
    const weightTotal = pool.reduce((sum, index) => sum + (poolWeights[index] ?? 0), 0);
    if (weightTotal <= 0) break;
    const capped: number[] = [];
    let assignedThisPass = 0;
    for (const index of pool) {
      const share = (remaining * (poolWeights[index] ?? 0)) / weightTotal;
      raw[index] = (raw[index] ?? 0) + share;
      assignedThisPass += share;
      if ((raw[index] ?? 0) >= effectiveCap) capped.push(index);
    }
    remaining = total - raw.reduce((sum, value) => sum + value, 0);
    if (capped.length === 0) break;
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
      if (best === -1 || (poolWeights[index] ?? 0) > (poolWeights[best] ?? 0)) best = index;
    }
    if (best === -1) break;
    result[best] = (result[best] ?? 0) + 1;
    assigned += 1;
  }
  return result;
}

export function ensurePositiveMinutes(targets: number[]): void {
  for (let index = 0; index < targets.length; index += 1) {
    if ((targets[index] ?? 0) > 0) continue;
    let donor = -1;
    for (let candidate = 0; candidate < targets.length; candidate += 1) {
      if ((targets[candidate] ?? 0) > 1 && (donor === -1 || (targets[candidate] ?? 0) > (targets[donor] ?? 0))) {
        donor = candidate;
      }
    }
    if (donor === -1) break;
    targets[donor] = (targets[donor] ?? 0) - 1;
    targets[index] = 1;
  }
}

export function pickStarters(
  ranked: readonly { playerId: string; positions: { playable: readonly string[]; primary?: string } }[],
): string[] {
  const slotCount = POSITION_SLOTS.length;
  const stateCount = 1 << slotCount;
  if (ranked.length <= 62) {
    const allowedMasks = new Int32Array(ranked.length);
    const primaryMasks = new Int32Array(ranked.length);
    for (let index = 0; index < ranked.length; index += 1) {
      const positions = ranked[index]!.positions;
      let allowed = 0;
      let primary = 0;
      for (let slot = 0; slot < slotCount; slot += 1) {
        const position = POSITION_SLOTS[slot];
        if (position === undefined) continue;
        const bit = 1 << slot;
        if (canPlay(positions.playable as never, position)) allowed |= bit;
        if (positions.primary === position) primary |= bit;
      }
      allowedMasks[index] = allowed;
      primaryMasks[index] = primary;
    }
    const value = new Int32Array(stateCount);
    const fits = new Int32Array(stateCount);
    const slotBits = new Int32Array(stateCount);
    const valid = new Uint8Array(stateCount);
    const nextValue = new Int32Array(stateCount);
    const nextFits = new Int32Array(stateCount);
    const nextSlotBits = new Int32Array(stateCount);
    const nextValid = new Uint8Array(stateCount);
    valid[0] = 1;
    for (let index = 0; index < ranked.length; index += 1) {
      const weight = ranked.length - index;
      const allowed = allowedMasks[index]!;
      const primary = primaryMasks[index]!;
      nextValue.set(value);
      nextFits.set(fits);
      nextSlotBits.set(slotBits);
      nextValid.set(valid);
      for (let mask = 0; mask < stateCount; mask += 1) {
        if (valid[mask] === 0) continue;
        const currentValue = value[mask]!;
        const currentFits = fits[mask]!;
        const currentSlots = slotBits[mask]!;
        for (let slot = 0; slot < slotCount; slot += 1) {
          const bit = 1 << slot;
          if ((mask & bit) !== 0 || (allowed & bit) === 0) continue;
          const newMask = mask | bit;
          const candidateValue = currentValue + weight;
          const candidateFits = currentFits + ((primary & bit) !== 0 ? 1 : 0);
          if (
            nextValid[newMask] === 0 ||
            candidateValue > nextValue[newMask]! ||
            (candidateValue === nextValue[newMask]! && candidateFits > nextFits[newMask]!)
          ) {
            nextValid[newMask] = 1;
            nextValue[newMask] = candidateValue;
            nextFits[newMask] = candidateFits;
            nextSlotBits[newMask] = (currentSlots & ~(63 << (slot * 6))) | ((index + 1) << (slot * 6));
          }
        }
      }
      value.set(nextValue);
      fits.set(nextFits);
      slotBits.set(nextSlotBits);
      valid.set(nextValid);
    }
    const fullMask = stateCount - 1;
    if (valid[fullMask] !== 0) {
      const packed = slotBits[fullMask]!;
      return POSITION_SLOTS.map((_, slot) => {
        const player = ranked[((packed >>> (slot * 6)) & 63) - 1];
        if (player === undefined) throw new Error('league rotation: starter assignment missing a slot');
        return player.playerId;
      });
    }
  }
  const used = new Set<string>();
  const starters: string[] = [];
  for (const slot of POSITION_SLOTS) {
    const pick =
      ranked.find((player) => !used.has(player.playerId) && canPlay(player.positions.playable as never, slot)) ??
      ranked.find((player) => !used.has(player.playerId));
    if (pick !== undefined) {
      starters.push(pick.playerId);
      used.add(pick.playerId);
    }
  }
  return starters;
}

export function cpuRotationFor<T extends LeagueRotationPlayer>(eligible: readonly T[]): { selected: T[]; allocation: number[] } {
  const rotation = eligible
    .map((player) => {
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
  const core = weights.slice(0, 5);
  const coreMinutes = Math.round(core.reduce((sum, minutes) => sum + minutes, 0));
  const allocation =
    total > 240
      ? [...allocateMinutes(core, coreMinutes, cap), ...allocateMinutes(weights.slice(5), 240 - coreMinutes, cap)]
      : allocateMinutes(weights, 240, cap);
  return { selected: rotation.map(({ player }) => player), allocation };
}

/**
 * Talent-implied minute floor: what a player's current overall projects
 * to at full workload, discounted to 75% so history still governs
 * between similarly-rated players but can no longer bury a breakout
 * (88 OVR on a 6-MPG history floors at ~26 baseline minutes instead of 6).
 */
export function ovrMinuteFloorOf(overall: number): number {
  return clamp(12 + (overall - 60) * 0.8, 8, 38) * 0.75;
}

function minuteWeight(player: LeagueRotationPlayer, options: RotationPlanOptions): number {
  const tier = options.tiers[player.playerId] ?? 'bench';
  const developmentBoost = options.developmentPlayerId === player.playerId ? 1.18 : 1;
  const baseline = minutesBaselineOf(player);
  // Starter-caliber talent only: the floor exists so a buried star can't
  // rot behind a stale baseline, not to re-churn every mid-tier rotation.
  const effective =
    options.overallMinuteFloor === true && overallOfPlayer(player) >= 80
      ? Math.max(baseline, ovrMinuteFloorOf(overallOfPlayer(player)))
      : baseline;
  return effective * TIER_FACTOR[tier] * developmentBoost;
}

export interface RotationPlanOptions {
  readonly tiers: Readonly<Record<string, RotationTier>>;
  readonly minuteTargets?: Readonly<Record<string, number>> | undefined;
  readonly developmentPlayerId?: string | null | undefined;
  /** Raise each player's minute weight to at least 75% of his OVR-implied workload. */
  readonly overallMinuteFloor?: boolean | undefined;
}

export function rotationForPlayers(players: readonly LeagueRotationPlayer[], options: RotationPlanOptions): LeagueRotationSelection {
  const overrides = options.minuteTargets;
  const hasOverrides = overrides !== undefined && Object.keys(overrides).length > 0;
  const prioritized = [...players].sort(
    (left, right) =>
      Number(hasOverrides && overrides[right.playerId] !== undefined && (overrides[right.playerId] ?? 0) > 0) -
        Number(hasOverrides && overrides[left.playerId] !== undefined && (overrides[left.playerId] ?? 0) > 0) ||
      TIER_RANK[options.tiers[left.playerId] ?? 'bench'] - TIER_RANK[options.tiers[right.playerId] ?? 'bench'] ||
      minutesBaselineOf(right) - minutesBaselineOf(left) ||
      overallOfPlayer(right) - overallOfPlayer(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const active = prioritized.slice(0, 12);
  let allocation: number[];
  if (hasOverrides) {
    const pinned: Array<number | null> = active.map((player) => {
      const value = overrides[player.playerId];
      if (value === undefined || !Number.isFinite(value)) return null;
      return Math.round(clamp(value, 0, 40));
    });
    const pinnedSum = pinned.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const unlockedIndices = active.map((_, index) => index).filter((index) => pinned[index] === null);
    if (pinnedSum >= 240 || unlockedIndices.length === 0) {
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
