import type {
  HotSeatDraftAsset,
  HotSeatDraftBoardEntry,
  HotSeatIncomingTradeOffer,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeam,
  HotSeatTradeEvaluationView,
  HotSeatTradeRumor,
  PlayerId,
  Position,
  ProspectPortraitDescriptor,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import { hotSeatPendingIncomingOffers } from '@hoop-rush/engine';
import {
  assetShortLabel,
  formatMoneyForScenario,
  formatSignedMoneyForScenario,
  teamColorsOf,
} from './hot-seat-presentation.js';
import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';

export const TRADE_GOLD = '#ffda46';

export type HotSeatTradeRoomView = 'builder' | 'shop' | 'incoming' | 'rumors';

// Shared trade-editor view models live with the reusable basketball trade
// components so other modes (MyNBA) can render the same selection, totals,
// and verdict UI from plain data. Re-exported here for Hot Seat callers.
export type {
  TradePieceKind,
  TradePieceOptionView,
  TradeSalaryDeltaTone,
  TradeVerdictTone,
  TradeVerdictView,
} from '#lib/components/basketball/trade/trade-view.ts';
export { salaryDeltaToneOf } from '#lib/components/basketball/trade/trade-view.ts';
import type {
  TradePieceOptionView,
  TradeVerdictView,
} from '#lib/components/basketball/trade/trade-view.ts';

export type TradeVerdict = TradeVerdictView;
export type TradePieceOption = TradePieceOptionView;

export interface TradeVerdictInput {
  readonly hasUserSide: boolean;
  readonly hasPartnerSide: boolean;
  readonly deadlineOpen: boolean;
  readonly evalBusy: boolean;
  readonly evalError: string | null;
  readonly evaluation: HotSeatTradeEvaluationView | null;
  readonly busy: boolean;
}

export interface TradeSalaryImpact {
  readonly currentSim: number;
  readonly projectedSim: number;
  readonly deltaSim: number;
}

export type TradeAssetLine =
  | {
      readonly kind: 'player';
      readonly id: string;
      readonly playerId: string | null;
      readonly label: string;
      readonly meta: string;
      readonly overall: number | null;
      readonly descriptor?: ProspectPortraitDescriptor | undefined;
    }
  | {
      readonly kind: 'pick';
      readonly id: string;
      readonly label: string;
      readonly meta: string;
      readonly round?: 1 | 2 | null;
      readonly draftYear?: number | null;
      readonly pickKind?: 'pick' | 'swap' | 'live-pick';
      readonly accentColor?: string | null;
    };

export interface TradeProposalLines {
  readonly sent: readonly TradeAssetLine[];
  readonly received: readonly TradeAssetLine[];
  /** Team whose package the user receives (predecessor in the deal cycle). */
  readonly receivedFromTeamId: string | null;
}

export type TradeMarketWindowKey = 'quiet-early' | 'ramp-up' | 'deadline-week' | 'offseason';

export function tradeMarketWindowOf(input: {
  readonly phase: string;
  readonly completedRegularSlots: number;
  readonly tradeDeadlineSlot: number;
}): { readonly key: TradeMarketWindowKey; readonly label: string; readonly detail: string } {
  if (input.phase === 'options-extensions-fa') {
    return {
      key: 'offseason',
      label: 'Offseason market',
      detail: 'Post-free-agency deals are live on the wire.',
    };
  }
  if (input.phase !== 'regular-season') {
    return {
      key: 'quiet-early',
      label: 'Market quiet',
      detail: 'The phone tree wakes up with the season.',
    };
  }
  const slot = input.completedRegularSlots;
  const deadline = input.tradeDeadlineSlot;
  if (slot >= deadline) {
    return {
      key: 'deadline-week',
      label: 'Deadline passed',
      detail: 'The in-season window is shut.',
    };
  }
  if (slot >= deadline - 6) {
    return {
      key: 'deadline-week',
      label: 'Deadline week',
      detail: 'Phones are hot — rivals close or fold by the slot.',
    };
  }
  if (slot >= deadline - 13) {
    return {
      key: 'ramp-up',
      label: 'Ramp-up',
      detail: 'Buyers and sellers are starting to blink first.',
    };
  }
  return {
    key: 'quiet-early',
    label: 'Quiet early market',
    detail: 'Feelers and rumors — real frameworks take shape later.',
  };
}

export function incomingOfferExpiryLabel(offer: {
  readonly expiresSlot: number | null;
  readonly marketWindow: string;
}): string {
  if (offer.marketWindow === 'offseason' || offer.expiresSlot === null) {
    return 'Lapses when the offseason ends';
  }
  return `Expires after G${String(offer.expiresSlot)}`;
}

/**
 * Inbox offers that are actually live right now. The engine owns the
 * expiry and ownership rules (and the expiry-first ordering); derived
 * shop pitches are not included — those live on the trade block with
 * no clock.
 */
export function liveHotSeatIncomingOffers(run: HotSeatState): readonly HotSeatIncomingTradeOffer[] {
  // Legacy saves and partial test fixtures may omit the inbox entirely.
  if (!Array.isArray(run.incomingTradeOffers) || run.incomingTradeOffers.length === 0) return [];
  return hotSeatPendingIncomingOffers(run);
}

export { offseasonPrimaryActionOf, type HotSeatOffseasonPrimaryAction } from '@hoop-rush/engine';

export const TRADE_BLOCK_TAG_LABELS: Readonly<Record<string, string>> = {
  untouchable: 'Untouchable',
  'franchise-core': 'Franchise core',
  available: 'Available',
  expiring: 'Expiring',
  'win-now-chip': 'Win-now chip',
  'rebuild-chip': 'Rebuild chip',
  sweetener: 'Sweetener',
  'salary-match': 'Salary match',
  'demand-watch': 'Demand watch',
  'rival-interest': 'Rival interest',
  'team-opt': 'TO',
  'player-opt': 'PO',
  'bird-rights': 'Bird',
  rookie: 'Rookie',
};

export function tradeBlockTagLabel(tag: string): string {
  return TRADE_BLOCK_TAG_LABELS[tag] ?? tag;
}

export type TradeHeadline =
  | { readonly kind: 'player'; readonly player: HotSeatPlayer; readonly selected: boolean }
  | { readonly kind: 'pick'; readonly asset: HotSeatDraftAsset; readonly selected: boolean }
  | null;

export function tradeSalaryImpact(
  currentSim: number,
  outgoingSim: number,
  incomingSim: number,
): TradeSalaryImpact {
  return {
    currentSim,
    projectedSim: Math.max(0, currentSim - outgoingSim + incomingSim),
    deltaSim: incomingSim - outgoingSim,
  };
}

export function formatSignedTradeMoney(
  simulationDollars: number,
  scenarioId: string | undefined,
): string {
  if (simulationDollars > 0) {
    return `+${formatMoneyForScenario(simulationDollars, scenarioId)}`;
  }
  return formatSignedMoneyForScenario(simulationDollars, scenarioId);
}

export function packageCountLabel(playerCount: number, assetCount: number): string {
  const players = `${String(playerCount)} player${playerCount === 1 ? '' : 's'}`;
  const picks = `${String(assetCount)} pick${assetCount === 1 ? '' : 's'}`;
  return `${players} · ${picks}`;
}

/** Signed one-decimal value delta used on offer cards, counters, and eval cards. */
export function formatSignedValue(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
}

export function toggleTradePieceId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];
}

