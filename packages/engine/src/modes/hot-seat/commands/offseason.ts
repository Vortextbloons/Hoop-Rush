import type { HotSeatCommand, HotSeatState } from '@hoop-rush/data-contracts';
import {
  advanceHotSeatFreeAgencyDay,
  advanceHotSeatOffseasonStep,
  autoCompleteHotSeatOffseason,
  decideHotSeatOption,
  executeHotSeatSignAndTrade,
  meetHotSeatFreeAgent,
  offerHotSeatExtension,
  setHotSeatOffseasonDelegation,
  startHotSeatOffseason,
  submitHotSeatFreeAgentBid,
  withdrawHotSeatFreeAgentBid,
} from '../offseason-session.ts';
import { advanceHotSeatOffseason } from '../phases/offseason.ts';
import { hotSeatHasLiveOffseasonOffer, isHotSeatIncomingOfferExpired } from '../trade-tools.ts';
import { hotSeatAutomationSettingsOf } from '../automation-settings.ts';
import {
  counted,
  guard,
  ok,
  reject,
  requirePhase,
  type CommandContext,
  type CommandHandlerResult,
} from './command-support.ts';

const LIVE_OFFSEASON_OFFER_NOTE =
  'A rival offseason offer just landed and is live in the Trade Room — answer it there, then advance again to close the offseason.';

function pendingOffseasonOfferIds(next: HotSeatState): Set<string> {
  return new Set(
    next.incomingTradeOffers
      .filter((offer) => offer.status === 'pending' && offer.marketWindow === 'offseason')
      .map((offer) => offer.offerId),
  );
}

function hasNewLiveOffseasonOffer(next: HotSeatState, beforeIds: ReadonlySet<string>): boolean {
  if (!hotSeatHasLiveOffseasonOffer(next)) return false;
  return next.incomingTradeOffers.some(
    (offer) =>
      offer.status === 'pending' &&
      offer.marketWindow === 'offseason' &&
      !beforeIds.has(offer.offerId) &&
      !isHotSeatIncomingOfferExpired(next, offer),
  );
}

/** Live offers only hold the offseason phase when the player keeps the pause on. */
function holdForNewLiveOffseasonOffer(next: HotSeatState, beforeIds: ReadonlySet<string>): boolean {
  return (
    hotSeatAutomationSettingsOf(next).pauseOnLiveOffer && hasNewLiveOffseasonOffer(next, beforeIds)
  );
}

function completedOffseason(next: HotSeatState) {
  return next.offseason !== null &&
    (next.offseason.completed || next.offseason.stage === 'completed')
    ? next.offseason
    : null;
}

function offseasonCompleteOutcome(
  next: HotSeatState,
  beforeOffseasonOffers: ReadonlySet<string>,
  completed: NonNullable<HotSeatState['offseason']>,
): CommandHandlerResult {
  const holdForNewOffer = holdForNewLiveOffseasonOffer(next, beforeOffseasonOffers);
  if (!holdForNewOffer) next.phase = 'progression-and-retirements';
  return ok(
    `Offseason complete: ${counted(completed.signings.length, 'signing')}, ${counted(completed.optionDecisions.length, 'option decision')}.`,
    holdForNewOffer ? [LIVE_OFFSEASON_OFFER_NOTE] : ['Phase is now progression-and-retirements.'],
  );
}

function offseasonPhase(ctx: CommandContext): ReturnType<typeof requirePhase> {
  return requirePhase(ctx, 'options-extensions-fa');
}

export function handleAdvanceOffseason(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'advance-hot-seat-offseason' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next } = ctx;
  return guard('offseason-failed', 'Offseason failed.', () => {
    const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
    const alreadyCompleted = next.offseason?.completed === true;
    const hadLiveOffseasonOffer = hotSeatHasLiveOffseasonOffer(next);
    const hasActiveSession =
      next.offseason !== null && !next.offseason.completed && next.offseason.stage !== 'completed';
    const result =
      alreadyCompleted && next.offseason !== null
        ? ({
            signingCount: next.offseason.signings.length,
            optionDecisionCount: next.offseason.optionDecisions.length,
          } as const)
        : hasActiveSession
          ? autoCompleteHotSeatOffseason(next)
          : advanceHotSeatOffseason(next);
    const holdForNewOffer = holdForNewLiveOffseasonOffer(next, beforeOffseasonOffers);
    if (!holdForNewOffer) next.phase = 'progression-and-retirements';
    return ok(
      `Offseason complete: ${counted(result.signingCount, 'signing')}, ${counted(result.optionDecisionCount, 'option decision')}.`,
      holdForNewOffer
        ? [LIVE_OFFSEASON_OFFER_NOTE]
        : [
            'Phase is now progression-and-retirements.',
            ...(alreadyCompleted && hadLiveOffseasonOffer
              ? ['Any unanswered offseason offers have lapsed with the window.']
              : []),
          ],
    );
  });
}

export function handleStartOffseason(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'start-hot-seat-offseason' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next } = ctx;
  if (next.offseason !== null) {
    return reject('offseason-already-started', 'The offseason session has already been started.');
  }
  const session = startHotSeatOffseason(next);
  return ok(
    `Offseason opened: ${counted(session.pendingOptions.length, 'pending option')}, ${counted(session.freeAgents.length, 'free agent')}.`,
    session.pendingOptions.length > 0
      ? ['Resolve your pending team options before free agency opens.']
      : [],
  );
}

export function handleDecideOption(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'decide-hot-seat-option' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('option-decision-failed', 'Option decision failed.', () => {
    const decided = decideHotSeatOption(next, command.playerId, command.exercise);
    return ok(
      `${decided.exercised ? 'Exercised' : 'Declined'} ${decided.playerName}'s team option.`,
      [
        decided.remainingOptions > 0
          ? `${counted(decided.remainingOptions, 'option decision')} remaining.`
          : 'All team options resolved.',
      ],
    );
  });
}

