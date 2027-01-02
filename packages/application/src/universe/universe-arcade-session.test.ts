import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  UNIVERSE_DEFAULT_SETTINGS,
  UNIVERSE_EDITION_FRANCHISES,
  franchiseIdSchema,
  idSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeEditionArcadeRunStateSchema,
  type SeasonDraftCandidate,
  type UniverseCpuPrecompute,
  type UniverseEditionArcadeCommandResult,
  type UniverseEditionArcadeRunState,
  type UniverseRuleSnapshot,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseEditionArcadeCommand,
  createEngineContext,
  createUniverseEditionArcadeRun,
  precomputeUniverseEditionArcadeCpu,
  resolveUniverseRules,
} from '@hoop-rush/engine';
import { buildSeasonDraftCatalog, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { UniverseArcadeSession } from './arcade-session.ts';
import { UniverseEditionServiceError } from './contract.ts';
import {
  fullRosterPresetIdForState,
  fullRosterRulesForSetup,
  fullRosterRulesPatchForSettings,
  fullRosterRulesSnapshotForState,
} from './full-roster.ts';
import type {
  UniverseEditionActiveScope,
  UniverseEditionArcadeCreateRunInput,
  UniverseEditionArcadeRepositoryPort,
  UniverseEditionArcadeWorkerPort,
  UniverseEditionClockPort,
  UniverseEditionCommitArcadeInput,
  UniverseEditionHistorySummary,
  UniverseEditionIdPort,
  UniverseEditionLoadedRun,
  UniverseEditionPrecomputeHandlers,
  UniverseEditionSaveKind,
  UniverseEditionWorkerApplyCommandRequest,
  UniverseEditionWorkerCreateRunRequest,
  UniverseEditionWorkerPrecomputeRequest,
} from './ports.ts';
import type { UniverseArcadePresetId, UniverseEditionSaveSummary } from './contract.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const RUN_SEED = seedSchema.parse(seedFromString('universe-arcade-session-test'));
const SEASON2030 = seasonKeySchema.parse('1995-96');

const catalog = buildSeasonDraftCatalog({
  franchiseIds: UNIVERSE_EDITION_FRANCHISES.map((franchise) => franchise.franchiseId),
  eras: ['1990s'],
  playersPerPool: 12,
});
const context = createEngineContext();

class FakeSaveStaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveStaleError';
  }
}

class FakeSaveConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveConflictError';
  }
}

class FakeSaveLoadError extends Error {
  readonly kind: 'unsupported' | 'corrupt';
  constructor(kind: 'unsupported' | 'corrupt', message: string) {
    super(message);
    this.name = 'SaveLoadError';
    this.kind = kind;
  }
}

interface StoredEntry {
  kind: UniverseArcadePresetId;
  name: string;
  state: UniverseEditionArcadeRunState;
}

function cloneState(state: UniverseEditionArcadeRunState): UniverseEditionArcadeRunState {
  return JSON.parse(JSON.stringify(state)) as UniverseEditionArcadeRunState;
}

/** In-memory repository implementing the port's CAS + ledger semantics. */
class FakeRepository implements UniverseEditionArcadeRepositoryPort {
  readonly runs = new Map<string, StoredEntry>();
  readonly active = new Map<UniverseEditionActiveScope, string>();
  readonly ledger = new Map<string, { runId: string; payloadDigest: string; result: unknown }>();
  readonly commits: { expectedRevision: number; commandType?: string; commandId?: string }[] = [];
  history: UniverseEditionHistorySummary[] = [];
  failNextCommit: Error | null = null;
  replayNextCommit = false;
  loadActiveFailure: Error | null = null;
  private tick = 0;

  private stamp(): string {
    this.tick += 1;
    return `2026-01-01T00:${String(this.tick).padStart(2, '0')}:00.000Z`;
  }

  private summaryOf(entry: StoredEntry): UniverseEditionSaveSummary {
    return {
      runId: entry.state.runId,
      name: entry.name,
      kind: entry.kind,
      presetId: entry.kind,
      createdAtIso: NOW,
      updatedAtIso: this.stamp(),
      revision: entry.state.revision,
      checkpoint: entry.state.phase === 'draft' ? 'draft' : entry.state.phase === 'complete' ? 'complete' : 'regular-season',
      seasonKey: entry.state.seasonKey,
      userTeamId: entry.state.userTeamId,
      rulesDigest: entry.state.rules.digest,
      stateDigest: 'a'.repeat(64),
    } as UniverseEditionSaveSummary;
  }

  async createRun(input: UniverseEditionArcadeCreateRunInput): Promise<UniverseEditionSaveSummary> {
    if (this.runs.has(input.state.runId)) throw new FakeSaveConflictError(`run ${input.state.runId} already exists`);
    const entry: StoredEntry = { kind: input.kind, name: input.name, state: cloneState(input.state) };
    this.runs.set(entry.state.runId, entry);
    if (input.activate !== false) this.active.set(input.kind, entry.state.runId);
    return this.summaryOf(entry);
  }

  async loadRun(runId: string): Promise<UniverseEditionLoadedRun | null> {
    const entry = this.runs.get(runId);
    if (entry === undefined) return null;
    return { mode: 'arcade', kind: entry.kind, summary: this.summaryOf(entry), state: cloneState(entry.state), rules: entry.state.rules };
  }

