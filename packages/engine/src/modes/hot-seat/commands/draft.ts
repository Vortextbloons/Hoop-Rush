import type { HotSeatCommand, HotSeatState } from '@hoop-rush/data-contracts';
import {
  ensureHotSeatDraftStarted,
  executeHotSeatDraftTrade,
  inviteHotSeatSummerLeague,
  makeHotSeatDraftPick,
  revealHotSeatLottery,
  runHotSeatDraft,
  scoutHotSeatProspect,
  signHotSeatUdfa,
  simulateHotSeatDraftPicks,
} from '../phases/draft.ts';
import {
  counted,
  fail,
  guard,
  moneyLabel,
  ok,
  reject,
  requirePhase,
  type CommandContext,
  type CommandEnvironment as _CommandEnvironment,
  type CommandHandlerResult,
} from './command-support.ts';
import type { HotSeatCommandEnvironment } from './command-support.ts';

function draftPhaseBlocked(ctx: CommandContext): CommandHandlerResult | null {
  return requirePhase(ctx, 'lottery-and-draft');
}

function transitionIfDraftComplete(
  next: HotSeatState,
  historicalCatalog?: HotSeatCommandEnvironment['historicalCatalog'],
): boolean {
  const draft = next.draft;
  if (draft === null) return false;
  if (!draft.completed && draft.order.length > 0 && draft.picks.length >= draft.order.length) {
    runHotSeatDraft(next, historicalCatalog);
  }
  if (next.draft?.completed === true) {
    next.phase = 'options-extensions-fa';
    return true;
  }
  return false;
}

function alreadyComplete(env: HotSeatCommandEnvironment, next: HotSeatState): CommandHandlerResult | null {
  if (!transitionIfDraftComplete(next, env.historicalCatalog)) return null;
  return ok('Draft already complete; advancing to the offseason.', [
    'Draft complete; phase is now options-extensions-fa.',
  ]);
}

function prepareDraft(
  ctx: CommandContext,
): CommandHandlerResult | { readonly done: true; readonly result: CommandHandlerResult } {
  const blocked = draftPhaseBlocked(ctx);
  if (blocked !== null) return blocked;
  ensureHotSeatDraftStarted(ctx.next);
  return { done: true, result: ok('ready') };
}

function prepareDraftOrComplete(ctx: CommandContext): CommandHandlerResult | null {
  const blocked = draftPhaseBlocked(ctx);
  if (blocked !== null) return blocked;
  ensureHotSeatDraftStarted(ctx.next);
  return alreadyComplete(ctx.env, ctx.next);
}

export function handleRunDraft(ctx: CommandContext<Extract<HotSeatCommand, { type: 'run-hot-seat-draft' }>>): CommandHandlerResult {
  const blocked = prepareDraftOrComplete(ctx);
  if (blocked !== null) return blocked;
  const { next, env } = ctx;
  return guard('draft-failed', 'Draft failed.', () => {
    const result = runHotSeatDraft(next, env.historicalCatalog);
    const completed = transitionIfDraftComplete(next, env.historicalCatalog);
    return ok(
      `Drafted ${counted(result.picksMade, 'prospect')}.`,
      completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
    );
  });
}

export function handleMakeDraftPick(ctx: CommandContext<Extract<HotSeatCommand, { type: 'make-hot-seat-draft-pick' }>>): CommandHandlerResult {
  const blocked = draftPhaseBlocked(ctx);
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  ensureHotSeatDraftStarted(next);
  const draft = next.draft;
  let autoRevealed = false;
  if (draft !== null && draft.lotteryRevealCount < draft.lottery.reveal.length) {
    draft.lotteryRevealCount = draft.lottery.reveal.length;
    autoRevealed = true;
  }
  const complete = alreadyComplete(env, next);
  if (complete !== null) return complete;
  return guard('draft-pick-invalid', 'Draft pick failed.', () => {
    const result = makeHotSeatDraftPick(next, command.prospectId, env.historicalCatalog);
    let autoPicks = 0;
    if (!result.completed) {
      autoPicks = simulateHotSeatDraftPicks(next, env.historicalCatalog).picksMade;
    }
    const completed = transitionIfDraftComplete(next, env.historicalCatalog);
    return ok(
      `Selected ${result.result.prospectName} at pick #${String(result.result.pickNumber)}.`,
      [
        ...(autoRevealed ? ['Lottery auto-revealed to complete the legacy pick command.'] : []),
        ...(autoPicks > 0 ? [`Simulated ${counted(autoPicks, 'AI pick')} to the next user turn.`] : []),
        ...(completed ? ['Draft complete; phase is now options-extensions-fa.'] : []),
      ],
    );
  });
}

