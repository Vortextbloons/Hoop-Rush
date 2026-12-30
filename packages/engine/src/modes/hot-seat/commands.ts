import {
  hotSeatCommandResultSchema,
  hotSeatCommandSchema,
  hotSeatStateSchema,
  type EraSimulationProfile,
  type FranchiseId,
  type HotSeatCommand,
  type HotSeatCommandRejection,
  type HotSeatCommandResult,
  type HotSeatDraftAsset,
  type HotSeatGamePlayback,
  type HotSeatState,
  type TradeOffer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { evaluateTradeProposal, evaluateTeamTradeSide } from '../../trade/gm.ts';
import { emptyHotSeatPlayerHealth, hotSeatHealthSettingsOf } from './health.ts';
import { archiveHotSeatSeason } from './history.ts';
import { describeTradePieces } from './insights.ts';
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
} from './offseason-session.ts';
import { hotSeatPatienceAfterTeamMove } from './patience.ts';
import { advanceHotSeatRegular } from './phases/regular-season.ts';
import { advanceHotSeatPlayoffs } from './phases/playoffs.ts';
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
} from './phases/draft.ts';
import { scheduleForState } from './phases/game-sim.ts';
import { advanceHotSeatOffseason } from './phases/offseason.ts';
import { advanceHotSeatProgression } from './phases/progression.ts';
import { advanceHotSeatNextSeason, continueHotSeatRunState } from './phases/next-season.ts';
import { toTradeLeagueIndex } from './projections.ts';
import {
  convertRosterSlot,
  rosterMovePhaseError,
  signFreeAgentToTeam,
  waivePlayerFromTeam,
} from './roster.ts';
import { applyHotSeatPostseasonAssessment, freezeCompletedHotSeatOutcome } from './seat.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { syncHotSeatCoaching } from './state.ts';
import type { HotSeatHistoricalCatalog } from './scenarios/types.ts';
import { tradeDestinationIndex, tradeIncomingRefs } from '../../trade/legality.ts';
import {
  expireHotSeatIncomingOffers,
  hotSeatHasLiveOffseasonOffer,
  hotSeatShopTradePlayer,
  hotSeatTradeVerdict,
  isHotSeatIncomingOfferExpired,
} from './trade-tools.ts';
import { compareIds } from './util.ts';

export interface HotSeatCommandEnvironment {
  readonly nowIso: string;
  readonly profile: EraSimulationProfile;
  readonly context: EngineContext;
  readonly historicalCatalog?: HotSeatHistoricalCatalog;
}

export interface HotSeatCommandOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

function rejectionResult(
  state: HotSeatState,
  command: HotSeatCommand,
  rejection: HotSeatCommandRejection,
): HotSeatCommandResult {
  return hotSeatCommandResultSchema.parse({
    schemaVersion: 1,
    commandId: command.commandId,
    runId: command.runId,
    commandType: command.type,
    status: 'rejected',
    rejection,
    revisionBefore: state.revision,
    revisionAfter: state.revision,
    phaseAfter: state.phase,
    seasonYearAfter: state.seasonYear,
    statusAfter: state.status,
    summary: rejection.message,
    notes: [],
  });
}

function acceptedResult(
  stateBefore: HotSeatState,
  next: HotSeatState,
  command: HotSeatCommand,
  summary: string,
  notes: string[],
  playback?: HotSeatGamePlayback | null,
): HotSeatCommandResult {
  return hotSeatCommandResultSchema.parse({
    schemaVersion: 1,
    commandId: command.commandId,
    runId: command.runId,
    commandType: command.type,
    status: 'accepted',
    rejection: null,
    revisionBefore: stateBefore.revision,
    revisionAfter: next.revision,
    phaseAfter: next.phase,
    seasonYearAfter: next.seasonYear,
    statusAfter: next.status,
    summary: summary.slice(0, 320),
    notes: notes.slice(0, 32).map((note) => note.slice(0, 320)),
    ...(playback === null || playback === undefined ? {} : { playback }),
  });
}

function counted(count: number, singular: string, plural: string = `${singular}s`): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

