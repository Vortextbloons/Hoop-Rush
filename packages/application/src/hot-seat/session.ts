import {
  franchiseIdSchema,
  hotSeatCommandResultSchema,
  hotSeatCommandSchema,
  hotSeatPhaseSchema,
  hotSeatScenarioIdSchema,
  hotSeatStatusSchema,
  hotSeatStateSchema,
  idSchema,
  myNbaRunVariantSchema,
  myNbaSetupSchema,
  seasonKeySchema,
  seedSchema,
  type HotSeatCommand,
  type HotSeatScenarioId,
  type HotSeatState,
  type MyNbaSetup,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  HotSeatServiceError,
  type HotSeatCommandDraft,
  type HotSeatDispatchOutcome,
  type HotSeatScenarioRecord,
  type HotSeatSnapshot,
  type MyNbaDraftPlayer,
  type MyNbaHistoricalScenario,
  type MyNbaSaveSummary,
  type MyNbaStartingSeason,
} from './contract.ts';
import type {
  HotSeatClockPort,
  HotSeatIdPort,
  HotSeatRepositoryPort,
  HotSeatRngPort,
  HotSeatWorkerPort,
} from './ports.ts';
import { errorMessage } from '../runtime/index.ts';

export interface HotSeatSessionTimingEntry {
  readonly phase: string;
  readonly durationMs: number;
  readonly seasonKey?: string;
  readonly commandType?: string;
}

export interface HotSeatSessionSavedStateEntry {
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly revision: number;
  readonly bytes: number;
  readonly writeMs: number;
}

/** Optional diagnostics sink; never affects session behavior or stored data. */
export interface HotSeatSessionTelemetry {
  timing(entry: HotSeatSessionTimingEntry): void;
  savedState?(entry: HotSeatSessionSavedStateEntry): void;
}

export interface HotSeatSessionOptions {
  readonly repository: HotSeatRepositoryPort;
  readonly worker: HotSeatWorkerPort;
  readonly clock: HotSeatClockPort;
  readonly ids: HotSeatIdPort;
  readonly rng: HotSeatRngPort;
  readonly telemetry?: HotSeatSessionTelemetry;
}

const OUTDATED_SAVE_MESSAGE =
  'this Hot Seat save was made by an older version of the game and cannot be resumed. Discard it to start a new scenario.';
const CORRUPT_SAVE_MESSAGE = 'this Hot Seat save is damaged and cannot be resumed.';

function saveLoadKind(error: unknown): 'unsupported' | 'corrupt' | null {
  if (typeof error !== 'object' || error === null || !('kind' in error)) return null;
  const kind = (error as { kind?: unknown }).kind;
  return kind === 'unsupported' || kind === 'corrupt' ? kind : null;
}

function isSaveConflict(error: unknown): boolean {
  return error instanceof Error && error.name === 'SaveConflictError';
}

function storageError(error: unknown, fallback: string): HotSeatServiceError {
  if (error instanceof HotSeatServiceError) return error;
  const kind = saveLoadKind(error);
  if (kind === 'unsupported')
    return new HotSeatServiceError('unsupported-version', OUTDATED_SAVE_MESSAGE);
  if (kind === 'corrupt') return new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
  if (isSaveConflict(error)) {
    return new HotSeatServiceError('active-exists', errorMessage(error, fallback));
  }
  return new HotSeatServiceError('storage', errorMessage(error, fallback));
}

function workerError(error: unknown, fallback: string): HotSeatServiceError {
  if (error instanceof HotSeatServiceError) return error;
  return new HotSeatServiceError('worker', errorMessage(error, fallback));
}

/** Slot-operation storage failures stay `storage` (never `active-exists`). */
function slotStorageError(error: unknown, fallback: string): HotSeatServiceError {
  if (error instanceof HotSeatServiceError) return error;
  const kind = saveLoadKind(error);
  if (kind === 'unsupported')
    return new HotSeatServiceError('unsupported-version', OUTDATED_SAVE_MESSAGE);
  if (kind === 'corrupt') return new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
  return new HotSeatServiceError('storage', errorMessage(error, fallback));
}

