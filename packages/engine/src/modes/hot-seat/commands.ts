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
  type HotSeatState,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { evaluateTradeProposal, evaluateTeamTradeSide } from '../../trade/gm.ts';
import { validateTrade } from '../../trade/legality.ts';
import { shopTradePlayer } from '../../trade/finder.ts';
import type { TradeOffer } from '@hoop-rush/data-contracts';
import { toTradeLeagueIndex, toTradeLeagueSnapshot, toTradeGmAssignments } from './projections.ts';
import { advanceHotSeatRegular } from './phases/regular-season.ts';
import { advanceHotSeatPlayoffs } from './phases/playoffs.ts';
import {
  ensureHotSeatDraftStarted,
  makeHotSeatDraftPick,
  runHotSeatDraft,
  startHotSeatDraft,
} from './phases/draft.ts';
import { advanceHotSeatOffseason } from './phases/offseason.ts';
import { advanceHotSeatProgression } from './phases/progression.ts';
import { advanceHotSeatNextSeason } from './phases/next-season.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { syncHotSeatCoachingTiers } from './state.ts';
import { compareIds } from './util.ts';

export interface HotSeatCommandEnvironment {
  readonly nowIso: string;
  readonly profile: EraSimulationProfile;
  readonly context: EngineContext;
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
  });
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
): void {
  const [firstSide, secondSide] = proposal.sides;
  for (const [side, otherSide] of [
    [firstSide, secondSide],
    [secondSide, firstSide],
  ] as const) {
    for (const playerId of side.playerIds) {
      const player = next.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      movePlayerHealth(next, playerId, side.teamId, otherSide.teamId);
      player.teamId = otherSide.teamId;
    }
    for (const assetId of side.assetIds) {
      const asset = next.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = otherSide.teamId;
    }
  }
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
        const outgoingNames = userSide.playerIds.map(playerName);
        const incomingNames = partnerSide.playerIds.map(playerName);
        const outgoingAssets = userSide.assetIds
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel);
        const incomingAssets = partnerSide.assetIds
          .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
          .filter((asset): asset is HotSeatDraftAsset => asset !== undefined)
          .map(assetLabel);
        const netValueGain = userEval?.netGain ?? 0;
        const entryId = hotSeatLedgerEntryId(
          next.runSeed,
          'trade',
          next.seasonYear,
          `${String(next.revision + 1)}:${next.userTeamId}:${String(outgoingNames.length)}:${String(incomingNames.length)}:${partnerTeam.teamId}`,
        );
        next.gmLedger.push({
          kind: 'trade',
          entryId,
          seasonKey: next.seasonKey,
          partnerTeamId: partnerTeam.teamId,
          partnerTeamName: partnerTeam.displayName,
          outgoingPlayerNames: outgoingNames.slice(0, 10),
          incomingPlayerNames: incomingNames.slice(0, 10),
          outgoingAssetLabels: outgoingAssets.slice(0, 10),
          incomingAssetLabels: incomingAssets.slice(0, 10),
          netValueGain,
          note: `${userTeam.displayName} traded with ${partnerTeam.displayName}: got ${incomingNames.join(', ') || incomingAssets.join(', ') || 'assets'}; sent ${outgoingNames.join(', ') || outgoingAssets.join(', ') || 'assets'}.`.slice(
            0,
            320,
          ),
        });
      }
    }
  }
  syncHotSeatCoachingTiers(next);
}

export function executeHotSeatTrade(
  next: HotSeatState,
  proposal: TradeProposal,
):
  | { ok: true; summary: string; notes: string[] }
  | { ok: false; rejection: HotSeatCommandRejection } {
  if (next.phase === 'regular-season') {
    if (next.season.completedRegularSlots >= next.header.tradeDeadlineSlot) {
      return {
        ok: false,
        rejection: {
          code: 'trade-deadline-passed',
          message: `Trade deadline passed at slot ${String(next.header.tradeDeadlineSlot)}; trades reopen in the offseason.`,
        },
      };
    }
  } else if (next.phase !== 'options-extensions-fa') {
    return {
      ok: false,
      rejection: {
        code: 'trade-locked',
        message: `Trades are locked during ${next.phase}.`,
      },
    };
  }
  const snapshot = toTradeLeagueSnapshot(next);
  const legality = validateTrade(snapshot, proposal);
  if (!legality.legal) {
    return {
      ok: false,
      rejection: {
        code: 'trade-illegal',
        message: legality.violations[0]?.message.slice(0, 320) ?? 'Trade is not legal.',
      },
    };
  }
  const index = toTradeLeagueIndex(next);
  const proposalEval = evaluateTradeProposal(index, proposal);
  const userInvolved = proposal.sides.some((side) => side.teamId === next.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== next.userTeamId);
  if (partnerSide === undefined) {
    return {
      ok: false,
      rejection: { code: 'trade-invalid', message: 'Trade needs two teams.' },
    };
  }
  const partnerAccepted = proposalEval.teams.find(
    (entry) => entry.teamId === partnerSide.teamId,
  )?.accepted;
  if (!proposalEval.acceptedByAll && !(userInvolved && partnerAccepted === true)) {
    const veto = proposalEval.teams.flatMap((entry) => entry.vetoes)[0];
    return {
      ok: false,
      rejection: {
        code: 'trade-rejected',
        message: (veto ?? `${partnerSide.teamId} rejected the trade package.`).slice(0, 320),
      },
    };
  }
  const rosterCounts = new Map<string, number>();
  for (const team of next.teams) {
    rosterCounts.set(
      team.teamId,
      next.players.filter((player) => player.teamId === team.teamId).length,
    );
  }
  for (const [side, otherSide] of [
    [proposal.sides[0], proposal.sides[1]],
    [proposal.sides[1], proposal.sides[0]],
  ] as const) {
    rosterCounts.set(
      side.teamId,
      (rosterCounts.get(side.teamId) ?? 0) - side.playerIds.length + otherSide.playerIds.length,
    );
  }
  for (const [teamId, count] of rosterCounts) {
    if (count < 5 || count > 12) {
      return {
        ok: false,
        rejection: {
          code: 'trade-roster-invalid',
          message: `Trade would leave ${teamId} with ${String(count)} players (needs 5-12).`,
        },
      };
    }
  }
  applyTradeMutation(next, proposal, proposalEval.teams);
  const partnerTeam = next.teams.find((team) => team.teamId === partnerSide.teamId);
  return {
    ok: true,
    summary: `Executed trade with ${partnerTeam?.displayName ?? partnerSide.teamId}.`,
    notes: [],
  };
}

