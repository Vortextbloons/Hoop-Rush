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
import type { ModeClockPort, ModeIdPort, ModeRngPort } from '../runtime/index.ts';

export interface HotSeatClockPort extends ModeClockPort {
  /** Optional high-resolution timer for diagnostics; host clock owns the monotonic source. */
  readonly nowMs?: () => number;
}

export type HotSeatIdPort = ModeIdPort;

/** Injected entropy source for run seeds. `next()` returns a float in [0, 1). */
export type HotSeatRngPort = ModeRngPort;

export interface HotSeatDispatchRequest {
  readonly state: HotSeatState;
  readonly command: HotSeatCommand;
  readonly nowIso: string;
}

export interface HotSeatWorkerOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

export interface HotSeatCreateMyNbaRunRequest {
  readonly setup: MyNbaSetup;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Simulation boundary. The web adapter implements this with a Web Worker that
 * owns the historical catalog and the engine; the session never simulates on
 * the main thread and never sees catalog data. `createMyNbaRun` builds a
 * fresh revision-0 state for any `MyNbaSetup` kind (the worker owns the
 * catalogs and the engine's `createMyNbaState`); `dispatchCommand` applies
 * one already-stamped command to a state snapshot and returns the next state
 * plus its receipt (the engine's `applyHotSeatCommand` outcome). Adapters
 * must stamp accepted states with the request's `nowIso`/`revision + 1`;
 * the session verifies both before autosaving.
 */
export interface HotSeatWorkerPort {
  createMyNbaRun(request: HotSeatCreateMyNbaRunRequest): Promise<HotSeatState>;
  dispatchCommand(request: HotSeatDispatchRequest): Promise<HotSeatWorkerOutcome>;
  /** Season/team picker summaries from the worker's catalog. */
  listStartingSeasons(): Promise<MyNbaStartingSeason[]>;
  /** Fantasy-draft pool rows for one catalog season. */
  listDraftPlayers(seasonKey: string): Promise<MyNbaDraftPlayer[]>;
  /** Historical (Rewrite) season choices for the setup shelf. */
  listHistoricalScenarios(): Promise<MyNbaHistoricalScenario[]>;
}

/**
 * Persistence boundary, satisfied structurally by the Dexie repository in
 * `@hoop-rush/persistence`. Writes are compare-and-swap on revision and the
 * frozen-outcome capture commits in the same transaction as the state.
 * `createSlot` also makes the new slot active; `selectSlot` only moves the
 * active pointer (the state is then read back through `loadRun`).
 */
export interface HotSeatRepositoryPort {
  loadActiveRun(): Promise<HotSeatState | null>;
  /** Advances the active run; fails unless stored revision equals `expectedRevision`. */
  saveRun(state: HotSeatState, expectedRevision: number): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
  createSlot(state: HotSeatState, name: string): Promise<void>;
  listSlots(): Promise<MyNbaSaveSummary[]>;
  selectSlot(runId: string): Promise<void>;
  loadRun(runId: string): Promise<HotSeatState | null>;
  deleteSlot(runId: string): Promise<void>;
  renameSlot(runId: string, name: string): Promise<void>;
  /** Copies a slot under a new run id without moving the active pointer. */
  branchSlot(sourceRunId: string, branchRunId: string, name: string, nowIso: string): Promise<void>;
}
