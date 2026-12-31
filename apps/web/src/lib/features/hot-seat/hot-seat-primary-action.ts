import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  hotSeatAutomationSettingsOf,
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
): HotSeatPrimaryAction | null {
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
              { busyLabel: 'Opening offseason…', primary: true },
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
        // The lottery stage owns the draw controls (run, one-by-one, skip).
        return null;
      }
      return {
        label: 'Auto-draft rest',
        run: () =>
          void controller.dispatch(
            { type: 'run-hot-seat-draft' },
            { busyLabel: 'Completing draft…', primary: true },
          ),
      };
    case 'offseason': {
      const action = offseasonPrimaryActionOf({
        offseasonCompleted: run.offseason?.completed === true,
        offseasonStarted: run.offseason !== null,
        liveOfferCount: hotSeatAutomationSettingsOf(run).pauseOnLiveOffer
          ? liveHotSeatIncomingOffers(run).length
          : 0,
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
                { busyLabel: 'Opening progression…', primary: true },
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
                { busyLabel: 'Opening offseason…', primary: true },
              ),
          };
        case 'auto-complete': {
          const automation = hotSeatAutomationSettingsOf(run);
          const hasOffseasonPolicy =
            automation.offseasonOptions ||
            automation.offseasonExtensions ||
            automation.offseasonFreeAgency ||
            automation.autoCompleteOffseason ||
            automation.autoProgression ||
            automation.autoNextSeason;
          if (hasOffseasonPolicy) {
            const offseason = run.offseason;
            if (offseason === null || offseason.pendingOptions.length > 0) {
              return {
                label: 'Resolve team options',
                run: () => controller.openFrontOffice('transition'),
              };
            }
            const openingFreeAgency = offseason.stage === 'options-and-extensions';
            return {
              label: openingFreeAgency ? 'Open free agency' : 'Resolve wave',
              run: () =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-offseason-step' },
                  {
                    busyLabel: openingFreeAgency ? 'Opening free agency…' : 'Resolving wave…',
                    primary: true,
                  },
                ),
            };
          }
          return {
            label: 'Auto-complete',
            run: () =>
              void controller.dispatch(
                { type: 'advance-hot-seat-offseason' },
                { busyLabel: 'Completing offseason…', primary: true },
              ),
          };
        }
      }
    }
    case 'progression':
      return {
        label: 'Run progression',
        run: () =>
          void controller.dispatch(
            { type: 'advance-hot-seat-progression' },
            { busyLabel: 'Progressing league…', primary: true },
          ),
      };
    case 'next-season':
      return {
        // Historical runs are one season compared with the actual outcome.
        label: variantOfRun(run) === 'historical' ? 'Complete season' : 'Next season',
        run: () =>
          void controller.dispatch(
            { type: 'advance-hot-seat-next-season' },
            { busyLabel: 'Rolling to next season…', primary: true },
          ),
      };
  }
}