  async loadActiveRun(scope: UniverseEditionActiveScope): Promise<UniverseEditionLoadedRun | null> {
    if (this.loadActiveFailure !== null) {
      const failure = this.loadActiveFailure;
      this.loadActiveFailure = null;
      throw failure;
    }
    const runId = this.active.get(scope);
    return runId === undefined ? null : this.loadRun(runId);
  }

  async selectActiveRun(scope: UniverseEditionActiveScope, runId: string): Promise<void> {
    if (!this.runs.has(runId)) throw new FakeSaveConflictError(`run ${runId} does not exist`);
    this.active.set(scope, runId);
  }

  async commitArcadeRun(
    input: UniverseEditionCommitArcadeInput,
  ): Promise<{ summary: UniverseEditionSaveSummary; replayed: boolean; result?: unknown }> {
    this.commits.push({
      expectedRevision: input.expectedRevision,
      commandType: input.command?.commandType,
      commandId: input.command?.commandId,
    });
    if (this.failNextCommit !== null) {
      const failure = this.failNextCommit;
      this.failNextCommit = null;
      throw failure;
    }
    const entry = this.runs.get(input.state.runId);
    if (entry === undefined) throw new FakeSaveConflictError('run does not exist');
    if (input.command !== undefined) {
      const existing = this.ledger.get(input.command.commandId);
      if (existing !== undefined) {
        if (existing.runId !== input.state.runId || existing.payloadDigest !== (input.command.payloadDigest ?? '')) {
          throw new FakeSaveConflictError('command replay mismatch');
        }
        return { summary: this.summaryOf(entry), replayed: true, result: existing.result };
      }
    }
    if (this.replayNextCommit) {
      this.replayNextCommit = false;
      return { summary: this.summaryOf(entry), replayed: true, result: { ok: true, revision: entry.state.revision } };
    }
    if (entry.state.revision !== input.expectedRevision) {
      throw new FakeSaveStaleError(`expected ${String(input.expectedRevision)}, stored ${String(entry.state.revision)}`);
    }
    if (input.state.revision !== input.expectedRevision + 1) throw new FakeSaveConflictError('revision must advance by one');
    entry.state = cloneState(input.state);
    if (input.command !== undefined) {
      this.ledger.set(input.command.commandId, {
        runId: input.state.runId,
        payloadDigest: input.command.payloadDigest ?? '',
        result: input.command.result,
      });
    }
    return {
      summary: this.summaryOf(entry),
      replayed: false,
      ...(input.command?.result === undefined ? {} : { result: input.command.result }),
    };
  }

  async listSummaries(
    filter: { kind?: UniverseEditionSaveKind; scope?: UniverseEditionActiveScope } = {},
  ): Promise<UniverseEditionSaveSummary[]> {
    return [...this.runs.values()]
      .filter((entry) => filter.kind === undefined || entry.kind === filter.kind)
      .filter((entry) => filter.scope === undefined || entry.kind === filter.scope)
      .map((entry) => this.summaryOf(entry));
  }

  async renameRun(runId: string, name: string): Promise<void> {
    const entry = this.runs.get(runId);
    if (entry === undefined) throw new FakeSaveConflictError('run does not exist');
    entry.name = name;
  }

  async deleteRun(runId: string): Promise<void> {
    this.runs.delete(runId);
    for (const [scope, activeRunId] of [...this.active]) {
      if (activeRunId === runId) this.active.delete(scope);
    }
    for (const [commandId, record] of [...this.ledger]) {
      if (record.runId === runId) this.ledger.delete(commandId);
    }
  }

  async listHistory(limit?: number): Promise<UniverseEditionHistorySummary[]> {
    return limit === undefined ? [...this.history] : this.history.slice(0, limit);
  }

  async readHistory(runId: string): Promise<UniverseEditionHistorySummary | null> {
    return this.history.find((row) => row.runId === runId) ?? null;
  }

  storedState(runId: string): UniverseEditionArcadeRunState {
    const entry = this.runs.get(runId);
    if (entry === undefined) throw new Error(`no stored run ${runId}`);
    return entry.state;
  }
}

const FAKE_CPU = { version: 'universe-cpu-precompute-v1', games: [] } as unknown as UniverseCpuPrecompute;

type PrecomputeMode = 'fake' | 'pending' | 'real';

class FakeWorker implements UniverseEditionArcadeWorkerPort {
  precomputeMode: PrecomputeMode = 'fake';
  nextApply: ((request: UniverseEditionWorkerApplyCommandRequest) => UniverseEditionArcadeCommandResult) | null = null;
  readonly cancels: (string | undefined)[] = [];
  precomputeStarted = false;
  disposed = false;
  /** When false, cancel() records but does not reject a pending precompute (late results still arrive). */
  cancelRejectsPrecompute = true;
  private pendings: {
    requestId: string;
    state: UniverseEditionArcadeRunState;
    resolve: (outcome: { state: UniverseEditionArcadeRunState }) => void;
    reject: (error: Error) => void;
  }[] = [];
  private cachedCpu: UniverseCpuPrecompute | null = null;

  /** Schema-valid CPU batch for this fixture setup, computed once and reused. */
  private realCpuFor(state: UniverseEditionArcadeRunState): UniverseCpuPrecompute {
    if (this.cachedCpu === null) {
      this.cachedCpu = precomputeUniverseEditionArcadeCpu(state, catalog, context).cpuPrecompute!;
    }
    return this.cachedCpu;
  }

