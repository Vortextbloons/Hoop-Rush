import type { HotSeatState } from '@hoop-rush/data-contracts';
import { isEarlyExtensionEligible } from '../../offseason/index.ts';
import { applyHotSeatAutoHealth, applyHotSeatAutoRotation } from './automation-duties.ts';
import { hotSeatAutomationSettingsOf } from './automation-settings.ts';
import {
  advanceHotSeatOffseasonStep,
  autoHandleHotSeatExtensions,
  autoResolveHotSeatTeamOptions,
  startHotSeatOffseason,
} from './offseason-session.ts';
import { _toTradePlayer } from './offseason-session-support.ts';
import {
  ensureHotSeatDraftStarted,
  revealHotSeatLottery,
  runHotSeatDraft,
} from './phases/draft.ts';
import { advanceHotSeatProgression } from './phases/progression.ts';
import { advanceHotSeatNextSeason } from './phases/next-season.ts';
import { isHistoricalMyNbaRun } from './run-variant.ts';
import type { HotSeatHistoricalCatalog } from './scenarios/types.ts';
import { autoDeclineIncomingOffers } from './trade-desk.ts';
import { hotSeatPendingIncomingOffers } from './trade-offers.ts';
import { compareIds } from './util.ts';

export interface HotSeatStaffAutomationOutcome {
  readonly notes: readonly string[];
  readonly declinedOffers: number;
}

export interface HotSeatStaffAutomationOptions {
  readonly historicalCatalog?: HotSeatHistoricalCatalog;
}

const WAVE_LABELS: Readonly<Record<string, string>> = {
  'wave-1-star': 'star wave',
  'wave-2-starter': 'starter wave',
  'wave-3-roster-fill': 'roster-fill wave',
};

function counted(count: number, singular: string, plural = `${singular}s`): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

function hasLiveOffseasonOffer(state: HotSeatState): boolean {
  return hotSeatPendingIncomingOffers(state).some((offer) => offer.marketWindow === 'offseason');
}

/**
 * Whether the user still has extension candidates waiting on a decision in
 * the options-and-extensions stage. Used so auto-complete stops instead of
 * silently skipping extensions the player chose to keep manual.
 */
export function hotSeatHasUndecidedExtensionCandidates(
  state: HotSeatState,
  offseason: NonNullable<HotSeatState['offseason']>,
): boolean {
  if (offseason.stage !== 'options-and-extensions') return false;
  const decided = new Set(offseason.extensions.map((entry) => String(entry.playerId)));
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId))
    .some(
      (player) =>
        !decided.has(String(player.playerId)) && isEarlyExtensionEligible(_toTradePlayer(player)),
    );
}

/**
 * Run the run-level staff automation after a command or at a phase boundary:
 * filter incoming offers, then walk any delegated offseason/progression/next-
 * season steps. Stops whenever a retained manual duty blocks progress, and
 * never auto-rolls a historical run past its graded season.
 */
