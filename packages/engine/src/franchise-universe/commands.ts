import {
  universeCommandSchema,
  universeStateSchema,
  type UniverseCommand,
  type UniverseCommandRejection,
  type UniverseState,
  type TradeOffer,
} from '@hoop-rush/data-contracts';
import { expireUniverseIncomingOffers } from './trade-tools.ts';
import { syncUniverseCoaching } from './state.ts';
import { universeShopTradePlayer } from './trade-tools.ts';
import { compareIds } from './util.ts';
import {
  acceptedResult,
  rejectionResult,
  type UniverseCommandEnvironment,
  type UniverseCommandOutcome,
} from './command-results.ts';
import {
  handleAdvancePlayoffs,
  handleAdvanceProgression,
  handleAdvanceRegular,
  handleAdvanceNextSeason,
  handleContinueRun,
} from './commands/season.ts';
import {
  handleExecuteDraftTrade,
  handleInviteSummerLeague,
  handleMakeDraftPick,
  handleRevealLottery,
  handleRunDraft,
  handleScoutProspect,
  handleSignUdfa,
  handleSimulateDraftPicks,
} from './commands/draft.ts';
import {
  handleAdvanceFreeAgencyDay,
  handleAdvanceOffseason,
  handleAdvanceOffseasonStep,
  handleDecideOption,
  handleMeetFreeAgent,
  handleOfferExtension,
  handleSetDelegation,
  handleSignAndTrade,
  handleStartOffseason,
  handleSubmitFreeAgentBid,
  handleWithdrawFreeAgentBid,
} from './commands/offseason.ts';
import {
  handleEditIncomingOffer,
  handleExecuteTrade,
  handleRespondIncomingOffer,
} from './commands/trade.ts';
import {
  handleConvertRosterSlot,
  handleSetCoaching,
  handleSetHealthSettings,
  handleSetRest,
  handleSetRotation,
  handleSignFreeAgent,
  handleWaivePlayer,
} from './commands/roster.ts';
import { handleSetAutomationSettings } from './commands/automation.ts';
import type { CommandHandlerMap, CommandHandlerResult } from './commands/command-support.ts';
import { applyUniverseStaffAutomation } from './automation.ts';

export type { UniverseCommandEnvironment, UniverseCommandOutcome } from './command-results.ts';
export { executeUniverseTrade } from './commands/trade.ts';
export { universeTradeEvaluationForPartner } from './commands/trade.ts';

const commandHandlers: CommandHandlerMap = {
  'advance-hot-seat-regular': handleAdvanceRegular,
  'advance-hot-seat-playoffs': handleAdvancePlayoffs,
  'run-hot-seat-draft': handleRunDraft,
  'make-hot-seat-draft-pick': handleMakeDraftPick,
  'reveal-hot-seat-lottery': handleRevealLottery,
  'scout-hot-seat-prospect': handleScoutProspect,
  'simulate-hot-seat-draft-picks': handleSimulateDraftPicks,
  'execute-hot-seat-draft-trade': handleExecuteDraftTrade,
  'invite-hot-seat-summer-league': handleInviteSummerLeague,
  'sign-hot-seat-udfa': handleSignUdfa,
  'advance-hot-seat-offseason': handleAdvanceOffseason,
  'start-hot-seat-offseason': handleStartOffseason,
  'decide-hot-seat-option': handleDecideOption,
  'offer-hot-seat-extension': handleOfferExtension,
  'submit-hot-seat-free-agent-bid': handleSubmitFreeAgentBid,
  'withdraw-hot-seat-free-agent-bid': handleWithdrawFreeAgentBid,
  'meet-hot-seat-free-agent': handleMeetFreeAgent,
  'advance-hot-seat-free-agency-day': handleAdvanceFreeAgencyDay,
  'execute-hot-seat-sign-and-trade': handleSignAndTrade,
  'advance-hot-seat-offseason-step': handleAdvanceOffseasonStep,
  'set-hot-seat-offseason-delegation': handleSetDelegation,
  'set-hot-seat-automation-settings': handleSetAutomationSettings,
  'advance-hot-seat-progression': handleAdvanceProgression,
  'advance-hot-seat-next-season': handleAdvanceNextSeason,
  'execute-hot-seat-trade': handleExecuteTrade,
  'respond-hot-seat-incoming-offer': handleRespondIncomingOffer,
  'edit-hot-seat-incoming-offer': handleEditIncomingOffer,
  'continue-hot-seat-run': handleContinueRun,
  'set-hot-seat-rotation': handleSetRotation,
  'set-hot-seat-coaching': handleSetCoaching,
  'set-hot-seat-health-settings': handleSetHealthSettings,
  'set-hot-seat-rest': handleSetRest,
  'waive-hot-seat-player': handleWaivePlayer,
  'sign-hot-seat-free-agent': handleSignFreeAgent,
  'convert-hot-seat-roster-slot': handleConvertRosterSlot,
};

