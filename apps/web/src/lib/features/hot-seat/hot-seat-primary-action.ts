import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  hotSeatPhaseDescriptor,
  offseasonPrimaryActionOf,
  regularSeasonPacingOf,
} from '@hoop-rush/engine';
import { variantOfRun } from '../mynba/my-nba-shell.js';
import type { HotSeatController } from './hot-seat-controller.svelte.js';
import { liveHotSeatIncomingOffers } from './hot-seat-trade.js';

export interface HotSeatPrimaryAction {
  readonly label: string;
  readonly run: () => void;
}

export function primaryActionFor(
  controller: HotSeatController,
  run: HotSeatState,
): HotSeatPrimaryAction {
  const descriptor = hotSeatPhaseDescriptor(run.phase);
  switch (descriptor.primaryAction) {
    case 'regular-season': {
      const pacing = regularSeasonPacingOf(run);
      if (pacing.atLastChance) {
        return {
          label: 'Close deadline',
          run: () => void controller.closeDeadlineAndSim(),
        };
      }
      if (pacing.afterDeadline && pacing.gamesLeftToSeasonEnd > 10) {
        return {
          label: 'Finish regular season',
          run: () => void controller.finishRegularSeason(),
        };
      }
      const step = Math.max(1, pacing.simTenStep);
      const quick = controller.simPreference === 'quick';
      return {
        label:
          pacing.gamesLeftToSeasonEnd <= 1
            ? quick
              ? 'Quick finale'
              : 'Sim finale'
            : quick
              ? `Quick sim ${String(step)}`
              : step === 1
                ? 'Play next game'
                : `Sim ${String(step)}`,
        run: () => void controller.advanceRegularGames(step),
      };
    }
    case 'playoffs':
      return {
        label: 'Finish playoffs',
        run: () => void controller.finishPlayoffs(),
      };
    case 'draft':
      if (run.draft?.completed === true) {
        return {
          label: 'Start offseason',
          run: () =>
            void controller.dispatch(
              { type: 'run-hot-seat-draft' },
              { busyLabel: 'Opening offseason…' },
            ),
        };
      }
      if (controller.activeTab !== 'office' || controller.frontOfficeSection !== 'transition') {
        return {
          label: 'Open Draft',
          run: () => {
            controller.openFrontOffice('transition');
          },
        };
      }
      if (run.draft === null || run.draft.lotteryRevealCount < run.draft.lottery.reveal.length) {
        return {
          label: 'Reveal lottery',
          run: () =>
            void controller.dispatch(
              { type: 'reveal-hot-seat-lottery', entries: 1 },
              { busyLabel: 'Revealing lottery…' },
            ),
        };
      }
      return {
        label: 'Auto-draft rest',
        run: () =>
          void controller.dispatch(
            { type: 'run-hot-seat-draft' },
            { busyLabel: 'Completing draft…' },
          ),
      };
    case 'offseason': {
      const action = offseasonPrimaryActionOf({
        offseasonCompleted: run.offseason?.completed === true,
        offseasonStarted: run.offseason !== null,
        liveOfferCount: liveHotSeatIncomingOffers(run).length,
        inOffseasonView:
          controller.activeTab === 'office' && controller.frontOfficeSection === 'transition',
      });
      switch (action.kind) {
        case 'review-live-offers':
          return {
            label:
              action.count === 1
                ? 'Review live offer'
                : `Review ${String(action.count)} live offers`,
            run: () => {
              controller.openTradeOffers();
            },
          };
        case 'continue-to-progression':
          return {
            label: 'Continue to progression',
            run: () =>
              void controller.dispatch(
                { type: 'advance-hot-seat-offseason' },
                { busyLabel: 'Opening progression…' },
              ),
          };
        case 'open-offseason':
          return {
            label: 'Open Offseason',
            run: () => {
              controller.openFrontOffice('transition');
            },
          };
        case 'start-offseason':
          return {
            label: 'Start offseason',
            run: () =>
              void controller.dispatch(
                { type: 'start-hot-seat-offseason' },
                { busyLabel: 'Opening offseason…' },
              ),
          };
        case 'auto-complete':
          return {
            label: 'Auto-complete',
            run: () =>
              void controller.dispatch(
                { type: 'advance-hot-seat-offseason' },
                { busyLabel: 'Completing offseason…' },
              ),
          };
      }
    }
    case 'progression':
      return {
        label: 'Run progression',
        run: () =>
          void controller.dispatch(
            { type: 'advance-hot-seat-progression' },
            { busyLabel: 'Progressing league…' },
          ),
      };
    case 'next-season':
      return {
        // Historical runs are one season compared with the actual outcome.
        label: variantOfRun(run) === 'historical' ? 'Complete season' : 'Next season',
        run: () =>
          void controller.dispatch(
            { type: 'advance-hot-seat-next-season' },
            { busyLabel: 'Rolling to next season…' },
          ),
      };
  }
}
