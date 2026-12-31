import type { UniverseState, UniverseStretchBadge } from '@hoop-rush/data-contracts';

export interface UniverseBadgeInput {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly earnedSeasonKey?: UniverseState['seasonKey'];
}

export function awardUniverseBadge(state: UniverseState, input: UniverseBadgeInput): boolean {
  const earnedSeasonKey = input.earnedSeasonKey ?? state.seasonKey;
  const existing = state.header.stretchBadges.some(
    (badge) => badge.id === input.id && badge.earnedSeasonKey === earnedSeasonKey,
  );
  if (existing) {
    const current = state.header.stretchBadges.find(
      (badge) => badge.id === input.id && badge.earnedSeasonKey === earnedSeasonKey,
    );
    if (current !== undefined) {
      current.detail = input.detail.slice(0, 160);
      current.label = input.label.slice(0, 48);
      state.header.stretchBadge = { ...current };
    }
    return false;
  }
  const badge: UniverseStretchBadge = {
    id: input.id.slice(0, 64),
    label: input.label.slice(0, 48),
    detail: input.detail.slice(0, 160),
    earnedSeasonKey,
  };
  state.header.stretchBadges = [...state.header.stretchBadges, badge].slice(-20);
  state.header.stretchBadge = { ...badge };
  return true;
}

export function currentStretchBadges(state: UniverseState): UniverseStretchBadge[] {
  if (state.header.stretchBadges.length > 0) return [...state.header.stretchBadges];
  return state.header.stretchBadge === null ? [] : [state.header.stretchBadge];
}
