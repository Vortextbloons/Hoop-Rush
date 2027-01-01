import { UNIVERSE_MAX_ROSTER_SIZE, UNIVERSE_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
import type { UniverseState } from '@hoop-rush/data-contracts';
import { interpolateUniverseSlider, resolveUniverseSettings } from './universe-settings.ts';

const UNIVERSE_TRADE_OFFSEASON_ROSTER_MIN = 5;
const UNIVERSE_TRADE_ROSTER_MAX = UNIVERSE_MAX_ROSTER_SIZE;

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
export function universeTradeRosterBoundsForPhase(phase: UniverseState['phase']): { readonly min: number; readonly max: number } {
  return {
    min: phase === 'options-extensions-fa' ? UNIVERSE_TRADE_OFFSEASON_ROSTER_MIN : UNIVERSE_MIN_ROSTER_SIZE,
    max: UNIVERSE_TRADE_ROSTER_MAX,
  };
}
export const UNIVERSE_TRADE_GAIN_RATIO_LIMIT = 1.6;
export const UNIVERSE_YOUNG_CORE_MAX_AGE = 23;
export const UNIVERSE_YOUNG_CORE_MIN_OVERALL = 85;
export const UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO = 0.9;
/**
 * Return floor once a young cornerstone has formally demanded a trade:
 * public leverage collapse means a realistic ~75% haul (weighted to picks
 * and young talent) clears instead of the star being mathematically
 * untradeable at the full 90% floor forever.
 */
export const UNIVERSE_YOUNG_CORE_DEMAND_RETURN_RATIO = 0.75;
/** Neutral fairness band for AI-generated deals (see trade-acceptance.ts). */
export const UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO = 0.85;
export const UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO = 1.18;

interface UniverseTradeStandards {
  readonly gainRatioLimit: number;
  readonly neutralMinRatio: number;
  readonly neutralMaxRatio: number;
}

/**
 * Rival trade standards for a slider position. Neutral reproduces today's
 * safeguards exactly (1.6x outer rail, 0.78–1.28 neutral band); loose lets
 * rivals stomach lopsided returns, strict holds every deal near fair value.
 */
export function universeTradeStandardsForValue(value: number): UniverseTradeStandards {
  // Recalibrated poles (torture slider sweep: loose was accepting ~88% of
  // fair deals, strict only ~16%): loose tightens to an active-but-real
  // market (~60–65% fair-deal acceptance), strict loosens enough that
  // legitimate win-wins still close (~22–28%). Neutral (50) is unchanged.
  return {
    gainRatioLimit: interpolateUniverseSlider(value, 1.75, UNIVERSE_TRADE_GAIN_RATIO_LIMIT, 1.38),
    neutralMinRatio: interpolateUniverseSlider(value, 0.8, UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO, 0.9),
    neutralMaxRatio: interpolateUniverseSlider(value, 1.32, UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO, 1.14),
  };
}

export function universeTradeStandardsOf(state: Pick<UniverseState, 'universeSettings' | 'healthSettings'>): UniverseTradeStandards {
  return universeTradeStandardsForValue(resolveUniverseSettings(state).values.rivalTradeStandards);
}

export {
  _neutralTradeRatiosForIndex,
  _passesNeutralFairnessForIndex,
  universePartnerTradeAcceptance,
  universeTeamTradeAcceptance,
  universeTeamTradeAcceptanceForIndex,
} from './trade-acceptance.ts';
export type { UniverseTeamTradeAcceptance } from './trade-acceptance.ts';
export { universeTradeVerdict } from './trade-verdict.ts';
export type { UniverseRosterCountAfterTrade, UniverseTradeVerdict, UniverseTradeViolation } from './trade-verdict.ts';
export { universeShopTradeAsset, universeShopTradePackage, universeShopTradePlayer, universeShopTradeTarget } from './trade-shop.ts';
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
