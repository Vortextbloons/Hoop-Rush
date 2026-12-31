import type {
  UniverseDraftAsset,
  UniverseDraftBoardEntry,
  UniversePlayer,
  PlayerId,
  Position,
} from '@hoop-rush/data-contracts';
import type {
  TradePieceOptionView,
  TradeVerdictView,
} from '#lib/components/basketball/trade/trade-view.ts';
import type { UniversePlayerFlavor } from './universe-flavor.js';
import { assetShortLabel, formatMoneyForScenario } from './universe-presentation.js';
import { playerTradePieceOf, type TradeAssetLine } from './universe-trade-pieces.ts';

export function draftAssetTradePieceOf(
  asset: UniverseDraftAsset,
  abbrOf: (id: string) => string,
  opts: {
    readonly tags?: readonly string[];
    readonly frozen?: boolean;
    readonly meta?: string;
    readonly locked?: boolean;
    readonly lockLabel?: string | null;
  } = {},
): TradePieceOptionView {
  const isSwap = asset.kind === 'swap';
  return {
    id: asset.pickId,
    kind: isSwap ? 'swap' : 'pick',
    group: isSwap ? 'swap' : 'pick',
    label: assetShortLabel(asset, abbrOf),
    meta: opts.meta ?? `${isSwap ? 'Pick swap' : 'Draft pick'} · ${asset.protection}`,
    overall: null,
    playerId: null,
    locked: opts.locked ?? false,
    lockLabel: opts.lockLabel ?? null,
    tags: opts.tags ?? [],
    frozen: opts.frozen ?? false,
    trailingLabel: isSwap ? `vs ${abbrOf(asset.counterpartyTeamId)}` : String(asset.draftYear),
    salaryDollars: 0,
    round: asset.round,
    draftYear: asset.draftYear,
  };
}

export interface DraftNightSlot {
  readonly pickId: string;
  readonly pickNumber: number;
  readonly round: number;
  readonly teamId: string;
  readonly originalTeamId: string;
}

/**
 * Draft-night pieces for one team, in the order the old draft builder showed
 * them: live picks still on the board, future picks, swaps (locked on draft
 * night), then players by overall. No-trade-clause players are locked.
 */
export type DraftTradeQuickFilter = 'all' | 'picks' | Position;

export interface DraftPickMarketEntry {
  readonly id: string;
  readonly source: 'live' | 'future';
  /** Team that currently owns the pick and would negotiate the deal. */
  readonly teamId: string;
  readonly originalTeamId: string;
  readonly pickNumber: number | null;
  readonly round: 1 | 2;
  readonly draftYear: number;
  readonly protection: string;
}

export interface DraftPickMarket {
  readonly live: readonly DraftPickMarketEntry[];
  readonly future: readonly DraftPickMarketEntry[];
}

/**
 * Every pick a team can realistically trade for on draft night: live slots
 * still on the board plus future first/second-rounders owned by rivals.
 * Frozen picks and swap rights stay out; the board already knows they can't
 * be moved. The user's own picks are excluded because they are what you send.
 */
export function draftPickMarketOf(input: {
  readonly userId: string;
  readonly draftYear: number;
  readonly remainingSlots: readonly DraftNightSlot[];
  readonly draftAssets: readonly UniverseDraftAsset[];
  readonly frozenAssetIds?: ReadonlySet<string>;
}): DraftPickMarket {
  const live: DraftPickMarketEntry[] = input.remainingSlots
    .filter((slot) => slot.teamId !== input.userId)
    .map((slot) => ({
      id: slot.pickId,
      source: 'live' as const,
      teamId: slot.teamId,
      originalTeamId: slot.originalTeamId,
      pickNumber: slot.pickNumber,
      round: slot.round === 2 ? (2 as const) : (1 as const),
      draftYear: input.draftYear,
      protection: 'unprotected',
    }))
    .sort((left, right) => (left.pickNumber ?? 0) - (right.pickNumber ?? 0));
  const future: DraftPickMarketEntry[] = input.draftAssets
    .filter(
      (asset): asset is Extract<(typeof input.draftAssets)[number], { kind: 'pick' }> =>
        asset.kind === 'pick' &&
        asset.ownerTeamId !== input.userId &&
        asset.draftYear > input.draftYear &&
        !(input.frozenAssetIds?.has(asset.pickId) ?? false),
    )
    .map((asset) => ({
      id: asset.pickId,
      source: 'future' as const,
      teamId: asset.ownerTeamId,
      originalTeamId: asset.originalTeamId,
      pickNumber: null,
      round: asset.round === 2 ? (2 as const) : (1 as const),
      draftYear: asset.draftYear,
      protection: asset.protection,
    }))
    .sort(
      (left, right) =>
        left.draftYear - right.draftYear ||
        left.round - right.round ||
        left.teamId.localeCompare(right.teamId) ||
        left.id.localeCompare(right.id),
    );
  return { live, future };
}

