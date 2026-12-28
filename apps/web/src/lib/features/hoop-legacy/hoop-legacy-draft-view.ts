/**
 * Presentation contract for the first Hoop Legacy draft night.
 *
 * The application owns the draft, the legal offers, and the signing commands.
 * This view only renders the stored outcome and raises the chosen offer.
 * The props and sub-views are exactly the draft presenter's return type;
 * defined there so they cannot drift.
 */
import type { HoopLegacyUndraftedContractKind } from '@hoop-rush/data-contracts';
import type { HoopLegacyTeamView } from './hoop-legacy-view.js';

export type {
  HoopLegacyDraftErrorView,
  HoopLegacyDraftOfferView,
  HoopLegacyDraftProspectView,
  HoopLegacyDraftReadoutView,
  HoopLegacyDraftViewProps,
} from './hoop-legacy-presenter.js';

export interface HoopLegacyDraftOutcomeView {
  readonly kind: 'drafted' | 'undrafted';
  readonly headline: string;
  readonly detail: string;
  readonly pickLabel?: string | null;
  readonly team?: HoopLegacyTeamView | null;
  /** An undrafted signing has a saved contract but no pick. */
  readonly signed?: boolean;
}

export function hoopLegacyContractKindLabel(kind: HoopLegacyUndraftedContractKind): string {
  return kind === 'two-way' ? 'Two-way contract' : 'Training-camp invite';
}

export function hoopLegacyDraftRoundLabel(round: number): string {
  return round === 1 ? 'Round 1' : 'Round 2';
}

export function hoopLegacyPickLabel(pick: number, round: number): string {
  return `${hoopLegacyDraftRoundLabel(round)} · Pick ${String(pick)}`;
}