export function applyHotSeatStaffAutomation(
  state: HotSeatState,
  options?: HotSeatStaffAutomationOptions,
): HotSeatStaffAutomationOutcome {
  const notes: string[] = [];
  let declinedOffers = 0;
  let progressed = true;
  let guard = 0;
  while (progressed && guard < 24) {
    if (state.status !== 'active' && state.status !== 'continued') break;
    guard += 1;
    progressed = false;
    const settings = hotSeatAutomationSettingsOf(state);

    const declined = autoDeclineIncomingOffers(state);
    if (declined.count > 0) declinedOffers += declined.count;

    if (state.phase === 'lottery-and-draft') {
      if (!settings.autoDraft) continue;
      ensureHotSeatDraftStarted(state);
      let picksMade = 0;
      if (state.draft !== null && !state.draft.completed) {
        if (state.draft.lotteryRevealCount < state.draft.lottery.reveal.length) {
          revealHotSeatLottery(
            state,
            state.draft.lottery.reveal.length - state.draft.lotteryRevealCount,
          );
        }
        picksMade = runHotSeatDraft(state, options?.historicalCatalog).picksMade;
      }
      if (state.draft?.completed === true) {
        state.phase = 'options-extensions-fa';
        notes.push(
          picksMade > 0
            ? `Staff ran the draft (${counted(picksMade, 'pick')}) and opened the offseason.`
            : 'Staff completed the draft and opened the offseason.',
        );
        progressed = true;
        continue;
      }
      if (picksMade > 0) {
        progressed = true;
        continue;
      }
    } else if (state.phase === 'options-extensions-fa') {
      const wantsOffseasonStart =
        settings.offseasonOptions ||
        settings.offseasonExtensions ||
        settings.offseasonFreeAgency ||
        settings.autoCompleteOffseason ||
        settings.autoProgression ||
        (settings.autoNextSeason && !isHistoricalMyNbaRun(state));
      if (state.offseason === null) {
        if (!wantsOffseasonStart) continue;
        startHotSeatOffseason(state);
        notes.push('Staff opened the offseason desk.');
        progressed = true;
        continue;
      }
      const session = state.offseason;
      if (session.completed || session.stage === 'completed') {
        // Only staff auto-advance may close a completed-but-held offseason;
        // a live offer keeps holding it while the pause setting is on.
        if (!settings.autoCompleteOffseason) continue;
        if (settings.pauseOnLiveOffer && hasLiveOffseasonOffer(state)) continue;
        state.phase = 'progression-and-retirements';
        progressed = true;
        continue;
      }
      const legacyDelegated = session.delegated;
      const optionsAuto = legacyDelegated || settings.offseasonOptions;
      const extensionsAuto = legacyDelegated || settings.offseasonExtensions;
      const freeAgencyAuto = legacyDelegated || settings.offseasonFreeAgency;
      if (session.stage === 'options-and-extensions') {
        if (optionsAuto && session.pendingOptions.length > 0) {
          const resolved = autoResolveHotSeatTeamOptions(state);
          if (resolved.decided > 0) {
            notes.push(`Staff decided ${counted(resolved.decided, 'team option')}.`);
          }
          progressed = true;
          continue;
        }
        if (extensionsAuto) {
          const handled = autoHandleHotSeatExtensions(state);
          if (handled.extensions > 0) {
            notes.push(`Staff handled ${counted(handled.extensions, 'extension decision')}.`);
            progressed = true;
            continue;
          }
        }
        if (settings.autoCompleteOffseason) {
          const blockedByOptions = session.pendingOptions.length > 0;
          const blockedByExtensions =
            !extensionsAuto && hotSeatHasUndecidedExtensionCandidates(state, session);
          if (!blockedByOptions && !blockedByExtensions) {
            const result = advanceHotSeatOffseasonStep(state);
            if (result.step === 'free-agency-opened') notes.push('Staff opened free agency.');
            else if (result.completed) notes.push('Staff completed the offseason.');
            progressed = true;
            continue;
          }
        }
      } else if (session.stage === 'free-agency') {
        if (settings.autoCompleteOffseason && freeAgencyAuto) {
          const result = advanceHotSeatOffseasonStep(state);
          if (result.completed) {
            notes.push('Staff completed the offseason.');
            const holdForOffer = settings.pauseOnLiveOffer && hasLiveOffseasonOffer(state);
            console.error('DEBUG', {
              holdForOffer,
              phase: state.phase,
              pause: settings.pauseOnLiveOffer,
              offers: state.incomingTradeOffers.map((o) => [o.status, o.marketWindow]),
            });
            if (!holdForOffer && state.phase === 'options-extensions-fa') {
              state.phase = 'progression-and-retirements';
            }
          } else if (result.wave !== undefined) {
            notes.push(
              `Staff resolved the ${WAVE_LABELS[result.wave] ?? result.wave} (${counted(result.signingCount ?? 0, 'signing')}).`,
            );
          }
          progressed = true;
          continue;
        }
      }
    } else if (state.phase === 'progression-and-retirements') {
      if (settings.autoProgression) {
        const result = advanceHotSeatProgression(state);
        state.phase = 'next-season-setup';
        notes.push(
          `Staff ran progression (${counted(result.progressed, 'player')}, ${counted(result.retirements.length, 'retirement')}).`,
        );
        progressed = true;
        continue;
      }
    } else if (state.phase === 'next-season-setup') {
      if (settings.autoNextSeason && !isHistoricalMyNbaRun(state)) {
        const result = advanceHotSeatNextSeason(state);
        notes.push(
          result.completed
            ? 'Staff closed the clock and froze the scored outcome.'
            : `Staff rolled into ${state.seasonKey}.`,
        );
        progressed = true;
        continue;
      }
    }
  }
  if (state.status === 'active' || state.status === 'continued') {
    const settings = hotSeatAutomationSettingsOf(state);
    if (settings.autoHealth) {
      notes.push(...applyHotSeatAutoHealth(state).notes);
    }
    if (settings.autoRotation) {
      const rotationNote = applyHotSeatAutoRotation(state);
      if (rotationNote !== null) notes.push(rotationNote);
    }
  }
  if (declinedOffers > 0) {
    notes.push(
      declinedOffers === 1
        ? 'Staff auto-declined 1 incoming offer.'
        : `Staff auto-declined ${String(declinedOffers)} incoming offers.`,
    );
  }
  return { notes, declinedOffers };
}