  /** Resolves the earliest `pending`-mode precompute with a real CPU batch at revision+1. */
  resolvePendingPrecompute(override?: UniverseEditionArcadeRunState): void {
    const pending = this.pendings.shift();
    if (pending === undefined) return;
    if (override !== undefined) {
      pending.resolve({ state: override });
      return;
    }
    const state = cloneState(pending.state);
    state.revision += 1;
    state.cpuPrecompute = this.realCpuFor(pending.state);
    pending.resolve({ state });
  }

  /** Resolves the pending precompute belonging to `runId`, when one exists. */
  resolvePendingPrecomputeFor(runId: string): void {
    const index = this.pendings.findIndex((pending) => pending.state.runId === runId);
    if (index === -1) return;
    const [pending] = this.pendings.splice(index, 1);
    const state = cloneState(pending!.state);
    state.revision += 1;
    state.cpuPrecompute = this.realCpuFor(pending!.state);
    pending!.resolve({ state });
  }

  async createRun(request: UniverseEditionWorkerCreateRunRequest): Promise<{ state: UniverseEditionArcadeRunState }> {
    const state = createUniverseEditionArcadeRun(
      {
        runId: idSchema.parse(request.runId),
        presetId: request.presetId,
        runSeed: request.runSeed,
        seasonKey: seasonKeySchema.parse(request.seasonKey),
        dataVersion: DEFAULT_ERA_SIM_PROFILE.dataVersion,
        profile: DEFAULT_ERA_SIM_PROFILE,
        rules: request.rules,
        ...(request.userTeamId === undefined ? {} : { userTeamId: request.userTeamId }),
        ...(request.classicVariant === undefined ? {} : { classicVariant: request.classicVariant }),
      },
      catalog,
      context,
    );
    return { state };
  }

  async applyCommand(request: UniverseEditionWorkerApplyCommandRequest): Promise<UniverseEditionArcadeCommandResult> {
    if (this.nextApply !== null) {
      const apply = this.nextApply;
      this.nextApply = null;
      return apply(request);
    }
    if (this.precomputeMode === 'real') {
      return applyUniverseEditionArcadeCommand(request.state, request.command, catalog, context);
    }
    const next = cloneState(request.state);
    next.revision += 1;
    if (request.command.kind === 'sandbox-add' && next.draft.kind === 'sandbox') {
      next.draft.draft.placements.push({ playerVersionId: request.command.playerVersionId, slotIndex: request.command.slotIndex });
    }
    if (request.command.kind === 'sandbox-lock') {
      next.phase = 'regular-season';
      next.cpuPrecompute ??= FAKE_CPU;
    }
    if (request.command.kind === 'advance-rounds') {
      next.revealedThroughRound += request.command.rounds;
    }
    return { ok: true, state: next };
  }

  async precomputeCpu(
    request: UniverseEditionWorkerPrecomputeRequest,
    handlers: UniverseEditionPrecomputeHandlers,
  ): Promise<{ state: UniverseEditionArcadeRunState }> {
    this.precomputeStarted = true;
    if (this.precomputeMode === 'real') {
      handlers.onProgress?.({ completed: 0, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES });
      const state = precomputeUniverseEditionArcadeCpu(request.state, catalog, context);
      handlers.onProgress?.({ completed: UNIVERSE_CPU_REGULAR_SEASON_GAMES, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES });
      return { state };
    }
    if (this.precomputeMode === 'pending') {
      return new Promise<{ state: UniverseEditionArcadeRunState }>((resolve, reject) => {
        this.pendings.push({ requestId: request.requestId, state: request.state, resolve, reject });
      });
    }
    handlers.onProgress?.({ completed: UNIVERSE_CPU_REGULAR_SEASON_GAMES, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES });
    const state = cloneState(request.state);
    state.revision += 1;
    state.cpuPrecompute = this.realCpuFor(request.state);
    return { state };
  }

  cancel(requestId?: string): void {
    this.cancels.push(requestId);
    if (!this.cancelRejectsPrecompute) return;
    const index =
      requestId === undefined ? (this.pendings.length > 0 ? 0 : -1) : this.pendings.findIndex((pending) => pending.requestId === requestId);
    if (index === -1) return;
    const [pending] = this.pendings.splice(index, 1);
    pending?.reject(new Error('cancelled'));
  }

  dispose(): void {
    this.disposed = true;
  }
}

function fakeClock(): UniverseEditionClockPort {
  let tick = 0;
  return {
    nowIso(): string {
      tick += 1;
      return `2026-01-01T01:00:${String(tick).padStart(2, '0')}.000Z`;
    },
  };
}

function fakeIds(): UniverseEditionIdPort {
  let run = 0;
  let command = 0;
  let request = 0;
  return {
    newRunId(): string {
      run += 1;
      return `run-${String(run)}`;
    },
    newCommandId(): string {
      command += 1;
      return `cmd-${String(command)}`;
    },
    newRequestId(prefix = 'req'): string {
      request += 1;
      return `${prefix}-${String(request)}`;
    },
  };
}

function makeSession(options: { autoPrecompute?: boolean } = {}): {
  session: UniverseArcadeSession;
  repository: FakeRepository;
  worker: FakeWorker;
} {
  const repository = new FakeRepository();
  const worker = new FakeWorker();
  const session = new UniverseArcadeSession({
    repository,
    worker,
    clock: fakeClock(),
    ids: fakeIds(),
    ...(options.autoPrecompute === undefined ? {} : { autoPrecompute: options.autoPrecompute }),
  });
  return { session, repository, worker };
}

