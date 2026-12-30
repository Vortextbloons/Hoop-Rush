import type {
  FranchiseId,
  HotSeatCommand,
  HotSeatCommandResult,
  HotSeatFrozenOutcome,
  HotSeatGrade,
  HotSeatPhase,
  HotSeatScenarioId,
  HotSeatStatus,
  HotSeatState,
  MyNbaSetup,
  MyNbaSetupKind,
  PlayerId,
  Position,
  SeasonKey,
} from '@hoop-rush/data-contracts';
import {
  ModeServiceError,
  type CommandDraft,
  type ModeDispatchOutcome,
  type ModeDispatchService,
  type ModeSnapshot,
} from '../runtime/index.ts';

export type HotSeatServiceErrorCode =
  | 'no-active-run'
  | 'active-exists'
  | 'invalid-command'
  | 'worker'
  | 'storage'
  | 'unsupported-version'
  | 'corrupt-save'
  | 'configuration';

export class HotSeatServiceError extends ModeServiceError<HotSeatServiceErrorCode> {
  constructor(code: HotSeatServiceErrorCode, message: string) {
    super(code, message, 'HotSeatServiceError');
  }
}

/**
 * A Hot Seat command as the UI submits it: the typed payload from
 * `hotSeatCommandSchema` without the identity fields the session stamps
 * (`commandId`, `runId`, `expectedRevision`).
 */
export type HotSeatCommandDraft = CommandDraft<
  HotSeatCommand,
  'commandId' | 'runId' | 'expectedRevision'
>;

export type HotSeatSnapshot = ModeSnapshot<HotSeatState>;

export type HotSeatDispatchOutcome = ModeDispatchOutcome<HotSeatState, HotSeatCommandResult>;

export interface HotSeatBestGradeRecord {
  readonly grade: HotSeatGrade;
  readonly score: number;
  readonly runId: string;
  readonly frozenOutcome: HotSeatFrozenOutcome;
}

export interface HotSeatFinalRecord {
  readonly runId: string;
  readonly frozenOutcome: HotSeatFrozenOutcome;
  readonly capturedAtIso: string;
}

/**
 * Durable per-scenario record kept outside the single active save: the most
 * recent frozen final report and the best grade ever achieved. Both survive
 * replaying the scenario, discarding a finished run, and ungraded
 * continued play.
 */
export interface HotSeatScenarioRecord {
  readonly scenarioId: HotSeatScenarioId;
  readonly best: HotSeatBestGradeRecord | null;
  readonly final: HotSeatFinalRecord | null;
  readonly updatedAtIso: string;
}

/**
 * One independent MyNBA save slot as the save manager lists it. Produced by
 * the persistence layer (`listSlots`); the shape is deliberately flat so the
 * shelf never needs the full run state to render.
 */
export interface MyNbaSaveSummary {
  readonly runId: string;
  readonly name: string;
  readonly updatedAtIso: string;
  readonly seasonKey: SeasonKey;
  readonly userTeamId: FranchiseId;
  readonly scenarioId?: string;
  readonly kind: MyNbaSetupKind;
  readonly isActive: boolean;
  /** Phase/status/career record at last save; absent on saves predating these fields. */
  readonly phase?: HotSeatPhase;
  readonly status?: HotSeatStatus;
  readonly wins?: number;
  readonly losses?: number;
  /** Current-season conference seed at last save; absent before any game is played. */
  readonly seed?: number;
  readonly seasonIndex?: number;
}

/** One season choice (with its teams) in the MyNBA franchise/fantasy picker. */
export interface MyNbaStartingSeason {
  readonly seasonKey: SeasonKey;
  readonly teams: readonly { readonly teamId: FranchiseId; readonly name: string }[];
}

/** One fantasy-draft pool row, served from the worker's historical catalog. */
export interface MyNbaDraftPlayer {
  readonly playerId: PlayerId;
  readonly name: string;
  readonly displayName: string;
  readonly teamId: FranchiseId;
  readonly position: Position;
  readonly playable: readonly Position[];
  readonly overall: number;
  /** Simulation-dollar salary the builder will assign this player (fantasy payroll preview). */
  readonly salaryDollars?: number;
}

/** One historical (Rewrite) season choice for the MyNBA setup shelf. */
export interface MyNbaHistoricalScenario {
  readonly scenarioId: string;
  readonly seasonKey: SeasonKey;
  readonly teamId: FranchiseId;
  readonly teamName: string;
  readonly title: string;
  readonly premise: string;
}

export interface HotSeatSessionService extends ModeDispatchService<
  HotSeatSnapshot,
  HotSeatCommandDraft,
  HotSeatDispatchOutcome
> {
  /**
   * Starts a new independent MyNBA save slot from `setup` under `name` and
   * makes it the active run. Existing slots are never overwritten.
   */
  startMyNba(setup: MyNbaSetup, name: string): Promise<HotSeatState>;
  /** All save slots, most recently updated first. */
  listSlots(): Promise<MyNbaSaveSummary[]>;
  /** Makes `runId` the active slot and adopts its state as the snapshot. */
  selectSlot(runId: string): Promise<HotSeatState>;
  /** Deletes a slot; deleting the active slot leaves no active run. */
  deleteSlot(runId: string): Promise<void>;
  renameSlot(runId: string, name: string): Promise<void>;
  /** Copies a slot into an independent branch (new run id, same seed/state); never activates it. */
  branchSlot(runId: string): Promise<MyNbaSaveSummary>;
  listStartingSeasons(): Promise<MyNbaStartingSeason[]>;
  listDraftPlayers(seasonKey: string): Promise<MyNbaDraftPlayer[]>;
  listHistoricalScenarios(): Promise<MyNbaHistoricalScenario[]>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
}
