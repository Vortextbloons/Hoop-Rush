/**
 * Presentation contract for Hoop Legacy career presentation.
 *
 * The route composes this state from application commands and repository
 * reads. The view only renders it and raises intents back to the caller.
 */
import type { HoopRushManifest } from '@hoop-rush/data-contracts';

export type HoopLegacyViewAction = () => void | Promise<void>;

export interface HoopLegacyTeamView {
  readonly id: string;
  readonly label: string;
  readonly abbreviation: string;
  readonly teamExternalId?: string;
  readonly logoCandidates?: readonly string[];
  /** A neutral league-format stand-in with no historical club identity. */
  readonly neutral?: boolean;
}

export interface HoopLegacyPortraitView {
  /** Resolved portrait identity, used by the picker and the tinted renderer. */
  readonly id?: string | null;
  readonly src?: string | null;
  readonly alt?: string | null;
  readonly initials: string;
  readonly jerseyNumber?: string | null;
}

export interface HoopLegacyCareerSummaryView {
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly positionLabel: string;
  readonly archetypeLabel: string;
  readonly team: HoopLegacyTeamView;
  readonly roleLabel: string;
  readonly minutesLabel: string;
  readonly placementLabel: string;
  readonly seasonLabel: string;
  readonly portrait: HoopLegacyPortraitView;
}

export interface HoopLegacyFixtureView {
  readonly id: string;
  /** Display-ready schedule context, for example "Game 1 of 82". */
  readonly label: string;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
}

export interface HoopLegacyScoreView {
  readonly home: number;
  readonly away: number;
  readonly overtimePeriods?: number;
}

export interface HoopLegacyUniverseView {
  readonly id: string;
  readonly name: string;
  readonly leagueLabel: string;
  readonly seasonLabel: string;
  readonly teamCount: number;
  /** Display-ready local-save note; omit when the universe has not been saved. */
  readonly savedAtLabel?: string | null;
  readonly career?: HoopLegacyCareerSummaryView | null;
}

export type HoopLegacyViewState =
  | { readonly phase: 'loading'; readonly message?: string }
  | { readonly phase: 'setup' }
  | { readonly phase: 'builder' }
  | { readonly phase: 'draft' }
  | {
      readonly phase: 'ready';
      readonly universe: HoopLegacyUniverseView;
      readonly fixture: HoopLegacyFixtureView;
    }
  | {
      readonly phase: 'simulating';
      readonly universe: HoopLegacyUniverseView;
      readonly fixture: HoopLegacyFixtureView;
      readonly progress: { readonly completed: number; readonly total: number } | null;
    }
  | {
      readonly phase: 'saved';
      readonly universe: HoopLegacyUniverseView;
      readonly fixture: HoopLegacyFixtureView;
      readonly score: HoopLegacyScoreView;
      readonly nextFixture: HoopLegacyFixtureView | null;
    }
  | {
      readonly phase: 'error';
      readonly message: string;
      readonly recoverable: boolean;
    };

export type HoopLegacyFoundationState = Extract<
  HoopLegacyViewState,
  { phase: 'loading' | 'ready' | 'simulating' | 'saved' | 'error' }
>;

export interface HoopLegacyFoundationViewProps {
  readonly state: HoopLegacyFoundationState;
  readonly manifest: HoopRushManifest | null;
  readonly onSimulate: HoopLegacyViewAction;
  readonly onAbandonRun?: HoopLegacyViewAction;
  readonly onReloadUniverse: HoopLegacyViewAction;
  readonly onRetry: HoopLegacyViewAction;
}

export type HoopLegacyWinner = 'home' | 'away' | 'tie';

export function hoopLegacyWinner(score: HoopLegacyScoreView): HoopLegacyWinner {
  if (score.home > score.away) return 'home';
  if (score.away > score.home) return 'away';
  return 'tie';
}

export function hoopLegacyFinalLabel(score: HoopLegacyScoreView): string {
  const overtime = score.overtimePeriods ?? 0;
  if (overtime <= 0) return 'Final';
  return overtime === 1 ? 'Final / OT' : `Final / ${String(overtime)}OT`;
}
