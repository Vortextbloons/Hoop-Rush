import type { UniverseState } from '@hoop-rush/data-contracts';
import { isEarlyExtensionEligible } from '../offseason/index.ts';
import {
  applyUniverseAutoCoachingPlan,
  applyUniverseAutoDevelopmentFocus,
  applyUniverseAutoHealth,
  applyUniverseAutoRotation,
} from './automation-duties.ts';
import { universeAutomationSettingsOf } from './automation-settings.ts';
import {
  advanceUniverseOffseasonStep,
  autoHandleUniverseExtensions,
  autoResolveUniverseTeamOptions,
  startUniverseOffseason,
} from './offseason-session.ts';
import { _toTradePlayer } from './offseason-session-support.ts';
import {
  autoAssignUniverseDraftWorkouts,
  autoInviteUniverseSummerLeague,
  autoSignUniverseUdfas,
  ensureUniverseDraftStarted,
  revealUniverseLottery,
  runUniverseDraft,
} from './phases/draft.ts';
import { advanceUniverseProgression } from './phases/progression.ts';
import { advanceUniverseNextSeason } from './phases/next-season.ts';
import type { UniverseHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';
import { autoDeclineIncomingOffers } from './trade-desk.ts';
import { universePendingIncomingOffers } from './trade-offers.ts';
import { compareIds } from './util.ts';
import { counted } from './commands/command-support.ts';

export interface UniverseStaffAutomationOutcome {
  readonly notes: readonly string[];
  readonly declinedOffers: number;
  readonly acceptedOffers: number;
}

export interface UniverseStaffAutomationOptions {
  readonly historicalCatalog?: UniverseHistoricalCatalog;
}

const WAVE_LABELS: Readonly<Record<string, string>> = {
  'wave-1-star': 'star wave',
  'wave-2-starter': 'starter wave',
  'wave-3-roster-fill': 'roster-fill wave',
};

function hasLiveOffseasonOffer(state: UniverseState): boolean {
  return universePendingIncomingOffers(state).some((offer) => offer.marketWindow === 'offseason');
}

/**
 * Whether the user still has extension candidates waiting on a decision in
 * the options-and-extensions stage. Used so auto-complete stops instead of
 * silently skipping extensions the player chose to keep manual.
 */
export function universeHasUndecidedExtensionCandidates(state: UniverseState, offseason: NonNullable<UniverseState['offseason']>): boolean {
  if (offseason.stage !== 'options-and-extensions') return false;
  const decided = new Set(offseason.extensions.map((entry) => String(entry.playerId)));
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId))
    .some((player) => !decided.has(String(player.playerId)) && isEarlyExtensionEligible(_toTradePlayer(player)));
}

/**
 * Run the run-level staff automation after a command or at a phase boundary:
 * filter incoming offers, then walk any delegated offseason/progression/next-
 * season steps. Stops whenever a retained manual duty blocks progress, and
 * never auto-rolls a historical run past its graded season.
 */
