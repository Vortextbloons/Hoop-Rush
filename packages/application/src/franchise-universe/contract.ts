import type {
  FranchiseId,
  UniverseCommand,
  UniverseCommandResult,
  HotSeatFrozenOutcome,
  HotSeatGrade,
  UniversePhase,
  HotSeatScenarioId,
  UniverseStatus,
  UniverseState,
  UniverseSetup,
  UniverseSetupKind,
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

export type UniverseServiceErrorCode =
  | 'no-active-run'
  | 'active-exists'
  | 'invalid-command'
  | 'worker'
  | 'storage'
  | 'unsupported-version'
  | 'corrupt-save'
  | 'configuration';

export class UniverseServiceError extends ModeServiceError<UniverseServiceErrorCode> {
  constructor(code: UniverseServiceErrorCode, message: string) {
    super(code, message, 'UniverseServiceError');
  }
}

/**
 * A Hot Seat command as the UI submits it: the typed payload from
 * `universeCommandSchema` without the identity fields the session stamps
 * (`commandId`, `runId`, `expectedRevision`).
 */
export type UniverseCommandDraft = CommandDraft<
  UniverseCommand,
  'commandId' | 'runId' | 'expectedRevision'
>;

export type UniverseSnapshot = ModeSnapshot<UniverseState>;

export type UniverseDispatchOutcome = ModeDispatchOutcome<UniverseState, UniverseCommandResult>;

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
export interface UniverseSaveSummary {
  readonly runId: string;
  readonly name: string;
  readonly updatedAtIso: string;
  readonly seasonKey: SeasonKey;
  readonly userTeamId: FranchiseId;
  readonly scenarioId?: string;
  readonly kind: UniverseSetupKind;
  readonly isActive: boolean;
  /** Phase/status/career record at last save; absent on saves predating these fields. */
  readonly phase?: UniversePhase;
  readonly status?: UniverseStatus;
  readonly wins?: number;
  readonly losses?: number;
  /** Current-season conference seed at last save; absent before any game is played. */
  readonly seed?: number;
  readonly seasonIndex?: number;
}

/** One season choice (with its teams) in the MyNBA franchise/fantasy picker. */
export interface UniverseStartingSeason {
  readonly seasonKey: SeasonKey;
  readonly teams: readonly {
    readonly teamId: FranchiseId;
    readonly name: string;
    /** Catalog star preview for an informed pick; absent from older workers. */
    readonly starPlayerName?: string | null;
    readonly topOverall?: number | null;
    readonly coreOverall?: number | null;
  }[];
}

/** One fantasy-draft pool row, served from the worker's historical catalog. */
export interface UniverseDraftPlayer {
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

export interface UniverseSessionService extends ModeDispatchService<
  UniverseSnapshot,
  UniverseCommandDraft,
  UniverseDispatchOutcome
> {
  /**
   * Starts a new independent MyNBA save slot from `setup` under `name` and
   * makes it the active run. Existing slots are never overwritten.
   */
  startUniverse(setup: UniverseSetup, name: string): Promise<UniverseState>;
  /** All save slots, most recently updated first. */
  listSlots(): Promise<UniverseSaveSummary[]>;
  /** Makes `runId` the active slot and adopts its state as the snapshot. */
  selectSlot(runId: string): Promise<UniverseState>;
  /** Deletes a slot; deleting the active slot leaves no active run. */
  deleteSlot(runId: string): Promise<void>;
  renameSlot(runId: string, name: string): Promise<void>;
  /** Copies a slot into an independent branch (new run id, same seed/state); never activates it. */
  branchSlot(runId: string): Promise<UniverseSaveSummary>;
  listStartingSeasons(): Promise<UniverseStartingSeason[]>;
  listDraftPlayers(seasonKey: string): Promise<UniverseDraftPlayer[]>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
}