/** Trims/collapses a save name; rejects empty or over-long names locally. */
function slotName(name: string): string {
  const trimmed = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new HotSeatServiceError(
      'invalid-command',
      'give this save a name between 1 and 64 characters',
    );
  }
  return trimmed;
}

function slotRunId(runId: string): string {
  const parsed = idSchema.safeParse(runId);
  if (!parsed.success) {
    throw new HotSeatServiceError('invalid-command', 'that save slot could not be found');
  }
  return parsed.data;
}

/**
 * The run variant a state declares: top-level `state.variant` (the engine
 * agreement). Legacy states without it fall back to `'hot-seat'`.
 */
function variantOf(state: HotSeatState): string {
  const top = (state as { readonly variant?: unknown }).variant;
  return typeof top === 'string' && top.length > 0 ? top : 'hot-seat';
}

function assertCreatedMyNbaState(state: HotSeatState, setup: MyNbaSetup, runId: string): void {
  const mismatch = (): HotSeatServiceError =>
    new HotSeatServiceError(
      'worker',
      'hot seat worker returned a state that does not match the requested MyNBA setup',
    );
  if (
    state.runId !== runId ||
    variantOf(state) !== setup.kind ||
    state.revision !== 0 ||
    state.status !== 'active' ||
    state.frozenOutcome !== null
  ) {
    throw mismatch();
  }
  switch (setup.kind) {
    case 'franchise':
      if (
        state.seasonKey !== setup.seasonKey ||
        state.userTeamId !== setup.userTeamId ||
        state.header.scenarioId !== undefined
      ) {
        throw mismatch();
      }
      break;
    case 'fantasy-draft':
      if (state.seasonKey !== setup.seasonKey || state.userTeamId !== setup.userTeamId) {
        throw mismatch();
      }
      break;
    case 'hot-seat':
      if (state.header.scenarioId !== setup.scenarioId) throw mismatch();
      break;
    case 'historical':
      // Variant/run identity checks above are authoritative; the historical
      // builder owns how (or whether) it records its scenario id on the header.
      break;
  }
}

function parseState(value: unknown): HotSeatState {
  return hotSeatStateSchema.parse(value);
}

/**
 * Browser-facing Hot Seat session: one active save, all simulation behind
 * the injected worker port, and durable-before-visible state transitions.
 *
 * Invariants:
 * - Every mutating operation runs on one serial queue, so concurrent
 *   dispatches never interleave worker calls or saves and each command is
 *   stamped with the revision produced by the previous one.
 * - An accepted command is autosaved (compare-and-swap on revision) before
 *   the in-memory snapshot adopts it. A worker failure, a rejected command,
 *   or a save failure leaves both the snapshot and the stored save at the
 *   last durable revision, so the caller can retry or reload without loss.
 * - Starting a MyNBA run always creates a new independent slot; it never
 *   overwrites or deletes an existing save.
 */