function nextUserGameDayOffset(state: HotSeatState): number | null {
  if (state.phase === 'regular-season') {
    const next = scheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots &&
        (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    return next?.dayOffset ?? null;
  }
  if (state.phase === 'playoffs') {
    const last = state.season.games.findLast(
      (game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId,
    );
    return last === undefined ? 249 : last.dayOffset + 3;
  }
  return null;
}

function staffQualityLabel(quality: string): string {
  switch (quality) {
    case 'basic':
      return 'Basic';
    case 'advanced':
      return 'Advanced';
    case 'elite':
      return 'Elite';
    default:
      return 'Standard';
  }
}

function phaseError(
  command: HotSeatCommand,
  expected: string,
  actual: string,
): HotSeatCommandRejection {
  return {
    code: 'phase-mismatch',
    message: `${command.type} requires phase ${expected} (current ${actual})`,
  };
}

/**
 * Transition out of lottery-and-draft iff the draft is actually complete
 * in the (possibly mutated) state. A legacy save can be stuck in the
 * draft phase with every pick made but completion not finalized; running
 * the draft finalizes graduation in that case. Returns the post-check
 * completion so callers never act on a stale pre-auto-pick result.
 */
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

function assetLabel(asset: HotSeatDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

function movePlayerHealth(
  state: HotSeatState,
  playerId: string,
  fromTeamId: string,
  toTeamId: string,
): void {
  const fromHealth = state.season.health[fromTeamId];
  const entry = fromHealth?.players[playerId];
  if (fromHealth !== undefined) {
    fromHealth.players = Object.fromEntries(
      Object.entries(fromHealth.players).filter(([entryId]) => entryId !== playerId),
    );
  }
  let toHealth = state.season.health[toTeamId];
  if (toHealth === undefined) {
    toHealth = { teamId: toTeamId as FranchiseId, players: {}, trainingLoad: 20 };
    state.season.health[toTeamId] = toHealth;
  }
  if (entry !== undefined && toHealth.players[playerId] === undefined) {
    toHealth.players[playerId] = entry;
  }
}

function applyTradeMutation(
  next: HotSeatState,
  proposal: TradeProposal,
  evaluationTeams: ReturnType<typeof evaluateTradeProposal>['teams'],
): string | null {
  proposal.sides.forEach((side, sideIndex) => {
    const destination = proposal.sides[tradeDestinationIndex(proposal.sides.length, sideIndex)];
    if (destination === undefined) return;
    for (const playerId of side.playerIds) {
      const player = next.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      movePlayerHealth(next, playerId, side.teamId, destination.teamId);
      player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
      player.teamId = destination.teamId;
    }
    for (const assetId of side.assetIds) {
      const asset = next.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = destination.teamId;
    }
  });
  let createdNote: string | null = null;
  const userSideIndex = proposal.sides.findIndex((side) => side.teamId === next.userTeamId);
  if (userSideIndex >= 0) {
    const userSide = proposal.sides[userSideIndex];
    const partnerSides = proposal.sides.filter((side) => side.teamId !== next.userTeamId);
    const partnerSide = partnerSides[0];
    if (userSide !== undefined && partnerSide !== undefined) {
      const userTeam = next.teams.find((team) => team.teamId === next.userTeamId);
      const partnerTeam = next.teams.find((team) => team.teamId === partnerSide.teamId);
      if (userTeam !== undefined && partnerTeam !== undefined) {
        const incomingRefs = tradeIncomingRefs(proposal, userSideIndex);
        const userEval = evaluationTeams.find((entry) => entry.teamId === next.userTeamId);
        const playerName = (id: string): string =>
          next.players.find((player) => player.playerId === id)?.displayName ?? id;
        const outgoingNames = userSide.playerIds.map(playerName).slice(0, 15);
        const incomingNames = [...incomingRefs.playerIds].map(playerName).slice(0, 15);
        const outgoingAssets = userSide.assetIds
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel)
          .slice(0, 15);
        const incomingAssets = [...incomingRefs.assetIds]
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel)
          .slice(0, 15);
        const netValueGain = userEval?.netGain ?? 0;
        const entryId = hotSeatLedgerEntryId(
          next.runSeed,
          'trade',
          next.seasonYear,
          `${String(next.revision + 1)}:${next.userTeamId}:${String(outgoingNames.length)}:${String(incomingNames.length)}:${partnerSides.map((side) => side.teamId).join('+')}`,
        );
        const incomingSummary = describeTradePieces(
          incomingNames,
          incomingAssets,
          'no players or picks',
        );
        const outgoingSummary = describeTradePieces(
          outgoingNames,
          outgoingAssets,
          'no players or picks',
        );
        const partnerNames = partnerSides
          .map(
            (side) =>
              next.teams.find((team) => team.teamId === side.teamId)?.displayName ?? side.teamId,
          )
          .join(' + ');
        const rawNote = `${userTeam.displayName} traded with ${partnerNames}: got ${incomingSummary}; sent ${outgoingSummary}.`;
        const note = rawNote.length <= 320 ? rawNote : `${rawNote.slice(0, 319)}…`;
        createdNote = note;
        next.gmLedger.push({
          kind: 'trade',
          entryId,
          seasonKey: next.seasonKey,
          partnerTeamId: partnerTeam.teamId,
          partnerTeamName: partnerNames.slice(0, 96),
          outgoingPlayerNames: outgoingNames,
          incomingPlayerNames: incomingNames,
          outgoingAssetLabels: outgoingAssets,
          incomingAssetLabels: incomingAssets,
          netValueGain,
          note,
        });
      }
    }
  }
  syncHotSeatCoaching(next);
  return createdNote;
}

export function executeHotSeatTrade(
  next: HotSeatState,
  proposal: TradeProposal,
):
  | { ok: true; summary: string; notes: string[] }
  | { ok: false; rejection: HotSeatCommandRejection } {
  const verdict = hotSeatTradeVerdict(next, proposal);
  if (verdict.rejection !== null) {
    return { ok: false, rejection: verdict.rejection };
  }
  const partnerNames = proposal.sides
    .filter((side) => side.teamId !== next.userTeamId)
    .map(
      (side) => next.teams.find((team) => team.teamId === side.teamId)?.displayName ?? side.teamId,
    )
    .join(' + ');
  const partnerName = partnerNames === '' ? 'Partner' : partnerNames;
  const index = toTradeLeagueIndex(next);
  const proposalEval = evaluateTradeProposal(index, proposal);
  const note = applyTradeMutation(next, proposal, proposalEval.teams);
  // Executing the exact package a rival pitched settles that inbox offer.
  const executedKey = proposalSidesKey(proposal);
  for (const offer of next.incomingTradeOffers) {
    if (offer.status === 'pending' && proposalSidesKey(offer.proposal) === executedKey) {
      offer.status = 'accepted';
      offer.resolvedSlot =
        next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
    }
  }
  return {
    ok: true,
    summary: `Executed trade with ${partnerName}.`,
    notes: note === null ? [] : [note],
  };
}

function proposalSidesKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides
      .map((side) => ({
        teamId: side.teamId,
        playerIds: [...side.playerIds].sort(),
        assetIds: [...side.assetIds].sort(),
      }))
      .sort((left, right) => compareIds(left.teamId, right.teamId)),
  );
}

type TradeDispatchOutcome =
  | { ok: true; summary: string; notes: string[] }
  | { ok: false; rejection: HotSeatCommandRejection };

function pendingOffseasonOfferIds(next: HotSeatState): Set<string> {
  return new Set(
    next.incomingTradeOffers
      .filter((offer) => offer.status === 'pending' && offer.marketWindow === 'offseason')
      .map((offer) => offer.offerId),
  );
}

/**
 * True when this dispatch created a brand-new live offseason offer. The
 * phase must not auto-exit past a just-created offer: it would lapse in
 * the same command that created it, before the user could ever act. A
 * later explicit advance (offer already in the before-set) forfeits it.
 */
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