function dispatchCommand(
  next: HotSeatState,
  command: HotSeatCommand,
  env: HotSeatCommandEnvironment,
):
  | { ok: true; summary: string; notes: string[] }
  | { ok: false; rejection: HotSeatCommandRejection } {
  switch (command.type) {
    case 'advance-hot-seat-regular': {
      if (next.phase !== 'regular-season') {
        return { ok: false, rejection: phaseError(command, 'regular-season', next.phase) };
      }
      const simulated = advanceHotSeatRegular(next, command.slots, env.profile, env.context);
      return {
        ok: true,
        summary: `Simulated ${String(simulated.simulatedSlots)} slot(s) (${String(simulated.gamesSimulated)} games).`,
        notes: [`Phase is now ${next.phase}.`],
      };
    }
    case 'advance-hot-seat-playoffs': {
      if (next.phase !== 'playoffs') {
        return { ok: false, rejection: phaseError(command, 'playoffs', next.phase) };
      }
      const advanced = advanceHotSeatPlayoffs(next, env.profile, env.context);
      if (advanced.championReached) {
        next.phase = 'lottery-and-draft';
        return {
          ok: true,
          summary: `Playoffs complete; champion ${next.playoffs?.championTeamId ?? 'unknown'}.`,
          notes: [`Simulated ${String(advanced.gamesSimulated)} playoff games.`],
        };
      }
      return {
        ok: true,
        summary: `Advanced playoffs (${String(advanced.gamesSimulated)} game(s)).`,
        notes: [],
      };
    }
    case 'run-hot-seat-draft': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      ensureHotSeatDraftStarted(next);
      const result = runHotSeatDraft(next);
      if (result.completed) next.phase = 'options-extensions-fa';
      return {
        ok: true,
        summary: `Drafted ${String(result.picksMade)} prospect(s).`,
        notes: result.completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
      };
    }
    case 'make-hot-seat-draft-pick': {
      if (next.phase !== 'lottery-and-draft') {
        return { ok: false, rejection: phaseError(command, 'lottery-and-draft', next.phase) };
      }
      ensureHotSeatDraftStarted(next);
      try {
        const result = makeHotSeatDraftPick(next, command.prospectId);
        if (result.completed) next.phase = 'options-extensions-fa';
        return {
          ok: true,
          summary: `Selected ${result.result.prospectName} at pick #${String(result.result.pickNumber)}.`,
          notes: result.completed ? ['Draft complete; phase is now options-extensions-fa.'] : [],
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
    case 'advance-hot-seat-offseason': {
      if (next.phase !== 'options-extensions-fa') {
        return { ok: false, rejection: phaseError(command, 'options-extensions-fa', next.phase) };
      }
      const result = advanceHotSeatOffseason(next);
      next.phase = 'progression-and-retirements';
      return {
        ok: true,
        summary: `Offseason complete: ${String(result.signingCount)} signing(s), ${String(result.optionDecisionCount)} option decision(s).`,
        notes: [`Phase is now progression-and-retirements.`],
      };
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
        summary: `Progressed ${String(result.progressed)} player(s); ${String(result.retirements.length)} retirement(s).`,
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
          ? `Clock expired after ${result.archive.seasonKey}; run complete.`
          : `Rolled into ${next.seasonKey}.`,
        notes: [
          result.archive.championTeamId === null
            ? `${result.archive.seasonKey}: champion none`
            : `${result.archive.seasonKey}: champion ${result.archive.championTeamName ?? result.archive.championTeamId}`,
        ],
      };
    }
    case 'execute-hot-seat-trade':
      return executeHotSeatTrade(next, command.proposal);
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
  if (state.status === 'completed') {
    return {
      state,
      result: rejectionResult(state, command, {
        code: 'run-completed',
        message: 'The Hot Seat clock has expired; no further commands are accepted.',
      }),
    };
  }
  const next = structuredClone(state);
  let outcome:
    | { ok: true; summary: string; notes: string[] }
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
  const validated = hotSeatStateSchema.parse(next);
  return {
    state: validated,
    result: acceptedResult(state, validated, command, outcome.summary, outcome.notes),
  };
}

export function hotSeatTradeOffersForPlayer(state: HotSeatState, playerId: string): TradeOffer[] {
  const index = toTradeLeagueIndex(state);
  return shopTradePlayer(index, state.userTeamId, playerId, { maxOffers: 5 });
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

void toTradeGmAssignments;
void startHotSeatDraft;
