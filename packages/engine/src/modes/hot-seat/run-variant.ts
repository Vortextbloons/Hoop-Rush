import type { HotSeatState, MyNbaRunVariant } from '@hoop-rush/data-contracts';

/**
 * The run variant carried by a state. Saves created before MyNBA variants were
 * explicit (and direct engine fixtures) behave as legacy Hot Seat runs.
 */
export function myNbaRunVariantOf(state: Pick<HotSeatState, 'variant'>): MyNbaRunVariant {
  return state.variant ?? 'hot-seat';
}

/**
 * Franchise and Fantasy Draft play open-ended and ungraded from day one: no
 * owner clock, no seat assessments or firing, and no frozen outcome.
 */
export function isUngradedMyNbaRun(state: Pick<HotSeatState, 'variant'>): boolean {
  const variant = myNbaRunVariantOf(state);
  return variant === 'franchise' || variant === 'fantasy-draft';
}

export const isEndlessMyNbaRun = isUngradedMyNbaRun;

export function isHistoricalMyNbaRun(state: Pick<HotSeatState, 'variant'>): boolean {
  return myNbaRunVariantOf(state) === 'historical';
}
