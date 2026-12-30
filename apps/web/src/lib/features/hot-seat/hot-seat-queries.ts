import type {
  HotSeatCapSummary,
  HotSeatDraftBoardView,
  HotSeatDraftPlayerView,
  HotSeatDraftTradePreviewView,
  HotSeatHistoricalScenarioSummary,
  HotSeatLotteryRevealView,
  HotSeatOffseasonBoard,
  HotSeatOffseasonOfferResult,
  HotSeatOutcomeView,
  HotSeatPatienceBoard,
  HotSeatRotationProjection,
  HotSeatSeatOutlook,
  HotSeatStandingRowView,
  HotSeatStartingSeason,
  HotSeatTradeBlock,
  HotSeatTradeCounter,
  HotSeatTradeEvaluationView,
  HotSeatWorkerMessage,
  HotSeatWorkerRequest,
  TradeOffer,
  WireFeed,
} from '@hoop-rush/data-contracts';

export interface HotSeatQueryResults {
  readonly draftBoard: HotSeatDraftBoardView | null;
  readonly lotteryView: HotSeatLotteryRevealView | null;
  readonly tradeBlock: HotSeatTradeBlock;
  readonly shopTrade: TradeOffer[];
  readonly evaluateTrade: HotSeatTradeEvaluationView;
  readonly draftTradePreview: HotSeatDraftTradePreviewView;
  readonly tradeCounters: HotSeatTradeCounter[];
  readonly rotation: HotSeatRotationProjection;
  readonly capSummary: HotSeatCapSummary;
  readonly standings: {
    readonly east: readonly HotSeatStandingRowView[];
    readonly west: readonly HotSeatStandingRowView[];
  };
  readonly offseasonBoard: HotSeatOffseasonBoard | null;
  readonly offseasonOfferPreview: HotSeatOffseasonOfferResult;
  readonly patienceBoard: HotSeatPatienceBoard;
  readonly seatOutlook: HotSeatSeatOutlook;
  readonly outcomeView: HotSeatOutcomeView;
  readonly wireFeed: WireFeed;
}

function pick<T extends HotSeatWorkerMessage['type'], R>(
  message: HotSeatWorkerMessage,
  type: T,
  read: (message: Extract<HotSeatWorkerMessage, { type: T }>) => R,
): R {
  if (message.type !== type) {
    throw new Error(`hot seat worker returned ${message.type}, expected ${type}`);
  }
  return read(message as Extract<HotSeatWorkerMessage, { type: T }>);
}

export const HOT_SEAT_QUERY_SPECS = {
  draftBoard: {
    requestType: 'hot-seat-draft-board-query',
    responseType: 'hot-seat-draft-board',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-draft-board', (value) => value.board),
  },
  lotteryView: {
    requestType: 'hot-seat-lottery-view-query',
    responseType: 'hot-seat-lottery-view',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-lottery-view', (value) => value.view),
  },
  tradeBlock: {
    requestType: 'hot-seat-trade-block-query',
    responseType: 'hot-seat-trade-block',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-trade-block', (value) => value.block),
  },
  shopTrade: {
    requestType: 'hot-seat-shop-trade-query',
    responseType: 'hot-seat-shop-trade',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-shop-trade', (value) => value.offers),
  },
  evaluateTrade: {
    requestType: 'hot-seat-trade-evaluation-query',
    responseType: 'hot-seat-trade-evaluation',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-trade-evaluation', (value) => value.evaluation),
  },
  draftTradePreview: {
    requestType: 'hot-seat-draft-trade-preview-query',
    responseType: 'hot-seat-draft-trade-preview',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-draft-trade-preview', (value) => value.preview),
  },
  tradeCounters: {
    requestType: 'hot-seat-trade-counters-query',
    responseType: 'hot-seat-trade-counters',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-trade-counters', (value) => value.counters),
  },
  rotation: {
    requestType: 'hot-seat-rotation-query',
    responseType: 'hot-seat-rotation',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-rotation', (value) => value.projection),
  },
  capSummary: {
    requestType: 'hot-seat-cap-summary-query',
    responseType: 'hot-seat-cap-summary',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-cap-summary', (value) => value.summary),
  },
  standings: {
    requestType: 'hot-seat-standings-query',
    responseType: 'hot-seat-standings',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-standings', (value) => ({ east: value.east, west: value.west })),
  },
  offseasonBoard: {
    requestType: 'hot-seat-offseason-board-query',
    responseType: 'hot-seat-offseason-board',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-offseason-board', (value) => value.board),
  },
  offseasonOfferPreview: {
    requestType: 'hot-seat-offseason-offer-preview-query',
    responseType: 'hot-seat-offseason-offer-preview',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-offseason-offer-preview', (value) => value.result),
  },
  patienceBoard: {
    requestType: 'hot-seat-patience-board-query',
    responseType: 'hot-seat-patience-board',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-patience-board', (value) => value.board),
  },
  seatOutlook: {
    requestType: 'hot-seat-seat-outlook-query',
    responseType: 'hot-seat-seat-outlook',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-seat-outlook', (value) => value.outlook),
  },
  outcomeView: {
    requestType: 'hot-seat-outcome-view-query',
    responseType: 'hot-seat-outcome-view',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-outcome-view', (value) => value.view),
  },
  wireFeed: {
    requestType: 'hot-seat-wire-feed-query',
    responseType: 'hot-seat-wire-feed',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-wire-feed', (value) => value.feed),
  },
} as const satisfies Record<keyof HotSeatQueryResults, unknown>;

