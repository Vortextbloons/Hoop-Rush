/**
 * Presentation contract for the first Hoop Legacy draft night.
 *
 * The application owns the draft, the legal offers, and the signing commands.
 * This view only renders the stored outcome and raises the chosen offer.
 */
import type { HoopRushManifest, HoopLegacyUndraftedContractKind } from '@hoop-rush/data-contracts';
import type { HoopLegacyScoutingView } from './hoop-legacy-builder-view.js';
import type {
  HoopLegacyOpportunityOutlookView,
  HoopLegacyPortraitView,
  HoopLegacyTeamView,
  HoopLegacyViewAction,
} from './hoop-legacy-view.js';

export interface HoopLegacyDraftProspectView {
  readonly displayName: string;
  readonly overall: number;
  readonly age: number;
  readonly positionLabel: string;
  readonly archetypeLabel: string;
  readonly portrait: HoopLegacyPortraitView;
}

export interface HoopLegacyDraftOutcomeView {
  readonly kind: 'drafted' | 'undrafted';
  readonly headline: string;
  readonly detail: string;
  readonly pickLabel?: string | null;
  readonly team?: HoopLegacyTeamView | null;
  /** An undrafted signing has a saved contract but no pick. */
  readonly signed?: boolean;
}

/** The saved expectation shown on draft night, before any game is played. */
export interface HoopLegacyDraftReadoutView {
  readonly whyLabel: string;
  readonly whyDetail: string;
  readonly outlook: HoopLegacyOpportunityOutlookView;
}

export interface HoopLegacyDraftOfferView {
  readonly franchiseId: string;
  readonly team: HoopLegacyTeamView;
  readonly contractKind: HoopLegacyUndraftedContractKind;
  readonly contractLabel: string;
  readonly teamFit: number;
  readonly roleLabel: string;
  readonly minutesLabel: string;
}

export interface HoopLegacyDraftErrorView {
  readonly message: string;
  readonly recoverable: boolean;
}

export interface HoopLegacyDraftViewProps {
  readonly manifest: HoopRushManifest | null;
  readonly leagueLabel: string;
  readonly prospect: HoopLegacyDraftProspectView;
  readonly outcome: HoopLegacyDraftOutcomeView;
  readonly readout: HoopLegacyDraftReadoutView | null;
  readonly scouting: HoopLegacyScoutingView;
  readonly offers: readonly HoopLegacyDraftOfferView[];
  readonly classSize: number;
  readonly pickCount: number;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  readonly error?: HoopLegacyDraftErrorView | null;
  readonly onSign: (franchiseId: string, contractKind: HoopLegacyUndraftedContractKind) => void;
  /** Declines every offer and keeps the career unsigned in free agency. */
  readonly onDecline?: HoopLegacyViewAction;
  readonly declineBusy?: boolean;
  readonly declineLabel?: string;
  readonly onContinue: HoopLegacyViewAction;
  readonly onRetry?: HoopLegacyViewAction;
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
