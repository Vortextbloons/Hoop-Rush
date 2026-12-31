import { UNIVERSE_MAX_ROSTER_SIZE, UNIVERSE_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
import type { UniverseState } from '@hoop-rush/data-contracts';

export const UNIVERSE_TRADE_OFFSEASON_ROSTER_MIN = 5;
export const UNIVERSE_TRADE_ROSTER_MAX = UNIVERSE_MAX_ROSTER_SIZE;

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
export function universeTradeRosterBoundsForPhase(phase: UniverseState['phase']): {
  readonly min: number;
  readonly max: number;
} {
  return {
    min:
      phase === 'options-extensions-fa'
        ? UNIVERSE_TRADE_OFFSEASON_ROSTER_MIN
        : UNIVERSE_MIN_ROSTER_SIZE,
    max: UNIVERSE_TRADE_ROSTER_MAX,
  };
}
export const UNIVERSE_TRADE_GAIN_RATIO_LIMIT = 1.6;
export const UNIVERSE_YOUNG_CORE_MAX_AGE = 23;
export const UNIVERSE_YOUNG_CORE_MIN_OVERALL = 85;
export const UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO = 0.75;

export {
  UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO,
  UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO,
  _neutralTradeRatiosForIndex,
  _passesNeutralFairnessForIndex,
  universeAllTradeAcceptances,
  universePartnerTradeAcceptance,
  universeTeamTradeAcceptance,
  universeTeamTradeAcceptanceForIndex,
} from './trade-acceptance.ts';
export type { UniverseTeamTradeAcceptance } from './trade-acceptance.ts';
export { universeTradeVerdict } from './trade-verdict.ts';
export type {
  UniverseRosterCountAfterTrade,
  UniverseTradeVerdict,
  UniverseTradeViolation,
} from './trade-verdict.ts';
export {
  universeIncomingTradeOffers,
  universeShopTradeAsset,
  universeShopTradePlayer,
  universeShopTradeTarget,
  universeTradeOffersForDraftAsset,
} from './trade-shop.ts';
export { universeTradeBlock } from './trade-block.ts';
export { universeLegalTradeCounters, universeUserTradeEvaluation } from './trade-counters.ts';
export {
  expireUniverseIncomingOffers,
  fizzleLapsedUniverseOffseasonRumors,
  universeHasLiveOffseasonOffer,
  universePendingIncomingOffers,
  universeTradeDirectionFor,
  isUniverseIncomingOfferExpired,
} from './trade-offers.ts';
