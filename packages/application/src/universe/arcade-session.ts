import {
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  canonicalJson,
  franchiseIdSchema,
  idSchema,
  seasonDigestHex,
  seasonKeySchema,
  seedSchema,
  universeEditionArcadeCommandSchema,
  universeEditionArcadeRunStateSchema,
  universeRuleSnapshotSchema,
  type UniverseEditionArcadeCommand,
  type UniverseEditionArcadeCommandResult,
  type UniverseEditionArcadeRunState,
  type UniverseEditionArcadeSummary,
  type UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';
import { resolveUniverseRules, summarizeUniverseEditionArcade, universeRulesDigest } from '@hoop-rush/engine';
import { errorMessage } from '../runtime/index.ts';
import {
  UniverseEditionServiceError,
  type UniverseArcadePrecomputeProgress,
  type UniverseArcadePresetId,
  type UniverseArcadeSnapshot,
  type UniverseArcadeSnapshotListener,
  type UniverseArcadeStartSetup,
  type UniverseEditionSaveSummary,
} from './contract.ts';
import type {
  UniverseEditionArcadeRepositoryPort,
  UniverseEditionArcadeWorkerPort,
  UniverseEditionClockPort,
  UniverseEditionHistorySummary,
  UniverseEditionIdPort,
  UniverseEditionLoadedRun,
} from './ports.ts';

export interface UniverseArcadeSessionOptions {
  readonly repository: UniverseEditionArcadeRepositoryPort;
  readonly worker: UniverseEditionArcadeWorkerPort;
  readonly clock: UniverseEditionClockPort;
  readonly ids: UniverseEditionIdPort;
  /** Start CPU precompute automatically after start/load of a draft-phase run. Default true. */
  readonly autoPrecompute?: boolean;
}

const LOCK_COMMANDS: ReadonlySet<string> = new Set(['classic-lock', 'sandbox-lock', 'havoc-lock-lineup']);
const ARCADE_KINDS: ReadonlySet<string> = new Set(['classic', 'sandbox', 'havoc']);

function saveLoadKind(error: unknown): 'unsupported' | 'corrupt' | null {
  if (typeof error !== 'object' || error === null || !('kind' in error)) return null;
  const kind = (error as { kind?: unknown }).kind;
  return kind === 'unsupported' || kind === 'corrupt' ? kind : null;
}

function errorNamed(error: unknown, name: string): boolean {
  return error instanceof Error && error.name === name;
}

/** Maps persistence failures (matched structurally; application never imports persistence). */
function storageError(error: unknown, fallback: string): UniverseEditionServiceError {
  if (error instanceof UniverseEditionServiceError) return error;
  const kind = saveLoadKind(error);
  if (kind === 'unsupported') {
    return new UniverseEditionServiceError(
      'unsupported-version',
      'this Universe save was made by a newer version and cannot be opened by this build',
    );
  }
  if (kind === 'corrupt') {
    return new UniverseEditionServiceError('corrupt-save', 'this Universe save is damaged and cannot be opened');
  }
  if (errorNamed(error, 'SaveStaleError')) {
    return new UniverseEditionServiceError(
      'stale-save',
      errorMessage(error, 'this Universe save changed underneath this session; reload it before continuing'),
    );
  }
  if (errorNamed(error, 'SaveConflictError')) {
    return new UniverseEditionServiceError('conflict', errorMessage(error, 'this Universe save could not be written without a conflict'));
  }
  return new UniverseEditionServiceError('storage', errorMessage(error, fallback));
}

function workerError(error: unknown, fallback: string): UniverseEditionServiceError {
  if (error instanceof UniverseEditionServiceError) return error;
  return new UniverseEditionServiceError('worker', errorMessage(error, fallback));
}

/** 64-hex digest over canonical JSON (two 32-hex passes, matching the ledger digest shape). */
function payloadDigestOf(command: UniverseEditionArcadeCommand): string {
  const material = canonicalJson(command);
  return seasonDigestHex(`universe-arcade-command:a:${material}`) + seasonDigestHex(`universe-arcade-command:b:${material}`);
}

function slotName(name: string | undefined, fallback: string): string {
  const trimmed = (name ?? fallback).trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new UniverseEditionServiceError('invalid-command', 'give this save a name between 1 and 64 characters');
  }
  return trimmed;
}

function slotRunId(runId: string): string {
  const parsed = idSchema.safeParse(runId);
  if (!parsed.success) {
    throw new UniverseEditionServiceError('invalid-command', 'that save slot could not be found');
  }
  return parsed.data;
}

