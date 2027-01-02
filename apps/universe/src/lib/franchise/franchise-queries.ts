import type {
  UniverseCapSummary,
  UniverseDraftBoardView,
  UniverseDraftPlayerView,
  UniverseDraftTradePreviewView,
  UniverseLotteryRevealView,
  UniverseOffseasonBoard,
  UniverseOffseasonOfferResult,
  HotSeatOutcomeView,
  UniversePatienceBoard,
  UniverseRotationProjection,
  HotSeatSeatOutlook,
  UniverseStandingRowView,
  UniverseStartingSeason,
  UniverseTradeBlock,
  UniverseTradeCounter,
  UniverseTradeEvaluationView,
  UniverseWorkerMessage,
  UniverseWorkerRequest,
  TradeOffer,
  WireFeed,
} from '@hoop-rush/data-contracts';

export interface UniverseQueryResults {
  readonly draftBoard: UniverseDraftBoardView | null;
  readonly lotteryView: UniverseLotteryRevealView | null;
  readonly tradeBlock: UniverseTradeBlock;
  readonly shopTrade: TradeOffer[];
  readonly evaluateTrade: UniverseTradeEvaluationView;
  readonly draftTradePreview: UniverseDraftTradePreviewView;
  readonly tradeCounters: UniverseTradeCounter[];
  readonly rotation: UniverseRotationProjection;
  readonly capSummary: UniverseCapSummary;
  readonly standings: { readonly east: readonly UniverseStandingRowView[]; readonly west: readonly UniverseStandingRowView[] };
  readonly offseasonBoard: UniverseOffseasonBoard | null;
  readonly offseasonOfferPreview: UniverseOffseasonOfferResult;
  readonly patienceBoard: UniversePatienceBoard;
  readonly seatOutlook: HotSeatSeatOutlook;
  readonly outcomeView: HotSeatOutcomeView;
  readonly wireFeed: WireFeed;
}

function pick<T extends UniverseWorkerMessage['type'], R>(
  message: UniverseWorkerMessage,
  type: T,
  read: (message: Extract<UniverseWorkerMessage, { type: T }>) => R,
): R {
  if (message.type !== type) {
    throw new Error(`hot seat worker returned ${message.type}, expected ${type}`);
  }
  return read(message as Extract<UniverseWorkerMessage, { type: T }>);
}

export const UNIVERSE_QUERY_SPECS = {
  draftBoard: {
    requestType: 'hot-seat-draft-board-query',
    responseType: 'hot-seat-draft-board',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-draft-board', (value) => value.board),
  },
  lotteryView: {
    requestType: 'hot-seat-lottery-view-query',
    responseType: 'hot-seat-lottery-view',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-lottery-view', (value) => value.view),
  },
  tradeBlock: {
    requestType: 'hot-seat-trade-block-query',
    responseType: 'hot-seat-trade-block',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-trade-block', (value) => value.block),
  },
  shopTrade: {
    requestType: 'hot-seat-shop-trade-query',
    responseType: 'hot-seat-shop-trade',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-shop-trade', (value) => value.offers),
  },
  evaluateTrade: {
    requestType: 'hot-seat-trade-evaluation-query',
    responseType: 'hot-seat-trade-evaluation',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-trade-evaluation', (value) => value.evaluation),
  },
  draftTradePreview: {
    requestType: 'hot-seat-draft-trade-preview-query',
    responseType: 'hot-seat-draft-trade-preview',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-draft-trade-preview', (value) => value.preview),
  },
  tradeCounters: {
    requestType: 'hot-seat-trade-counters-query',
    responseType: 'hot-seat-trade-counters',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-trade-counters', (value) => value.counters),
  },
  rotation: {
    requestType: 'hot-seat-rotation-query',
    responseType: 'hot-seat-rotation',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-rotation', (value) => value.projection),
  },
  capSummary: {
    requestType: 'hot-seat-cap-summary-query',
    responseType: 'hot-seat-cap-summary',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-cap-summary', (value) => value.summary),
  },
  standings: {
    requestType: 'hot-seat-standings-query',
    responseType: 'hot-seat-standings',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-standings', (value) => ({ east: value.east, west: value.west })),
  },
  offseasonBoard: {
    requestType: 'hot-seat-offseason-board-query',
    responseType: 'hot-seat-offseason-board',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-offseason-board', (value) => value.board),
  },
  offseasonOfferPreview: {
    requestType: 'hot-seat-offseason-offer-preview-query',
    responseType: 'hot-seat-offseason-offer-preview',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-offseason-offer-preview', (value) => value.result),
  },
  patienceBoard: {
    requestType: 'hot-seat-patience-board-query',
    responseType: 'hot-seat-patience-board',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-patience-board', (value) => value.board),
  },
  seatOutlook: {
    requestType: 'hot-seat-seat-outlook-query',
    responseType: 'hot-seat-seat-outlook',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-seat-outlook', (value) => value.outlook),
  },
  outcomeView: {
    requestType: 'hot-seat-outcome-view-query',
    responseType: 'hot-seat-outcome-view',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-outcome-view', (value) => value.view),
  },
  wireFeed: {
    requestType: 'hot-seat-wire-feed-query',
    responseType: 'hot-seat-wire-feed',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-wire-feed', (value) => value.feed),
  },
} as const satisfies Record<keyof UniverseQueryResults, unknown>;

