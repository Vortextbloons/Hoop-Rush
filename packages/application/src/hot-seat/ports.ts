import type {
  HotSeatCommand,
  HotSeatCommandResult,
  HotSeatScenarioId,
  HotSeatState,
  MyNbaSetup,
  Seed,
} from '@hoop-rush/data-contracts';
import type {
  HotSeatScenarioRecord,
  MyNbaDraftPlayer,
  MyNbaHistoricalScenario,
  MyNbaSaveSummary,
  MyNbaStartingSeason,
} from './contract.ts';

export interface HotSeatClockPort {
  nowIso(): string;
}

export interface HotSeatIdPort {
  newRunId(): string;
  newCommandId(): string;
}

/** Injected entropy source for run seeds. `next()` returns a float in [0, 1). */
export interface HotSeatRngPort {
  next(): number;
}

export interface HotSeatCreateRunRequest {
  readonly scenarioId: HotSeatScenarioId;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

export interface HotSeatDispatchRequest {
  readonly state: HotSeatState;
  readonly command: HotSeatCommand;
  readonly nowIso: string;
}

export interface HotSeatWorkerOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

/**
 * Simulation boundary. The web adapter implements this with a Web Worker that
 * owns the historical catalog and the engine; the session never simulates on
 * the main thread and never sees catalog data. `createRun` builds a fresh
 * revision-0 state for one of the four scenarios; `dispatchCommand` applies
 * one already-stamped command to a state snapshot and returns the next state
 * plus its receipt (the engine's `applyHotSeatCommand` outcome). Adapters
 * must stamp accepted states with the request's `nowIso`/`revision + 1`;
 * the session verifies both before autosaving.
 */
export interface HotSeatCreateMyNbaRunRequest {
  readonly setup: MyNbaSetup;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

export interface HotSeatWorkerPort {
  createRun(request: HotSeatCreateRunRequest): Promise<HotSeatState>;
  dispatchCommand(request: HotSeatDispatchRequest): Promise<HotSeatWorkerOutcome>;
  /**
   * Builds a fresh revision-0 MyNBA state for any `MyNbaSetup` kind (the
   * worker owns the catalogs and the engine's `createMyNbaState`). Optional
   * so existing worker adapters keep satisfying this port; the session
   * surfaces a safe `worker` error when it is absent.
   */
  createMyNbaRun?(request: HotSeatCreateMyNbaRunRequest): Promise<HotSeatState>;
  /** Season/team picker summaries from the worker's catalog. */
  listStartingSeasons?(): Promise<MyNbaStartingSeason[]>;
  /** Fantasy-draft pool rows for one catalog season. */
  listDraftPlayers?(seasonKey: string): Promise<MyNbaDraftPlayer[]>;
  /** Historical (Rewrite) season choices for the setup shelf. */
  listHistoricalScenarios?(): Promise<MyNbaHistoricalScenario[]>;
}

/**
 * Persistence boundary, satisfied structurally by the Dexie repository in
 * `@hoop-rush/persistence`. Writes are compare-and-swap on revision and the
 * frozen-outcome capture commits in the same transaction as the state.
 */
export interface HotSeatRepositoryPort {
  loadActiveRun(): Promise<HotSeatState | null>;
  /** Fails when an active run already exists. */
  saveNewRun(state: HotSeatState): Promise<void>;
  /** Advances the active run; fails unless stored revision equals `expectedRevision`. */
  saveRun(state: HotSeatState, expectedRevision: number): Promise<void>;
  /** Explicitly replaces the active run (session opt-in only). */
  replaceActiveRun(state: HotSeatState): Promise<void>;
  /** Discards the active run; per-scenario records are retained. */
  clearActiveRun(): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
  /**
   * MyNBA save slots. Optional so single-save implementations and test
   * fakes keep satisfying this port; the session surfaces a safe `storage`
   * error when a slot operation is unavailable. `createSlot` also makes
   * the new slot active; `selectSlot` only moves the active pointer (the
   * state is then read back through `loadRun`/`loadActiveRun`).
   */
  createSlot?(state: HotSeatState, name: string): Promise<void>;
  listSlots?(): Promise<MyNbaSaveSummary[]>;
  selectSlot?(runId: string): Promise<void>;
  loadRun?(runId: string): Promise<HotSeatState | null>;
  deleteSlot?(runId: string): Promise<void>;
  renameSlot?(runId: string, name: string): Promise<void>;
}