export function sumTradeSalaries(
  ids: readonly string[],
  salaryOf: (id: string) => number | undefined,
): number {
  return ids.reduce((sum, id) => sum + (salaryOf(id) ?? 0), 0);
}

export function filterTradePieces(
  pieces: readonly TradePieceOption[],
  query: string,
): TradePieceOption[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...pieces];
  return pieces.filter(
    (piece) =>
      piece.label.toLowerCase().includes(needle) || piece.meta.toLowerCase().includes(needle),
  );
}

export function playerTradePieceOf(
  player: HotSeatPlayer,
  scenarioId: string | undefined,
  tags: readonly string[] = [],
  archetype: string | null = null,
  extras: {
    readonly statLine?: string | null;
    readonly valueLabel?: string | null;
    readonly includeContractTags?: boolean;
  } = {},
): TradePieceOption {
  const locked = player.contract.noTradeClause === true;
  const contractTags: string[] = [];
  if (extras.includeContractTags) {
    if (player.contract.yearsRemaining === 1 && !tags.includes('expiring')) {
      contractTags.push('expiring');
    }
    if (player.contract.optionType === 'player') contractTags.push('player-opt');
    else if (player.contract.optionType === 'team') contractTags.push('team-opt');
    if (player.isRookie) contractTags.push('rookie');
  }
  const mergedTags = [...new Set([...tags, ...contractTags])];
  return {
    id: player.playerId,
    kind: 'player',
    group: 'player',
    label: player.displayName,
    meta: `${player.positions.primary}${archetype !== null ? ` · ${archetype}` : ''} · Age ${String(player.age ?? '—')} · ${String(player.contract.yearsRemaining)}y · ${formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}`,
    overall: Math.round(player.summaryRatings.overallRating),
    playerId: player.playerId,
    locked,
    lockLabel: locked ? 'No-trade' : null,
    tags: mergedTags,
    frozen: false,
    trailingLabel: null,
    salaryDollars: player.contract.salaryDollars,
    statLine: extras.statLine ?? null,
    valueLabel: extras.valueLabel ?? null,
  };
}

