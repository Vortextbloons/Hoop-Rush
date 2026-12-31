import type {
  UniverseDraftAsset,
  UniverseIncomingTradeOffer,
  UniversePlayer,
  UniverseState,
  FranchiseUniverseTeam,
  UniverseTradeRumor,
  Position,
  ProspectPortraitDescriptor,
} from '@hoop-rush/data-contracts';
import { universePendingIncomingOffers } from '@hoop-rush/engine';
import type { TradePieceOptionView } from '#lib/components/basketball/trade/trade-view.ts';
import { formatMoneyForScenario, formatSignedMoneyForScenario } from './universe-presentation.js';

export const TRADE_GOLD = '#ffda46';

export type UniverseTradeRoomView = 'builder' | 'shop';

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
      /** Market/contract tags shown as pills, mirroring the builder rows. */
      readonly tags?: readonly string[];
      /** Compact trade-value pill (e.g. "Val 34"), when the caller priced the piece. */
      readonly valueLabel?: string | null;
      readonly statLine?: string | null;
      readonly locked?: boolean;
      readonly lockLabel?: string | null;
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
      readonly valueLabel?: string | null;
    };

/** Optional pricing/stat context callers can thread into proposal line builders. */
export interface TradeSideLineExtras {
  readonly valueByPlayerId?: ReadonlyMap<string, number>;
  readonly valueByAssetId?: ReadonlyMap<string, number>;
  readonly statLineByPlayerId?: ReadonlyMap<string, string>;
}

/** Compact trade-value pill label ("Val 34"), or null when unpriced. */
export function tradeValueLabelOf(value: number | undefined): string | null {
  return value !== undefined && Number.isFinite(value) ? `Val ${value.toFixed(0)}` : null;
}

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
export function liveUniverseIncomingOffers(
  run: UniverseState,
): readonly UniverseIncomingTradeOffer[] {
  // Legacy saves and partial test fixtures may omit the inbox entirely.
  if (!Array.isArray(run.incomingTradeOffers) || run.incomingTradeOffers.length === 0) return [];
  return universePendingIncomingOffers(run);
}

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
  | { readonly kind: 'player'; readonly player: UniversePlayer; readonly selected: boolean }
  | { readonly kind: 'pick'; readonly asset: UniverseDraftAsset; readonly selected: boolean }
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
  pieces: readonly TradePieceOptionView[],
  query: string,
): TradePieceOptionView[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...pieces];
  return pieces.filter(
    (piece) =>
      piece.label.toLowerCase().includes(needle) || piece.meta.toLowerCase().includes(needle),
  );
}

export function playerTradePieceOf(
  player: UniversePlayer,
  scenarioId: string | undefined,
  tags: readonly string[] = [],
  archetype: string | null = null,
  extras: {
    readonly statLine?: string | null;
    readonly valueLabel?: string | null;
    readonly includeContractTags?: boolean;
  } = {},
): TradePieceOptionView {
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
  run: Pick<UniverseState, 'teams' | 'season'>,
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
  roster: readonly UniversePlayer[],
  options: {
    readonly search: string;
    readonly position: 'ALL' | Position;
    readonly sort: TradeRosterSortKey;
    readonly valueByPlayerId?: ReadonlyMap<string, number>;
  },
): UniversePlayer[] {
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
      return a.age - b.age || a.summaryRatings.overallRating - a.summaryRatings.overallRating;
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
      readonly offer: UniverseIncomingTradeOffer;
      readonly team: FranchiseUniverseTeam | null;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    }
  | {
      readonly kind: 'rumor';
      readonly rumor: UniverseTradeRumor;
      readonly team: FranchiseUniverseTeam | null;
      readonly involvesUser: boolean;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    }
  | {
      readonly kind: 'partner';
      readonly team: FranchiseUniverseTeam;
      readonly star: UniversePlayer;
      readonly record: TeamRecord;
      readonly kicker: string;
      readonly headline: string;
      readonly detail: string;
      readonly cta: string;
    };

export function tradeMarketPulseOf(input: {
  readonly run: UniverseState;
  readonly pendingOffers: readonly UniverseIncomingTradeOffer[];
  readonly openRumors: readonly UniverseTradeRumor[];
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
