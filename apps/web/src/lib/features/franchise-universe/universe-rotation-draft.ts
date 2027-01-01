import {
  UNIVERSE_MAX_PLAYER_MINUTES,
  UNIVERSE_MINUTE_TOTAL,
  UNIVERSE_STARTING_FIVE_SIZE,
  type FranchiseUniverseCoaching,
  type UniversePlayer,
  type UniverseRotationProjection,
  type UniverseState,
  type UniverseTeamHealth,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  universeRotationProjectionFor,
  rebalanceUniverseMinuteTargets,
  resolveUniverseRotation,
  type UniverseRotationOptions,
} from '@hoop-rush/engine';
import { userRosterOf } from './universe-presentation.js';

export interface UniverseRotationDraft {
  readonly startingFive: readonly PlayerId[];
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly lockedIds: readonly string[];
  /**
   * Players whose minutes the user set by hand in this draft session.
   * Live auto-balance protects them (like locks) so an edit rebalances
   * only around untouched, unlocked players; cleared by presets, reset,
   * the explicit Auto-balance button, and by unlocking that player.
   * Session-only — never persisted.
   */
  readonly editedIds: readonly string[];
}

export interface UniverseRotationValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly totalMinutes: number;
  readonly remainingMinutes: number;
}

export function clampUniverseMinuteInput(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, Math.round(minutes)));
}

function fullMinuteMap(roster: readonly UniversePlayer[], source: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(roster.map((player) => [player.playerId, clampUniverseMinuteInput(source[player.playerId] ?? 0)]));
}

export function createUniverseRotationDraft(
  roster: readonly UniversePlayer[],
  coaching: FranchiseUniverseCoaching,
  options?: UniverseRotationOptions,
): UniverseRotationDraft {
  const resolution = resolveUniverseRotation(roster, coaching, null, options);
  return {
    startingFive: [...resolution.starters],
    minuteTargets: fullMinuteMap(roster, resolution.minuteTargets),
    lockedIds: [],
    editedIds: [],
  };
}

export function createAutoRotationDraft(
  roster: readonly UniversePlayer[],
  coaching: { readonly developmentPlayerId?: string | null } = {},
  options?: UniverseRotationOptions,
): UniverseRotationDraft {
  const resolution = resolveUniverseRotation(
    roster,
    { ...(coaching.developmentPlayerId === undefined ? {} : { developmentPlayerId: coaching.developmentPlayerId }) },
    null,
    options,
  );
  return {
    startingFive: [...resolution.starters],
    minuteTargets: fullMinuteMap(roster, resolution.minuteTargets),
    lockedIds: [],
    editedIds: [],
  };
}

export function rotationDraftSignature(draft: UniverseRotationDraft): string {
  const minutes = Object.entries(draft.minuteTargets).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return JSON.stringify([draft.startingFive, minutes]);
}

export function setDraftStartingFiveSlot(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
  slot: number,
  playerId: string,
): UniverseRotationDraft {
  if (slot < 0 || slot >= UNIVERSE_STARTING_FIVE_SIZE) return draft;
  if (!roster.some((player) => player.playerId === playerId)) return draft;
  const validId = roster.find((player) => player.playerId === playerId)?.playerId;
  if (validId === undefined) return draft;
  const next: Array<PlayerId | null> = Array.from({ length: UNIVERSE_STARTING_FIVE_SIZE }, (_, index) => draft.startingFive[index] ?? null);
  const existingSlot = next.indexOf(validId);
  if (existingSlot >= 0 && existingSlot !== slot) {
    next[existingSlot] = next[slot] ?? null;
  }
  next[slot] = validId;
  return { ...draft, startingFive: next.filter((id): id is PlayerId => id !== null) };
}

export function setDraftMinutes(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
  playerId: string,
  minutes: number,
): UniverseRotationDraft {
  if (!roster.some((player) => player.playerId === playerId)) return draft;
  return { ...draft, minuteTargets: { ...draft.minuteTargets, [playerId]: clampUniverseMinuteInput(minutes) } };
}

/**
 * Live auto-balance for a manual minutes edit: set the edited player's
 * minutes, mark him touched, then spread the 240-minute difference over
 * the untouched, unlocked (and healthy) pool only. Locked, previously
 * edited, and injured players never move; starters keep their 1-minute
 * floor and nobody passes the per-player cap. Distribution is
 * proportional — players with more current minutes (plus a historical
 * workload echo, and a development-focus nudge) absorb/give back more —
 * with deterministic largest-remainder rounding. When the pool cannot
 * absorb the whole delta the edited value still stands and validation
 * reports the remaining gap.
 */