export interface TeamRecord {
  readonly wins: number;
  readonly losses: number;
}

export function teamRecordsMapOf(
  run: Pick<HotSeatState, 'teams' | 'season'>,
): Map<string, TeamRecord> {
  const records = new Map<string, TeamRecord>();
  for (const team of run.teams) records.set(team.teamId, { wins: 0, losses: 0 });
  for (const game of run.season.games) {
    if (game.phase !== 'regular') continue;
    const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
    const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
    if (game.homePoints > game.awayPoints) {
      records.set(game.homeTeamId, { wins: home.wins + 1, losses: home.losses });
      records.set(game.awayTeamId, { wins: away.wins, losses: away.losses + 1 });
    } else {
      records.set(game.homeTeamId, { wins: home.wins, losses: home.losses + 1 });
      records.set(game.awayTeamId, { wins: away.wins + 1, losses: away.losses });
    }
  }
  return records;
}

export function teamRecordLabelOf(record: TeamRecord | undefined): string {
  if (record === undefined) return '0-0';
  return `${String(record.wins)}-${String(record.losses)}`;
}

export type TradeRosterSortKey = 'overall' | 'salary' | 'value' | 'age';

export function sortAndFilterRosterPlayers(
  roster: readonly HotSeatPlayer[],
  options: {
    readonly search: string;
    readonly position: 'ALL' | Position;
    readonly sort: TradeRosterSortKey;
    readonly valueByPlayerId?: ReadonlyMap<string, number>;
  },
): HotSeatPlayer[] {
  const q = options.search.trim().toLowerCase();
  const filtered = roster.filter((player) => {
    if (
      options.position !== 'ALL' &&
      player.positions.primary !== options.position &&
      !(player.positions.playable ?? []).includes(options.position)
    ) {
      return false;
    }
    if (q !== '' && !player.displayName.toLowerCase().includes(q)) return false;
    return true;
  });
  return [...filtered].sort((a, b) => {
    if (options.sort === 'salary') {
      return b.contract.salaryDollars - a.contract.salaryDollars;
    }
    if (options.sort === 'age') {
      return a.age - b.age || b.summaryRatings.overallRating - a.summaryRatings.overallRating;
    }
    if (options.sort === 'value') {
      const av = options.valueByPlayerId?.get(a.playerId) ?? a.summaryRatings.overallRating;
      const bv = options.valueByPlayerId?.get(b.playerId) ?? b.summaryRatings.overallRating;
      return bv - av || b.summaryRatings.overallRating - a.summaryRatings.overallRating;
    }
    return b.summaryRatings.overallRating - a.summaryRatings.overallRating;
  });
}

export type TradeMarketPulse =
  | {
      readonly kind: 'live-offer';
      readonly offer: HotSeatIncomingTradeOffer;
      readonly team: HotSeatTeam | null;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    }
  | {
      readonly kind: 'rumor';
      readonly rumor: HotSeatTradeRumor;
      readonly team: HotSeatTeam | null;
      readonly involvesUser: boolean;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    }
  | {
      readonly kind: 'partner';
      readonly team: HotSeatTeam;
      readonly star: HotSeatPlayer;
      readonly record: TeamRecord;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    };