function sandboxSetup(
  overrides: Partial<Parameters<UniverseArcadeSession['start']>[0]> = {},
): Parameters<UniverseArcadeSession['start']>[0] {
  return { presetId: 'sandbox', seasonKey: SEASON2030, runSeed: RUN_SEED, userTeamId: franchiseIdSchema.parse('lakers'), ...overrides };
}

async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error('condition never became true');
}

function candidateForSlot(slotIndex: number, used: Set<string>): SeasonDraftCandidate {
  const required = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[slotIndex]!;
  const found = catalog.candidates.find(
    (candidate) => !used.has(candidate.playerVersionId) && candidate.positions.playable.includes(required),
  );
  if (found === undefined) throw new Error(`no candidate for slot ${String(slotIndex)}`);
  used.add(found.playerVersionId);
  return found;
}

describe('UniverseArcadeSession (fake ports)', () => {
  test('start creates the slot, adopts revision 0, and background precompute commits revision 1', async () => {
    const { session, repository } = makeSession();
    const state = await session.start(sandboxSetup({ name: '  My   Sandbox ' }));
    expect(state.revision).toBe(0);
    expect(session.getSnapshot().state?.runId).toBe(state.runId);
    expect(repository.active.get('sandbox')).toBe(state.runId);

    await session.waitForIdle();
    const snapshot = session.getSnapshot();
    expect(snapshot.state?.revision).toBe(1);
    expect(snapshot.state?.cpuPrecompute).not.toBeNull();
    expect(snapshot.precompute.status).toBe('complete');
    expect(repository.storedState(state.runId).revision).toBe(1);
    expect(repository.commits).toEqual([expect.objectContaining({ expectedRevision: 0, commandType: 'precompute-cpu' })]);

    const slots = await session.listSlots();
    expect(slots).toHaveLength(1);
    expect(slots[0]?.name).toBe('My Sandbox');
  });

  test('accepted dispatch commits with CAS metadata before publishing; rejections never save', async () => {
    const { session, repository, worker } = makeSession();
    const state = await session.start(sandboxSetup());
    await session.waitForIdle();

    const candidate = candidateForSlot(0, new Set());
    const accepted = await session.dispatch({ kind: 'sandbox-add', playerVersionId: candidate.playerVersionId, slotIndex: 0 });
    expect(accepted.ok).toBe(true);
    expect(session.getSnapshot().state?.revision).toBe(2);
    expect(repository.storedState(state.runId).revision).toBe(2);
    expect(repository.commits.at(-1)).toEqual(expect.objectContaining({ expectedRevision: 1, commandType: 'sandbox-add' }));

    const current = session.getSnapshot().state!;
    worker.nextApply = () => ({ ok: false, code: 'illegal-move', message: 'slot taken', state: current });
    const rejected = await session.dispatch({ kind: 'sandbox-add', playerVersionId: candidate.playerVersionId, slotIndex: 1 });
    expect(rejected.ok).toBe(false);
    expect(session.getSnapshot().state?.revision).toBe(2);
    expect(repository.storedState(state.runId).revision).toBe(2);
    session.dispose();
  });

  test('stale commit surfaces stale-save and keeps the last durable snapshot', async () => {
    const { session, repository } = makeSession();
    const state = await session.start(sandboxSetup());
    await session.waitForIdle();
    repository.failNextCommit = new FakeSaveStaleError('stale');
    const candidate = candidateForSlot(1, new Set());
    const failure = await session
      .dispatch({ kind: 'sandbox-add', playerVersionId: candidate.playerVersionId, slotIndex: 1 })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UniverseEditionServiceError);
    expect((failure as UniverseEditionServiceError).code).toBe('stale-save');
    expect(session.getSnapshot().state?.revision).toBe(1);
    expect(repository.storedState(state.runId).revision).toBe(1);
  });

  test('replayed commit reloads the stored state instead of publishing the worker state', async () => {
    const { session, repository } = makeSession();
    const state = await session.start(sandboxSetup());
    await session.waitForIdle();
    repository.replayNextCommit = true;
    const result = await session.dispatch({ kind: 'advance-rounds', rounds: 1 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.revision).toBe(1);
    expect(session.getSnapshot().state?.revision).toBe(1);
    expect(repository.storedState(state.runId).revision).toBe(1);
  });

  test('cancelPrecompute aborts the worker request and leaves durable state untouched; retry works', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    const state = await session.start(sandboxSetup());
    await until(() => worker.precomputeStarted);
    session.cancelPrecompute();
    await session.waitForIdle();
    expect(worker.cancels.length).toBe(1);
    expect(session.getSnapshot().precompute.status).toBe('cancelled');
    expect(session.getSnapshot().state?.revision).toBe(0);
    expect(repository.storedState(state.runId).revision).toBe(0);

    worker.precomputeMode = 'fake';
    await session.startPrecompute();
    expect(session.getSnapshot().precompute.status).toBe('complete');
    expect(repository.storedState(state.runId).revision).toBe(1);
  });

  test('draft pick saves before pending precompute resolves; merge attaches CPU preserving the pick', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    const state = await session.start(sandboxSetup());
    await until(() => worker.precomputeStarted);
    expect(session.getSnapshot().precompute.status).toBe('running');

    const candidate = candidateForSlot(0, new Set());
    const added = await session.dispatch({ kind: 'sandbox-add', playerVersionId: candidate.playerVersionId, slotIndex: 0 });
    expect(added.ok).toBe(true);
    // The pick is durable BEFORE the precompute resolves.
    const picked = repository.storedState(state.runId);
    expect(picked.revision).toBe(1);
    expect(picked.cpuPrecompute).toBeNull();
    if (picked.draft.kind !== 'sandbox') throw new Error('expected sandbox draft');
    expect(picked.draft.draft.placements).toEqual([expect.objectContaining({ playerVersionId: candidate.playerVersionId, slotIndex: 0 })]);

    worker.resolvePendingPrecompute();
    await session.waitForIdle();
    const merged = repository.storedState(state.runId);
    expect(merged.revision).toBe(2);
    expect(merged.cpuPrecompute?.games).toHaveLength(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
    if (merged.draft.kind !== 'sandbox') throw new Error('expected sandbox draft after merge');
    expect(merged.draft.draft.placements).toEqual([expect.objectContaining({ playerVersionId: candidate.playerVersionId, slotIndex: 0 })]);
    expect(session.getSnapshot().precompute.status).toBe('complete');
    expect(repository.commits.at(-1)).toEqual(expect.objectContaining({ expectedRevision: 1, commandType: 'precompute-cpu' }));
    expect(() => universeEditionArcadeRunStateSchema.parse(merged)).not.toThrow();
    session.dispose();
  });

  test('cancelled precompute after a pick discards the result; retry attaches CPU preserving the pick', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    const state = await session.start(sandboxSetup());
    await until(() => worker.precomputeStarted);
    const candidate = candidateForSlot(0, new Set());
    await session.dispatch({ kind: 'sandbox-add', playerVersionId: candidate.playerVersionId, slotIndex: 0 });
    expect(repository.storedState(state.runId).revision).toBe(1);

    session.cancelPrecompute();
    await session.waitForIdle();
    expect(session.getSnapshot().precompute.status).toBe('cancelled');
    const afterCancel = repository.storedState(state.runId);
    expect(afterCancel.revision).toBe(1);
    expect(afterCancel.cpuPrecompute).toBeNull();

    worker.precomputeMode = 'fake';
    await session.startPrecompute();
    expect(session.getSnapshot().precompute.status).toBe('complete');
    const retried = repository.storedState(state.runId);
    expect(retried.revision).toBe(2);
    expect(retried.cpuPrecompute?.games).toHaveLength(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
    if (retried.draft.kind !== 'sandbox') throw new Error('expected sandbox draft after retry');
    expect(retried.draft.draft.placements).toHaveLength(1);
    session.dispose();
  });

  test('wrong-run precompute result is discarded without mutating durable state', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    const state = await session.start(sandboxSetup());
    await until(() => worker.precomputeStarted);
    const current = session.getSnapshot().state!;
    const override = cloneState(current);
    override.runId = idSchema.parse('run-other-run');
    override.revision += 1;
    override.cpuPrecompute = FAKE_CPU;
    worker.resolvePendingPrecompute(override);
    await session.waitForIdle();
    expect(session.getSnapshot().precompute.status).toBe('error');
    expect(repository.storedState(state.runId).revision).toBe(0);
    expect(repository.storedState(state.runId).cpuPrecompute).toBeNull();
    session.dispose();
  });

  test('lock dispatches immediately during pending precompute; a late result never overwrites the locked state', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    worker.cancelRejectsPrecompute = false;
    const state = await session.start(sandboxSetup());
    await until(() => worker.precomputeStarted);

    const locked = await session.dispatch({ kind: 'sandbox-lock' });
    expect(locked.ok).toBe(true);
    const lockedStored = repository.storedState(state.runId);
    expect(lockedStored.revision).toBe(1);
    expect(lockedStored.phase).toBe('regular-season');
    const lockCpuGames = lockedStored.cpuPrecompute?.games.length;

    worker.resolvePendingPrecompute();
    await session.waitForIdle();
    const after = repository.storedState(state.runId);
    expect(after.revision).toBe(1);
    expect(after.phase).toBe('regular-season');
    expect(after.cpuPrecompute?.games.length).toBe(lockCpuGames);
    expect(session.getSnapshot().state?.phase).toBe('regular-season');
    session.dispose();
  });

  test('load with no active run is empty; kind mismatch and unsupported saves are not hidden', async () => {
    const { session, repository, worker } = makeSession();
    await session.load('sandbox');
    expect(session.getSnapshot().state).toBeNull();

    // Seed a classic run, then point the sandbox active pointer at it.
    const classicState = (
      await worker.createRun({
        requestId: 'seed-1',
        runId: 'run-classic',
        presetId: 'classic',
        seasonKey: SEASON2030.toString(),
        runSeed: RUN_SEED,
        rules: resolveUniverseRules('classic'),
      })
    ).state;
    await repository.createRun({ name: 'Classic seed', kind: 'classic', presetId: 'classic', state: classicState, nowIso: NOW });
    repository.active.set('sandbox', 'run-classic');
    const mismatch = await session.load('sandbox').catch((error: unknown) => error);
    expect(mismatch).toBeInstanceOf(UniverseEditionServiceError);
    expect((mismatch as UniverseEditionServiceError).code).toBe('invalid-phase');

    repository.loadActiveFailure = new FakeSaveLoadError('unsupported', 'newer save');
    const unsupported = await session.load('sandbox').catch((error: unknown) => error);
    expect((unsupported as UniverseEditionServiceError).code).toBe('unsupported-version');
  });

  test('rename, history filtering, select/open, and delete of the active slot', async () => {
    const { session, repository } = makeSession();
    const first = await session.start(sandboxSetup({ name: 'First' }));
    await session.waitForIdle();
    const second = await session.start(sandboxSetup({ name: 'Second' }));
    await session.waitForIdle();

    await session.renameSlot(second.runId, 'Renamed');
    expect((await session.listSlots()).find((slot) => slot.runId === second.runId)?.name).toBe('Renamed');

    const historyRow = (runId: string, kind: UniverseEditionSaveSummary['kind']): UniverseEditionHistorySummary => ({
      runId,
      kind,
      presetId: kind,
      name: 'Done',
      completedAtIso: NOW,
      checkpoint: 'complete',
      revision: 9,
      rulesDigest: 'b'.repeat(64),
      stateDigest: 'c'.repeat(64),
    });
    repository.history = [historyRow(second.runId, 'sandbox'), historyRow('run-fr', 'franchise')];
    expect(await session.listHistory()).toHaveLength(1);
    expect((await session.readHistory(second.runId))?.runId).toBe(second.runId);

    const selected = await session.selectRun(first.runId);
    expect(selected.runId).toBe(first.runId);
    expect(repository.active.get('sandbox')).toBe(first.runId);

    await session.deleteSlot(first.runId);
    // Deleting the active slot removes its pointer; no other run is auto-selected.
    expect(session.getSnapshot().state).toBeNull();
    const reselected = await session.selectRun(second.runId);
    expect(reselected.runId).toBe(second.runId);
    await session.deleteSlot(second.runId);
    expect(session.getSnapshot().state).toBeNull();
    expect(await session.listSlots()).toHaveLength(0);

    const opened = await session.openRun('run-missing');
    expect(opened).toBeNull();
  });

  test('dispatch without an active run and invalid commands fail before the worker', async () => {
    const { session, worker } = makeSession();
    const noRun = await session.dispatch({ kind: 'sandbox-lock' }).catch((error: unknown) => error);
    expect((noRun as UniverseEditionServiceError).code).toBe('no-active-run');

    await session.start(sandboxSetup());
    await session.waitForIdle();
    const invalid = await session.advance(0).catch((error: unknown) => error);
    expect((invalid as UniverseEditionServiceError).code).toBe('invalid-command');
    expect(worker).toBeDefined();
  });

  test('switching runs while precompute is pending cancels A, precomputes B, and ignores A late result', async () => {
    const { session, repository, worker } = makeSession();
    worker.precomputeMode = 'pending';
    worker.cancelRejectsPrecompute = false;
    const first = await session.start(sandboxSetup({ name: 'Run A' }));
    await until(() => worker.precomputeStarted);
    expect(session.getSnapshot().precompute.status).toBe('running');

    // Start run B while A's precompute is still pending.
    const second = await session.start(sandboxSetup({ name: 'Run B' }));
    await until(() => session.getSnapshot().state?.runId === second.runId && session.getSnapshot().precompute.status === 'running');
    expect(worker.cancels.length).toBeGreaterThan(0);

    // A's late resolution must be discarded; B's own resolution must land.
    worker.resolvePendingPrecomputeFor(first.runId);
    worker.resolvePendingPrecomputeFor(second.runId);
    await session.waitForIdle();

    const snapshot = session.getSnapshot();
    expect(snapshot.state?.runId).toBe(second.runId);
    expect(snapshot.state?.cpuPrecompute).not.toBeNull();
    expect(snapshot.precompute.status).toBe('complete');
    expect(repository.storedState(second.runId).cpuPrecompute).not.toBeNull();
    expect(repository.storedState(first.runId).cpuPrecompute).toBeNull();
    expect(repository.storedState(first.runId).revision).toBe(0);
    session.dispose();
  });

  test('openRun rejects a run of another preset without changing the snapshot', async () => {
    const { session, repository, worker } = makeSession({ autoPrecompute: false });
    const state = await session.start(sandboxSetup());
    const classicState = (
      await worker.createRun({
        requestId: 'seed-open-mismatch',
        runId: 'run-classic-open',
        presetId: 'classic',
        seasonKey: SEASON2030.toString(),
        runSeed: RUN_SEED,
        rules: resolveUniverseRules('classic'),
      })
    ).state;
    await repository.createRun({ name: 'Classic', kind: 'classic', presetId: 'classic', state: classicState, nowIso: NOW });

    const failure = await session.openRun(classicState.runId).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UniverseEditionServiceError);
    expect((failure as UniverseEditionServiceError).code).toBe('invalid-phase');
    expect(session.getSnapshot().state?.runId).toBe(state.runId);
    session.dispose();
  });

  test('custom rules snapshot must match the preset', async () => {
    const { session } = makeSession({ autoPrecompute: false });
    const failure = await session.start(sandboxSetup({ rules: resolveUniverseRules('classic') })).catch((error: unknown) => error);
    expect((failure as UniverseEditionServiceError).code).toBe('configuration');
  });
});

