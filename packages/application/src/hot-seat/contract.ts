import type {
  FranchiseId,
  HotSeatCommand,
  HotSeatCommandResult,
  HotSeatFrozenOutcome,
  HotSeatGrade,
  HotSeatScenarioId,
  HotSeatState,
  MyNbaSetup,
  MyNbaSetupKind,
  PlayerId,
  Position,
  SeasonKey,
} from '@hoop-rush/data-contracts';

export type HotSeatServiceErrorCode =
  | 'no-active-run'
  | 'active-exists'
  | 'invalid-command'
  | 'worker'
  | 'storage'
  | 'unsupported-version'
  | 'corrupt-save'
  | 'configuration';

export class HotSeatServiceError extends Error {
  readonly code: HotSeatServiceErrorCode;
  constructor(code: HotSeatServiceErrorCode, message: string) {
    super(message);
    this.name = 'HotSeatServiceError';
    this.code = code;
  }
}

/**
 * A Hot Seat command as the UI submits it: the typed payload from
 * `hotSeatCommandSchema` without the identity fields the session stamps
 * (`commandId`, `runId`, `expectedRevision`).
 */
export type HotSeatCommandDraft = HotSeatCommand extends infer Command
  ? Command extends unknown
    ? Omit<Command, 'commandId' | 'runId' | 'expectedRevision'>
    : never
  : never;

export interface HotSeatSnapshot {
  readonly state: HotSeatState | null;
}

export interface HotSeatDispatchOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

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
  // Plain strings here (not SeasonKey/FranchiseId) to stay structurally
  // identical to persistence's HotSeatSaveSummary; values are branded at
  // runtime. Picker/catalog summaries below use the branded ids.
  readonly seasonKey: string;
  readonly userTeamId: string;
  readonly scenarioId?: string;
  readonly kind: MyNbaSetupKind;
  readonly isActive: boolean;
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

export interface HotSeatSessionService {
  getSnapshot(): HotSeatSnapshot;
  loadActive(): Promise<HotSeatSnapshot>;
  startScenario(
    scenarioId: HotSeatScenarioId,
    options?: { readonly replace?: boolean },
  ): Promise<HotSeatState>;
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
  listStartingSeasons(): Promise<MyNbaStartingSeason[]>;
  listDraftPlayers(seasonKey: string): Promise<MyNbaDraftPlayer[]>;
  listHistoricalScenarios(): Promise<MyNbaHistoricalScenario[]>;
  dispatch(draft: HotSeatCommandDraft): Promise<HotSeatDispatchOutcome>;
  discardActive(): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
}