export type UniverseQueryKey = keyof typeof UNIVERSE_QUERY_SPECS;
export type UniverseQueryRequestType = (typeof UNIVERSE_QUERY_SPECS)[UniverseQueryKey]['requestType'];
export type UniverseQueryResult<K extends UniverseQueryKey> = UniverseQueryResults[K];

type QueryRequest<K extends UniverseQueryKey> = Extract<UniverseWorkerRequest, { type: (typeof UNIVERSE_QUERY_SPECS)[K]['requestType'] }>;

export type UniverseQueryParams<K extends UniverseQueryKey> = Omit<
  QueryRequest<K>,
  'schemaVersion' | 'requestId' | 'catalogUrl' | 'manifestUrl' | 'type' | 'state' | 'stateToken'
>;

export type UniverseQueryInput<K extends UniverseQueryKey> = keyof UniverseQueryParams<K> extends never
  ? undefined
  : UniverseQueryParams<K>;

/**
 * Stateless catalog queries for the MyNBA setup pickers. Unlike the
 * state-bound queries above these need no run snapshot: the worker answers
 * straight from its cached catalog, so the transport sends them without a
 * state ref and the controller caches per season.
 */
export interface UniverseCatalogQueryResults {
  readonly startingSeasons: UniverseStartingSeason[];
  readonly draftPlayers: UniverseDraftPlayerView[];
}

export const UNIVERSE_CATALOG_QUERY_SPECS = {
  startingSeasons: {
    requestType: 'hot-seat-starting-seasons-query',
    responseType: 'hot-seat-starting-seasons',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-starting-seasons', (value) => value.seasons),
  },
  draftPlayers: {
    requestType: 'hot-seat-draft-players-query',
    responseType: 'hot-seat-draft-players',
    pick: (message: UniverseWorkerMessage) => pick(message, 'hot-seat-draft-players', (value) => value.players),
  },
} as const satisfies Record<keyof UniverseCatalogQueryResults, unknown>;

export type UniverseCatalogQueryKey = keyof typeof UNIVERSE_CATALOG_QUERY_SPECS;
export type UniverseCatalogQueryResult<K extends UniverseCatalogQueryKey> = UniverseCatalogQueryResults[K];

/** Universe-edition aliases (same specs, franchise naming). */
export const FRANCHISE_QUERY_SPECS = UNIVERSE_QUERY_SPECS;
export const FRANCHISE_CATALOG_QUERY_SPECS = UNIVERSE_CATALOG_QUERY_SPECS;
export type FranchiseQueryKey = UniverseQueryKey;
export type FranchiseQueryResult<K extends UniverseQueryKey> = UniverseQueryResult<K>;
export type FranchiseQueryInput<K extends UniverseQueryKey> = UniverseQueryInput<K>;
export type FranchiseCatalogQueryKey = UniverseCatalogQueryKey;
export type FranchiseCatalogQueryResult<K extends UniverseCatalogQueryKey> = UniverseCatalogQueryResult<K>;