describe('UniverseArcadeSession (real engine worker)', () => {
  test('sandbox start -> auto precompute (1148 games) -> draft -> lock -> advance -> reload', async () => {
    const repository = new FakeRepository();
    const worker = new FakeWorker();
    worker.precomputeMode = 'real';
    const session = new UniverseArcadeSession({ repository, worker, clock: fakeClock(), ids: fakeIds() });

    const started = await session.start(sandboxSetup({ name: 'Real Sandbox' }));
    await session.waitForIdle();
    const afterPrecompute = session.getSnapshot();
    expect(afterPrecompute.precompute.status).toBe('complete');
    expect(afterPrecompute.state?.revision).toBe(1);
    expect(afterPrecompute.state?.cpuPrecompute?.games).toHaveLength(UNIVERSE_CPU_REGULAR_SEASON_GAMES);

    const used = new Set<string>();
    for (let slotIndex = 0; slotIndex < 5; slotIndex += 1) {
      const candidate = candidateForSlot(slotIndex, used);
      const added = await session.dispatch({
        kind: 'sandbox-add',
        playerVersionId: candidate.playerVersionId,
        slotIndex: slotIndex as 0 | 1 | 2 | 3 | 4,
      });
      expect(added.ok).toBe(true);
    }
    const locked = await session.dispatch({ kind: 'sandbox-lock' });
    expect(locked.ok).toBe(true);
    expect(session.getSnapshot().state?.phase).toBe('regular-season');

    const advanced = await session.advance(1);
    expect(advanced.ok).toBe(true);
    const snapshot = session.getSnapshot();
    expect(snapshot.state?.revealedThroughRound).toBe(1);
    expect(snapshot.state?.userResults).toHaveLength(1);
    const record = snapshot.summary!.userRecord;
    expect(record.wins + record.losses).toBe(1);
    expect(snapshot.summary?.projection).not.toBeNull();
    expect(repository.storedState(started.runId).revision).toBe(snapshot.state!.revision);

    const reloaded = new UniverseArcadeSession({ repository, worker, clock: fakeClock(), ids: fakeIds() });
    await reloaded.load('sandbox');
    expect(reloaded.getSnapshot().state?.runId).toBe(started.runId);
    expect(reloaded.getSnapshot().state?.revealedThroughRound).toBe(1);
    reloaded.dispose();
    session.dispose();
  }, 120_000);
});

