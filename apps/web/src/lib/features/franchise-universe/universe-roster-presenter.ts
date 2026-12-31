import type { UniversePlayer } from '@hoop-rush/data-contracts';

export type UniverseRosterSlotLabel = 'Standard' | 'Two-Way' | '10-Day';

export function rosterSlotLabelOf(player: UniversePlayer): UniverseRosterSlotLabel {
  if (player.rosterSlot === 'two-way') return 'Two-Way';
  if (player.rosterSlot === 'ten-day') return '10-Day';
  return 'Standard';
}

/** Slots of regular-season games a 10-day deal still covers, when known. */
export function tenDayGamesRemainingOf(
  player: UniversePlayer,
  completedRegularSlots: number,
): number | null {
  if (player.rosterSlot !== 'ten-day' || player.tenDayExpiresAtSlot == null) return null;
  return Math.max(0, player.tenDayExpiresAtSlot - completedRegularSlots);
}

export interface PlayerNameParts {
  readonly firstName: string;
  readonly lastName: string;
}

export function playerNameParts(displayName: string): PlayerNameParts {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: '', lastName: parts[0] ?? '' };
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1] ?? '',
  };
}

export function cycleRosterIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((current + delta) % length) + length) % length;
}