export class HotSeatSession {
  private readonly repository: HotSeatRepositoryPort;
  private readonly worker: HotSeatWorkerPort;
  private readonly clock: HotSeatClockPort;
  private readonly ids: HotSeatIdPort;
  private readonly rng: HotSeatRngPort;
  private readonly telemetry: HotSeatSessionTelemetry | undefined;
  private state: HotSeatState | null = null;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: HotSeatSessionOptions) {
    this.repository = options.repository;
    this.worker = options.worker;
    this.clock = options.clock;
    this.ids = options.ids;
    this.rng = options.rng;
    this.telemetry = options.telemetry;
  }

  private nowMs(): number {
    return this.clock.nowMs?.() ?? 0;
  }

  private startTiming(): number {
    return this.telemetry === undefined ? 0 : this.nowMs();
  }

  private recordTiming(
    phase: string,
    startedAt: number,
    extra: { readonly seasonKey?: string; readonly commandType?: string } = {},
  ): number {
    if (this.telemetry === undefined) return 0;
    const durationMs = this.nowMs() - startedAt;
    this.telemetry.timing({ phase, durationMs, ...extra });
    return durationMs;
  }

  private serializedBytes(state: HotSeatState): number {
    try {
      const json = JSON.stringify(state);
      if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).byteLength;
      return json.length;
    } catch {
      return 0;
    }
  }

  private recordSavedState(state: HotSeatState, writeMs: number): void {
    if (this.telemetry?.savedState === undefined) return;
    this.telemetry.savedState({
      seasonKey: state.seasonKey,
      seasonYear: state.seasonYear,
      revision: state.revision,
      bytes: this.serializedBytes(state),
      writeMs,
    });
  }

  getSnapshot(): HotSeatSnapshot {
    return { state: this.state };
  }

  async loadActive(): Promise<HotSeatSnapshot> {
    return this.enqueue(async () => {
      const loadStart = this.startTiming();
      let loaded: HotSeatState | null;
      try {
        loaded = await this.repository.loadActiveRun();
      } catch (error) {
        throw storageError(error, 'unknown hot seat storage failure');
      }
      this.recordTiming('session-load-active', loadStart);
      if (loaded !== null) {
        const parseStart = this.startTiming();
        try {
          loaded = parseState(loaded);
        } catch {
          throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
        }
        this.recordTiming('session-load-active-parse', parseStart);
      }
      this.state = loaded;
      return { state: loaded };
    });
  }

  /**
   * Starts a brand-new MyNBA slot from `setup` under `name`, makes it the
   * active run, and adopts its state. Independent of every other slot:
   * starting here never overwrites or deletes an existing save.
   */
  async startMyNba(setup: MyNbaSetup, name: string): Promise<HotSeatState> {
    return this.enqueue(async () => {
      let requested: MyNbaSetup;
      try {
        requested = myNbaSetupSchema.parse(setup);
      } catch (error) {
        throw new HotSeatServiceError(
          'invalid-command',
          errorMessage(error, 'invalid MyNBA setup'),
        );
      }
      const label = slotName(name);
      const runId = this.newRunId();
      const runSeed = this.seedFromRng();
      const nowIso = this.nowIso();
      let created: unknown;
      const createWorkerStart = this.startTiming();
      try {
        created = await this.worker.createMyNbaRun({ setup: requested, runId, runSeed, nowIso });
      } catch (error) {
        throw workerError(error, 'hot seat worker failed to create the MyNBA run');
      }
      this.recordTiming('session-create-worker', createWorkerStart);
      let state: HotSeatState;
      try {
        if (typeof created !== 'object' || created === null) {
          throw new Error('hot seat worker returned a non-object state');
        }
        state = created as HotSeatState;
      } catch (error) {
        throw workerError(error, 'hot seat worker returned an invalid state');
      }
      assertCreatedMyNbaState(state, requested, runId);
      const createSlotStart = this.startTiming();
      try {
        await this.repository.createSlot(state, label);
      } catch (error) {
        throw slotStorageError(error, 'unknown hot seat storage failure');
      }
      const createSlotMs = this.recordTiming('session-create-slot', createSlotStart);
      this.recordSavedState(state, createSlotMs);
      this.state = state;
      return state;
    });
  }

  async listSlots(): Promise<MyNbaSaveSummary[]> {
    let raw: MyNbaSaveSummary[];
    const listStart = this.startTiming();
    try {
      raw = await this.repository.listSlots();
    } catch (error) {
      throw slotStorageError(error, 'unknown hot seat storage failure');
    }
    this.recordTiming('session-slot-list', listStart);
    if (!Array.isArray(raw)) {
      throw new HotSeatServiceError('storage', 'the saved games list was damaged');
    }
    const summaries: MyNbaSaveSummary[] = [];
    for (const rawEntry of raw) {
      const entry: unknown = rawEntry;
      if (typeof entry !== 'object' || entry === null) {
        continue;
      }
      const record = entry as Record<string, unknown>;
      if (
        typeof record.runId !== 'string' ||
        record.runId.length === 0 ||
        typeof record.name !== 'string' ||
        record.name.length === 0 ||
        typeof record.updatedAtIso !== 'string' ||
        record.updatedAtIso.length === 0 ||
        typeof record.isActive !== 'boolean'
      ) {
        continue;
      }
      const seasonKey = seasonKeySchema.safeParse(record.seasonKey);
      const userTeamId = franchiseIdSchema.safeParse(record.userTeamId);
      const kind = myNbaRunVariantSchema.safeParse(record.kind);
      if (!seasonKey.success || !userTeamId.success || !kind.success) {
        continue;
      }
      const phase = hotSeatPhaseSchema.safeParse(record.phase);
      const status = hotSeatStatusSchema.safeParse(record.status);
      const wins =
        typeof record.wins === 'number' && Number.isInteger(record.wins) && record.wins >= 0
          ? record.wins
          : undefined;
      const losses =
        typeof record.losses === 'number' && Number.isInteger(record.losses) && record.losses >= 0
          ? record.losses
          : undefined;
      const seed =
        typeof record.seed === 'number' &&
        Number.isInteger(record.seed) &&
        record.seed >= 1 &&
        record.seed <= 30
          ? record.seed
          : undefined;
      const seasonIndex =
        typeof record.seasonIndex === 'number' &&
        Number.isInteger(record.seasonIndex) &&
        record.seasonIndex >= 1 &&
        record.seasonIndex <= 60
          ? record.seasonIndex
          : undefined;
      summaries.push({
        runId: record.runId,
        name: record.name,
        updatedAtIso: record.updatedAtIso,
        seasonKey: seasonKey.data,
        userTeamId: userTeamId.data,
        ...(typeof record.scenarioId === 'string' && record.scenarioId.length > 0
          ? { scenarioId: record.scenarioId }
          : {}),
        kind: kind.data,
        isActive: record.isActive,
        ...(phase.success ? { phase: phase.data } : {}),
        ...(status.success ? { status: status.data } : {}),
        ...(wins === undefined ? {} : { wins }),
        ...(losses === undefined ? {} : { losses }),
        ...(seed === undefined ? {} : { seed }),
        ...(seasonIndex === undefined ? {} : { seasonIndex }),
      });
    }
    summaries.sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso));
    return summaries;
  }

  async selectSlot(runId: string): Promise<HotSeatState> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      const current = this.state;
      if (current !== null && current.runId === requestedId) return current;
      const selectStart = this.startTiming();
      try {
        await this.repository.selectSlot(requestedId);
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be opened');
      }
      this.recordTiming('session-select-slot', selectStart);
      let loaded: HotSeatState | null;
      const loadStart = this.startTiming();
      try {
        loaded = await this.repository.loadRun(requestedId);
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be loaded');
      }
      this.recordTiming('session-load-run', loadStart);
      if (loaded === null) {
        throw new HotSeatServiceError('storage', 'that save slot could not be found');
      }
      const parseStart = this.startTiming();
      let parsed: HotSeatState;
      try {
        parsed = parseState(loaded);
      } catch {
        throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
      }
      this.recordTiming('session-load-run-parse', parseStart);
      if (parsed.runId !== requestedId) {
        throw new HotSeatServiceError('storage', 'that save slot could not be opened');
      }
      this.state = parsed;
      return parsed;
    });
  }

  async deleteSlot(runId: string): Promise<void> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      const wasActive = this.state?.runId === requestedId;
      try {
        await this.repository.deleteSlot(requestedId);
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be deleted');
      }
      if (wasActive) {
        this.state = null;
        try {
          const loaded = await this.repository.loadActiveRun();
          this.state = loaded === null ? null : parseState(loaded);
        } catch {
          this.state = null;
        }
      }
    });
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      const label = slotName(name);
      try {
        await this.repository.renameSlot(requestedId, label);
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be renamed');
      }
    });
  }

  async branchSlot(runId: string): Promise<MyNbaSaveSummary> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      let source: HotSeatState | null;
      try {
        source = await this.repository.loadRun(requestedId);
      } catch (error) {
        throw slotStorageError(error, 'unknown hot seat storage failure');
      }
      if (source === null) {
        throw new HotSeatServiceError('storage', 'that save slot could not be found');
      }
      try {
        parseState(source);
      } catch {
        throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
      }
      const summaries = await this.listSlots();
      const sourceSummary = summaries.find((slot) => slot.runId === requestedId);
      const baseName = sourceSummary?.name ?? 'MyNBA Save';
      const branchName = slotName(
        baseName.length > 55
          ? `${baseName.slice(0, 55).trimEnd()} — branch`
          : `${baseName} — branch`,
      );
      const branchRunId = slotRunId(this.ids.newRunId());
      try {
        await this.repository.branchSlot(requestedId, branchRunId, branchName, this.clock.nowIso());
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be branched');
      }
      const branched = (await this.listSlots()).find((slot) => slot.runId === branchRunId);
      if (branched === undefined) {
        throw new HotSeatServiceError('storage', 'that save slot could not be branched');
      }
      return branched;
    });
  }

  async listStartingSeasons(): Promise<MyNbaStartingSeason[]> {
    try {
      const seasons = await this.worker.listStartingSeasons();
      if (!Array.isArray(seasons)) throw new Error('worker returned a non-list season catalog');
      return seasons;
    } catch (error) {
      throw workerError(error, 'hot seat worker failed to list starting seasons');
    }
  }

  async listDraftPlayers(seasonKey: string): Promise<MyNbaDraftPlayer[]> {
    if (typeof seasonKey !== 'string' || seasonKey.trim().length === 0) {
      throw new HotSeatServiceError('invalid-command', 'pick a season to list its players');
    }
    try {
      const players = await this.worker.listDraftPlayers(seasonKey.trim());
      if (!Array.isArray(players)) throw new Error('worker returned a non-list player pool');
      return players;
    } catch (error) {
      throw workerError(error, 'hot seat worker failed to list draft players');
    }
  }

  async listHistoricalScenarios(): Promise<MyNbaHistoricalScenario[]> {
    try {
      const scenarios = await this.worker.listHistoricalScenarios();
      if (!Array.isArray(scenarios)) throw new Error('worker returned a non-list scenario shelf');
      return scenarios;
    } catch (error) {
      throw workerError(error, 'hot seat worker failed to list historical seasons');
    }
  }

  async dispatch(draft: HotSeatCommandDraft): Promise<HotSeatDispatchOutcome> {
    return this.enqueue(async () => {
      const current = this.state;
      if (current === null) {
        throw new HotSeatServiceError('no-active-run', 'there is no active hot seat run');
      }
      const dispatchStart = this.startTiming();
      let command: HotSeatCommand;
      try {
        command = hotSeatCommandSchema.parse({
          ...draft,
          commandId: this.ids.newCommandId(),
          runId: current.runId,
          expectedRevision: current.revision,
        });
      } catch (error) {
        throw new HotSeatServiceError(
          'invalid-command',
          errorMessage(error, 'invalid hot seat command'),
        );
      }
      const nowIso = this.nowIso();
      const timingExtra = { seasonKey: current.seasonKey, commandType: command.type };
      let outcome: unknown;
      const workerStart = this.startTiming();
      try {
        outcome = await this.worker.dispatchCommand({
          state: current,
          command,
          nowIso,
        });
      } catch (error) {
        throw workerError(error, 'hot seat worker failed to run the command');
      }
      this.recordTiming('session-dispatch-worker', workerStart, timingExtra);
      let nextState: HotSeatState;
      let result: HotSeatDispatchOutcome['result'];
      const resultParseStart = this.startTiming();
      try {
        const parsed = outcome as { state: unknown; result: unknown };
        if (typeof parsed.state !== 'object' || parsed.state === null) {
          throw new Error('hot seat worker returned a non-object state');
        }
        // The worker port validates the wire state schema at the transport
        // boundary; keeping its object identity lets the transport reuse the
        // worker's cached state token on the next query/dispatch.
        nextState = parsed.state as HotSeatState;
        result = hotSeatCommandResultSchema.parse(parsed.result);
      } catch (error) {
        throw workerError(error, 'hot seat worker returned an invalid outcome');
      }
      this.recordTiming('session-dispatch-result-parse', resultParseStart, timingExtra);
      if (
        result.commandId !== command.commandId ||
        result.runId !== current.runId ||
        result.revisionBefore !== current.revision
      ) {
        throw new HotSeatServiceError(
          'worker',
          'hot seat worker outcome does not match the dispatched command',
        );
      }
      if (result.status === 'rejected') {
        if (result.revisionAfter !== result.revisionBefore) {
          throw new HotSeatServiceError(
            'worker',
            'hot seat worker rejected the command but advanced the revision',
          );
        }
        // Rejections change nothing durable: no save, no snapshot adoption.
        this.recordTiming('session-dispatch-total', dispatchStart, timingExtra);
        return { state: current, result };
      }
      if (
        result.revisionAfter !== current.revision + 1 ||
        nextState.revision !== result.revisionAfter ||
        nextState.runId !== current.runId ||
        nextState.updatedAtIso !== nowIso
      ) {
        throw new HotSeatServiceError(
          'worker',
          'hot seat worker accepted the command but returned a mismatched state',
        );
      }
      const saveStart = this.startTiming();
      try {
        await this.repository.saveRun(nextState, current.revision);
      } catch (error) {
        // The new state is not adopted: snapshot and storage stay on the last
        // durable revision and the caller may retry the same decision.
        this.recordTiming('session-dispatch-save', saveStart, timingExtra);
        throw storageError(error, 'unknown hot seat storage failure');
      }
      const saveMs = this.recordTiming('session-dispatch-save', saveStart, timingExtra);
      this.recordSavedState(nextState, saveMs);
      this.recordTiming('session-dispatch-total', dispatchStart, timingExtra);
      this.state = nextState;
      return { state: nextState, result };
    });
  }

  async loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null> {
    const requested = hotSeatScenarioIdSchema.safeParse(scenarioId);
    if (!requested.success) {
      throw new HotSeatServiceError('invalid-command', `unknown hot seat scenario ${scenarioId}`);
    }
    try {
      return await this.repository.loadScenarioRecord(requested.data);
    } catch (error) {
      throw storageError(error, 'unknown hot seat storage failure');
    }
  }

  async listScenarioRecords(): Promise<HotSeatScenarioRecord[]> {
    try {
      return await this.repository.listScenarioRecords();
    } catch (error) {
      throw storageError(error, 'unknown hot seat storage failure');
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private nowIso(): string {
    const nowIso = this.clock.nowIso();
    if (typeof nowIso !== 'string' || nowIso.length === 0 || nowIso.length > 64) {
      throw new HotSeatServiceError(
        'configuration',
        'hot seat clock port must return a non-empty ISO timestamp',
      );
    }
    return nowIso;
  }

  private newRunId(): string {
    try {
      return idSchema.parse(this.ids.newRunId());
    } catch (error) {
      throw new HotSeatServiceError(
        'configuration',
        `hot seat id port returned an invalid run id: ${errorMessage(error, 'invalid id')}`,
      );
    }
  }

  private seedFromRng(): Seed {
    let seed = '';
    for (let index = 0; index < 4; index += 1) {
      const value = this.rng.next();
      if (!Number.isFinite(value) || value < 0 || value >= 1) {
        throw new HotSeatServiceError(
          'configuration',
          'hot seat rng port must return finite floats in [0, 1)',
        );
      }
      seed += Math.floor(value * 0x1_0000_0000)
        .toString(16)
        .padStart(8, '0');
    }
    try {
      return seedSchema.parse(seed);
    } catch (error) {
      throw new HotSeatServiceError(
        'configuration',
        `hot seat rng port produced an invalid seed: ${errorMessage(error, 'invalid seed')}`,
      );
    }
  }
}
