import { HOT_SEAT_MAX_ROSTER_SIZE, HOT_SEAT_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
import type { HotSeatState } from '@hoop-rush/data-contracts';

export const HOT_SEAT_TRADE_OFFSEASON_ROSTER_MIN = 5;
export const HOT_SEAT_TRADE_ROSTER_MAX = HOT_SEAT_MAX_ROSTER_SIZE;

/**
 * Post-trade roster bounds for the trade window in `phase`, counting
 * standard slots (standard + 10-day contracts; two-way players sit
 * outside). In-season trades must leave every roster at the shared
 * season bounds (12-15), grandfathering legacy short rosters so a
 * trade never takes a team below the count it already carried.
 * Offseason consolidation may dip to five because next-season setup
 * refills every roster to the shared minimum before the next season;
 * the maximum always applies.
 */
export function hotSeatTradeRosterBoundsForPhase(phase: HotSeatState['phase']): {
  readonly min: number;
  readonly max: number;
} {
  return {
    min:
      phase === 'options-extensions-fa'
        ? HOT_SEAT_TRADE_OFFSEASON_ROSTER_MIN
        : HOT_SEAT_MIN_ROSTER_SIZE,
    max: HOT_SEAT_TRADE_ROSTER_MAX,
  };
}
export const HOT_SEAT_TRADE_GAIN_RATIO_LIMIT = 1.6;
export const HOT_SEAT_YOUNG_CORE_MAX_AGE = 23;
export const HOT_SEAT_YOUNG_CORE_MIN_OVERALL = 85;
export const HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO = 0.75;

export {
  HOT_SEAT_AI_TRADE_NEUTRAL_MAX_RATIO,
  HOT_SEAT_AI_TRADE_NEUTRAL_MIN_RATIO,
  _neutralTradeRatiosForIndex,
  _passesNeutralFairnessForIndex,
  hotSeatAllTradeAcceptances,
  hotSeatPartnerTradeAcceptance,
  hotSeatTeamTradeAcceptance,
  hotSeatTeamTradeAcceptanceForIndex,
} from './trade-acceptance.ts';
export type { HotSeatTeamTradeAcceptance } from './trade-acceptance.ts';
export { hotSeatTradeVerdict } from './trade-verdict.ts';
export type {
  HotSeatRosterCountAfterTrade,
  HotSeatTradeVerdict,
  HotSeatTradeViolation,
} from './trade-verdict.ts';
export {
  hotSeatIncomingTradeOffers,
  hotSeatShopTradeAsset,
  hotSeatShopTradePlayer,
  hotSeatShopTradeTarget,
  hotSeatTradeOffersForDraftAsset,
} from './trade-shop.ts';
export { hotSeatTradeBlock } from './trade-block.ts';
export { hotSeatLegalTradeCounters, hotSeatUserTradeEvaluation } from './trade-counters.ts';
export {
  expireHotSeatIncomingOffers,
  fizzleLapsedHotSeatOffseasonRumors,
  hotSeatHasLiveOffseasonOffer,
  hotSeatPendingIncomingOffers,
  hotSeatTradeDirectionFor,
  isHotSeatIncomingOfferExpired,
} from './trade-offers.ts';
