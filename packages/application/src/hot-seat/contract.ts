import type {
  HotSeatCommand,
  HotSeatCommandResult,
  HotSeatFrozenOutcome,
  HotSeatGrade,
  HotSeatScenarioId,
  HotSeatState,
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

export interface HotSeatSessionService {
  getSnapshot(): HotSeatSnapshot;
  loadActive(): Promise<HotSeatSnapshot>;
  startScenario(
    scenarioId: HotSeatScenarioId,
    options?: { readonly replace?: boolean },
  ): Promise<HotSeatState>;
  dispatch(draft: HotSeatCommandDraft): Promise<HotSeatDispatchOutcome>;
  discardActive(): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
}