/** Quick filters for the two draft-night piece lists: everything, picks, or one position. */
export function filterDraftTradePieces(
  pieces: readonly TradePieceOptionView[],
  filter: DraftTradeQuickFilter,
): TradePieceOptionView[] {
  if (filter === 'all') return [...pieces];
  if (filter === 'picks') return pieces.filter((piece) => piece.kind !== 'player');
  return pieces.filter((piece) => piece.kind === 'player' && piece.meta.startsWith(`${filter} ·`));
}

/** Top available prospects at a position of need, for the draft-night pick market. */
export function draftProspectTargetsAtPosition(
  entries: readonly UniverseDraftBoardEntry[],
  position: DraftTradeQuickFilter,
  limit = 3,
): UniverseDraftBoardEntry[] {
  const matching = entries.filter(
    (entry) =>
      !entry.drafted &&
      (position === 'all' || (position !== 'picks' && entry.scouted.primaryPosition === position)),
  );
  return [...matching]
    .sort(
      (left, right) =>
        right.scouted.scoutedOverall - left.scouted.scoutedOverall ||
        right.scouted.ceilingOverall - left.scouted.ceilingOverall,
    )
    .slice(0, Math.max(0, limit));
}

export function draftNightPiecesForTeam(input: {
  readonly teamId: string;
  readonly draftYear: number;
  readonly remainingSlots: readonly DraftNightSlot[];
  readonly draftAssets: readonly UniverseDraftAsset[];
  readonly players: readonly UniversePlayer[];
  readonly abbrOf: (id: string) => string;
  readonly scenarioId: string | undefined;
  readonly flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
}): TradePieceOptionView[] {
  const live: TradePieceOptionView[] = input.remainingSlots
    .filter((slot) => slot.teamId === input.teamId)
    .map((slot) => ({
      id: slot.pickId,
      kind: 'live-pick' as const,
      group: 'live',
      label: `#${String(slot.pickNumber)} live pick`,
      meta: `Round ${String(slot.round)}${slot.originalTeamId !== slot.teamId ? ` · ${input.abbrOf(slot.originalTeamId)} pick` : ''}`,
      overall: null,
      playerId: null,
      locked: false,
      lockLabel: null,
      tags: [],
      frozen: false,
      trailingLabel: `R${String(slot.round)}`,
      salaryDollars: 0,
      round: slot.round === 2 ? 2 : 1,
      draftYear: input.draftYear,
    }));
  const future = input.draftAssets
    .filter(
      (asset) =>
        asset.ownerTeamId === input.teamId &&
        asset.kind === 'pick' &&
        asset.draftYear > input.draftYear,
    )
    .sort((left, right) => left.draftYear - right.draftYear || left.round - right.round)
    .map((asset) =>
      draftAssetTradePieceOf(asset, input.abbrOf, {
        meta: `${asset.protection} · ${String(asset.draftYear)}`,
      }),
    )
    .map((piece) => ({ ...piece, group: 'future' }));
  const swaps = input.draftAssets
    .filter(
      (asset) =>
        asset.ownerTeamId === input.teamId &&
        asset.kind === 'swap' &&
        asset.draftYear > input.draftYear,
    )
    .sort((left, right) => left.draftYear - right.draftYear)
    .map((asset) =>
      draftAssetTradePieceOf(asset, input.abbrOf, {
        meta: 'Swap rights stay put on draft night',
        locked: true,
        lockLabel: 'Swap locked',
      }),
    );
  const players = [...input.players]
    .filter((player) => player.teamId === input.teamId)
    .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)
    .map((player) => {
      const flavor = input.flavorByPlayerId?.get(player.playerId) ?? null;
      const piece = playerTradePieceOf(player, input.scenarioId);
      const locked = player.contract.noTradeClause === true;
      return {
        ...piece,
        meta: `${player.positions.primary}${flavor !== null ? ` · ${flavor.archetype}` : ''} · ${String(Math.round(player.summaryRatings.overallRating))} OVR · ${formatMoneyForScenario(player.contract.salaryDollars, input.scenarioId)}`,
        tags: flavor?.topTrait != null ? [flavor.topTrait] : piece.tags,
        locked,
        lockLabel: locked ? 'No-trade' : null,
      };
    });
  return [...live, ...future, ...swaps, ...players];
}

