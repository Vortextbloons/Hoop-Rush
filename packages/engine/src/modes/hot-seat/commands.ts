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
import { archiveHotSeatSeason } from './history.ts';
import { describeTradePieces } from './insights.ts';
import {
  advanceHotSeatOffseasonStep,
  autoCompleteHotSeatOffseason,
  decideHotSeatOption,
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
  makeHotSeatDraftPick,
  revealHotSeatLottery,
  runHotSeatDraft,
  scoutHotSeatProspect,
  simulateHotSeatDraftPicks,
} from './phases/draft.ts';
import { advanceHotSeatOffseason } from './phases/offseason.ts';
import { advanceHotSeatProgression } from './phases/progression.ts';
import { advanceHotSeatNextSeason, continueHotSeatRunState } from './phases/next-season.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { applyHotSeatPostseasonAssessment, freezeCompletedHotSeatOutcome } from './seat.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { syncHotSeatCoaching } from './state.ts';
import type { HotSeatHistoricalCatalog } from './scenarios/types.ts';
import { hotSeatShopTradePlayer, hotSeatTradeVerdict } from './trade-tools.ts';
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
  const [firstSide, secondSide] = proposal.sides;
  for (const [side, otherSide] of [
    [firstSide, secondSide],
    [secondSide, firstSide],
  ] as const) {
    for (const playerId of side.playerIds) {
      const player = next.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      movePlayerHealth(next, playerId, side.teamId, otherSide.teamId);
      player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
      player.teamId = otherSide.teamId;
    }
    for (const assetId of side.assetIds) {
      const asset = next.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = otherSide.teamId;
    }
  }
  let createdNote: string | null = null;
  const userSideIndex = proposal.sides.findIndex((side) => side.teamId === next.userTeamId);
  if (userSideIndex >= 0) {
    const userSide = proposal.sides[userSideIndex];
    const partnerSide = proposal.sides[1 - userSideIndex];
    if (userSide !== undefined && partnerSide !== undefined) {
      const userTeam = next.teams.find((team) => team.teamId === next.userTeamId);
      const partnerTeam = next.teams.find((team) => team.teamId === partnerSide.teamId);
      if (userTeam !== undefined && partnerTeam !== undefined) {
        const userEval = evaluationTeams.find((entry) => entry.teamId === next.userTeamId);
        const playerName = (id: string): string =>
          next.players.find((player) => player.playerId === id)?.displayName ?? id;
        const outgoingNames = userSide.playerIds.map(playerName).slice(0, 15);
        const incomingNames = partnerSide.playerIds.map(playerName).slice(0, 15);
        const outgoingAssets = userSide.assetIds
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel)
          .slice(0, 15);
        const incomingAssets = partnerSide.assetIds
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel)
          .slice(0, 15);
        const netValueGain = userEval?.netGain ?? 0;
        const entryId = hotSeatLedgerEntryId(
          next.runSeed,
          'trade',
          next.seasonYear,
          `${String(next.revision + 1)}:${next.userTeamId}:${String(outgoingNames.length)}:${String(incomingNames.length)}:${partnerTeam.teamId}`,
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
        const rawNote = `${userTeam.displayName} traded with ${partnerTeam.displayName}: got ${incomingSummary}; sent ${outgoingSummary}.`;
        const note = rawNote.length <= 320 ? rawNote : `${rawNote.slice(0, 319)}…`;
        createdNote = note;
        next.gmLedger.push({
          kind: 'trade',
          entryId,
          seasonKey: next.seasonKey,
          partnerTeamId: partnerTeam.teamId,
          partnerTeamName: partnerTeam.displayName,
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
  const partnerName =
    verdict.partnerTeamId === null
      ? 'Partner'
      : (next.teams.find((team) => team.teamId === verdict.partnerTeamId)?.displayName ??
        verdict.partnerTeamId);
  const index = toTradeLeagueIndex(next);
  const proposalEval = evaluateTradeProposal(index, proposal);
  const note = applyTradeMutation(next, proposal, proposalEval.teams);
  return {
    ok: true,
    summary: `Executed trade with ${partnerName}.`,
    notes: note === null ? [] : [note],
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
    case 'advance-hot-seat-offseason': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const hasActiveSession =
          next.offseason !== null &&
          !next.offseason.completed &&
          next.offseason.stage !== 'completed';
        const result = hasActiveSession
          ? autoCompleteHotSeatOffseason(next)
          : advanceHotSeatOffseason(next);
        next.phase = 'progression-and-retirements';
        return {
          ok: true,
          summary: `Offseason complete: ${counted(result.signingCount, 'signing')}, ${counted(result.optionDecisionCount, 'option decision')}.`,
          notes: [`Phase is now progression-and-retirements.`],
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
    case 'advance-hot-seat-offseason-step': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      try {
        const result = advanceHotSeatOffseasonStep(next);
        if (result.completed) next.phase = 'progression-and-retirements';
        return {
          ok: true,
          summary:
            result.step === 'free-agency-opened'
              ? `Free agency opened${result.delegated ? ' (delegated)' : ''}.`
              : `${result.wave ?? 'Wave'} resolved: ${counted(result.signingCount ?? 0, 'signing')}${result.completed ? '; offseason complete.' : '.'}`,
          notes: result.completed ? ['Phase is now progression-and-retirements.'] : [],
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
      return {
        ok: true,
        summary: `Coaching updated${command.trainingIntensity === undefined ? '' : ` (${command.trainingIntensity} training)`}.`,
        notes: [],
      };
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
  const [first, second] = proposal.sides;
  const partnerSide = first.teamId === partnerTeamId ? first : second;
  const otherSide = first.teamId === partnerTeamId ? second : first;
  return evaluateTeamTradeSide(
    index,
    partnerTeamId,
    { playerIds: otherSide.playerIds, assetIds: otherSide.assetIds },
    { playerIds: partnerSide.playerIds, assetIds: partnerSide.assetIds },
  );
}

export function hotSeatCommandRejectionMessage(rejection: HotSeatCommandRejection): string {
  return `${rejection.code}: ${rejection.message}`;
}