function isArcadeLoaded(loaded: UniverseEditionLoadedRun): loaded is Extract<UniverseEditionLoadedRun, { mode: 'arcade' }> {
  return loaded.mode === 'arcade';
}

/**
 * Shared session for the arcade Universe presets (Classic, Sandbox, Havoc).
 *
 * Invariants mirror the legacy full-roster session: every mutation runs on
 * one serial queue, a command is only published to the snapshot after its
 * compare-and-swap commit is durable, and rejections or failures leave
 * both the snapshot and storage at the last durable revision.
 *
 * CPU precompute is deliberately NOT queued with drafts: it runs
 * fire-and-forget against a snapshot of the draft state (the transport
 * executes it on a dedicated worker, so the command worker stays free),
 * and only its short merge+commit runs on the serial queue. Draft picks
 * therefore save immediately while precompute is pending; when the job
 * resolves, the merge attaches its `cpuPrecompute` to the LATEST state
 * (preserving any picks made meanwhile) and commits it as the next
 * revision. Stale, wrong-run, cancelled, or post-lock results are
 * discarded without mutating durable state. Lock commands never wait for
 * the background job: they discard it and the engine computes CPU
 * results inline when the state lacks them.
 */
export class UniverseArcadeSession {
  private readonly repository: UniverseEditionArcadeRepositoryPort;
  private readonly worker: UniverseEditionArcadeWorkerPort;
  private readonly clock: UniverseEditionClockPort;
  private readonly ids: UniverseEditionIdPort;
  private readonly autoPrecompute: boolean;

  private state: UniverseEditionArcadeRunState | null = null;
  private summary: UniverseEditionArcadeSummary | null = null;
  private presetId: UniverseArcadePresetId | null = null;
  private precompute: UniverseArcadePrecomputeProgress = { status: 'idle', completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES };
  private error: string | null = null;
  private loading = false;
  private snapshot: UniverseArcadeSnapshot;
  private readonly listeners = new Set<UniverseArcadeSnapshotListener>();
  private tail: Promise<void> = Promise.resolve();
  private precomputeJob: Promise<void> | null = null;
  private precomputeJobRunId: string | null = null;
  private activePrecomputeRequestId: string | null = null;
  private readonly cancelledRequests = new Set<string>();
  private disposed = false;

  constructor(options: UniverseArcadeSessionOptions) {
    this.repository = options.repository;
    this.worker = options.worker;
    this.clock = options.clock;
    this.ids = options.ids;
    this.autoPrecompute = options.autoPrecompute ?? true;
    this.snapshot = this.buildSnapshot();
  }

  subscribe(listener: UniverseArcadeSnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): UniverseArcadeSnapshot {
    return this.snapshot;
  }

  /**
   * Loads the active run for one arcade scope. A missing slot leaves the
   * snapshot empty; corrupt/unsupported saves surface as service errors and
   * are never hidden. Draft-phase runs without CPU precompute start the
   * background precompute (unless disabled via options).
   */
  async load(presetId: UniverseArcadePresetId): Promise<void> {
    return this.enqueue(async () => {
      if (presetId !== 'classic' && presetId !== 'sandbox' && presetId !== 'havoc') {
        throw new UniverseEditionServiceError('invalid-command', 'load expects a classic, sandbox, or havoc run');
      }
      this.loading = true;
      this.emit();
      try {
        let loaded: UniverseEditionLoadedRun | null;
        try {
          loaded = await this.repository.loadActiveRun(presetId);
        } catch (error) {
          throw storageError(error, 'unknown universe storage failure');
        }
        if (loaded === null) {
          this.invalidateBackgroundPrecompute();
          this.state = null;
          this.summary = null;
          this.presetId = presetId;
          this.precompute = { status: 'idle', completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES };
          this.error = null;
          return;
        }
        if (!isArcadeLoaded(loaded)) {
          throw new UniverseEditionServiceError('invalid-phase', `the active ${presetId} run is not an arcade run`);
        }
        if (loaded.kind !== presetId || loaded.state.presetId !== presetId) {
          throw new UniverseEditionServiceError('invalid-phase', `the active run is a ${loaded.kind} run, not a ${presetId} run`);
        }
        this.error = null;
        this.adopt(loaded.state);
        this.schedulePrecompute();
      } finally {
        this.loading = false;
        this.emit();
      }
    });
  }

