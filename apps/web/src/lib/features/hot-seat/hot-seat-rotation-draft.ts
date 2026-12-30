import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  HOT_SEAT_MINUTE_TOTAL,
  HOT_SEAT_STARTING_FIVE_SIZE,
  type HotSeatCoaching,
  type HotSeatPlayer,
  type HotSeatRotationProjection,
  type HotSeatState,
  type HotSeatTeamHealth,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  hotSeatRotationProjectionFor,
  rebalanceHotSeatMinuteTargets,
  resolveHotSeatRotation,
  type HotSeatRotationOptions,
} from '@hoop-rush/engine';
import { userRosterOf } from './hot-seat-presentation.js';

export interface HotSeatRotationDraft {
  readonly startingFive: readonly PlayerId[];
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly lockedIds: readonly string[];
}

export interface HotSeatRotationValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly totalMinutes: number;
  readonly remainingMinutes: number;
}

export function clampHotSeatMinuteInput(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(HOT_SEAT_MAX_PLAYER_MINUTES, Math.round(minutes)));
}

function fullMinuteMap(
  roster: readonly HotSeatPlayer[],
  source: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(
    roster.map((player) => [
      player.playerId,
      clampHotSeatMinuteInput(source[player.playerId] ?? 0),
    ]),
  );
}

export function createHotSeatRotationDraft(
  roster: readonly HotSeatPlayer[],
  coaching: HotSeatCoaching,
  options?: HotSeatRotationOptions,
): HotSeatRotationDraft {
  const resolution = resolveHotSeatRotation(roster, coaching, null, options);
  return {
    startingFive: [...resolution.starters],
    minuteTargets: fullMinuteMap(roster, resolution.minuteTargets),
    lockedIds: [],
  };
}

export function createAutoRotationDraft(
  roster: readonly HotSeatPlayer[],
  coaching: { readonly developmentPlayerId?: string | null } = {},
  options?: HotSeatRotationOptions,
): HotSeatRotationDraft {
  const resolution = resolveHotSeatRotation(
    roster,
    {
      ...(coaching.developmentPlayerId === undefined
        ? {}
        : { developmentPlayerId: coaching.developmentPlayerId }),
    },
    null,
    options,
  );
  return {
    startingFive: [...resolution.starters],
    minuteTargets: fullMinuteMap(roster, resolution.minuteTargets),
    lockedIds: [],
  };
}

export function rotationDraftSignature(draft: HotSeatRotationDraft): string {
  const minutes = Object.entries(draft.minuteTargets).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return JSON.stringify([draft.startingFive, minutes]);
}

export function setDraftStartingFiveSlot(
  draft: HotSeatRotationDraft,
  roster: readonly HotSeatPlayer[],
  slot: number,
  playerId: string,
): HotSeatRotationDraft {
  if (slot < 0 || slot >= HOT_SEAT_STARTING_FIVE_SIZE) return draft;
  if (!roster.some((player) => player.playerId === playerId)) return draft;
  const validId = roster.find((player) => player.playerId === playerId)?.playerId;
  if (validId === undefined) return draft;
  const next: Array<PlayerId | null> = Array.from(
    { length: HOT_SEAT_STARTING_FIVE_SIZE },
    (_, index) => draft.startingFive[index] ?? null,
  );
  const existingSlot = next.indexOf(validId);
  if (existingSlot >= 0 && existingSlot !== slot) {
    next[existingSlot] = next[slot] ?? null;
  }
  next[slot] = validId;
  return {
    ...draft,
    startingFive: next.filter((id): id is PlayerId => id !== null),
  };
}

export function setDraftMinutes(
  draft: HotSeatRotationDraft,
  roster: readonly HotSeatPlayer[],
  playerId: string,
  minutes: number,
): HotSeatRotationDraft {
  if (!roster.some((player) => player.playerId === playerId)) return draft;
  return {
    ...draft,
    minuteTargets: {
      ...draft.minuteTargets,
      [playerId]: clampHotSeatMinuteInput(minutes),
    },
  };
}

export function toggleDraftLock(
  draft: HotSeatRotationDraft,
  playerId: string,
): HotSeatRotationDraft {
  return {
    ...draft,
    lockedIds: draft.lockedIds.includes(playerId)
      ? draft.lockedIds.filter((id) => id !== playerId)
      : [...draft.lockedIds, playerId],
  };
}