const LIVE_OFFSEASON_OFFER_NOTE =
  'A rival offseason offer just landed and is live in the Trade Room — answer it there, then advance again to close the offseason.';

/**
 * The completed offseason session, if any. After a live-offer hold the
 * session is already complete, so a re-advance must close the phase from
 * the recorded counts instead of re-running free agency or AI trades
 * (the step/day runners throw on a completed session).
 */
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
): { ok: true; summary: string; notes: string[] } {
  const holdForNewOffer = hasNewLiveOffseasonOffer(next, beforeOffseasonOffers);
  if (!holdForNewOffer) next.phase = 'progression-and-retirements';
  return {
    ok: true,
    summary: `Offseason complete: ${counted(completed.signings.length, 'signing')}, ${counted(completed.optionDecisions.length, 'option decision')}.`,
    notes: holdForNewOffer
      ? [LIVE_OFFSEASON_OFFER_NOTE]
      : ['Phase is now progression-and-retirements.'],
  };
}

function respondToIncomingOffer(
  next: HotSeatState,
  offerId: string,
  action: 'accept' | 'decline',
): TradeDispatchOutcome {
  expireHotSeatIncomingOffers(next);
  const offer = next.incomingTradeOffers.find((entry) => entry.offerId === offerId);
  if (offer === undefined) {
    return {
      ok: false,
      rejection: { code: 'incoming-offer-not-found', message: `No incoming offer ${offerId}.` },
    };
  }
  if (offer.status !== 'pending' || isHotSeatIncomingOfferExpired(next, offer)) {
    return {
      ok: false,
      rejection: {
        code: 'incoming-offer-expired',
        message: `${offer.partnerTeamName}'s offer is no longer live.`,
      },
    };
  }
  if (action === 'decline') {
    offer.status = 'declined';
    offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
    return {
      ok: true,
      summary: `Declined ${offer.partnerTeamName}'s offer.`,
      notes: ['The package is off the table; rival GMs may call again when the market moves.'],
    };
  }
  const executed = executeHotSeatTrade(next, offer.proposal);
  if (!executed.ok) return executed;
  offer.status = 'accepted';
  offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
  return {
    ok: true,
    summary: `Accepted ${offer.partnerTeamName}'s offer.`,
    notes: executed.notes,
  };
}

function editIncomingOffer(
  next: HotSeatState,
  offerId: string,
  proposal: TradeProposal,
): TradeDispatchOutcome {
  expireHotSeatIncomingOffers(next);
  const offer = next.incomingTradeOffers.find((entry) => entry.offerId === offerId);
  if (offer === undefined) {
    return {
      ok: false,
      rejection: { code: 'incoming-offer-not-found', message: `No incoming offer ${offerId}.` },
    };
  }
  if (offer.status !== 'pending' || isHotSeatIncomingOfferExpired(next, offer)) {
    return {
      ok: false,
      rejection: {
        code: 'incoming-offer-expired',
        message: `${offer.partnerTeamName}'s offer is no longer live.`,
      },
    };
  }
  if (!proposal.sides.some((side) => side.teamId === next.userTeamId)) {
    return {
      ok: false,
      rejection: {
        code: 'trade-invalid',
        message: 'Edited package must include your team.',
      },
    };
  }
  const verdict = hotSeatTradeVerdict(next, proposal);
  if (!verdict.executable) {
    return {
      ok: false,
      rejection: verdict.rejection ?? {
        code: 'trade-rejected',
        message: `${offer.partnerTeamName} rejected the edited package.`,
      },
    };
  }
  const executed = executeHotSeatTrade(next, proposal);
  if (!executed.ok) return executed;
  offer.proposal = proposal;
  offer.edited = true;
  offer.status = 'accepted';
  offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
  return {
    ok: true,
    summary: `Counter accepted: executed edited deal with ${offer.partnerTeamName}.`,
    notes: executed.notes,
  };
}

