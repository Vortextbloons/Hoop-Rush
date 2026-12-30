import {
  hotSeatCommandResultSchema,
  hotSeatCommandSchema,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
  idSchema,
  seedSchema,
  type HotSeatCommand,
  type HotSeatScenarioId,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  HotSeatServiceError,
  type HotSeatCommandDraft,
  type HotSeatDispatchOutcome,
  type HotSeatScenarioRecord,
  type HotSeatSnapshot,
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