export function applyDraftMinutesEdit(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
  playerId: string,
  minutes: number,
  options: { readonly developmentPlayerId?: string | null; readonly injuredIds?: ReadonlySet<string> } = {},
): UniverseRotationDraft {
  if (!roster.some((player) => String(player.playerId) === playerId)) return draft;
  const targets = fullMinuteMap(roster, draft.minuteTargets);
  targets[playerId] = clampUniverseMinuteInput(minutes);
  const editedIds = draft.editedIds.includes(playerId) ? [...draft.editedIds] : [...draft.editedIds, playerId];
  const starterSet = new Set<string>(draft.startingFive.map((id) => String(id)));
  const floorOf = (id: string): number => (starterSet.has(id) ? 1 : 0);
  const total = roster.reduce((sum, player) => sum + (targets[String(player.playerId)] ?? 0), 0);
  let remaining = UNIVERSE_MINUTE_TOTAL - total;
  if (remaining !== 0) {
    const lockedSet = new Set(draft.lockedIds);
    const editedSet = new Set(editedIds);
    const injuredSet = options.injuredIds ?? new Set<string>();
    const devId = options.developmentPlayerId ?? null;
    const pool = roster.filter((player) => {
      const id = String(player.playerId);
      return !editedSet.has(id) && !lockedSet.has(id) && !injuredSet.has(id);
    });
    const byId = new Map(roster.map((player) => [String(player.playerId), player] as const));
    const weightOf = (id: string, step: number): number => {
      const player = byId.get(id);
      const current = targets[id] ?? 0;
      if (step < 0) return Math.max(0, current - floorOf(id));
      const historical = player?.anchors?.minutesPerGame ?? player?.stamina.historicalMpg ?? 0;
      return current + historical * 0.3 + (devId === id ? 3 : 0);
    };
    const compareIds = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);
    let guard = 0;
    while (remaining !== 0 && guard < 64) {
      guard += 1;
      const step = Math.sign(remaining);
      const active = pool.filter((player) => {
        const id = String(player.playerId);
        const current = targets[id] ?? 0;
        return step > 0 ? current < UNIVERSE_MAX_PLAYER_MINUTES : current > floorOf(id);
      });
      if (active.length === 0) break;
      const need = Math.abs(remaining);
      const totalWeight = active.reduce((sum, entry) => sum + Math.max(0.0001, weightOf(String(entry.playerId), step)), 0);
      const entries = active.map((player) => {
        const id = String(player.playerId);
        const current = targets[id] ?? 0;
        const capacity = step > 0 ? UNIVERSE_MAX_PLAYER_MINUTES - current : current - floorOf(id);
        const weight = Math.max(0.0001, weightOf(id, step));
        const ideal = (need * weight) / totalWeight;
        return { id, weight, capacity, base: Math.min(Math.floor(ideal), capacity), fraction: ideal - Math.floor(ideal) };
      });
      let applied = 0;
      for (const entry of entries) {
        if (entry.base <= 0) continue;
        targets[entry.id] = (targets[entry.id] ?? 0) + step * entry.base;
        entry.capacity -= entry.base;
        applied += entry.base;
      }
      let leftover = need - applied;
      if (leftover > 0) {
        const order = [...entries].sort(
          (left, right) =>
            right.fraction - left.fraction ||
            right.weight - left.weight ||
            (byId.get(right.id)?.summaryRatings.overallRating ?? 0) - (byId.get(left.id)?.summaryRatings.overallRating ?? 0) ||
            compareIds(left.id, right.id),
        );
        let progressed = true;
        while (leftover > 0 && progressed) {
          progressed = false;
          for (const entry of order) {
            if (leftover <= 0) break;
            if (entry.capacity <= 0) continue;
            targets[entry.id] = (targets[entry.id] ?? 0) + step;
            entry.capacity -= 1;
            leftover -= 1;
            applied += 1;
            progressed = true;
          }
        }
      }
      if (applied === 0) break;
      remaining -= step * applied;
    }
  }
  return { ...draft, minuteTargets: targets, editedIds };
}

export function toggleDraftLock(draft: UniverseRotationDraft, playerId: string): UniverseRotationDraft {
  const unlocking = draft.lockedIds.includes(playerId);
  return {
    ...draft,
    lockedIds: unlocking ? draft.lockedIds.filter((id) => id !== playerId) : [...draft.lockedIds, playerId],
    // Unlocking is the explicit "you may change me now" signal: the player
    // leaves the touched set too, so live auto-balance can absorb into him
    // again. Locking protects immediately, touched or not.
    ...(unlocking ? { editedIds: draft.editedIds.filter((id) => id !== playerId) } : {}),
  };
}