function dispatchCommand(
  next: HotSeatState,
  command: HotSeatCommand,
  env: HotSeatCommandEnvironment,
):
  | { ok: true; summary: string; notes: string[]; playback?: HotSeatGamePlayback | null }
  | { ok: false; rejection: HotSeatCommandRejection } {
  switch (command.type) {
    case 'advance-hot-seat-regular': {
      if (next.phase !== 'regular-season') {
        return { ok: false, rejection: phaseError(command, 'regular-season', next.phase) };
      }
      const simulated = advanceHotSeatRegular(next, command.slots, env.profile, env.context, {
        record: command.record === true,
        pauseForNewOffers: command.pauseForNewOffers === true,
      });
      return {
        ok: true,
        summary: `Your team played ${counted(simulated.userGamesSimulated, 'game')}.`,
        notes: [`Phase is now ${next.phase}.`],
        playback: simulated.playback,
      };
    }
    case 'advance-hot-seat-playoffs': {
      if (next.phase !== 'playoffs') {
        return { ok: false, rejection: phaseError(command, 'playoffs', next.phase) };
      }
      const advanced = advanceHotSeatPlayoffs(next, env.profile, env.context, {
        ...(command.maxGames === undefined ? {} : { maxGames: command.maxGames }),
        ...(command.finish === undefined ? {} : { finish: command.finish }),
        record: command.record === true,
      });
      const playback = advanced.playback;
      const playoffNote =
        advanced.userGamesSimulated > 0
          ? `Your team played ${counted(advanced.userGamesSimulated, 'playoff game', 'playoff games')}.`
          : `Simulated ${counted(advanced.gamesSimulated, 'playoff game', 'playoff games')}.`;
      if (advanced.championReached) {
        next.phase = 'lottery-and-draft';
        if (next.status === 'continued') {
          return {
            ok: true,
            playback,
            summary: `Playoffs complete; champion ${next.playoffs?.championTeamId ?? 'unknown'} (ungraded).`,
            notes: [
              playoffNote,
              'Scored outcome remains frozen; no owner review in continued play.',
            ],
          };
        }
        const assessed = applyHotSeatPostseasonAssessment(next);
        if (assessed.fired) {
          return {
            ok: true,
            playback,
            summary: `Playoffs complete; champion ${next.playoffs?.championTeamId ?? 'unknown'}. Owner review: ${assessed.assessment.headline} — fired.`,
            notes: [
              playoffNote,
              `Seat review: ${assessed.assessment.expectationLabel} — ${assessed.assessment.summary}`,
              'Scored outcome frozen; continue ungraded from this offseason if desired.',
            ],
          };
        }
        if (
          next.header.scenarioId !== undefined &&
          assessed.assessment.seasonIndex >= next.header.clockYears
        ) {
          if (!next.history.some((entry) => entry.seasonKey === next.seasonKey)) {
            archiveHotSeatSeason(next);
          }
          freezeCompletedHotSeatOutcome(next, assessed.assessment);
          return {
            ok: true,
            playback,
            summary: `Playoffs complete; champion ${next.playoffs?.championTeamId ?? 'unknown'}. Owner review: ${assessed.assessment.grade} (${assessed.assessment.seatStatus}). Final season archived; scored outcome frozen.`,
            notes: [
              playoffNote,
              `Seat review: ${assessed.assessment.expectationLabel} — ${assessed.assessment.summary}`,
              `Final ${next.seasonKey} roster, mandate, financials, and grade frozen before the offseason.`,
            ],
          };
        }
        return {
          ok: true,
          playback,
          summary: `Playoffs complete; champion ${next.playoffs?.championTeamId ?? 'unknown'}. Owner review: ${assessed.assessment.grade} (${assessed.assessment.seatStatus}).`,
          notes: [
            playoffNote,
            `Seat review: ${assessed.assessment.expectationLabel} — ${assessed.assessment.summary}`,
          ],
        };
      }
      return {
        ok: true,
        playback,
        summary:
          advanced.userGamesSimulated > 0
            ? `Advanced the playoffs — your team played ${counted(advanced.userGamesSimulated, 'game')}.`
            : `Advanced the playoffs (${counted(advanced.gamesSimulated, 'game')}).`,
        notes: [],
      };
    }
    case 'run-hot-seat-draft': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      ensureHotSeatDraftStarted(next);
      try {
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: true,
            summary: 'Draft already complete; advancing to the offseason.',
            notes: ['Draft complete; phase is now options-extensions-fa.'],
          };
        }
        const result = runHotSeatDraft(next, env.historicalCatalog);
        const completed = transitionIfDraftComplete(next, env.historicalCatalog);
        return {
          ok: true,
          summary: `Drafted ${counted(result.picksMade, 'prospect')}.`,
          notes: completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'draft-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Draft failed.',
          },
        };
      }
    }
    case 'make-hot-seat-draft-pick': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      ensureHotSeatDraftStarted(next);
      const draft = next.draft;
      let autoRevealed = false;
      if (draft !== null && draft.lotteryRevealCount < draft.lottery.reveal.length) {
        draft.lotteryRevealCount = draft.lottery.reveal.length;
        autoRevealed = true;
      }
      try {
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: true,
            summary: 'Draft already complete; advancing to the offseason.',
            notes: ['Draft complete; phase is now options-extensions-fa.'],
          };
        }
        const result = makeHotSeatDraftPick(next, command.prospectId, env.historicalCatalog);
        let autoPicks = 0;
        if (!result.completed) {
          const simulated = simulateHotSeatDraftPicks(next, env.historicalCatalog);
          autoPicks = simulated.picksMade;
        }
        // Completion must be read from the state after the auto picks:
        // the manual pick's own result predates them (e.g. user pick #58
        // followed by CPU #59/#60 completing the draft).
        const completed = transitionIfDraftComplete(next, env.historicalCatalog);
        return {
          ok: true,
          summary: `Selected ${result.result.prospectName} at pick #${String(result.result.pickNumber)}.`,
          notes: [
            ...(autoRevealed ? ['Lottery auto-revealed to complete the legacy pick command.'] : []),
            ...(autoPicks > 0
              ? [`Simulated ${counted(autoPicks, 'AI pick')} to the next user turn.`]
              : []),
            ...(completed ? ['Draft complete; phase is now options-extensions-fa.'] : []),
          ],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'draft-pick-invalid',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Draft pick failed.',
          },
        };
      }
    }
    case 'reveal-hot-seat-lottery': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      try {
        ensureHotSeatDraftStarted(next);
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: true,
            summary: 'Draft already complete; advancing to the offseason.',
            notes: ['Draft complete; phase is now options-extensions-fa.'],
          };
        }
        const revealed = revealHotSeatLottery(next, command.entries);
        return {
          ok: true,
          summary: `Revealed ${String(revealed.newlyRevealed)} lottery entr${revealed.newlyRevealed === 1 ? 'y' : 'ies'} (${String(revealed.revealed)}/${String(revealed.total)}).`,
          notes: revealed.fullyRevealed ? ['Lottery fully revealed; draft board is open.'] : [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'lottery-reveal-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Reveal failed.',
          },
        };
      }
    }
    case 'scout-hot-seat-prospect': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      try {
        ensureHotSeatDraftStarted(next);
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: true,
            summary: 'Draft already complete; advancing to the offseason.',
            notes: ['Draft complete; phase is now options-extensions-fa.'],
          };
        }
        const scouted = scoutHotSeatProspect(next, command.prospectId, env.historicalCatalog);
        return {
          ok: true,
          summary: `Full workout completed for ${command.prospectId} (${String(scouted.workoutsUsed)} used, ${String(scouted.workoutsRemaining)} left).`,
          notes: [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'scouting-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Scouting failed.',
          },
        };
      }
    }
    case 'simulate-hot-seat-draft-picks': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      try {
        ensureHotSeatDraftStarted(next);
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: true,
            summary: 'Draft already complete; advancing to the offseason.',
            notes: ['Draft complete; phase is now options-extensions-fa.'],
          };
        }
        const result = simulateHotSeatDraftPicks(next, env.historicalCatalog);
        const completed = transitionIfDraftComplete(next, env.historicalCatalog);
        return {
          ok: true,
          summary: completed
            ? `Simulated ${counted(result.picksMade, 'pick')}; draft complete.`
            : result.userOnClock
              ? `Simulated ${counted(result.picksMade, 'pick')}; you are on the clock.`
              : `Simulated ${counted(result.picksMade, 'pick')}.`,
          notes: completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'draft-simulation-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Draft simulation failed.',
          },
        };
      }
    }
    case 'execute-hot-seat-draft-trade': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      try {
        ensureHotSeatDraftStarted(next);
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          return {
            ok: false,
            rejection: {
              code: 'draft-complete',
              message: 'The draft is complete; use the regular trade room in the offseason.',
            },
          };
        }
        const traded = executeHotSeatDraftTrade(next, command.proposal);
        return { ok: true, summary: traded.summary, notes: [] };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'draft-trade-rejected',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Draft-night trade failed.',
          },
        };
      }
    }
    case 'invite-hot-seat-summer-league': {
      if (next.phase !== 'lottery-and-draft' && next.phase !== 'options-extensions-fa') {
        return {
          ok: false,
          rejection: phaseError(command, 'lottery-and-draft or options-extensions-fa', next.phase),
        };
      }
      try {
        ensureHotSeatDraftStarted(next);
        const invited = inviteHotSeatSummerLeague(next, command.prospectId, env.historicalCatalog);
        return {
          ok: true,
          summary: `${invited.line.displayName} invited to summer league (${String(invited.line.pointsPerGame)} pts/g).`,
          notes: [invited.line.note, `${String(invited.invitesRemaining)} invites left.`],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'summer-league-invite-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Summer-league invite failed.',
          },
        };
      }
    }
    case 'sign-hot-seat-udfa': {
      if (next.phase !== 'lottery-and-draft' && next.phase !== 'options-extensions-fa') {
        return {
          ok: false,
          rejection: phaseError(command, 'lottery-and-draft or options-extensions-fa', next.phase),
        };
      }
      try {
        ensureHotSeatDraftStarted(next);
        if (transitionIfDraftComplete(next, env.historicalCatalog)) {
          next.phase = 'options-extensions-fa';
        }
        const signed = signHotSeatUdfa(next, command.prospectId, env.historicalCatalog, {
          contractKind: command.contractKind ?? 'standard',
        });
        const money = (dollars: number): string => `$${(dollars / 1_000_000).toFixed(1)}M`;
        return {
          ok: true,
          summary: `Signed UDFA ${signed.player.displayName} (${String(signed.player.summaryRatings.overallRating)} OVR) to a ${signed.contractKind === 'two-way' ? 'two-way' : 'standard minimum'} deal (${money(signed.player.contract.salaryDollars)}/yr).`,
          notes:
            signed.contractKind === 'two-way'
              ? ['Two-way deal — counts against the 50-game two-way limit once the season starts.']
              : ['Veteran-minimum deal at this season\u2019s applicable minimum.'],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'udfa-signing-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'UDFA signing failed.',
          },
        };
      }
    }
    case 'advance-hot-seat-offseason': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
        const alreadyCompleted = next.offseason?.completed === true;
        const hadLiveOffseasonOffer = hotSeatHasLiveOffseasonOffer(next);
        const hasActiveSession =
          next.offseason !== null &&
          !next.offseason.completed &&
          next.offseason.stage !== 'completed';
        const result =
          alreadyCompleted && next.offseason !== null
            ? {
                signingCount: next.offseason.signings.length,
                optionDecisionCount: next.offseason.optionDecisions.length,
                extensionCount: next.offseason.extensions.length,
                unsignedCount: next.offseason.unsignedPlayerIds.length,
              }
            : hasActiveSession
              ? autoCompleteHotSeatOffseason(next)
              : advanceHotSeatOffseason(next);
        const holdForNewOffer = hasNewLiveOffseasonOffer(next, beforeOffseasonOffers);
        if (!holdForNewOffer) {
          next.phase = 'progression-and-retirements';
        }
        return {
          ok: true,
          summary: `Offseason complete: ${counted(result.signingCount, 'signing')}, ${counted(result.optionDecisionCount, 'option decision')}.`,
          notes: holdForNewOffer
            ? [LIVE_OFFSEASON_OFFER_NOTE]
            : [
                'Phase is now progression-and-retirements.',
                ...(alreadyCompleted && hadLiveOffseasonOffer
                  ? ['Any unanswered offseason offers have lapsed with the window.']
                  : []),
              ],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'offseason-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Offseason failed.',
          },
        };
      }
    }
    case 'start-hot-seat-offseason': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      if (next.offseason !== null) {
        return {
          ok: false,
          rejection: {
            code: 'offseason-already-started',
            message: 'The offseason session has already been started.',
          },
        };
      }
      const session = startHotSeatOffseason(next);
      return {
        ok: true,
        summary: `Offseason opened: ${counted(session.pendingOptions.length, 'pending option')}, ${counted(session.freeAgents.length, 'free agent')}.`,
        notes:
          session.pendingOptions.length > 0
            ? ['Resolve your pending team options before free agency opens.']
            : [],
      };
    }
    case 'decide-hot-seat-option': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const decided = decideHotSeatOption(next, command.playerId, command.exercise);
        return {
          ok: true,
          summary: `${decided.exercised ? 'Exercised' : 'Declined'} ${decided.playerName}'s team option.`,
          notes: [
            decided.remainingOptions > 0
              ? `${counted(decided.remainingOptions, 'option decision')} remaining.`
              : 'All team options resolved.',
          ],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'option-decision-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Option decision failed.',
          },
        };
      }
    }
    case 'offer-hot-seat-extension': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const offered = offerHotSeatExtension(
          next,
          command.playerId,
          command.salaryDollars,
          command.yearsRemaining,
        );
        return {
          ok: true,
          summary: `${offered.playerName} ${offered.extension.accepted ? 'accepted' : 'refused'} the extension offer.`,
          notes: [offered.extension.reason],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'extension-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Extension failed.',
          },
        };
      }
    }
    case 'submit-hot-seat-free-agent-bid': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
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
        return {
          ok: true,
          summary: `Bid submitted in ${result.wave} (interest: ${result.interest.interestLabel}, ${result.interest.interestScore.toFixed(1)}).`,
          notes: [result.interest.summary],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'free-agent-bid-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Free-agent bid failed.',
          },
        };
      }
    }
    case 'withdraw-hot-seat-free-agent-bid': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      const result = withdrawHotSeatFreeAgentBid(next, command.playerId);
      if (!result.withdrawn) {
        return {
          ok: false,
          rejection: {
            code: 'bid-not-found',
            message: `No active free-agent bid for ${command.playerId}.`,
          },
        };
      }
      return { ok: true, summary: 'Withdrew the free-agent bid.', notes: [] };
    }
    case 'meet-hot-seat-free-agent': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const meeting = meetHotSeatFreeAgent(next, command.playerId);
        return {
          ok: true,
          summary: `Met ${meeting.playerName}'s camp (meeting ${String(meeting.meetings)}).`,
          notes: [meeting.agentNote],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'agent-meeting-failed',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Agent meeting failed.',
          },
        };
      }
    }
    case 'advance-hot-seat-free-agency-day': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
        const completed = completedOffseason(next);
        if (completed !== null) {
          return offseasonCompleteOutcome(next, beforeOffseasonOffers, completed);
        }
        const result = advanceHotSeatFreeAgencyDay(next);
        const holdForNewOffer =
          result.completed && hasNewLiveOffseasonOffer(next, beforeOffseasonOffers);
        if (result.completed && !holdForNewOffer) next.phase = 'progression-and-retirements';
        return {
          ok: true,
          summary: `Day ${String(result.day)}: ${counted(result.signingCount, 'signing')} in ${result.wave}${result.waveCompleted ? ' — wave closed' : ''}${result.completed ? '; offseason complete.' : '.'}`,
          notes: holdForNewOffer
            ? [LIVE_OFFSEASON_OFFER_NOTE]
            : result.completed
              ? ['Phase is now progression-and-retirements.']
              : [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'free-agency-day-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Free-agency day failed.',
          },
        };
      }
    }
    case 'execute-hot-seat-sign-and-trade': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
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
        return {
          ok: true,
          summary: `Sign-and-trade complete: ${result.signing.displayName} joins your club.`,
          notes: [result.signing.reason],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'sign-and-trade-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Sign-and-trade failed.',
          },
        };
      }
    }
    case 'advance-hot-seat-offseason-step': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const beforeOffseasonOffers = pendingOffseasonOfferIds(next);
        const completed = completedOffseason(next);
        if (completed !== null) {
          return offseasonCompleteOutcome(next, beforeOffseasonOffers, completed);
        }
        const result = advanceHotSeatOffseasonStep(next);
        const holdForNewOffer =
          result.completed && hasNewLiveOffseasonOffer(next, beforeOffseasonOffers);
        if (result.completed && !holdForNewOffer) next.phase = 'progression-and-retirements';
        return {
          ok: true,
          summary:
            result.step === 'free-agency-opened'
              ? `Free agency opened${result.delegated ? ' (delegated)' : ''}.`
              : `${result.wave ?? 'Wave'} resolved: ${counted(result.signingCount ?? 0, 'signing')}${result.completed ? '; offseason complete.' : '.'}`,
          notes: holdForNewOffer
            ? [LIVE_OFFSEASON_OFFER_NOTE]
            : result.completed
              ? ['Phase is now progression-and-retirements.']
              : [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'offseason-step-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Offseason step failed.',
          },
        };
      }
    }
    case 'set-hot-seat-offseason-delegation': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        setHotSeatOffseasonDelegation(next, command.delegated);
        return {
          ok: true,
          summary: command.delegated
            ? 'Front-office delegation enabled for this offseason.'
            : 'Front-office delegation disabled.',
          notes: [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'delegation-failed',
            message:
              error instanceof Error ? error.message.slice(0, 320) : 'Delegation update failed.',
          },
        };
      }
    }
    case 'advance-hot-seat-progression': {
      if (next.phase !== 'progression-and-retirements') {
        return {
          ok: false,
          rejection: phaseError(command, 'progression-and-retirements', next.phase),
        };
      }
      const result = advanceHotSeatProgression(next);
      next.phase = 'next-season-setup';
      return {
        ok: true,
        summary: `Progressed ${counted(result.progressed, 'player')}; ${counted(result.retirements.length, 'retirement')}.`,
        notes: ['Phase is now next-season-setup.'],
      };
    }
    case 'advance-hot-seat-next-season': {
      if (next.phase !== 'next-season-setup') {
        return { ok: false, rejection: phaseError(command, 'next-season-setup', next.phase) };
      }
      const result = advanceHotSeatNextSeason(next);
      return {
        ok: true,
        summary: result.completed
          ? `Clock expired after ${result.archive.seasonKey}; scored outcome frozen.`
          : `Rolled into ${next.seasonKey}.`,
        notes: [
          result.archive.championTeamId === null
            ? `${result.archive.seasonKey}: champion none`
            : `${result.archive.seasonKey}: champion ${result.archive.championTeamName ?? result.archive.championTeamId}`,
          ...(result.completed ? ['Continue ungraded with continue-hot-seat-run if desired.'] : []),
        ],
      };
    }
    case 'execute-hot-seat-trade':
      return executeHotSeatTrade(next, command.proposal);
    case 'respond-hot-seat-incoming-offer':
      return respondToIncomingOffer(next, command.offerId, command.action);
    case 'edit-hot-seat-incoming-offer':
      return editIncomingOffer(next, command.offerId, command.proposal);
    case 'continue-hot-seat-run': {
      if (next.status === 'active' || next.status === 'continued') {
        return {
          ok: false,
          rejection: {
            code: 'run-not-finished',
            message: 'Continue is only available after a run is completed or fired.',
          },
        };
      }
      const continued = continueHotSeatRunState(next);
      return {
        ok: true,
        summary: continued.rolledSeason
          ? `Continuing ungraded in ${next.seasonKey}.`
          : `Continuing ungraded from the ${next.seasonKey} offseason.`,
        notes: ['The scored outcome stays frozen; continued seasons are ungraded.'],
      };
    }
    case 'set-hot-seat-rotation': {
      const roster = next.players.filter((player) => player.teamId === next.userTeamId);
      const rosterIds = new Set(roster.map((player) => player.playerId as string));
      if (command.startingFive === null) {
        delete next.coaching.startingFive;
      } else if (command.startingFive !== undefined) {
        for (const playerId of command.startingFive) {
          if (!rosterIds.has(playerId)) {
            return {
              ok: false,
              rejection: {
                code: 'rotation-invalid',
                message: `${playerId} is not on your roster.`,
              },
            };
          }
        }
        if (new Set(command.startingFive).size !== command.startingFive.length) {
          return {
            ok: false,
            rejection: {
              code: 'rotation-invalid',
              message: 'Starting five cannot repeat a player.',
            },
          };
        }
        next.coaching.startingFive = [...command.startingFive];
      }
      if (command.minuteTargets === null) {
        delete next.coaching.minuteTargets;
      } else if (command.minuteTargets !== undefined) {
        for (const playerId of Object.keys(command.minuteTargets)) {
          if (!rosterIds.has(playerId)) {
            return {
              ok: false,
              rejection: {
                code: 'rotation-invalid',
                message: `${playerId} is not on your roster.`,
              },
            };
          }
        }
        next.coaching.minuteTargets = { ...command.minuteTargets };
      }
      syncHotSeatCoaching(next);
      const total = Object.values(next.coaching.minuteTargets ?? {}).reduce(
        (sum, minutes) => sum + minutes,
        0,
      );
      return {
        ok: true,
        summary:
          command.minuteTargets === undefined
            ? command.startingFive === undefined
              ? 'Rotation updated.'
              : 'Starting five updated.'
            : `Rotation updated (${String(total)} targeted minutes).`,
        notes: [],
      };
    }
    case 'set-hot-seat-coaching': {
      if (command.developmentPlayerId !== undefined) {
        if (command.developmentPlayerId !== null) {
          const onRoster = next.players.some(
            (player) =>
              player.playerId === command.developmentPlayerId && player.teamId === next.userTeamId,
          );
          if (!onRoster) {
            return {
              ok: false,
              rejection: {
                code: 'coaching-invalid',
                message: `${command.developmentPlayerId} is not on your roster.`,
              },
            };
          }
          next.coaching.developmentPlayerId = command.developmentPlayerId;
        } else {
          delete next.coaching.developmentPlayerId;
        }
      }
      if (command.trainingIntensity !== undefined) {
        next.coaching.trainingIntensity = command.trainingIntensity;
      }
      if (command.trainingFocus !== undefined) {
        if (command.trainingFocus === null) delete next.coaching.trainingFocus;
        else next.coaching.trainingFocus = command.trainingFocus;
      }
      if (command.offseasonProgram !== undefined) {
        if (command.offseasonProgram === null) delete next.coaching.offseasonProgram;
        else next.coaching.offseasonProgram = command.offseasonProgram;
      }
      return {
        ok: true,
        summary: `Coaching updated${command.trainingIntensity === undefined ? '' : ` (${command.trainingIntensity} training)`}.`,
        notes: [
          ...(command.trainingFocus ? [`Training focus: ${command.trainingFocus}.`] : []),
          ...(command.offseasonProgram ? [`Offseason program: ${command.offseasonProgram}.`] : []),
        ],
      };
    }
    case 'set-hot-seat-health-settings': {
      const current = hotSeatHealthSettingsOf(next);
      const updated = {
        injuryFrequency: command.injuryFrequency ?? current.injuryFrequency,
        trainingStaffQuality: command.trainingStaffQuality ?? current.trainingStaffQuality,
      };
      next.healthSettings = updated;
      return {
        ok: true,
        summary: `Health settings updated (injury frequency ${String(updated.injuryFrequency)}%, ${staffQualityLabel(updated.trainingStaffQuality)} staff).`,
        notes: [
          `Injury frequency ${String(updated.injuryFrequency)}% (55% is the arcade-friendly default).`,
          `Training staff quality: ${staffQualityLabel(updated.trainingStaffQuality)}.`,
        ],
      };
    }
    case 'set-hot-seat-rest': {
      const player = next.players.find(
        (entry) => entry.playerId === command.playerId && entry.teamId === next.userTeamId,
      );
      if (player === undefined) {
        return {
          ok: false,
          rejection: {
            code: 'rest-invalid',
            message: `${command.playerId} is not on your roster.`,
          },
        };
      }
      let teamHealth = next.season.health[next.userTeamId];
      if (teamHealth === undefined) {
        teamHealth = { teamId: next.userTeamId, players: {}, trainingLoad: 20 };
        next.season.health[next.userTeamId] = teamHealth;
      }
      const entry =
        teamHealth.players[player.playerId] ?? emptyHotSeatPlayerHealth(player.playerId);
      teamHealth.players[player.playerId] = entry;
      if (command.restDays <= 0) {
        entry.restUntilDay = null;
        return {
          ok: true,
          summary: `Cleared rest days for ${player.displayName}.`,
          notes: [],
        };
      }
      const nextDay = nextUserGameDayOffset(next);
      if (nextDay === null) {
        return {
          ok: false,
          rejection: {
            code: 'rest-unavailable',
            message: 'Rest days can only be set during the regular season or playoffs.',
          },
        };
      }
      entry.restUntilDay = nextDay + command.restDays - 1;
      return {
        ok: true,
        summary: `${player.displayName} set to rest ${counted(command.restDays, 'day')} (starting game day ${String(nextDay)}).`,
        notes: [`Rest runs through day ${String(entry.restUntilDay)}.`],
      };
    }
    case 'waive-hot-seat-player': {
      const phaseMessage = rosterMovePhaseError(next);
      if (phaseMessage !== null) {
        return {
          ok: false,
          rejection: { code: 'roster-move-locked', message: phaseMessage },
        };
      }
      try {
        const outcome = waivePlayerFromTeam({
          state: next,
          teamId: next.userTeamId,
          playerId: command.playerId,
          negotiated: command.negotiated,
        });
        const money = (dollars: number): string => `$${(dollars / 1_000_000).toFixed(1)}M`;
        return {
          ok: true,
          summary: `${command.negotiated ? 'Bought out' : 'Waived'} ${outcome.playerName}: ${money(outcome.buyout.buyoutDollars)} dead money (${money(outcome.buyout.dueThisSeasonDollars)} due this season).`,
          notes: [
            `${outcome.playerName} is now an unsigned free agent and can be signed by any team.`,
          ],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'roster-move-invalid',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Waive failed.',
          },
        };
      }
    }
    case 'sign-hot-seat-free-agent': {
      const phaseMessage = rosterMovePhaseError(next);
      if (phaseMessage !== null) {
        return {
          ok: false,
          rejection: { code: 'roster-move-locked', message: phaseMessage },
        };
      }
      if (
        next.offseason !== null &&
        next.offseason.freeAgents.some(
          (fa) =>
            fa.player.playerId === command.playerId &&
            !next.offseason?.signings.some((signing) => signing.playerId === command.playerId),
        )
      ) {
        return {
          ok: false,
          rejection: {
            code: 'roster-move-invalid',
            message:
              'That player is on the offseason free-agent board; sign him through Free Agency.',
          },
        };
      }
      try {
        const outcome = signFreeAgentToTeam({
          state: next,
          teamId: next.userTeamId,
          playerId: command.playerId,
          contractKind: command.contractKind,
          years: command.years,
        });
        const money = (dollars: number): string => `$${(dollars / 1_000_000).toFixed(1)}M`;
        const summary =
          command.contractKind === 'ten-day'
            ? `Signed ${outcome.playerName} to a 10-day contract (${money(outcome.salaryDollars)}; expires after slot ${String(outcome.expiresAtSlot)}).`
            : command.contractKind === 'two-way'
              ? `Signed ${outcome.playerName} to a two-way contract (${money(outcome.salaryDollars)}).`
              : `Signed ${outcome.playerName} to a ${counted(outcome.yearsRemaining, 'year')} veteran-minimum deal (${money(outcome.salaryDollars)}/yr).`;
        return { ok: true, summary, notes: [] };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'roster-move-invalid',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Signing failed.',
          },
        };
      }
    }
    case 'convert-hot-seat-roster-slot': {
      const phaseMessage = rosterMovePhaseError(next);
      if (phaseMessage !== null) {
        return {
          ok: false,
          rejection: { code: 'roster-move-locked', message: phaseMessage },
        };
      }
      try {
        const outcome = convertRosterSlot({
          state: next,
          teamId: next.userTeamId,
          playerId: command.playerId,
          toSlot: command.toSlot,
        });
        return {
          ok: true,
          summary:
            command.toSlot === 'two-way'
              ? `Converted ${outcome.playerName} to a two-way slot.`
              : `Converted ${outcome.playerName} to a standard veteran-minimum deal.`,
          notes: [],
        };
      } catch (error) {
        return {
          ok: false,
          rejection: {
            code: 'roster-move-invalid',
            message: error instanceof Error ? error.message.slice(0, 320) : 'Conversion failed.',
          },
        };
      }
    }
  }
}

