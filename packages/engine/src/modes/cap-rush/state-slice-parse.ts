import type {
  CapRushConferencePostseason,
  CapRushConferenceSeries,
  CapRushDraftPick,
  CapRushOffer,
  CapRushSeasonState,
  CapRushSpinState,
} from '@hoop-rush/data-contracts';
import {
  capRushConferencePostseasonSchema,
  capRushConferenceSeriesSchema,
  capRushDraftPickSchema,
  capRushOfferSchema,
  capRushSeasonStateSchema,
  capRushSpinStateSchema,
} from '@hoop-rush/data-contracts';

// Reducers receive already-validated state and only replace the slices they touch.
// External state is still validated in full when loaded; each transition validates
// the subtree it constructs so nested immutable facts keep their canonical caches.
export function parseCapRushSeasonSlice(season: unknown): CapRushSeasonState {
  return capRushSeasonStateSchema.parse(season);
}

export function parseCapRushOfferSlice(offer: unknown): CapRushOffer {
  return capRushOfferSchema.parse(offer);
}

export function parseCapRushPickSlice(pick: unknown): CapRushDraftPick {
  return capRushDraftPickSchema.parse(pick);
}

export function parseCapRushSpinSlice(spin: unknown): CapRushSpinState {
  return capRushSpinStateSchema.parse(spin);
}

export function parseCapRushPostseasonSlice(postseason: unknown): CapRushConferencePostseason {
  return capRushConferencePostseasonSchema.parse(postseason);
}

export function parseCapRushSeriesSlice(series: unknown): CapRushConferenceSeries {
  return capRushConferenceSeriesSchema.parse(series);
}