export type HotSeatQueryKey = keyof typeof HOT_SEAT_QUERY_SPECS;
export type HotSeatQueryRequestType = (typeof HOT_SEAT_QUERY_SPECS)[HotSeatQueryKey]['requestType'];
export type HotSeatQueryResult<K extends HotSeatQueryKey> = HotSeatQueryResults[K];

type QueryRequest<K extends HotSeatQueryKey> = Extract<
  HotSeatWorkerRequest,
  { type: (typeof HOT_SEAT_QUERY_SPECS)[K]['requestType'] }
>;

export type HotSeatQueryParams<K extends HotSeatQueryKey> = Omit<
  QueryRequest<K>,
  'schemaVersion' | 'requestId' | 'catalogUrl' | 'manifestUrl' | 'type' | 'state' | 'stateToken'
>;

export type HotSeatQueryInput<K extends HotSeatQueryKey> = keyof HotSeatQueryParams<K> extends never
  ? undefined
  : HotSeatQueryParams<K>;

/**
 * Stateless catalog queries for the MyNBA setup pickers. Unlike the
 * state-bound queries above these need no run snapshot: the worker answers
 * straight from its cached historical/Rewrite catalogs, so the transport
 * sends them without a state ref and the controller caches per season.
 */
export interface HotSeatCatalogQueryResults {
  readonly startingSeasons: HotSeatStartingSeason[];
  readonly draftPlayers: HotSeatDraftPlayerView[];
  readonly historicalScenarios: HotSeatHistoricalScenarioSummary[];
}

export const HOT_SEAT_CATALOG_QUERY_SPECS = {
  startingSeasons: {
    requestType: 'hot-seat-starting-seasons-query',
    responseType: 'hot-seat-starting-seasons',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-starting-seasons', (value) => value.seasons),
  },
  draftPlayers: {
    requestType: 'hot-seat-draft-players-query',
    responseType: 'hot-seat-draft-players',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-draft-players', (value) => value.players),
  },
  historicalScenarios: {
    requestType: 'hot-seat-historical-scenarios-query',
    responseType: 'hot-seat-historical-scenarios',
    pick: (message: HotSeatWorkerMessage) =>
      pick(message, 'hot-seat-historical-scenarios', (value) => value.scenarios),
  },
} as const satisfies Record<keyof HotSeatCatalogQueryResults, unknown>;

export type HotSeatCatalogQueryKey = keyof typeof HOT_SEAT_CATALOG_QUERY_SPECS;
export type HotSeatCatalogQueryResult<K extends HotSeatCatalogQueryKey> =
  HotSeatCatalogQueryResults[K];