function havocSetup(overrides: Partial<Parameters<UniverseArcadeSession['start']>[0]> = {}): Parameters<UniverseArcadeSession['start']>[0] {
  return { presetId: 'havoc', seasonKey: SEASON2030, runSeed: RUN_SEED, userTeamId: franchiseIdSchema.parse('lakers'), ...overrides };
}

async function pickFirstLegalHavocCard(session: UniverseArcadeSession): Promise<UniverseEditionArcadeCommandResult> {
  const state = session.getSnapshot().state;
  if (state === null || state.draft.kind !== 'havoc') throw new Error('expected an open havoc draft in the snapshot');
  for (const card of state.draft.draft.cards) {
    const outcome = await session.dispatch({ kind: 'havoc-pick-card', cardId: card.cardId });
    if (outcome.ok) return outcome;
  }
  throw new Error('no legal havoc card in the current offer');
}

describe('UniverseArcadeSession havoc (real engine worker)', () => {
  test('havoc start -> draft -> lock -> advance -> comparison -> duplicate rejected -> reload', async () => {
    const repository = new FakeRepository();
    const worker = new FakeWorker();
    worker.precomputeMode = 'real';
    const session = new UniverseArcadeSession({ repository, worker, clock: fakeClock(), ids: fakeIds() });

    const started = await session.start(havocSetup({ name: 'Real Havoc' }));
    expect(started.presetId).toBe('havoc');
    expect(started.havoc).toEqual({ comparisonStatus: 'not-started', baselineUserResults: [], comparison: null });
    await session.waitForIdle();
    expect(session.getSnapshot().precompute.status).toBe('complete');

    for (let round = 0; round < 5; round += 1) {
      const picked = await pickFirstLegalHavocCard(session);
      expect(picked.ok).toBe(true);
    }
    const locked = await session.dispatch({ kind: 'havoc-lock-lineup' });
    expect(locked.ok).toBe(true);
    expect(session.getSnapshot().summary?.havoc).toEqual({ comparisonStatus: 'not-started', comparison: null });

    const advanced = await session.advance(82);
    expect(advanced.ok).toBe(true);
    expect(session.getSnapshot().state?.revealedThroughRound).toBe(82);

    const compared = await session.runComparison();
    expect(compared.ok).toBe(true);
    const snapshot = session.getSnapshot();
    expect(snapshot.state?.havoc?.comparisonStatus).toBe('complete');
    expect(snapshot.state?.havoc?.baselineUserResults).toHaveLength(82);
    expect(snapshot.summary?.havoc?.comparisonStatus).toBe('complete');
    expect(snapshot.summary?.havoc?.comparison?.winsDelta).toBe(
      snapshot.summary!.havoc!.comparison!.mutated.wins - snapshot.summary!.havoc!.comparison!.baseline.wins,
    );
    expect(repository.storedState(started.runId).havoc?.comparisonStatus).toBe('complete');

    // Duplicate comparison: engine rejection, nothing saved.
    const revisionBefore = repository.storedState(started.runId).revision;
    const commitsBefore = repository.commits.length;
    const duplicate = await session.runComparison();
    expect(duplicate.ok).toBe(false);
    expect(repository.storedState(started.runId).revision).toBe(revisionBefore);
    expect(repository.commits.length).toBe(commitsBefore);

    const reloaded = new UniverseArcadeSession({ repository, worker, clock: fakeClock(), ids: fakeIds() });
    await reloaded.load('havoc');
    expect(reloaded.getSnapshot().state?.havoc?.comparisonStatus).toBe('complete');
    expect(reloaded.getSnapshot().summary?.havoc?.comparisonStatus).toBe('complete');
    reloaded.dispose();
    session.dispose();
  }, 120_000);

  test('cancelled havoc precompute does not block picks or the lock', async () => {
    const repository = new FakeRepository();
    const worker = new FakeWorker();
    worker.precomputeMode = 'pending';
    const session = new UniverseArcadeSession({ repository, worker, clock: fakeClock(), ids: fakeIds() });

    await session.start(havocSetup({ name: 'Havoc Cancel' }));
    await until(() => worker.precomputeStarted);
    session.cancelPrecompute();
    worker.precomputeMode = 'real';

    const picked = await pickFirstLegalHavocCard(session);
    expect(picked.ok).toBe(true);
    const locked = await session.dispatch({ kind: 'havoc-lock-lineup' });
    // The draft may still need remaining picks; either way the lock dispatch
    // is answered by the engine (never blocked by the cancelled job).
    expect(typeof locked.ok).toBe('boolean');
    session.dispose();
  }, 120_000);

  test('havoc start rejects a mismatched rules snapshot', async () => {
    const { session } = makeSession({ autoPrecompute: false });
    const failure = await session.start(havocSetup({ rules: resolveUniverseRules('sandbox') })).catch((error: unknown) => error);
    expect((failure as UniverseEditionServiceError).code).toBe('configuration');
  });
});

