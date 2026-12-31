import type { UniverseState, UniverseRunVariant } from '@hoop-rush/data-contracts';

/**
 * The run variant carried by a state. Saves created before MyNBA variants were
 * explicit (and direct engine fixtures) behave as legacy Hot Seat runs.
 */
export function universeRunVariantOf(state: Pick<UniverseState, 'variant'>): UniverseRunVariant {
  return state.variant ?? 'hot-seat';
}

/**
 * Franchise and Fantasy Draft play open-ended and ungraded from day one: no
 * owner clock, no seat assessments or firing, and no frozen outcome.
 */
export function isUngradedUniverseRun(state: Pick<UniverseState, 'variant'>): boolean {
  const variant = universeRunVariantOf(state);
  return variant === 'franchise' || variant === 'fantasy-draft';
}