export function applyHotSeatCommand(
  state: HotSeatState,
  commandInput: HotSeatCommand,
  env: HotSeatCommandEnvironment,
): HotSeatCommandOutcome {
  const command = hotSeatCommandSchema.parse(commandInput);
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
  let outcome:
    | { ok: true; summary: string; notes: string[]; playback?: HotSeatGamePlayback | null }
    | { ok: false; rejection: HotSeatCommandRejection };
  try {
    outcome = dispatchCommand(next, command, env);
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
  // Every accepted command sweeps the trade clock: offers that lapsed
  // through a phase/season transition or went stale in ownership are
  // persisted expired so they can never revive in a later window.
  expireHotSeatIncomingOffers(next);
  next.revision = state.revision + 1;
  next.updatedAtIso = env.nowIso;
  syncHotSeatCoaching(next);
  const validated = hotSeatStateSchema.parse(next);
  return {
    state: validated,
    result: acceptedResult(
      state,
      validated,
      command,
      outcome.summary,
      outcome.notes,
      outcome.playback,
    ),
  };
}

export function hotSeatTradeOffersForPlayer(state: HotSeatState, playerId: string): TradeOffer[] {
  return hotSeatShopTradePlayer(state, playerId, { maxOffers: 5 });
}

export function hotSeatTradeOffersForUserBestPlayer(state: HotSeatState): TradeOffer[] {
  const player = state.players
    .filter((entry) => entry.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )[0];
  if (player === undefined) return [];
  return hotSeatTradeOffersForPlayer(state, player.playerId);
}

export function hotSeatTradeEvaluationForPartner(
  state: HotSeatState,
  proposal: TradeProposal,
  partnerTeamId: string,
) {
  const index = toTradeLeagueIndex(state);
  const partnerIndex = proposal.sides.findIndex((side) => side.teamId === partnerTeamId);
  const partnerSide = partnerIndex >= 0 ? proposal.sides[partnerIndex] : undefined;
  if (partnerSide === undefined || partnerIndex < 0) {
    return evaluateTeamTradeSide(
      index,
      partnerTeamId,
      { playerIds: [], assetIds: [] },
      {
        playerIds: [],
        assetIds: [],
      },
    );
  }
  return evaluateTeamTradeSide(index, partnerTeamId, tradeIncomingRefs(proposal, partnerIndex), {
    playerIds: partnerSide.playerIds,
    assetIds: partnerSide.assetIds,
  });
}

export function hotSeatCommandRejectionMessage(rejection: HotSeatCommandRejection): string {
  return `${rejection.code}: ${rejection.message}`;
}