export function tradePieceLineOf(piece: TradePieceOptionView): TradeAssetLine {
  if (piece.kind === 'player') {
    return {
      kind: 'player',
      id: piece.id,
      playerId: piece.playerId,
      label: piece.label,
      meta: piece.meta,
      overall: piece.overall,
      tags: piece.tags,
      valueLabel: piece.valueLabel ?? null,
      statLine: piece.statLine ?? null,
      locked: piece.locked,
      lockLabel: piece.lockLabel,
    };
  }
  return {
    kind: 'pick',
    id: piece.id,
    label: piece.label,
    meta: piece.meta,
    valueLabel: piece.valueLabel ?? null,
  };
}

export function tradeSelectionLines(
  pieces: readonly TradePieceOptionView[],
  selectedIds: readonly string[],
): TradeAssetLine[] {
  const selected = new Set(selectedIds);
  return pieces.filter((piece) => selected.has(piece.id)).map(tradePieceLineOf);
}

/** Selected player/asset ids that are still available pieces for a team. */
export function availableTradeSelection(
  pieces: readonly TradePieceOptionView[],
  playerIds: readonly string[],
  assetIds: readonly string[],
): { readonly playerIds: PlayerId[]; readonly assetIds: string[] } {
  const available = new Set(pieces.map((piece) => piece.id));
  return {
    playerIds: playerIds.filter((id) => available.has(id)) as PlayerId[],
    assetIds: assetIds.filter((id) => available.has(id)),
  };
}

export interface DraftTradeVerdictInput {
  readonly hasUserSide: boolean;
  readonly hasPartnerSide: boolean;
  readonly busy: boolean;
  readonly previewBusy: boolean;
  readonly previewCurrent: boolean;
  readonly preview: {
    readonly executable: boolean;
    readonly reasons: readonly string[];
  } | null;
}

/**
 * Maps the draft-night preview (worker-priced, same engine legality as the
 * regular room) onto the shared verdict presentation. A missing preview does
 * not block the offer — the engine prices it on dispatch, as before.
 */
export function draftTradeVerdictOf(input: DraftTradeVerdictInput): TradeVerdictView {
  if (!input.hasUserSide && !input.hasPartnerSide) {
    return {
      tone: 'empty',
      label: 'Build a two-sided deal',
      detail: 'Add at least one piece from each side to price the package.',
      canExecute: false,
    };
  }
  if (!input.hasUserSide) {
    return {
      tone: 'incomplete',
      label: 'Your side is empty',
      detail: 'Add a live pick, future pick, or player from your board to send out.',
      canExecute: false,
    };
  }
  if (!input.hasPartnerSide) {
    return {
      tone: 'incomplete',
      label: 'Waiting on the return',
      detail: 'Add a piece from your trade partner’s board.',
      canExecute: false,
    };
  }
  if (input.previewBusy && !input.previewCurrent) {
    return {
      tone: 'pending',
      label: 'Pricing the package…',
      detail: 'The front office is checking legality and value.',
      canExecute: false,
    };
  }
  if (input.previewCurrent && input.preview !== null) {
    if (input.preview.executable) {
      return {
        tone: 'approved',
        label: 'Partner accepts — legal package',
        detail: 'Both sides clear. Offer the package when ready.',
        canExecute: !input.busy,
      };
    }
    return {
      tone: 'declined',
      label: 'Package will not clear',
      detail: input.preview.reasons[0] ?? 'This package will not clear.',
      canExecute: false,
    };
  }
  return {
    tone: 'pending',
    label: 'Preview unavailable',
    detail: 'The front office will still price it on the offer.',
    canExecute: !input.busy,
  };
}