export function handleOfferExtension(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'offer-hot-seat-extension' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('extension-failed', 'Extension failed.', () => {
    const offered = offerHotSeatExtension(
      next,
      command.playerId,
      command.salaryDollars,
      command.yearsRemaining,
    );
    return ok(
      `${offered.playerName} ${offered.extension.accepted ? 'accepted' : 'refused'} the extension offer.`,
      [offered.extension.reason],
    );
  });
}

export function handleSubmitFreeAgentBid(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'submit-hot-seat-free-agent-bid' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('free-agent-bid-failed', 'Free-agent bid failed.', () => {
    const result = submitHotSeatFreeAgentBid(next, command.playerId, {
      contractType: command.contractType,
      firstYearSalaryDollars: command.firstYearSalaryDollars,
      years: command.years,
      option: command.option,
      ...(command.role === undefined ? {} : { role: command.role }),
      ...(command.minutes === undefined ? {} : { minutes: command.minutes }),
      ...(command.raisePercent === undefined ? {} : { raisePercent: command.raisePercent }),
      ...(command.noTradeClause === undefined ? {} : { noTradeClause: command.noTradeClause }),
    });
    return ok(
      `Bid submitted in ${result.wave} (interest: ${result.interest.interestLabel}, ${result.interest.interestScore.toFixed(1)}).`,
      [result.interest.summary],
    );
  });
}

export function handleWithdrawFreeAgentBid(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'withdraw-hot-seat-free-agent-bid' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  const result = withdrawHotSeatFreeAgentBid(next, command.playerId);
  if (!result.withdrawn) {
    return reject('bid-not-found', `No active free-agent bid for ${command.playerId}.`);
  }
  return ok('Withdrew the free-agent bid.');
}

export function handleMeetFreeAgent(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'meet-hot-seat-free-agent' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('agent-meeting-failed', 'Agent meeting failed.', () => {
    const meeting = meetHotSeatFreeAgent(next, command.playerId);
    return ok(`Met ${meeting.playerName}'s camp (meeting ${String(meeting.meetings)}).`, [
      meeting.agentNote,
    ]);
  });
}

export function handleAdvanceFreeAgencyDay(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'advance-hot-seat-free-agency-day' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next } = ctx;
  return guard('free-agency-day-failed', 'Free-agency day failed.', () => {
    const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
    const completed = completedOffseason(next);
    if (completed !== null) return offseasonCompleteOutcome(next, beforeOffseasonOffers, completed);
    const result = advanceHotSeatFreeAgencyDay(next);
    const holdForNewOffer =
      result.completed && holdForNewLiveOffseasonOffer(next, beforeOffseasonOffers);
    if (result.completed && !holdForNewOffer) next.phase = 'progression-and-retirements';
    return ok(
      `Day ${String(result.day)}: ${counted(result.signingCount, 'signing')} in ${result.wave}${result.waveCompleted ? ' — wave closed' : ''}${result.completed ? '; offseason complete.' : '.'}`,
      holdForNewOffer
        ? [LIVE_OFFSEASON_OFFER_NOTE]
        : result.completed
          ? ['Phase is now progression-and-retirements.']
          : [],
    );
  });
}

export function handleSignAndTrade(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'execute-hot-seat-sign-and-trade' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('sign-and-trade-failed', 'Sign-and-trade failed.', () => {
    const result = executeHotSeatSignAndTrade(next, {
      playerId: command.playerId,
      firstYearSalaryDollars: command.firstYearSalaryDollars,
      years: command.years,
      option: command.option,
      outgoingPlayerIds: command.outgoingPlayerIds,
      outgoingAssetIds: command.outgoingAssetIds,
      ...(command.role === undefined ? {} : { role: command.role }),
      ...(command.minutes === undefined ? {} : { minutes: command.minutes }),
    });
    return ok(`Sign-and-trade complete: ${result.signing.displayName} joins your club.`, [
      result.signing.reason,
    ]);
  });
}

export function handleAdvanceOffseasonStep(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'advance-hot-seat-offseason-step' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next } = ctx;
  return guard('offseason-step-failed', 'Offseason step failed.', () => {
    const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
    const completed = completedOffseason(next);
    if (completed !== null) return offseasonCompleteOutcome(next, beforeOffseasonOffers, completed);
    const result = advanceHotSeatOffseasonStep(next);
    const holdForNewOffer =
      result.completed && holdForNewLiveOffseasonOffer(next, beforeOffseasonOffers);
    if (result.completed && !holdForNewOffer) next.phase = 'progression-and-retirements';
    return ok(
      result.step === 'free-agency-opened'
        ? `Free agency opened${result.delegated ? ' (delegated)' : ''}.`
        : `${result.wave ?? 'Wave'} resolved: ${counted(result.signingCount ?? 0, 'signing')}${result.completed ? '; offseason complete.' : '.'}`,
      holdForNewOffer
        ? [LIVE_OFFSEASON_OFFER_NOTE]
        : result.completed
          ? ['Phase is now progression-and-retirements.']
          : [],
    );
  });
}

export function handleSetDelegation(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-offseason-delegation' }>>,
): CommandHandlerResult {
  const blocked = offseasonPhase(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('delegation-failed', 'Delegation update failed.', () => {
    const updated = setHotSeatOffseasonDelegation(next, command.delegated);
    next.offseason = updated.offseason;
    return ok(
      command.delegated
        ? 'Front-office delegation enabled for this offseason.'
        : 'Front-office delegation disabled.',
    );
  });
}