export function tradeMarketPulseOf(input: {
  readonly run: HotSeatState;
  readonly pendingOffers: readonly HotSeatIncomingTradeOffer[];
  readonly openRumors: readonly HotSeatTradeRumor[];
  readonly records: ReadonlyMap<string, TeamRecord>;
}): TradeMarketPulse | null {
  const { run, pendingOffers, openRumors, records } = input;
  const teamById = new Map(run.teams.map((t) => [t.teamId, t]));

  const liveOffer = pendingOffers[0];
  if (liveOffer !== undefined) {
    const team = teamById.get(liveOffer.partnerTeamId) ?? null;
    return {
      kind: 'live-offer',
      offer: liveOffer,
      team,
      kicker: `Live offer · ${team?.abbreviation ?? liveOffer.partnerTeamId.toUpperCase()}`,
      headline: liveOffer.partnerTeamName,
      detail: `${incomingOfferExpiryLabel(liveOffer)} · Value ${formatSignedValue(liveOffer.userNetGain)}`,
      cta: 'Review offer',
    };
  }

  const userRumor = [...openRumors]
    .filter((rumor) => rumor.proposal?.sides.some((side) => side.teamId === run.userTeamId))
    .sort((a, b) => b.confidence - a.confidence)[0];
  if (userRumor !== undefined) {
    const otherId =
      userRumor.teamId === run.userTeamId ? userRumor.partnerTeamId : userRumor.teamId;
    const team = otherId ? (teamById.get(otherId) ?? null) : null;
    return {
      kind: 'rumor',
      rumor: userRumor,
      team,
      involvesUser: true,
      kicker: `Rumor · ${String(userRumor.confidence)}% heat`,
      headline: userRumor.headline,
      detail: userRumor.detail,
      cta: 'Load in builder',
    };
  }

  const topLeagueRumor = [...openRumors].sort((a, b) => b.confidence - a.confidence)[0];
  if (topLeagueRumor !== undefined) {
    return {
      kind: 'rumor',
      rumor: topLeagueRumor,
      team: teamById.get(topLeagueRumor.teamId) ?? null,
      involvesUser: false,
      kicker: `Wire buzz · ${String(topLeagueRumor.confidence)}% heat`,
      headline: topLeagueRumor.headline,
      detail: topLeagueRumor.detail,
      cta: 'View rumors',
    };
  }

  // Fallback: pick the most active/relevant rival (highest-win contender or
  // most aggressive buyer/seller), never just the first alphabetical team.
  const rivals = run.teams.filter((t) => t.teamId !== run.userTeamId);
  if (rivals.length === 0) return null;
  const bestRival = [...rivals].sort((a, b) => {
    const ar = records.get(a.teamId);
    const br = records.get(b.teamId);
    const aWins = ar?.wins ?? 0;
    const bWins = br?.wins ?? 0;
    const aAgg = a.gmPersonality === 'win-now-desperate' || a.gmPersonality === 'chaos-gm' ? 1 : 0;
    const bAgg = b.gmPersonality === 'win-now-desperate' || b.gmPersonality === 'chaos-gm' ? 1 : 0;
    return bAgg - aAgg || bWins - aWins || a.displayName.localeCompare(b.displayName);
  })[0];
  if (bestRival === undefined) return null;
  const star = [...run.players]
    .filter((p) => p.teamId === bestRival.teamId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
  if (star === undefined) return null;
  const record = records.get(bestRival.teamId) ?? { wins: 0, losses: 0 };
  return {
    kind: 'partner',
    team: bestRival,
    star,
    record,
    kicker: `Active GM · ${bestRival.abbreviation}`,
    headline: star.displayName,
    detail: `OVR ${String(Math.round(star.summaryRatings.overallRating))} · ${bestRival.displayName} (${teamRecordLabelOf(record)})`,
    cta: 'Open talks',
  };
}

export function draftAssetTradePieceOf(
  asset: HotSeatDraftAsset,
  abbrOf: (id: string) => string,
  opts: {
    readonly tags?: readonly string[];
    readonly frozen?: boolean;
    readonly meta?: string;
    readonly locked?: boolean;
    readonly lockLabel?: string | null;
  } = {},
): TradePieceOption {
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
  readonly draftAssets: readonly HotSeatDraftAsset[];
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
  pieces: readonly TradePieceOption[],
  filter: DraftTradeQuickFilter,
): TradePieceOption[] {
  if (filter === 'all') return [...pieces];
  if (filter === 'picks') return pieces.filter((piece) => piece.kind !== 'player');
  return pieces.filter((piece) => piece.kind === 'player' && piece.meta.startsWith(`${filter} ·`));
}

/** Top available prospects at a position of need, for the draft-night pick market. */
export function draftProspectTargetsAtPosition(
  entries: readonly HotSeatDraftBoardEntry[],
  position: DraftTradeQuickFilter,
  limit = 3,
): HotSeatDraftBoardEntry[] {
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
  readonly draftAssets: readonly HotSeatDraftAsset[];
  readonly players: readonly HotSeatPlayer[];
  readonly abbrOf: (id: string) => string;
  readonly scenarioId: string | undefined;
  readonly flavorByPlayerId?: ReadonlyMap<string, HotSeatPlayerFlavor>;
}): TradePieceOption[] {
  const live: TradePieceOption[] = input.remainingSlots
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

export function tradePieceLineOf(piece: TradePieceOption): TradeAssetLine {
  if (piece.kind === 'player') {
    return {
      kind: 'player',
      id: piece.id,
      playerId: piece.playerId,
      label: piece.label,
      meta: piece.meta,
      overall: piece.overall,
    };
  }
  return { kind: 'pick', id: piece.id, label: piece.label, meta: piece.meta };
}

export function tradeSelectionLines(
  pieces: readonly TradePieceOption[],
  selectedIds: readonly string[],
): TradeAssetLine[] {
  const selected = new Set(selectedIds);
  return pieces.filter((piece) => selected.has(piece.id)).map(tradePieceLineOf);
}

/** Selected player/asset ids that are still available pieces for a team. */
export function availableTradeSelection(
  pieces: readonly TradePieceOption[],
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
export function draftTradeVerdictOf(input: DraftTradeVerdictInput): TradeVerdict {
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

export function buildTradeSideLines(
  side: TradeSide,
  playerById: ReadonlyMap<PlayerId, HotSeatPlayer>,
  assetById: ReadonlyMap<string, HotSeatDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
): TradeAssetLine[] {
  const lines: TradeAssetLine[] = [];
  for (const playerId of side.playerIds) {
    const player = playerById.get(playerId);
    if (player === undefined) {
      lines.push({
        kind: 'player',
        id: playerId,
        playerId: null,
        label: playerId,
        meta: 'Player details unavailable',
        overall: null,
      });
      continue;
    }
    lines.push({
      kind: 'player',
      id: player.playerId,
      playerId: player.playerId,
      label: player.displayName,
      meta: `${player.positions.primary} · ${String(player.contract.yearsRemaining)}y · ${formatMoneyForScenario(
        player.contract.salaryDollars,
        scenarioId,
      )}`,
      overall: Math.round(player.summaryRatings.overallRating),
      descriptor: player.portrait,
    });
  }
  for (const assetId of side.assetIds) {
    const asset = assetById.get(assetId);
    if (asset === undefined) {
      lines.push({
        kind: 'pick',
        id: assetId,
        label: assetId,
        meta: 'Draft asset details unavailable',
      });
      continue;
    }
    const kindLabel = asset.kind === 'swap' ? 'Pick swap' : 'Draft pick';
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    lines.push({
      kind: 'pick',
      id: asset.pickId,
      label: assetShortLabel(asset, abbrOf),
      meta: `${kindLabel} · ${asset.protection}`,
      round: asset.round,
      draftYear: asset.draftYear,
      pickKind: asset.kind === 'swap' ? 'swap' : 'pick',
      accentColor: teamColorsOf(clubId).primary,
    });
  }
  return lines;
}

export function tradeProposalLines(
  proposal: TradeProposal,
  userTeamId: string,
  playerById: ReadonlyMap<PlayerId, HotSeatPlayer>,
  assetById: ReadonlyMap<string, HotSeatDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
): TradeProposalLines {
  const userIndex = proposal.sides.findIndex((side) => side.teamId === userTeamId);
  const userSide = userIndex >= 0 ? proposal.sides[userIndex] : undefined;
  const predecessor =
    userIndex >= 0
      ? proposal.sides[(userIndex - 1 + proposal.sides.length) % proposal.sides.length]
      : undefined;
  if (userSide === undefined || predecessor === undefined) {
    return { sent: [], received: [], receivedFromTeamId: null };
  }
  return {
    sent: buildTradeSideLines(userSide, playerById, assetById, abbrOf, scenarioId),
    received: buildTradeSideLines(predecessor, playerById, assetById, abbrOf, scenarioId),
    receivedFromTeamId: predecessor.teamId,
  };
}

export function offerValueDelta(offer: {
  readonly returnValueToShopTeam: number;
  readonly outgoingValueFromShopTeam: number;
}): number {
  return offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam;
}

export function sortOffersByValue<
  T extends {
    readonly returnValueToShopTeam: number;
    readonly outgoingValueFromShopTeam: number;
  },
>(offers: readonly T[]): T[] {
  return [...offers].sort((left, right) => offerValueDelta(right) - offerValueDelta(left));
}

export function headlineAssetFor(
  roster: readonly HotSeatPlayer[],
  selectedPlayerIds: readonly string[],
  assets: readonly HotSeatDraftAsset[],
  selectedAssetIds: readonly string[],
): TradeHeadline {
  const selectedPlayer = selectedPlayerIds
    .map((id) => roster.find((player) => player.playerId === id))
    .find((player): player is HotSeatPlayer => player !== undefined);
  if (selectedPlayer !== undefined) {
    return { kind: 'player', player: selectedPlayer, selected: true };
  }
  const selectedAsset = selectedAssetIds
    .map((id) => assets.find((asset) => asset.pickId === id))
    .find((asset): asset is HotSeatDraftAsset => asset !== undefined);
  if (selectedAsset !== undefined) {
    return { kind: 'pick', asset: selectedAsset, selected: true };
  }
  const bestPlayer = roster.reduce<HotSeatPlayer | null>((best, player) => {
    if (best === null) return player;
    return player.summaryRatings.overallRating > best.summaryRatings.overallRating ? player : best;
  }, null);
  if (bestPlayer !== null) {
    return { kind: 'player', player: bestPlayer, selected: false };
  }
  const firstAsset = assets[0];
  if (firstAsset !== undefined) {
    return { kind: 'pick', asset: firstAsset, selected: false };
  }
  return null;
}

export function tradeVerdictOf(input: TradeVerdictInput): TradeVerdict {
  if (input.evalError !== null) {
    return {
      tone: 'error',
      label: 'Review failed',
      detail: 'Retry the evaluation to check legality and the rival GM’s response.',
      canExecute: false,
    };
  }
  if (!input.hasUserSide && !input.hasPartnerSide) {
    return {
      tone: 'empty',
      label: 'Build a two-sided deal',
      detail: 'Add at least one player or pick from each team to open the trade ledger.',
      canExecute: false,
    };
  }
  if (!input.hasUserSide) {
    return {
      tone: 'incomplete',
      label: 'Your side is empty',
      detail: 'Add a player or pick from your board to send out.',
      canExecute: false,
    };
  }
  if (!input.hasPartnerSide) {
    return {
      tone: 'incomplete',
      label: 'Waiting on the return',
      detail: 'Add a player or pick from your trade partner’s board.',
      canExecute: false,
    };
  }
  if (input.evalBusy) {
    return {
      tone: 'pending',
      label: 'Trade committee reviewing',
      detail: 'Checking CBA legality and the rival GM’s value threshold.',
      canExecute: false,
    };
  }
  const evaluation = input.evaluation;
  if (!input.deadlineOpen) {
    let detail =
      'You can keep planning this package, but it cannot be executed until the window opens.';
    if (evaluation !== null && !evaluation.legal) {
      detail = 'The trade window is locked, and this package also has rule violations below.';
    } else if (evaluation !== null && !evaluation.partnerAccepted) {
      detail = 'The trade window is locked, and the partner also rejects this package as built.';
    }
    return { tone: 'locked', label: 'Trade window locked', detail, canExecute: false };
  }
  if (evaluation === null) {
    return {
      tone: 'pending',
      label: 'Preparing review',
      detail: 'The trade committee will check this package automatically in a moment.',
      canExecute: false,
    };
  }
  if (!evaluation.legal) {
    return {
      tone: 'illegal',
      label: 'Trade is illegal',
      detail: 'Fix every rule violation below before this deal can be submitted.',
      canExecute: false,
    };
  }
  if (!evaluation.partnerAccepted) {
    return {
      tone: 'declined',
      label: 'Partner rejects this package',
      detail: 'Improve the return or ask for a counter-offer from the rival GM.',
      canExecute: false,
    };
  }
  if (!evaluation.acceptedByAll) {
    return {
      tone: 'declined',
      label: 'Not accepted by both sides',
      detail: 'Both front offices must approve the package before it can be executed.',
      canExecute: false,
    };
  }
  return {
    tone: 'approved',
    label: 'Both sides approve',
    detail: 'The package is legal and accepted. Review the ledger and execute when ready.',
    canExecute: !input.busy,
  };
}