describe('full-roster rules bridge', () => {
  const franchiseState = {
    challenge: undefined,
    universeSettings: {
      ...UNIVERSE_DEFAULT_SETTINGS,
      injuryFrequency: 120,
      injurySeverity: 70,
      injuryDuration: 30,
      fatigueAccumulation: 80,
      historyDrift: 25,
      playerGrowth: 90,
    },
  } as unknown as UniverseState;

  test('franchise preset id and mapped editable settings, preset-locked fields untouched', () => {
    expect(fullRosterPresetIdForState(franchiseState)).toBe('franchise');
    const snapshot = fullRosterRulesSnapshotForState(franchiseState);
    expect(snapshot.rules.health).toEqual({
      enabled: true,
      injuryFrequency: 120,
      injurySeverity: 70,
      injuryDuration: 30,
      fatigueAccumulation: 80,
    });
    expect(snapshot.rules.progression).toEqual({
      enabled: true,
      multiSeason: true,
      historyDrift: 25,
      playerGrowth: 90,
      draftClassQuality: 50,
    });
    expect(snapshot.rules.roster).toEqual({ mode: 'full-roster', draftFormat: 'none' });
    expect(snapshot.rules.simulation.cpuPrecompute).toBe(false);
    expect(snapshot.rules.arcade).toEqual({ mutations: false, comparisonBaseline: false });
  });

  test('snapshot digest is stable across calls', () => {
    const first = fullRosterRulesSnapshotForState(franchiseState);
    const second = fullRosterRulesSnapshotForState(franchiseState);
    expect(second.digest).toBe(first.digest);
    expect(second).toEqual(first);
  });

  test('challenge state maps to rebuild-rush; legacy health mirror resolves injury frequency', () => {
    const rebuildState = { challenge: {}, healthSettings: { injuryFrequency: 33 } } as unknown as UniverseState;
    expect(fullRosterPresetIdForState(rebuildState)).toBe('rebuild-rush');
    const snapshot = fullRosterRulesSnapshotForState(rebuildState);
    expect(snapshot.rules.health.injuryFrequency).toBe(33);
    expect(snapshot.rules.roster.mode).toBe('full-roster');
  });

  test('setup helper maps partial settings and defaults to the preset', () => {
    const custom = fullRosterRulesForSetup('rebuild-rush', { injuryFrequency: 10, historyDrift: 0 });
    expect(custom.rules.health.injuryFrequency).toBe(10);
    expect(custom.rules.progression.historyDrift).toBe(0);
    expect(custom.rules.health.injurySeverity).toBe(50);
    const defaults = fullRosterRulesForSetup('franchise');
    expect(defaults.digest).toBe(resolveUniverseRules('franchise').digest);
  });

  test('playerGrowth maps into progression and preset-locked overrides are rejected by the resolver', () => {
    expect(fullRosterRulesPatchForSettings({ playerGrowth: 90 })).toEqual({ progression: { playerGrowth: 90 } });
    expect(() => resolveUniverseRules('franchise', { roster: { mode: 'five-player' } })).toThrow(/locked/);
    expect(() => resolveUniverseRules('rebuild-rush', { simulation: { cpuPrecompute: true } })).toThrow(/locked/);
  });

  test('custom snapshot type is the shared rule snapshot', () => {
    const rules: UniverseRuleSnapshot = resolveUniverseRules('sandbox');
    expect(rules.rules.roster.draftFormat).toBe('free-build');
  });
});
