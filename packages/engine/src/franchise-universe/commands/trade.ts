import type {
  FranchiseId,
  UniverseDraftAsset,
  UniverseCommandRejection,
  UniverseState,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { evaluateTradeProposal, evaluateTeamTradeSide } from '../../trade/gm.ts';
import { tradeDestinationIndex, tradeIncomingRefs } from '../../trade/legality.ts';
import { describeTradePieces } from '../insights.ts';
import { universePatienceAfterTeamMove } from '../patience.ts';
import { toTradeLeagueIndex } from '../projections.ts';
import { universeLedgerEntryId } from '../seeds.ts';
import { syncUniverseCoaching } from '../state.ts';
import { expireUniverseIncomingOffers, isUniverseIncomingOfferExpired } from '../trade-tools.ts';
import { _universeTradeVerdictWithIndex } from '../trade-verdict.ts';
import { compareIds } from '../util.ts';
import { ok, type CommandContext, type CommandHandlerResult } from './command-support.ts';

function assetLabel(asset: UniverseDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

function movePlayerHealth(
  state: UniverseState,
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
  next: UniverseState,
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
      player.starPatience = universePatienceAfterTeamMove(player.starPatience);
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
  if (userSideIndex < 0) {
    syncUniverseCoaching(next);
    return createdNote;
  }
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
        .filter((asset): asset is UniverseDraftAsset => asset !== undefined)
        .map(assetLabel)
        .slice(0, 15);
      const incomingAssets = [...incomingRefs.assetIds]
        .map((id) => next.draftAssets.find((asset) => asset.pickId === id))
        .filter((asset): asset is UniverseDraftAsset => asset !== undefined)
        .map(assetLabel)
        .slice(0, 15);
      const entryId = universeLedgerEntryId(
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
        netValueGain: userEval?.netGain ?? 0,
        note,
      });
    }
  }
  syncUniverseCoaching(next);
  return createdNote;
}

function executeUniverseTradeWithIndex(
  next: UniverseState,
  proposal: TradeProposal,
  index: ReturnType<typeof toTradeLeagueIndex>,
): CommandHandlerResult {
  const verdict = _universeTradeVerdictWithIndex(next, proposal, index);
  if (verdict.rejection !== null) return { ok: false, rejection: verdict.rejection };
  const partnerNames = proposal.sides
    .filter((side) => side.teamId !== next.userTeamId)
    .map(
      (side) => next.teams.find((team) => team.teamId === side.teamId)?.displayName ?? side.teamId,
    )
    .join(' + ');
  const partnerName = partnerNames === '' ? 'Partner' : partnerNames;
  const proposalEval = evaluateTradeProposal(index, proposal);
  const note = applyTradeMutation(next, proposal, proposalEval.teams);
  const executedKey = proposalSidesKey(proposal);
  for (const offer of next.incomingTradeOffers) {
    if (offer.status === 'pending' && proposalSidesKey(offer.proposal) === executedKey) {
      offer.status = 'accepted';
      offer.resolvedSlot =
        next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
    }
  }
  return ok(`Executed trade with ${partnerName}.`, note === null ? [] : [note]);
}

export function executeUniverseTrade(
  next: UniverseState,
  proposal: TradeProposal,
): CommandHandlerResult {
  return executeUniverseTradeWithIndex(next, proposal, toTradeLeagueIndex(next));
}

export function proposalSidesKey(proposal: TradeProposal): string {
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

type TradeDispatchOutcome = CommandHandlerResult;

function resolveIncomingOffer(
  next: UniverseState,
  offerId: string,
):
  | { readonly ok: true; readonly offer: UniverseState['incomingTradeOffers'][number] }
  | { readonly ok: false; readonly rejection: UniverseCommandRejection } {
  expireUniverseIncomingOffers(next);
  const offer = next.incomingTradeOffers.find((entry) => entry.offerId === offerId);
  if (offer === undefined) {
    return {
      ok: false,
      rejection: { code: 'incoming-offer-not-found', message: `No incoming offer ${offerId}.` },
    };
  }
  if (offer.status !== 'pending' || isUniverseIncomingOfferExpired(next, offer)) {
    return {
      ok: false,
      rejection: {
        code: 'incoming-offer-expired',
        message: `${offer.partnerTeamName}'s offer is no longer live.`,
      },
    };
  }
  return { ok: true, offer };
}

export function handleRespondIncomingOffer(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').UniverseCommand,
      { type: 'respond-hot-seat-incoming-offer' }
    >
  >,
): TradeDispatchOutcome {
  const { next, command } = ctx;
  const resolved = resolveIncomingOffer(next, command.offerId);
  if (!resolved.ok) return resolved;
  const { offer } = resolved;
  if (command.action === 'decline') {
    offer.status = 'declined';
    offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
    return ok(`Declined ${offer.partnerTeamName}'s offer.`, [
      'The package is off the table; rival GMs may call again when the market moves.',
    ]);
  }
  const executed = executeUniverseTrade(next, offer.proposal);
  if (!executed.ok) return executed;
  offer.status = 'accepted';
  offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
  return ok(`Accepted ${offer.partnerTeamName}'s offer.`, executed.notes);
}

export function handleEditIncomingOffer(
  ctx: CommandContext<
    Extract<
      import('@hoop-rush/data-contracts').UniverseCommand,
      { type: 'edit-hot-seat-incoming-offer' }
    >
  >,
): TradeDispatchOutcome {
  const { next, command } = ctx;
  const resolved = resolveIncomingOffer(next, command.offerId);
  if (!resolved.ok) return resolved;
  const { offer } = resolved;
  if (!command.proposal.sides.some((side) => side.teamId === next.userTeamId)) {
    return {
      ok: false,
      rejection: { code: 'trade-invalid', message: 'Edited package must include your team.' },
    };
  }
  const index = toTradeLeagueIndex(next);
  const verdict = _universeTradeVerdictWithIndex(next, command.proposal, index);
  if (!verdict.executable) {
    return {
      ok: false,
      rejection: verdict.rejection ?? {
        code: 'trade-rejected',
        message: `${offer.partnerTeamName} rejected the edited package.`,
      },
    };
  }
  const executed = executeUniverseTradeWithIndex(next, command.proposal, index);
  if (!executed.ok) return executed;
  offer.proposal = command.proposal;
  offer.edited = true;
  offer.status = 'accepted';
  offer.resolvedSlot = next.phase === 'regular-season' ? next.season.completedRegularSlots : null;
  return ok(
    `Counter accepted: executed edited deal with ${offer.partnerTeamName}.`,
    executed.notes,
  );
}

export function handleExecuteTrade(
  ctx: CommandContext<
    Extract<import('@hoop-rush/data-contracts').UniverseCommand, { type: 'execute-hot-seat-trade' }>
  >,
): TradeDispatchOutcome {
  return executeUniverseTrade(ctx.next, ctx.command.proposal);
}

export function universeTradeEvaluationForPartner(
  state: UniverseState,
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
      { playerIds: [], assetIds: [] },
    );
  }
  return evaluateTeamTradeSide(index, partnerTeamId, tradeIncomingRefs(proposal, partnerIndex), {
    playerIds: partnerSide.playerIds,
    assetIds: partnerSide.assetIds,
  });
}