  /**
   * Starts a new independent arcade slot from `setup`, makes it active, and
   * adopts its state. Never overwrites an existing save: the run id is
   * minted fresh and creation is a duplicate-rejecting insert. Background
   * CPU precompute starts right after creation (draft phase).
   */
  async start(setup: UniverseArcadeStartSetup): Promise<UniverseEditionArcadeRunState> {
    return this.enqueue(async () => {
      const parsed = this.validateSetup(setup);
      const runId = this.newRunId();
      const requestId = this.newRequestId('create');
      let created: UniverseEditionArcadeRunState;
      try {
        const outcome = await this.worker.createRun({
          requestId,
          runId,
          presetId: parsed.presetId,
          seasonKey: parsed.seasonKey,
          runSeed: parsed.runSeed,
          ...(parsed.userTeamId === undefined ? {} : { userTeamId: parsed.userTeamId }),
          ...(parsed.classicVariant === undefined ? {} : { classicVariant: parsed.classicVariant }),
          rules: parsed.rules,
        });
        created = outcome.state;
      } catch (error) {
        throw workerError(error, 'universe worker failed to create the run');
      }
      if (
        created === null ||
        typeof created !== 'object' ||
        created.runId !== runId ||
        created.presetId !== parsed.presetId ||
        created.revision !== 0
      ) {
        throw new UniverseEditionServiceError('worker', 'universe worker returned a state that does not match the requested run');
      }
      const nowIso = this.nowIso();
      try {
        await this.repository.createRun({
          name: parsed.name,
          kind: parsed.presetId,
          presetId: parsed.presetId,
          state: created,
          nowIso,
          activate: true,
        });
      } catch (error) {
        throw storageError(error, 'unknown universe storage failure');
      }
      this.error = null;
      this.adopt(created);
      this.schedulePrecompute();
      return created;
    });
  }

  /**
   * Dispatches one typed command on the serial queue immediately — a
   * pending background precompute never blocks it — and publishes only
   * after the durable CAS commit. Engine rejections return without
   * saving; worker/storage failures throw and leave the snapshot at the
   * last durable revision. Lock commands discard any in-flight
   * background precompute and dispatch at once; the engine computes CPU
   * results inline when the state lacks them, and a late precompute
   * result can never overwrite the locked state.
   */
  async dispatch(command: UniverseEditionArcadeCommand): Promise<UniverseEditionArcadeCommandResult> {
    return this.enqueue(async () => {
      const currentAtEntry = this.state;
      if (currentAtEntry === null) {
        throw new UniverseEditionServiceError('no-active-run', 'there is no active universe arcade run');
      }
      let parsed: UniverseEditionArcadeCommand;
      try {
        parsed = universeEditionArcadeCommandSchema.parse(command);
      } catch (error) {
        throw new UniverseEditionServiceError('invalid-command', errorMessage(error, 'invalid universe arcade command'));
      }
      if (LOCK_COMMANDS.has(parsed.kind)) {
        this.discardBackgroundPrecompute();
      }
      const current = this.state;
      if (current === null) {
        throw new UniverseEditionServiceError('no-active-run', 'there is no active universe arcade run');
      }
      const commandId = this.newCommandId();
      const requestId = this.newRequestId('command');
      let result: UniverseEditionArcadeCommandResult;
      try {
        result = await this.worker.applyCommand({ requestId, state: current, command: parsed });
      } catch (error) {
        throw workerError(error, 'universe worker failed to run the command');
      }
      if (
        result === null ||
        typeof result !== 'object' ||
        (result.ok !== true && result.ok !== false) ||
        typeof result.state !== 'object' ||
        result.state === null
      ) {
        throw new UniverseEditionServiceError('worker', 'universe worker returned an invalid outcome');
      }
      if (!result.ok) {
        // Engine rejection: nothing durable changes.
        return result;
      }
      const next = result.state;
      if (next.runId !== current.runId || next.presetId !== current.presetId || next.revision !== current.revision + 1) {
        throw new UniverseEditionServiceError('worker', 'universe worker accepted the command but returned a mismatched state');
      }
      const nowIso = this.nowIso();
      let commit: Awaited<ReturnType<UniverseEditionArcadeRepositoryPort['commitArcadeRun']>>;
      try {
        commit = await this.repository.commitArcadeRun({
          state: next,
          expectedRevision: current.revision,
          command: {
            commandId,
            commandType: parsed.kind,
            payloadDigest: payloadDigestOf(parsed),
            result: { ok: true, revision: next.revision },
          },
          nowIso,
        });
      } catch (error) {
        throw storageError(error, 'unknown universe storage failure');
      }
      if (commit.replayed) {
        const adopted = await this.reloadAdopted(current.runId);
        return { ok: true, state: adopted ?? next };
      }
      this.adopt(next);
      return result;
    });
  }

  /** Reveals and simulates the next `rounds` regular-season rounds (1..82). */
  async advance(rounds: number): Promise<UniverseEditionArcadeCommandResult> {
    return this.dispatch({ kind: 'advance-rounds', rounds });
  }