export function rebalanceDraftMinutes(
  draft: HotSeatRotationDraft,
  roster: readonly HotSeatPlayer[],
  options: {
    readonly lastEditedId?: string | null;
    readonly developmentPlayerId?: string | null;
  } = {},
): HotSeatRotationDraft {
  const balanced = rebalanceHotSeatMinuteTargets(
    roster,
    draft.minuteTargets,
    new Set(draft.lockedIds),
    {
      starterIds: draft.startingFive,
      lastEditedId: options.lastEditedId ?? null,
      developmentPlayerId: options.developmentPlayerId ?? null,
    },
  );
  return {
    ...draft,
    minuteTargets: fullMinuteMap(roster, balanced),
  };
}

export function resetDraftToAuto(
  roster: readonly HotSeatPlayer[],
  coaching: { readonly developmentPlayerId?: string | null } = {},
): HotSeatRotationDraft {
  return createAutoRotationDraft(roster, coaching);
}

export function minuteGapMessage(remainingMinutes: number): string | null {
  if (remainingMinutes === 0) return null;
  const amount = Math.abs(remainingMinutes);
  const unit = amount === 1 ? 'minute' : 'minutes';
  return remainingMinutes > 0
    ? `Add ${String(amount)} more ${unit} to reach ${String(HOT_SEAT_MINUTE_TOTAL)}.`
    : `Remove ${String(amount)} ${unit} to reach ${String(HOT_SEAT_MINUTE_TOTAL)}.`;
}

export function validateRotationDraft(
  draft: HotSeatRotationDraft,
  roster: readonly HotSeatPlayer[],
): HotSeatRotationValidation {
  const rosterIds = new Set<string>(roster.map((player) => player.playerId));
  const starterIds = draft.startingFive;
  const starterMinutes = starterIds.map((playerId) => draft.minuteTargets[playerId] ?? 0);
  const totalMinutes = roster.reduce(
    (sum, player) => sum + (draft.minuteTargets[player.playerId] ?? 0),
    0,
  );
  const remainingMinutes = HOT_SEAT_MINUTE_TOTAL - totalMinutes;
  const errors: string[] = [];
  if (roster.length < HOT_SEAT_STARTING_FIVE_SIZE) {
    errors.push('At least five players are needed to set a starting five.');
  }
  if (
    starterIds.length !== HOT_SEAT_STARTING_FIVE_SIZE ||
    new Set(starterIds).size !== starterIds.length ||
    starterIds.some((playerId) => !rosterIds.has(playerId))
  ) {
    errors.push('Choose five different starters from your roster.');
  }
  const minutesValid = roster.every((player) => {
    const minutes = draft.minuteTargets[player.playerId];
    return (
      minutes !== undefined &&
      Number.isInteger(minutes) &&
      minutes >= 0 &&
      minutes <= HOT_SEAT_MAX_PLAYER_MINUTES
    );
  });
  if (!minutesValid) {
    errors.push(
      `Use whole minutes between 0 and ${String(HOT_SEAT_MAX_PLAYER_MINUTES)} for every player.`,
    );
  }
  if (starterMinutes.some((minutes) => minutes < 1)) {
    errors.push('Assign at least one minute to each starter.');
  }
  const gap = minuteGapMessage(remainingMinutes);
  if (gap !== null) errors.push(gap);
  return {
    valid: errors.length === 0,
    errors,
    totalMinutes,
    remainingMinutes,
  };
}

export function rotationDraftPayload(
  draft: HotSeatRotationDraft,
  roster: readonly HotSeatPlayer[],
): {
  readonly startingFive: PlayerId[];
  readonly minuteTargets: Record<string, number>;
} {
  return {
    startingFive: draft.startingFive.slice(0, HOT_SEAT_STARTING_FIVE_SIZE),
    minuteTargets: fullMinuteMap(roster, draft.minuteTargets),
  };
}

export function rotationDraftCoaching(
  base: HotSeatCoaching,
  draft: HotSeatRotationDraft,
): HotSeatCoaching {
  return {
    ...base,
    startingFive: draft.startingFive.slice(0, HOT_SEAT_STARTING_FIVE_SIZE),
    minuteTargets: { ...draft.minuteTargets },
  };
}

export function draftProjection(
  state: HotSeatState,
  draft: HotSeatRotationDraft,
  health?: HotSeatTeamHealth | null,
): HotSeatRotationProjection {
  const roster = userRosterOf(state);
  const teamHealth = health ?? state.season.health[state.userTeamId];
  return hotSeatRotationProjectionFor(
    roster,
    rotationDraftCoaching(state.coaching, draft),
    teamHealth,
    {
      phase: state.phase,
      twoWayGamesPlayed: new Map(
        Object.entries(teamHealth?.players ?? {}).map(([playerId, entry]) => [
          playerId,
          entry.gamesPlayed,
        ]),
      ),
    },
  );
}
