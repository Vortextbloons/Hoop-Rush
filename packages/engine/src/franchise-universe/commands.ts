import { universeCommandSchema, type UniverseCommand, type UniverseState, type TradeOffer } from '@hoop-rush/data-contracts';
import { expireUniverseIncomingOffers } from './trade-tools.ts';
import { syncUniverseCoaching } from './state.ts';
import { universeShopTradePlayer } from './trade-tools.ts';
import { compareIds } from './util.ts';
import { cloneUniverseState } from './clone-state.ts';
import { acceptedResult, rejectionResult, type UniverseCommandEnvironment, type UniverseCommandOutcome } from './command-results.ts';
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
import { handleEditIncomingOffer, handleExecuteTrade, handleRespondIncomingOffer } from './commands/trade.ts';
import {
  handleConvertRosterSlot,
  handleSetCoaching,
  handleSetHealthSettings,
  handleSetUniverseSettings,
  handleSetRest,
  handleSetRotation,
  handleSignFreeAgent,
  handleWaivePlayer,
} from './commands/roster.ts';
import { handleSetAutomationSettings } from './commands/automation.ts';
import type { CommandHandlerMap, CommandHandlerResult } from './commands/command-support.ts';
import { applyUniverseStaffAutomation } from './automation.ts';
import { reconcileRebuildRushState, recordRebuildRushTradeAudit } from './variants/rebuild-rush/lifecycle.ts';
import { rebuildRushDefinitionForAttempt } from './variants/rebuild-rush/catalog.ts';

export type { UniverseCommandEnvironment, UniverseCommandOutcome } from './command-results.ts';
export { executeUniverseTrade } from './commands/trade.ts';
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
  'set-hot-seat-universe-settings': handleSetUniverseSettings,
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
  const rebuildDefinition =
    state.challenge === undefined ? null : rebuildRushDefinitionForAttempt(state.challenge.scenarioId, state.challenge.contentVersion);
  if (state.challenge !== undefined && rebuildDefinition === null) {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'challenge-version-unsupported',
        message: `This ${state.challenge.scenarioId} attempt was created with content version ${String(state.challenge.contentVersion)}, which this build does not support.`,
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
          state.challenge !== undefined
            ? 'This Rebuild Rush challenge is complete and its result is frozen; use continue-hot-seat-run to continue the franchise ungraded.'
            : 'The Hot Seat clock has expired; start ungraded continued play with continue-hot-seat-run.',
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
  const next = cloneUniverseState(state);
  const phaseBefore = next.phase;
  let outcome: CommandHandlerResult;
  try {
    env.experiment?.prepare?.(next);
    const handler = commandHandlers[command.type] as (ctx: unknown) => CommandHandlerResult;
    outcome = handler({ next, command, env });
  } catch (error) {
    outcome = {
      ok: false,
      rejection: { code: 'command-failed', message: error instanceof Error ? error.message.slice(0, 320) : 'Command failed.' },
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
  const challengeNotes: string[] = [];
  if (rebuildDefinition !== null && next.challenge !== undefined) {
    recordRebuildRushTradeAudit(next, state, command);
  }
  if (rebuildDefinition !== null && next.challenge !== undefined && next.challenge.frozenResult === null) {
    const wasFrozen = next.challenge.frozenResult !== null;
    const beforeObjectives = new Map(state.challenge?.objectives.map((objective) => [objective.id, objective.met]) ?? []);
    const reconciled = reconcileRebuildRushState(next, rebuildDefinition);
    for (const objective of next.challenge.objectives) {
      if (objective.met && beforeObjectives.get(objective.id) !== true) {
        const objectiveDefinition = rebuildDefinition.objectives.find((entry) => entry.id === objective.id);
        challengeNotes.push(`Objective complete: ${objectiveDefinition?.label ?? objective.id}.`);
      }
    }
    for (const bonusId of reconciled.newlyEarnedBonusIds) {
      const bonus = rebuildDefinition.bonuses.find((entry) => entry.id === bonusId);
      if (bonus !== undefined) challengeNotes.push(`Bonus earned: ${bonus.label} (${String(bonus.points)} pts).`);
    }
    if (!wasFrozen && reconciled.completed && reconciled.result !== null) {
      challengeNotes.push(`Rebuild Rush complete — ${reconciled.result.grade} (${reconciled.result.score.toFixed(1)}/100).`);
    }
  } else if (rebuildDefinition !== null && next.challenge !== undefined) {
    // Continued/frozen runs still enforce locked settings on every command.
    reconcileRebuildRushState(next, rebuildDefinition);
  }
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
  const notes = [...outcome.notes, ...automation.notes, ...challengeNotes];
  const staffHeadline = automation.notes[automation.notes.length - 1];
  const summary = staffHeadline === undefined ? outcome.summary : `${outcome.summary} ${staffHeadline}`.slice(0, 320);
  return { state: next, result: acceptedResult(state, next, command, summary, notes, outcome.playback) };
}

export function universeTradeOffersForPlayer(state: UniverseState, playerId: string): TradeOffer[] {
  return universeShopTradePlayer(state, playerId, { maxOffers: 5 });
}

export function universeTradeOffersForUserBestPlayer(state: UniverseState): TradeOffer[] {
  const player = state.players
    .filter((entry) => entry.teamId === state.userTeamId)
    .sort(
      (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
    )[0];
  if (player === undefined) return [];
  return universeTradeOffersForPlayer(state, player.playerId);
}