  /** Reveals and simulates the next `rounds` playoff rounds (1..4). */
  async advancePlayoffs(rounds: number): Promise<UniverseEditionArcadeCommandResult> {
    return this.dispatch({ kind: 'advance-playoffs', rounds });
  }

  /**
   * Runs the Havoc baseline comparison (`havoc-run-comparison`) after a
   * completed regular season: the engine simulates the 82 unmutated
   * baseline user games and persists them via the CAS commit. Duplicate
   * or out-of-phase calls return the engine rejection without saving.
   * Equivalent to `dispatch({ kind: 'havoc-run-comparison' })`.
   */
  async runComparison(): Promise<UniverseEditionArcadeCommandResult> {
    return this.dispatch({ kind: 'havoc-run-comparison' });
  }

  /**
   * Starts (or returns the in-flight) background CPU precompute for the
   * current draft-phase run. The compute runs off the serial queue, so
   * this only resolves after the merge commit (or a discarded/failed
   * result); failures are reported on the snapshot, not thrown. Draft
   * commands dispatched meanwhile are never blocked by the job.
   */
  async startPrecompute(): Promise<void> {
    if (this.disposed) {
      throw new UniverseEditionServiceError('cancelled', 'this universe session has been disposed');
    }
    const state = this.state;
    if (this.precomputeJob !== null && state !== null && this.precomputeJobRunId === state.runId) return this.precomputeJob;
    if (this.precomputeJob !== null) this.invalidateBackgroundPrecompute();
    if (state === null || state.phase !== 'draft' || state.cpuPrecompute !== null) return;
    this.launchPrecompute(state);
    return this.precomputeJob ?? Promise.resolve();
  }

  /** Cancels the in-flight precompute request; durably saved state is untouched. */
  cancelPrecompute(): void {
    const requestId = this.activePrecomputeRequestId;
    if (requestId === null) return;
    this.cancelledRequests.add(requestId);
    try {
      this.worker.cancel(requestId);
    } catch {
      // Cancellation is best-effort; the job settles as cancelled regardless.
    }
    this.setPrecompute({ status: 'cancelled', completed: this.precompute.completed, total: this.precompute.total });
  }

  /**
   * Waits for the serial queue and any background precompute (including
   * its merge commit) to drain.
   */
  async waitForIdle(): Promise<void> {
    await this.tail;
    if (this.precomputeJob !== null) await this.precomputeJob;
    await this.tail;
  }

  /** Alias for {@link waitForIdle}. */
  async flush(): Promise<void> {
    return this.waitForIdle();
  }