export function handleRevealLottery(ctx: CommandContext<Extract<HotSeatCommand, { type: 'reveal-hot-seat-lottery' }>>): CommandHandlerResult {
  const blocked = prepareDraftOrComplete(ctx);
  if (blocked !== null) return blocked;
  const { next, command } = ctx;
  return guard('lottery-reveal-failed', 'Reveal failed.', () => {
    const revealed = revealHotSeatLottery(next, command.entries);
    return ok(
      `Revealed ${String(revealed.newlyRevealed)} lottery entr${revealed.newlyRevealed === 1 ? 'y' : 'ies'} (${String(revealed.revealed)}/${String(revealed.total)}).`,
      revealed.fullyRevealed ? ['Lottery fully revealed; draft board is open.'] : [],
    );
  });
}

export function handleScoutProspect(ctx: CommandContext<Extract<HotSeatCommand, { type: 'scout-hot-seat-prospect' }>>): CommandHandlerResult {
  const blocked = prepareDraftOrComplete(ctx);
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  return guard('scouting-failed', 'Scouting failed.', () => {
    const scouted = scoutHotSeatProspect(next, command.prospectId, env.historicalCatalog);
    return ok(
      `Full workout completed for ${command.prospectId} (${String(scouted.workoutsUsed)} used, ${String(scouted.workoutsRemaining)} left).`,
    );
  });
}

export function handleSimulateDraftPicks(ctx: CommandContext<Extract<HotSeatCommand, { type: 'simulate-hot-seat-draft-picks' }>>): CommandHandlerResult {
  const blocked = prepareDraftOrComplete(ctx);
  if (blocked !== null) return blocked;
  const { next, env } = ctx;
  return guard('draft-simulation-failed', 'Draft simulation failed.', () => {
    const result = simulateHotSeatDraftPicks(next, env.historicalCatalog);
    const completed = transitionIfDraftComplete(next, env.historicalCatalog);
    return ok(
      completed
        ? `Simulated ${counted(result.picksMade, 'pick')}; draft complete.`
        : result.userOnClock
          ? `Simulated ${counted(result.picksMade, 'pick')}; you are on the clock.`
          : `Simulated ${counted(result.picksMade, 'pick')}.`,
      completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
    );
  });
}

export function handleExecuteDraftTrade(ctx: CommandContext<Extract<HotSeatCommand, { type: 'execute-hot-seat-draft-trade' }>>): CommandHandlerResult {
  const blocked = draftPhaseBlocked(ctx);
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  ensureHotSeatDraftStarted(next);
  if (transitionIfDraftComplete(next, env.historicalCatalog)) {
    return reject('draft-complete', 'The draft is complete; use the regular trade room in the offseason.');
  }
  return guard('draft-trade-rejected', 'Draft-night trade failed.', () => {
    const traded = executeHotSeatDraftTrade(next, command.proposal);
    return ok(traded.summary);
  });
}

export function handleInviteSummerLeague(ctx: CommandContext<Extract<HotSeatCommand, { type: 'invite-hot-seat-summer-league' }>>): CommandHandlerResult {
  const blocked = requirePhase(ctx, ['lottery-and-draft', 'options-extensions-fa']);
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  ensureHotSeatDraftStarted(next);
  return guard('summer-league-invite-failed', 'Summer-league invite failed.', () => {
    const invited = inviteHotSeatSummerLeague(next, command.prospectId, env.historicalCatalog);
    return ok(
      `${invited.line.displayName} invited to summer league (${String(invited.line.pointsPerGame)} pts/g).`,
      [invited.line.note, `${String(invited.invitesRemaining)} invites left.`],
    );
  });
}

export function handleSignUdfa(ctx: CommandContext<Extract<HotSeatCommand, { type: 'sign-hot-seat-udfa' }>>): CommandHandlerResult {
  const blocked = requirePhase(ctx, ['lottery-and-draft', 'options-extensions-fa']);
  if (blocked !== null) return blocked;
  const { next, command, env } = ctx;
  ensureHotSeatDraftStarted(next);
  if (transitionIfDraftComplete(next, env.historicalCatalog)) {
    next.phase = 'options-extensions-fa';
  }
  return guard('udfa-signing-failed', 'UDFA signing failed.', () => {
    const signed = signHotSeatUdfa(next, command.prospectId, env.historicalCatalog, {
      contractKind: command.contractKind ?? 'standard',
    });
    return ok(
      `Signed UDFA ${signed.player.displayName} (${String(signed.player.summaryRatings.overallRating)} OVR) to a ${signed.contractKind === 'two-way' ? 'two-way' : 'standard minimum'} deal (${moneyLabel(signed.player.contract.salaryDollars)}/yr).`,
      signed.contractKind === 'two-way'
        ? ['Two-way deal — counts against the 50-game two-way limit once the season starts.']
        : ['Veteran-minimum deal at this season\u2019s applicable minimum.'],
    );
  });
}

export function hotSeatCommandDraftHelpers(): void {
  // Kept as a named boundary for draft handler imports; no runtime side effects.
  void fail;
  void prepareDraft;
}