export function applyUniverseStaffAutomation(
  state: UniverseState,
  options?: UniverseStaffAutomationOptions,
): UniverseStaffAutomationOutcome {
  const notes: string[] = [];
  let declinedOffers = 0;
  let acceptedOffers = 0;
  let progressed = true;
  let guard = 0;
  while (progressed && guard < 24) {
    if (state.status !== 'active' && state.status !== 'continued') break;
    guard += 1;
    progressed = false;
    const settings = universeAutomationSettingsOf(state);

    const declined = autoDeclineIncomingOffers(state);
    if (declined.count > 0) declinedOffers += declined.count;
    acceptedOffers += declined.acceptedIds.length;

    if (state.phase === 'lottery-and-draft') {
      if (settings.autoWorkouts) {
        const assigned = autoAssignUniverseDraftWorkouts(state, options?.historicalCatalog);
        if (assigned > 0) {
          notes.push(`Staff assigned ${counted(assigned, 'draft workout')}.`);
          progressed = true;
          continue;
        }
      }
      if (settings.autoSummerLeagueInvites && state.draft !== null) {
        const invited = autoInviteUniverseSummerLeague(state, options?.historicalCatalog);
        if (invited > 0) {
          notes.push(`Staff invited ${counted(invited, 'prospect')} to summer league.`);
          progressed = true;
          continue;
        }
      }
      if (settings.checkpointPhases.includes('lottery-and-draft')) {
        if (settings.autoDraft && state.draft === null) {
          notes.push('Staff is holding at the draft for you — run it when ready.');
        }
        continue;
      }
      if (!settings.autoDraft) continue;
      ensureUniverseDraftStarted(state);
      let picksMade = 0;
      if (state.draft !== null && !state.draft.completed) {
        if (state.draft.lotteryRevealCount < state.draft.lottery.reveal.length) {
          revealUniverseLottery(state, state.draft.lottery.reveal.length - state.draft.lotteryRevealCount);
        }
        picksMade = runUniverseDraft(state, options?.historicalCatalog).picksMade;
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
      if (settings.autoDraft || settings.autoUdfaSignings) {
        const signedUdfas = autoSignUniverseUdfas(state, options?.historicalCatalog);
        if (signedUdfas > 0) {
          notes.push(`Staff signed ${counted(signedUdfas, 'undrafted free agent')}.`);
          progressed = true;
          continue;
        }
      }
      if (settings.autoSummerLeagueInvites && state.draft !== null) {
        const invited = autoInviteUniverseSummerLeague(state, options?.historicalCatalog);
        if (invited > 0) {
          notes.push(`Staff invited ${counted(invited, 'prospect')} to summer league.`);
          progressed = true;
          continue;
        }
      }
      const wantsOffseasonStart =
        settings.offseasonOptions ||
        settings.offseasonExtensions ||
        settings.offseasonFreeAgency ||
        settings.autoCompleteOffseason ||
        settings.autoProgression ||
        settings.autoNextSeason;
      if (state.offseason === null) {
        if (!wantsOffseasonStart) continue;
        startUniverseOffseason(state);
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
          const resolved = autoResolveUniverseTeamOptions(state);
          if (resolved.decided > 0) {
            notes.push(`Staff decided ${counted(resolved.decided, 'team option')}.`);
          }
          progressed = true;
          continue;
        }
        if (extensionsAuto) {
          const handled = autoHandleUniverseExtensions(state);
          if (handled.extensions > 0) {
            notes.push(`Staff handled ${counted(handled.extensions, 'extension decision')}.`);
            progressed = true;
            continue;
          }
        }
        if (settings.autoCompleteOffseason) {
          const blockedByOptions = session.pendingOptions.length > 0;
          const blockedByExtensions = !extensionsAuto && universeHasUndecidedExtensionCandidates(state, session);
          if (!blockedByOptions && !blockedByExtensions) {
            const result = advanceUniverseOffseasonStep(state);
            if (result.step === 'free-agency-opened') notes.push('Staff opened free agency.');
            else if (result.completed) notes.push('Staff completed the offseason.');
            progressed = true;
            continue;
          }
        }
      } else if (session.stage === 'free-agency') {
        if (settings.autoCompleteOffseason && freeAgencyAuto) {
          const result = advanceUniverseOffseasonStep(state);
          if (result.completed) {
            notes.push('Staff completed the offseason.');
            const holdForOffer = settings.pauseOnLiveOffer && hasLiveOffseasonOffer(state);
            if (!holdForOffer && state.phase === 'options-extensions-fa') {
              state.phase = 'progression-and-retirements';
            }
          } else if (result.wave !== undefined) {
            notes.push(`Staff resolved the ${WAVE_LABELS[result.wave] ?? result.wave} (${counted(result.signingCount ?? 0, 'signing')}).`);
          }
          progressed = true;
          continue;
        }
      }
    } else if (state.phase === 'progression-and-retirements') {
      if (settings.checkpointPhases.includes('progression-and-retirements')) {
        if (settings.autoProgression) notes.push('Staff is holding before progression for you.');
        continue;
      }
      if (settings.autoProgression) {
        const result = advanceUniverseProgression(state);
        state.phase = 'next-season-setup';
        notes.push(`Staff ran progression (${counted(result.progressed, 'player')}, ${counted(result.retirements.length, 'retirement')}).`);
        progressed = true;
        continue;
      }
    } else if (state.phase === 'next-season-setup') {
      if (settings.autoNextSeason) {
        const result = advanceUniverseNextSeason(state);
        notes.push(result.completed ? 'Staff closed the clock and froze the scored outcome.' : `Staff rolled into ${state.seasonKey}.`);
        progressed = true;
        continue;
      }
    }
  }
  if (state.status === 'active' || state.status === 'continued') {
    const settings = universeAutomationSettingsOf(state);
    if (settings.autoDevelopmentFocus) {
      const focusNote = applyUniverseAutoDevelopmentFocus(state);
      if (focusNote !== null) notes.push(focusNote);
    }
    if (settings.autoCoachingPlan) {
      const planNote = applyUniverseAutoCoachingPlan(state);
      if (planNote !== null) notes.push(planNote);
    }
    if (settings.autoHealth) {
      notes.push(...applyUniverseAutoHealth(state).notes);
    }
    if (settings.autoRotation) {
      const rotationNote = applyUniverseAutoRotation(state);
      if (rotationNote !== null) notes.push(rotationNote);
    }
  }
  if (declinedOffers > 0) {
    notes.push(
      declinedOffers === 1 ? 'Staff auto-declined 1 incoming offer.' : `Staff auto-declined ${String(declinedOffers)} incoming offers.`,
    );
  }
  if (acceptedOffers > 0) {
    notes.push(acceptedOffers === 1 ? 'Staff auto-accepted 1 incoming offer.' : `Staff auto-accepted ${acceptedOffers} incoming offers.`);
  }
  return { notes, declinedOffers, acceptedOffers };
}