  async listSlots(): Promise<UniverseEditionSaveSummary[]> {
    let raw: readonly UniverseEditionSaveSummary[];
    try {
      raw = this.presetId === null ? await this.repository.listSummaries() : await this.repository.listSummaries({ scope: this.presetId });
    } catch (error) {
      throw storageError(error, 'unknown universe storage failure');
    }
    if (!Array.isArray(raw)) {
      throw new UniverseEditionServiceError('storage', 'the saved games list was damaged');
    }
    const summaries = raw.filter((entry) => ARCADE_KINDS.has(entry.kind));
    summaries.sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso));
    return summaries;
  }

  /** Moves the active pointer to another arcade slot of the current preset and adopts it. */
  async selectRun(runId: string): Promise<UniverseEditionArcadeRunState> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      if (this.state?.runId === requestedId) return this.state;
      let loaded: UniverseEditionLoadedRun | null;
      try {
        loaded = await this.repository.loadRun(requestedId);
      } catch (error) {
        throw storageError(error, 'unknown universe storage failure');
      }
      if (loaded === null) {
        throw new UniverseEditionServiceError('storage', 'that save slot could not be found');
      }
      if (!isArcadeLoaded(loaded)) {
        throw new UniverseEditionServiceError('invalid-phase', 'that save slot is not an arcade run');
      }
      if (this.presetId !== null && loaded.kind !== this.presetId) {
        throw new UniverseEditionServiceError('invalid-phase', `that save slot is a ${loaded.kind} run, not a ${this.presetId} run`);
      }
      try {
        await this.repository.selectActiveRun(loaded.kind, requestedId, { nowIso: this.nowIso() });
      } catch (error) {
        throw storageError(error, 'that save slot could not be opened');
      }
      this.error = null;
      this.adopt(loaded.state);
      this.schedulePrecompute();
      return loaded.state;
    });
  }

  /** Loads one arcade run and adopts it as the current snapshot without moving the active pointer. */
  async openRun(runId: string): Promise<UniverseEditionArcadeRunState | null> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      let loaded: UniverseEditionLoadedRun | null;
      try {
        loaded = await this.repository.loadRun(requestedId);
      } catch (error) {
        throw storageError(error, 'unknown universe storage failure');
      }
      if (loaded === null) return null;
      if (!isArcadeLoaded(loaded)) {
        throw new UniverseEditionServiceError('invalid-phase', 'that save slot is not an arcade run');
      }
      // A route-scoped session must never adopt another preset's run
      // (classic vs sandbox vs havoc) under its own preset.
      if (this.presetId !== null && (loaded.kind !== this.presetId || loaded.state.presetId !== this.presetId)) {
        throw new UniverseEditionServiceError('invalid-phase', `that save slot is a ${loaded.kind} run, not a ${this.presetId} run`);
      }
      this.error = null;
      this.adopt(loaded.state);
      this.schedulePrecompute();
      return loaded.state;
    });
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      const label = slotName(name, '');
      try {
        await this.repository.renameRun(requestedId, label);
      } catch (error) {
        throw storageError(error, 'that save slot could not be renamed');
      }
    });
  }

  /**
   * Deletes one slot. Deleting the adopted run clears the snapshot (then
   * adopts the scope's next active run when one exists); other runs and
   * scenario records are untouched.
   */
  async deleteSlot(runId: string): Promise<void> {
    return this.enqueue(async () => {
      const requestedId = slotRunId(runId);
      const presetId = this.presetId;
      const wasCurrent = this.state?.runId === requestedId;
      try {
        await this.repository.deleteRun(requestedId);
      } catch (error) {
        throw storageError(error, 'that save slot could not be deleted');
      }
      if (!wasCurrent) return;
      this.invalidateBackgroundPrecompute();
      this.state = null;
      this.summary = null;
      this.precompute = { status: 'idle', completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES };
      this.emit();
      if (presetId !== null) {
        try {
          const loaded = await this.repository.loadActiveRun(presetId);
          if (loaded !== null && isArcadeLoaded(loaded) && loaded.kind === presetId) {
            this.adopt(loaded.state);
            this.schedulePrecompute();
          }
        } catch {
          // A broken next-active pointer leaves the cleared snapshot; load() surfaces it.
          this.state = null;
          this.summary = null;
          this.emit();
        }
      }
    });
  }

  async listHistory(limit?: number): Promise<UniverseEditionHistorySummary[]> {
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) {
      throw new UniverseEditionServiceError('invalid-command', 'history limit must be a non-negative integer');
    }
    try {
      const rows = await this.repository.listHistory(limit);
      return [...rows].filter((row) => ARCADE_KINDS.has(row.kind));
    } catch (error) {
      throw storageError(error, 'unknown universe storage failure');
    }
  }

  async readHistory(runId: string): Promise<UniverseEditionHistorySummary | null> {
    const requestedId = slotRunId(runId);
    try {
      return await this.repository.readHistory(requestedId);
    } catch (error) {
      throw storageError(error, 'unknown universe storage failure');
    }
  }

  dispose(): void {
    this.disposed = true;
    const requestId = this.activePrecomputeRequestId;
    if (requestId !== null) this.cancelledRequests.add(requestId);
    try {
      this.worker.cancel(requestId ?? undefined);
    } catch {
      // Best-effort cancellation during teardown.
    }
    try {
      this.worker.dispose();
    } catch {
      // Best-effort disposal during teardown.
    }
    this.listeners.clear();
  }

  private validateSetup(setup: UniverseArcadeStartSetup): {
    presetId: UniverseArcadePresetId;
    seasonKey: UniverseArcadeStartSetup['seasonKey'];
    runSeed: UniverseArcadeStartSetup['runSeed'];
    userTeamId?: UniverseArcadeStartSetup['userTeamId'];
    classicVariant?: 'ratings' | 'ball-knowledge';
    rules: UniverseRuleSnapshot;
    name: string;
  } {
    if (
      setup === null ||
      typeof setup !== 'object' ||
      (setup.presetId !== 'classic' && setup.presetId !== 'sandbox' && setup.presetId !== 'havoc')
    ) {
      throw new UniverseEditionServiceError('invalid-command', 'start expects a classic, sandbox, or havoc preset');
    }
    let seasonKey: UniverseArcadeStartSetup['seasonKey'];
    let runSeed: UniverseArcadeStartSetup['runSeed'];
    let userTeamId: UniverseArcadeStartSetup['userTeamId'];
    try {
      seasonKey = seasonKeySchema.parse(setup.seasonKey);
      runSeed = seedSchema.parse(setup.runSeed);
      userTeamId = setup.userTeamId === undefined ? undefined : franchiseIdSchema.parse(setup.userTeamId);
    } catch (error) {
      throw new UniverseEditionServiceError('invalid-command', errorMessage(error, 'invalid universe arcade setup'));
    }
    if (setup.classicVariant !== undefined && setup.classicVariant !== 'ratings' && setup.classicVariant !== 'ball-knowledge') {
      throw new UniverseEditionServiceError('invalid-command', 'classic variant must be ratings or ball-knowledge');
    }
    let rules: NonNullable<UniverseArcadeStartSetup['rules']>;
    try {
      rules =
        setup.rules === undefined
          ? resolveUniverseRules(setup.presetId)
          : (universeRuleSnapshotSchema.parse(setup.rules) as NonNullable<UniverseArcadeStartSetup['rules']>);
    } catch (error) {
      throw new UniverseEditionServiceError('configuration', errorMessage(error, 'invalid universe rules snapshot'));
    }
    const expectedDraftFormat = setup.presetId === 'classic' ? 'classic-roll' : setup.presetId === 'sandbox' ? 'free-build' : 'havoc-roll';
    if (
      rules.rules.roster.mode !== 'five-player' ||
      rules.rules.roster.draftFormat !== expectedDraftFormat ||
      (setup.presetId === 'havoc' && !rules.rules.arcade.mutations) ||
      rules.digest !== universeRulesDigest(rules.rules)
    ) {
      throw new UniverseEditionServiceError('configuration', `rules snapshot does not match the ${setup.presetId} preset`);
    }
    const fallbackName = `${setup.presetId === 'classic' ? 'Classic' : setup.presetId === 'sandbox' ? 'Sandbox' : 'Havoc'} ${seasonKey}`;
    return {
      presetId: setup.presetId,
      seasonKey,
      runSeed,
      ...(userTeamId === undefined ? {} : { userTeamId }),
      ...(setup.presetId === 'classic' && setup.classicVariant !== undefined ? { classicVariant: setup.classicVariant } : {}),
      rules,
      name: slotName(setup.name, fallbackName),
    };
  }

  private schedulePrecompute(): void {
    if (!this.autoPrecompute || this.disposed) return;
    const state = this.state;
    if (state === null || state.phase !== 'draft' || state.cpuPrecompute !== null) return;
    if (this.precomputeJob !== null) {
      if (this.precomputeJobRunId === state.runId) return;
      // A job for a previous run must never block (or overwrite) this run:
      // cancel/replace it so the new run gets its own precompute.
      this.invalidateBackgroundPrecompute();
    }
    this.launchPrecompute(state);
  }

  /**
   * Cancels and untracks any in-flight precompute so its late resolution
   * is discarded (cancelled token + run mismatch in the merge) and a new
   * run can schedule its own job immediately.
   */
  private invalidateBackgroundPrecompute(): void {
    const requestId = this.activePrecomputeRequestId;
    this.precomputeJob = null;
    this.precomputeJobRunId = null;
    this.activePrecomputeRequestId = null;
    if (requestId === null) return;
    this.cancelledRequests.add(requestId);
    try {
      this.worker.cancel(requestId);
    } catch {
      // Cancellation is best-effort; the merge discards late results regardless.
    }
  }

  private trackPrecomputeJob(job: Promise<void>, runId: string): void {
    this.precomputeJob = job;
    this.precomputeJobRunId = runId;
    const clear = (): void => {
      if (this.precomputeJob === job) {
        this.precomputeJob = null;
        this.precomputeJobRunId = null;
      }
    };
    void job.then(clear, clear);
  }

  /** Fire-and-forget background compute; only the merge commit is queued. */
  private launchPrecompute(startState: UniverseEditionArcadeRunState): void {
    const job = this.executePrecompute(startState);
    this.trackPrecomputeJob(job, startState.runId);
    void job.catch(() => undefined);
  }

  /**
   * Runs the (potentially ~1s) CPU simulation off the serial queue against
   * the state captured at launch, then enqueues a short merge+commit.
   * Draft commands dispatched meanwhile are never blocked.
   */
  private async executePrecompute(startState: UniverseEditionArcadeRunState): Promise<void> {
    const requestId = this.newRequestId('precompute');
    this.activePrecomputeRequestId = requestId;
    this.setPrecompute({ status: 'running', completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES });
    try {
      const outcome = await this.worker.precomputeCpu(
        { requestId, state: startState },
        {
          onProgress: (progress) => {
            if (this.activePrecomputeRequestId !== requestId || this.cancelledRequests.has(requestId)) return;
            if (this.state?.runId !== startState.runId) return;
            this.setPrecompute({ status: 'running', completed: progress.completed, total: progress.total });
          },
        },
      );
      if (this.cancelledRequests.has(requestId) || this.disposed) {
        this.markPrecomputeCancelled(startState.runId);
        return;
      }
      const resultState = outcome?.state;
      if (resultState === null || typeof resultState !== 'object') {
        throw new UniverseEditionServiceError('worker', 'universe worker returned a mismatched precompute state');
      }
      await this.enqueue(async () => {
        await this.mergePrecomputeResult(startState, resultState, requestId);
      });
    } catch (error) {
      if (this.cancelledRequests.has(requestId) || this.disposed) {
        this.markPrecomputeCancelled(startState.runId);
        return;
      }
      // A disposed session rejects enqueue above; that is not a job failure.
      if (this.disposed) return;
      const message = errorMessage(error, 'CPU precompute failed');
      if (error instanceof UniverseEditionServiceError && error.code !== 'worker') {
        this.error = message;
      }
      if (this.state?.runId === startState.runId) {
        this.setPrecompute({ status: 'error', completed: this.precompute.completed, total: this.precompute.total, message });
      }
    } finally {
      if (this.activePrecomputeRequestId === requestId) this.activePrecomputeRequestId = null;
      this.cancelledRequests.delete(requestId);
    }
  }

  /** Sets `cancelled` only while the job's run is still a pre-lock draft. */
  private markPrecomputeCancelled(runId: string): void {
    const latest = this.state;
    if (latest === null || latest.runId !== runId || latest.phase !== 'draft' || latest.cpuPrecompute !== null) return;
    this.setPrecompute({ status: 'cancelled', completed: this.precompute.completed, total: this.precompute.total });
  }

  /**
   * Discards the in-flight background job before a lock dispatch: the
   * request is cancelled (the transport terminates only its dedicated
   * precompute worker) and any late result is ignored by the merge.
   * Durable state is untouched; the engine computes CPU inline at lock.
   */
  private discardBackgroundPrecompute(): void {
    const requestId = this.activePrecomputeRequestId;
    if (requestId === null) return;
    this.cancelledRequests.add(requestId);
    try {
      this.worker.cancel(requestId);
    } catch {
      // Cancellation is best-effort; the merge discards late results regardless.
    }
  }

  /**
   * Serial-queue merge of a resolved precompute into the LATEST state:
   * attaches only `cpuPrecompute` (draft picks made meanwhile are
   * preserved), verifies run/preset/rules/schedule compatibility, and
   * commits at latest.revision+1. Cancelled results, other runs, and
   * already-locked or already-precomputed states discard the result
   * without mutating durable state.
   */
  private async mergePrecomputeResult(
    startState: UniverseEditionArcadeRunState,
    resultState: UniverseEditionArcadeRunState,
    requestId: string,
  ): Promise<void> {
    if (this.cancelledRequests.has(requestId) || this.disposed) {
      this.markPrecomputeCancelled(startState.runId);
      return;
    }
    const latest = this.state;
    if (latest === null || latest.runId !== startState.runId) return; // stale: another run is current
    if (latest.phase !== 'draft') return; // locked already; never overwrite a locked state
    if (latest.cpuPrecompute !== null) {
      this.setPrecompute({
        status: 'complete',
        completed: latest.cpuPrecompute.games.length,
        total: Math.max(UNIVERSE_CPU_REGULAR_SEASON_GAMES, latest.cpuPrecompute.games.length),
      });
      return;
    }
    const cpu = resultState.cpuPrecompute;
    const compatible =
      resultState.runId === latest.runId &&
      resultState.presetId === latest.presetId &&
      resultState.seasonKey === latest.seasonKey &&
      resultState.userTeamId === latest.userTeamId &&
      resultState.runSeed === latest.runSeed &&
      resultState.rules.digest === latest.rules.digest &&
      cpu !== null &&
      cpu !== undefined &&
      cpu.rulesDigest === latest.rules.digest &&
      cpu.profileVersion === latest.profile.profileVersion &&
      cpu.dataVersion === latest.dataVersion;
    if (!compatible) {
      const message = 'universe worker returned a mismatched precompute state';
      this.setPrecompute({ status: 'error', completed: this.precompute.completed, total: this.precompute.total, message });
      return;
    }
    let merged: UniverseEditionArcadeRunState;
    try {
      merged = universeEditionArcadeRunStateSchema.parse({ ...latest, cpuPrecompute: cpu, revision: latest.revision + 1 });
    } catch (error) {
      const message = errorMessage(error, 'CPU precompute failed');
      this.setPrecompute({ status: 'error', completed: this.precompute.completed, total: this.precompute.total, message });
      return;
    }
    let commit: Awaited<ReturnType<UniverseEditionArcadeRepositoryPort['commitArcadeRun']>>;
    try {
      commit = await this.repository.commitArcadeRun({
        state: merged,
        expectedRevision: latest.revision,
        command: {
          commandId: this.newCommandId(),
          commandType: 'precompute-cpu',
          payloadDigest:
            seasonDigestHex(`universe-arcade-precompute:a:${merged.runId}:${String(latest.revision)}`) +
            seasonDigestHex(`universe-arcade-precompute:b:${merged.runId}:${String(latest.revision)}`),
          result: { ok: true, revision: merged.revision },
        },
        nowIso: this.nowIso(),
      });
    } catch (error) {
      const serviceError = storageError(error, 'unknown universe storage failure');
      this.error = serviceError.message;
      this.setPrecompute({
        status: 'error',
        completed: this.precompute.completed,
        total: this.precompute.total,
        message: serviceError.message,
      });
      return;
    }
    if (commit.replayed) {
      await this.reloadAdopted(merged.runId);
    } else {
      this.adopt(merged);
    }
    const adopted = this.state;
    this.setPrecompute({
      status: 'complete',
      completed: adopted?.cpuPrecompute?.games.length ?? this.precompute.completed,
      total: Math.max(UNIVERSE_CPU_REGULAR_SEASON_GAMES, adopted?.cpuPrecompute?.games.length ?? 0),
    });
  }

  private async reloadAdopted(runId: string): Promise<UniverseEditionArcadeRunState | null> {
    let loaded: UniverseEditionLoadedRun | null;
    try {
      loaded = await this.repository.loadRun(runId);
    } catch (error) {
      throw storageError(error, 'unknown universe storage failure');
    }
    if (loaded === null || !isArcadeLoaded(loaded)) return null;
    this.adopt(loaded.state);
    return loaded.state;
  }

  private adopt(state: UniverseEditionArcadeRunState): void {
    const previousRunId = this.state?.runId;
    const switchedRun = previousRunId !== undefined && previousRunId !== state.runId;
    if (switchedRun) {
      // The previous run's in-flight precompute must not block, overwrite,
      // or resurrect status on the newly adopted run.
      this.invalidateBackgroundPrecompute();
    }
    this.state = state;
    this.presetId = state.presetId;
    this.summary = this.summarize(state);
    if (state.cpuPrecompute !== null) {
      this.precompute = {
        status: 'complete',
        completed: state.cpuPrecompute.games.length,
        total: Math.max(UNIVERSE_CPU_REGULAR_SEASON_GAMES, state.cpuPrecompute.games.length),
      };
    } else if (switchedRun || state.phase !== 'draft') {
      this.precompute = { status: 'idle', completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES };
    }
    this.emit();
  }

  private summarize(state: UniverseEditionArcadeRunState): UniverseEditionArcadeSummary | null {
    try {
      return summarizeUniverseEditionArcade(state);
    } catch {
      return null;
    }
  }

  private setPrecompute(precompute: UniverseArcadePrecomputeProgress): void {
    this.precompute = precompute;
    this.emit();
  }

  private buildSnapshot(): UniverseArcadeSnapshot {
    return { state: this.state, summary: this.summary, precompute: this.precompute, error: this.error, loading: this.loading };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener(this.snapshot);
      } catch {
        // Listener failures never break session operations.
      }
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new UniverseEditionServiceError('cancelled', 'this universe session has been disposed'));
    }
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
      throw new UniverseEditionServiceError('configuration', 'universe clock port must return a non-empty ISO timestamp');
    }
    return nowIso;
  }

  private newRunId(): string {
    try {
      return idSchema.parse(this.ids.newRunId());
    } catch (error) {
      throw new UniverseEditionServiceError(
        'configuration',
        `universe id port returned an invalid run id: ${errorMessage(error, 'invalid id')}`,
      );
    }
  }

  private newCommandId(): string {
    try {
      return idSchema.parse(this.ids.newCommandId());
    } catch (error) {
      throw new UniverseEditionServiceError(
        'configuration',
        `universe id port returned an invalid command id: ${errorMessage(error, 'invalid id')}`,
      );
    }
  }

  private newRequestId(prefix: string): string {
    let requestId: string;
    try {
      requestId = this.ids.newRequestId(prefix);
    } catch (error) {
      throw new UniverseEditionServiceError(
        'configuration',
        `universe id port failed to mint a request id: ${errorMessage(error, 'invalid id')}`,
      );
    }
    if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 128) {
      throw new UniverseEditionServiceError('configuration', 'universe id port must return a non-empty request id');
    }
    return requestId;
  }
}