export function rebalanceDraftMinutes(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
  options: { readonly lastEditedId?: string | null; readonly developmentPlayerId?: string | null } = {},
): UniverseRotationDraft {
  const balanced = rebalanceUniverseMinuteTargets(roster, draft.minuteTargets, new Set(draft.lockedIds), {
    starterIds: draft.startingFive,
    lastEditedId: options.lastEditedId ?? null,
    developmentPlayerId: options.developmentPlayerId ?? null,
  });
  // The explicit button rebalances from locks alone; afterwards every
  // value is system-set, so the touched set resets.
  return { ...draft, minuteTargets: fullMinuteMap(roster, balanced), editedIds: [] };
}

export type UniverseRotationPresetId = 'tight-8' | 'balanced-9' | 'deep-10';

interface UniverseRotationPresetShape {
  readonly starterTarget: number;
  readonly benchTargets: readonly number[];
}

const ROTATION_PRESET_SHAPES: Readonly<Record<UniverseRotationPresetId, UniverseRotationPresetShape>> = {
  'tight-8': { starterTarget: 34, benchTargets: [26, 23, 21] },
  'balanced-9': { starterTarget: 30, benchTargets: [25, 23, 22, 20] },
  'deep-10': { starterTarget: 26, benchTargets: [24, 23, 22, 21, 20] },
};

export function applyRotationPreset(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
  preset: UniverseRotationPresetId,
  options: {
    readonly injuredIds?: ReadonlySet<string>;
    readonly developmentPlayerId?: string | null;
    readonly minutesLimits?: ReadonlyMap<string, number>;
  } = {},
): UniverseRotationDraft {
  const shape = ROTATION_PRESET_SHAPES[preset];
  const lockedSet = new Set(draft.lockedIds);
  const starterSet = new Set<string>(draft.startingFive);
  const injuredSet = options.injuredIds ?? new Set<string>();
  const devId = options.developmentPlayerId ?? null;
  const limits = options.minutesLimits;

  const nextTargets: Record<string, number> = {};
  for (const player of roster) {
    nextTargets[player.playerId] = lockedSet.has(player.playerId) ? clampUniverseMinuteInput(draft.minuteTargets[player.playerId] ?? 0) : 0;
  }

  const starters = draft.startingFive
    .map((id) => roster.find((player) => player.playerId === id))
    .filter((player): player is UniversePlayer => player !== undefined);
  const startersByOvr = [...starters].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.displayName.localeCompare(right.displayName),
  );
  startersByOvr.forEach((player, index) => {
    if (lockedSet.has(player.playerId)) return;
    if (injuredSet.has(player.playerId)) {
      nextTargets[player.playerId] = 1;
      return;
    }
    const ovrBias = index === 0 ? 2 : index === 1 ? 1 : index === startersByOvr.length - 1 ? -2 : 0;
    const devBoost = devId === player.playerId ? 1 : 0;
    const raw = clampUniverseMinuteInput(shape.starterTarget + ovrBias + devBoost);
    const cap = limits?.get(player.playerId);
    nextTargets[player.playerId] = cap !== undefined ? Math.max(1, Math.min(cap, raw)) : raw;
  });

  const eligibleBench = roster
    .filter((player) => !starterSet.has(player.playerId) && !lockedSet.has(player.playerId))
    .sort(
      (left, right) =>
        Number(injuredSet.has(left.playerId)) - Number(injuredSet.has(right.playerId)) ||
        Number(right.playerId === devId) - Number(left.playerId === devId) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.displayName.localeCompare(right.displayName),
    );
  const healthyBench = eligibleBench.filter((player) => !injuredSet.has(player.playerId));
  shape.benchTargets.forEach((target, index) => {
    const player = healthyBench[index];
    if (player === undefined) return;
    const cap = limits?.get(player.playerId);
    nextTargets[player.playerId] = cap !== undefined ? Math.min(cap, target) : target;
  });

  // Lock players we explicitly set to 0 outside the preset rotation so
  // rebalance preserves the tight/balanced/deep rotation depth unless we
  // genuinely lack capacity to hit 240.
  const activeCountTarget = draft.startingFive.length + shape.benchTargets.length;
  const activeUnlockedPool = new Set<string>([
    ...starters.map((player) => player.playerId),
    ...healthyBench.slice(0, shape.benchTargets.length).map((player) => player.playerId),
  ]);
  const lockedForPreset = new Set<string>(lockedSet);
  for (const player of roster) {
    if (lockedSet.has(player.playerId)) continue;
    if (activeUnlockedPool.has(player.playerId)) continue;
    if (injuredSet.has(player.playerId) || roster.length > activeCountTarget) {
      lockedForPreset.add(player.playerId);
    }
  }

  let balanced = rebalanceUniverseMinuteTargets(roster, nextTargets, lockedForPreset, {
    starterIds: draft.startingFive,
    developmentPlayerId: devId,
  });

  const totalAfterTight = roster.reduce((sum, player) => sum + clampUniverseMinuteInput(balanced[player.playerId] ?? 0), 0);
  if (totalAfterTight !== UNIVERSE_MINUTE_TOTAL) {
    balanced = rebalanceUniverseMinuteTargets(roster, balanced, lockedSet, { starterIds: draft.startingFive, developmentPlayerId: devId });
  }

  return { ...draft, minuteTargets: fullMinuteMap(roster, balanced), editedIds: [] };
}