export function applyUniverseCommand(
  state: UniverseState,
  commandInput: UniverseCommand,
  env: UniverseCommandEnvironment,
): UniverseCommandOutcome {
  const command = universeCommandSchema.parse(commandInput);
  if (command.runId !== state.runId) {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'run-mismatch',
        message: `Command run ${command.runId} does not match state run ${state.runId}.`,
      }),
    };
  }
  if (command.expectedRevision !== state.revision) {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'revision-mismatch',
        message: `Expected revision ${String(command.expectedRevision)} but state is at ${String(state.revision)}.`,
      }),
    };
  }
  const isContinue = command.type === 'continue-hot-seat-run';
  if (!isContinue && state.status === 'completed') {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'run-completed',
        message:
          'The Hot Seat clock has expired; start ungraded continued play with continue-hot-seat-run.',
      }),
    };
  }
  if (!isContinue && state.status === 'fired') {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'run-fired',
        message: 'You were fired; only continue-hot-seat-run is accepted to play on ungraded.',
      }),
    };
  }
  const next = structuredClone(state);
  const phaseBefore = next.phase;
  let outcome: CommandHandlerResult;
  try {
    env.experiment?.prepare?.(next);
    const handler = commandHandlers[command.type] as (ctx: unknown) => CommandHandlerResult;
    outcome = handler({ next, command, env });
  } catch (error) {
    outcome = {
      ok: false,
      rejection: {
        code: 'command-failed',
        message: error instanceof Error ? error.message.slice(0, 320) : 'Command failed.',
      },
    };
  }
  if (!outcome.ok) {
    return { state, result: rejectionResult(state, command, outcome.rejection) };
  }
  expireUniverseIncomingOffers(next);
  const automation = applyUniverseStaffAutomation(next, {
    ...(env.historicalCatalog === undefined ? {} : { historicalCatalog: env.historicalCatalog }),
  });
  next.revision = state.revision + 1;
  next.updatedAtIso = env.nowIso;
  syncUniverseCoaching(next);
  try {
    env.experiment?.afterCommand?.(next, command, phaseBefore);
  } catch (error) {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'command-failed',
        message: error instanceof Error ? error.message.slice(0, 320) : 'Command failed.',
      }),
    };
  }
  const validated = universeStateSchema.parse(next);
  const notes = [...outcome.notes, ...automation.notes];
  const staffHeadline = automation.notes[automation.notes.length - 1];
  const summary =
    staffHeadline === undefined
      ? outcome.summary
      : `${outcome.summary} ${staffHeadline}`.slice(0, 320);
  return {
    state: validated,
    result: acceptedResult(state, validated, command, summary, notes, outcome.playback),
  };
}

export function universeTradeOffersForPlayer(state: UniverseState, playerId: string): TradeOffer[] {
  return universeShopTradePlayer(state, playerId, { maxOffers: 5 });
}

export function universeTradeOffersForUserBestPlayer(state: UniverseState): TradeOffer[] {
  const player = state.players
    .filter((entry) => entry.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )[0];
  if (player === undefined) return [];
  return universeTradeOffersForPlayer(state, player.playerId);
}

export function universeCommandRejectionMessage(rejection: UniverseCommandRejection): string {
  return `${rejection.code}: ${rejection.message}`;
}
