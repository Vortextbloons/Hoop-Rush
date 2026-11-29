/**
 * Presentation contract for the Hoop Legacy V1 foundation view.
 *
 * The route composes this state from application commands and repository
 * reads. The view only renders it and raises intents back to the caller.
 */

export type HoopLegacyViewAction = () => void | Promise<void>;

export interface HoopLegacyTeamView {
  readonly id: string;
  readonly label: string;
  readonly abbreviation: string;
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
  readonly seasonLabel: string;
  readonly teamCount: number;
  /** Display-ready local-save note; omit when the universe has not been saved. */
  readonly savedAtLabel?: string | null;
}

export type HoopLegacyViewState =
  | { readonly phase: 'launch' }
  | { readonly phase: 'loading'; readonly message?: string }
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

export interface HoopLegacyFoundationViewProps {
  readonly state: HoopLegacyViewState;
  readonly onCreateUniverse: HoopLegacyViewAction;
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