export function resetDraftToAuto(
  roster: readonly UniversePlayer[],
  coaching: { readonly developmentPlayerId?: string | null } = {},
): UniverseRotationDraft {
  return createAutoRotationDraft(roster, coaching);
}

export function minuteGapMessage(remainingMinutes: number): string | null {
  if (remainingMinutes === 0) return null;
  const amount = Math.abs(remainingMinutes);
  const unit = amount === 1 ? 'minute' : 'minutes';
  return remainingMinutes > 0
    ? `Add ${String(amount)} more ${unit} to reach ${String(UNIVERSE_MINUTE_TOTAL)}.`
    : `Remove ${String(amount)} ${unit} to reach ${String(UNIVERSE_MINUTE_TOTAL)}.`;
}

export function validateRotationDraft(draft: UniverseRotationDraft, roster: readonly UniversePlayer[]): UniverseRotationValidation {
  const rosterIds = new Set<string>(roster.map((player) => player.playerId));
  const starterIds = draft.startingFive;
  const starterMinutes = starterIds.map((playerId) => draft.minuteTargets[playerId] ?? 0);
  const totalMinutes = roster.reduce((sum, player) => sum + (draft.minuteTargets[player.playerId] ?? 0), 0);
  const remainingMinutes = UNIVERSE_MINUTE_TOTAL - totalMinutes;
  const errors: string[] = [];
  if (roster.length < UNIVERSE_STARTING_FIVE_SIZE) {
    errors.push('At least five players are needed to set a starting five.');
  }
  if (
    starterIds.length !== UNIVERSE_STARTING_FIVE_SIZE ||
    new Set(starterIds).size !== starterIds.length ||
    starterIds.some((playerId) => !rosterIds.has(playerId))
  ) {
    errors.push('Choose five different starters from your roster.');
  }
  const minutesValid = roster.every((player) => {
    const minutes = draft.minuteTargets[player.playerId];
    return minutes !== undefined && Number.isInteger(minutes) && minutes >= 0 && minutes <= UNIVERSE_MAX_PLAYER_MINUTES;
  });
  if (!minutesValid) {
    errors.push(`Use whole minutes between 0 and ${String(UNIVERSE_MAX_PLAYER_MINUTES)} for every player.`);
  }
  if (starterMinutes.some((minutes) => minutes < 1)) {
    errors.push('Assign at least one minute to each starter.');
  }
  const gap = minuteGapMessage(remainingMinutes);
  if (gap !== null) errors.push(gap);
  return { valid: errors.length === 0, errors, totalMinutes, remainingMinutes };
}

export function rotationDraftPayload(
  draft: UniverseRotationDraft,
  roster: readonly UniversePlayer[],
): { readonly startingFive: PlayerId[]; readonly minuteTargets: Record<string, number> } {
  return {
    startingFive: draft.startingFive.slice(0, UNIVERSE_STARTING_FIVE_SIZE),
    minuteTargets: fullMinuteMap(roster, draft.minuteTargets),
  };
}

export function rotationDraftCoaching(base: FranchiseUniverseCoaching, draft: UniverseRotationDraft): FranchiseUniverseCoaching {
  return { ...base, startingFive: draft.startingFive.slice(0, UNIVERSE_STARTING_FIVE_SIZE), minuteTargets: { ...draft.minuteTargets } };
}

export function draftProjection(
  state: UniverseState,
  draft: UniverseRotationDraft,
  health?: UniverseTeamHealth | null,
): UniverseRotationProjection {
  const roster = userRosterOf(state);
  const teamHealth = health ?? state.season.health[state.userTeamId];
  return universeRotationProjectionFor(roster, rotationDraftCoaching(state.coaching, draft), teamHealth, {
    phase: state.phase,
    twoWayGamesPlayed: new Map(Object.entries(teamHealth?.players ?? {}).map(([playerId, entry]) => [playerId, entry.gamesPlayed])),
  });
}
