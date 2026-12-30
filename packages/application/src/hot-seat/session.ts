import {
  hotSeatCommandResultSchema,
  hotSeatCommandSchema,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
  idSchema,
  myNbaSetupSchema,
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

export interface HotSeatSessionOptions {
  readonly repository: HotSeatRepositoryPort;
  readonly worker: HotSeatWorkerPort;
  readonly clock: HotSeatClockPort;
  readonly ids: HotSeatIdPort;
  readonly rng: HotSeatRngPort;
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

function scenarioIdOf(state: HotSeatState): HotSeatScenarioId | null {
  const parsed = hotSeatScenarioIdSchema.safeParse(state.header.scenarioId);
  return parsed.success ? parsed.data : null;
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
 * - Starting a scenario refuses to overwrite an active save unless the
 *   caller explicitly passes `{ replace: true }`.
 */
export class HotSeatSession {
  private readonly repository: HotSeatRepositoryPort;
  private readonly worker: HotSeatWorkerPort;
  private readonly clock: HotSeatClockPort;
  private readonly ids: HotSeatIdPort;
  private readonly rng: HotSeatRngPort;
  private state: HotSeatState | null = null;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: HotSeatSessionOptions) {
    this.repository = options.repository;
    this.worker = options.worker;
    this.clock = options.clock;
    this.ids = options.ids;
    this.rng = options.rng;
  }

  getSnapshot(): HotSeatSnapshot {
    return { state: this.state };
  }

  async loadActive(): Promise<HotSeatSnapshot> {
    return this.enqueue(async () => {
      let loaded: HotSeatState | null;
      try {
        loaded = await this.repository.loadActiveRun();
      } catch (error) {
        throw storageError(error, 'unknown hot seat storage failure');
      }
      if (loaded !== null) {
        try {
          loaded = parseState(loaded);
        } catch {
          throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
        }
      }
      this.state = loaded;
      return { state: loaded };
    });
  }

  async startScenario(
    scenarioId: HotSeatScenarioId,
    options: { readonly replace?: boolean } = {},
  ): Promise<HotSeatState> {
    return this.enqueue(async () => {
      const requested = hotSeatScenarioIdSchema.safeParse(scenarioId);
      if (!requested.success) {
        throw new HotSeatServiceError('invalid-command', `unknown hot seat scenario ${scenarioId}`);
      }
      let existing: HotSeatState | null;
      try {
        existing = await this.repository.loadActiveRun();
      } catch (error) {
        throw storageError(error, 'unknown hot seat storage failure');
      }
      if (existing !== null) {
        try {
          existing = parseState(existing);
        } catch {
          throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
        }
        // Adopt the peeked save so a refused or failed replace cannot strand
        // the session with an empty snapshot while a save still exists.
        this.state = existing;
        if (options.replace !== true) {
          throw new HotSeatServiceError(
            'active-exists',
            'a hot seat run is already in progress; discard it or start over explicitly to replace it',
          );
        }
      }

      const runId = this.newRunId();
      const runSeed = this.seedFromRng();
      const nowIso = this.nowIso();
      let created: unknown;
      try {
        created = await this.worker.createRun({
          scenarioId: requested.data,
          runId,
          runSeed,
          nowIso,
        });
      } catch (error) {
        throw workerError(error, 'hot seat worker failed to create the scenario');
      }
      let state: HotSeatState;
      try {
        if (typeof created !== 'object' || created === null) {
          throw new Error('hot seat worker returned a non-object state');
        }
        state = created as HotSeatState;
      } catch (error) {
        throw workerError(error, 'hot seat worker returned an invalid state');
      }
      if (
        state.runId !== runId ||
        scenarioIdOf(state) !== requested.data ||
        state.revision !== 0 ||
        state.status !== 'active' ||
        state.frozenOutcome !== null
      ) {
        throw new HotSeatServiceError(
          'worker',
          'hot seat worker returned a state that does not match the requested scenario',
        );
      }
      try {
        if (existing !== null) await this.repository.replaceActiveRun(state);
        else await this.repository.saveNewRun(state);
      } catch (error) {
        throw storageError(error, 'unknown hot seat storage failure');
      }
      this.state = state;
      return state;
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
      if (typeof this.worker.createMyNbaRun !== 'function') {
        throw new HotSeatServiceError(
          'worker',
          'this hot seat worker cannot start MyNBA runs yet',
        );
      }
      if (typeof this.repository.createSlot !== 'function') {
        throw new HotSeatServiceError(
          'storage',
          'this save storage does not support MyNBA save slots yet',
        );
      }
      const runId = this.newRunId();
      const runSeed = this.seedFromRng();
      const nowIso = this.nowIso();
      let created: unknown;
      try {
        created = await this.worker.createMyNbaRun({ setup: requested, runId, runSeed, nowIso });
      } catch (error) {
        throw workerError(error, 'hot seat worker failed to create the MyNBA run');
      }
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
      try {
        await this.repository.createSlot(state, label);
      } catch (error) {
        throw slotStorageError(error, 'unknown hot seat storage failure');
      }
      this.state = state;
      return state;
    });
  }

  async listSlots(): Promise<MyNbaSaveSummary[]> {
    if (typeof this.repository.listSlots !== 'function') {
      throw new HotSeatServiceError(
        'storage',
        'this save storage does not support MyNBA save slots yet',
      );
    }
    let raw: MyNbaSaveSummary[];
    try {
      raw = await this.repository.listSlots();
    } catch (error) {
      throw slotStorageError(error, 'unknown hot seat storage failure');
    }
    if (!Array.isArray(raw)) {
      throw new HotSeatServiceError('storage', 'the saved games list was damaged');
    }
    const summaries: MyNbaSaveSummary[] = [];
    for (const entry of raw) {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        typeof entry.runId !== 'string' ||
        entry.runId.length === 0 ||
        typeof entry.name !== 'string' ||
        entry.name.length === 0 ||
        typeof entry.updatedAtIso !== 'string' ||
        typeof entry.seasonKey !== 'string' ||
        typeof entry.userTeamId !== 'string' ||
        typeof entry.isActive !== 'boolean'
      ) {
        continue;
      }
      summaries.push({
        runId: entry.runId,
        name: entry.name,
        updatedAtIso: entry.updatedAtIso,
        seasonKey: entry.seasonKey,
        userTeamId: entry.userTeamId,
        ...(typeof entry.scenarioId === 'string' && entry.scenarioId.length > 0
          ? { scenarioId: entry.scenarioId }
          : {}),
        kind: entry.kind,
        isActive: entry.isActive,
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
      if (
        typeof this.repository.selectSlot !== 'function' &&
        typeof this.repository.loadRun !== 'function'
      ) {
        throw new HotSeatServiceError(
          'storage',
          'this save storage does not support MyNBA save slots yet',
        );
      }
      try {
        if (typeof this.repository.selectSlot === 'function') {
          await this.repository.selectSlot(requestedId);
        }
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be opened');
      }
      let loaded: HotSeatState | null = null;
      try {
        if (typeof this.repository.loadRun === 'function') {
          loaded = await this.repository.loadRun(requestedId);
        }
        if (loaded === null) loaded = await this.repository.loadActiveRun();
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be loaded');
      }
      if (loaded === null) {
        throw new HotSeatServiceError('storage', 'that save slot could not be found');
      }
      let parsed: HotSeatState;
      try {
        parsed = parseState(loaded);
      } catch {
        throw new HotSeatServiceError('corrupt-save', CORRUPT_SAVE_MESSAGE);
      }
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
      if (typeof this.repository.deleteSlot !== 'function') {
        throw new HotSeatServiceError(
          'storage',
          'this save storage does not support MyNBA save slots yet',
        );
      }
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
      if (typeof this.repository.renameSlot !== 'function') {
        throw new HotSeatServiceError(
          'storage',
          'this save storage does not support MyNBA save slots yet',
        );
      }
      try {
        await this.repository.renameSlot(requestedId, label);
      } catch (error) {
        throw slotStorageError(error, 'that save slot could not be renamed');
      }
    });
  }

  async listStartingSeasons(): Promise<MyNbaStartingSeason[]> {
    if (typeof this.worker.listStartingSeasons !== 'function') {
      throw new HotSeatServiceError(
        'worker',
        'this hot seat worker cannot list starting seasons yet',
      );
    }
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
    if (typeof this.worker.listDraftPlayers !== 'function') {
      throw new HotSeatServiceError(
        'worker',
        'this hot seat worker cannot list draft players yet',
      );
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
    if (typeof this.worker.listHistoricalScenarios !== 'function') {
      throw new HotSeatServiceError(
        'worker',
        'this hot seat worker cannot list historical seasons yet',
      );
    }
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
      let outcome: unknown;
      try {
        outcome = await this.worker.dispatchCommand({
          state: current,
          command,
          nowIso,
        });
      } catch (error) {
        throw workerError(error, 'hot seat worker failed to run the command');
      }
      let nextState: HotSeatState;
      let result: HotSeatDispatchOutcome['result'];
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
      try {
        await this.repository.saveRun(nextState, current.revision);
      } catch (error) {
        // The new state is not adopted: snapshot and storage stay on the last
        // durable revision and the caller may retry the same decision.
        throw storageError(error, 'unknown hot seat storage failure');
      }
      this.state = nextState;
      return { state: nextState, result };
    });
  }

  async discardActive(): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.repository.clearActiveRun();
      } catch (error) {
        throw storageError(error, 'unknown hot seat storage failure');
      }
      this.state = null;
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
