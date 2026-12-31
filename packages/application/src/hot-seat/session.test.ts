import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatCommandResultSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  positionSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatFrozenOutcome,
  type HotSeatGrade,
  type HotSeatScenarioId,
  type HotSeatStartableScenarioId,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { createHotSeatState, createSyntheticHotSeatPlayer } from '@hoop-rush/engine';
import {
  HotSeatServiceError,
  HotSeatSession,
  type HotSeatCommandDraft,
  type HotSeatCreateMyNbaRunRequest,
  type HotSeatDispatchRequest,
  type HotSeatRepositoryPort,
  type HotSeatScenarioRecord,
  type HotSeatWorkerOutcome,
  type HotSeatWorkerPort,
  type MyNbaSaveSummary,
} from './index.ts';

const NOW = '2026-02-01T00:00:00.000Z';
const LATER = '2026-02-02T00:00:00.000Z';
const TEAM_A = franchiseIdSchema.parse('team-a');
const TEAM_B = franchiseIdSchema.parse('team-b');

const SCENARIO_YEARS: Record<HotSeatScenarioId, number> = {
  'okc-2012': 2012,
  'phi-2013': 2013,
  'bkn-2013': 2013,
  'sas-2023': 2023,
  'det-2023': 2023,
};

function buildState(input: {
  runId: string;
  scenarioId?: HotSeatScenarioId;
  nowIso: string;
  variant?: HotSeatState['variant'];
  seasonYear?: number;
  userTeamId?: HotSeatState['userTeamId'];
  headerScenarioId?: string;
}): HotSeatState {
  const seasonYear = input.seasonYear ?? SCENARIO_YEARS[input.scenarioId ?? 'okc-2012'];
  const seasonKey =
    `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}` as HotSeatState['seasonKey'];
  const teams = [
    { teamId: TEAM_A, displayName: 'Team A', abbreviation: 'TA', conference: 'east' as const },
    { teamId: TEAM_B, displayName: 'Team B', abbreviation: 'TB', conference: 'west' as const },
  ];
  const players = teams.flatMap((team) =>
    [0, 1, 2].map((index) => {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      return createSyntheticHotSeatPlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
        displayName: `Player ${String(index)} ${team.abbreviation}`,
        teamId: team.teamId,
        age: 24 + index,
        primaryPosition: 'SF',
        playablePositions: ['SF'],
        overall: 72 + index,
        seed: seedSchema.parse(seedFromString(`hot-seat-session:${playerId}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`hot-seat-session-career:${playerId}`)),
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 3,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKey,
        },
        isRookie: false,
        draftYear: null,
      });
    }),
  );
  const created = createHotSeatState({
    runId: input.runId,
    runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
    nowIso: input.nowIso,
    seasonYear,
    userTeamId: input.userTeamId ?? TEAM_A,
    clockYears: 4,
    ...(input.scenarioId === undefined ? {} : { scenarioId: input.scenarioId }),
    teams,
    players,
  });
  if (input.variant === undefined && input.headerScenarioId === undefined) return created;
  return hotSeatStateSchema.parse({
    ...created,
    ...(input.variant === undefined ? {} : { variant: input.variant }),
    header: {
      ...created.header,
      ...(input.headerScenarioId === undefined
        ? 'scenarioId' in created.header
          ? { scenarioId: created.header.scenarioId }
          : {}
        : { scenarioId: input.headerScenarioId }),
    },
  });
}

function frozenOutcomeFor(
  state: HotSeatState,
  score: number,
  grade: HotSeatGrade,
): HotSeatFrozenOutcome {
  return {
    kind: 'completed',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    scoredSeasons: [0, 1, 2, 3].map(
      (offset) =>
        `${String(state.seasonYear + offset)}-${String((state.seasonYear + offset + 1) % 100).padStart(2, '0')}` as HotSeatFrozenOutcome['scoredSeasons'][number],
    ),
    reportCard: {
      grade,
      score,
      mandateMet: score >= 50,
      headline: 'Window closed',
      summary: 'The four-season window is scored.',
      receipts: [],
    },
    finalAssessment: null,
    fired: false,
  };
}

class MemoryRepository implements HotSeatRepositoryPort {
  active: HotSeatState | null = null;
  loadError: Error | null = null;
  failNextSaveRun = false;
  readonly saveRunCalls: { revision: number; expectedRevision: number }[] = [];
  readonly slots = new Map<string, { state: HotSeatState; name: string }>();
  private readonly records = new Map<HotSeatScenarioId, HotSeatScenarioRecord>();

  private summaryOf(runId: string): MyNbaSaveSummary {
    const slot = this.slots.get(runId);
    if (slot === undefined) throw new Error(`no slot ${runId}`);
    const state = slot.state;
    return {
      runId: state.runId,
      name: slot.name,
      updatedAtIso: state.updatedAtIso,
      seasonKey: state.seasonKey,
      userTeamId: state.userTeamId,
      ...(state.header.scenarioId === undefined ? {} : { scenarioId: state.header.scenarioId }),
      kind: state.variant ?? 'hot-seat',
      isActive: this.active?.runId === runId,
      phase: state.phase,
      status: state.status,
      wins: state.history.reduce((sum, archive) => sum + archive.userRegularWins, 0),
      losses: state.history.reduce((sum, archive) => sum + archive.userRegularLosses, 0),
    };
  }

  private registerSlot(state: HotSeatState, name = 'MyNBA Save'): void {
    const existing = this.slots.get(state.runId);
    this.slots.set(state.runId, {
      state: structuredClone(state),
      name: existing?.name ?? name,
    });
  }

  private capture(state: HotSeatState): void {
    const scenarioId = state.header.scenarioId as HotSeatScenarioId | undefined;
    const frozen = state.frozenOutcome;
    if (scenarioId === undefined || frozen === null) return;
    const existing = this.records.get(scenarioId) ?? null;
    const score = frozen.reportCard.score;
    const existingBest = existing?.best ?? null;
    const best =
      existingBest !== null && existingBest.score >= score
        ? existingBest
        : { grade: frozen.reportCard.grade, score, runId: state.runId, frozenOutcome: frozen };
    const final =
      existing?.final?.runId === state.runId
        ? existing.final
        : { runId: state.runId, frozenOutcome: frozen, capturedAtIso: state.updatedAtIso };
    this.records.set(scenarioId, {
      scenarioId,
      best,
      final,
      updatedAtIso: state.updatedAtIso,
    });
  }

  async loadActiveRun(): Promise<HotSeatState | null> {
    if (this.loadError !== null) throw this.loadError;
    return this.active === null ? null : structuredClone(this.active);
  }

  async saveRun(state: HotSeatState, expectedRevision: number): Promise<void> {
    this.saveRunCalls.push({ revision: state.revision, expectedRevision });
    if (this.failNextSaveRun) {
      this.failNextSaveRun = false;
      throw new Error('simulated storage failure');
    }
    if (this.active === null || this.active.runId !== state.runId) throw new Error('run mismatch');
    if (this.active.revision !== expectedRevision) throw new Error('stale revision');
    this.active = structuredClone(state);
    this.registerSlot(state);
    this.capture(state);
  }

  async createSlot(state: HotSeatState, name: string): Promise<void> {
    if (this.slots.has(state.runId)) throw new Error('slot exists');
    this.slots.set(state.runId, { state: structuredClone(state), name });
    this.active = structuredClone(state);
    this.capture(state);
  }

  async listSlots(): Promise<MyNbaSaveSummary[]> {
    return [...this.slots.keys()].map((runId) => this.summaryOf(runId));
  }

  async selectSlot(runId: string): Promise<void> {
    const slot = this.slots.get(runId);
    if (slot === undefined) throw new Error('slot missing');
    this.active = structuredClone(slot.state);
  }

  async loadRun(runId: string): Promise<HotSeatState | null> {
    const slot = this.slots.get(runId);
    return slot === undefined ? null : structuredClone(slot.state);
  }

  async deleteSlot(runId: string): Promise<void> {
    if (!this.slots.delete(runId)) throw new Error('slot missing');
    if (this.active?.runId === runId) this.active = null;
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    const slot = this.slots.get(runId);
    if (slot === undefined) throw new Error('slot missing');
    slot.name = name;
  }

  async branchSlot(
    sourceRunId: string,
    branchRunId: string,
    name: string,
    nowIso: string,
  ): Promise<void> {
    const slot = this.slots.get(sourceRunId);
    if (slot === undefined) throw new Error('slot missing');
    if (this.slots.has(branchRunId)) throw new Error('slot exists');
    const branched = structuredClone(slot.state);
    branched.runId = branchRunId as HotSeatState['runId'];
    branched.revision = 0;
    branched.updatedAtIso = nowIso;
    this.slots.set(branchRunId, { state: branched, name });
  }

  async loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null> {
    return this.records.get(scenarioId) ?? null;
  }

  async listScenarioRecords(): Promise<HotSeatScenarioRecord[]> {
    return [...this.records.values()];
  }
}

class FakeWorker implements HotSeatWorkerPort {
  readonly createMyNbaRequests: HotSeatCreateMyNbaRunRequest[] = [];
  readonly dispatchRequests: HotSeatDispatchRequest[] = [];
  failCreate = false;
  failCreateMyNba = false;
  variantLocation: 'top-level' | 'header-only' = 'top-level';
  failDispatch = false;
  rejectNext = false;
  dispatchDelayMs = 0;
  onDispatch: ((state: HotSeatState, command: HotSeatCommand) => void) | null = null;
  private activeDispatches = 0;
  maxConcurrentDispatches = 0;

  async createMyNbaRun(request: HotSeatCreateMyNbaRunRequest): Promise<HotSeatState> {
    this.createMyNbaRequests.push(request);
    if (this.failCreateMyNba) throw new Error('simulated worker MyNBA create failure');
    const { setup } = request;
    let built: HotSeatState;
    switch (setup.kind) {
      case 'franchise':
        built = buildState({
          runId: request.runId,
          nowIso: request.nowIso,
          variant: 'franchise',
          seasonYear: Number(setup.seasonKey.slice(0, 4)),
          userTeamId: setup.userTeamId as HotSeatState['userTeamId'],
        });
        break;
      case 'fantasy-draft':
        built = buildState({
          runId: request.runId,
          nowIso: request.nowIso,
          variant: 'fantasy-draft',
          seasonYear: Number(setup.seasonKey.slice(0, 4)),
          userTeamId: setup.userTeamId as HotSeatState['userTeamId'],
        });
        break;
      case 'hot-seat':
        built = buildState({
          runId: request.runId,
          scenarioId: setup.scenarioId,
          nowIso: request.nowIso,
          variant: 'hot-seat',
        });
        break;
      case 'historical':
        built = buildState({
          runId: request.runId,
          scenarioId: 'okc-2012',
          nowIso: request.nowIso,
          variant: 'historical',
          headerScenarioId: setup.scenarioId,
        });
        break;
    }
    if (this.variantLocation === 'header-only') {
      const rest = { ...built };
      delete rest.variant;
      return {
        ...rest,
        header: { ...rest.header, variant: setup.kind },
      } as HotSeatState;
    }
    return built;
  }

  async listStartingSeasons() {
    return [
      {
        seasonKey: seasonKeySchema.parse('2012-13'),
        teams: [
          { teamId: franchiseIdSchema.parse('team-a'), name: 'Team A' },
          { teamId: franchiseIdSchema.parse('team-b'), name: 'Team B' },
        ],
      },
    ];
  }

  async listDraftPlayers(seasonKey: string) {
    return [
      {
        playerId: playerIdSchema.parse(`pool-${seasonKey}`),
        name: 'Pool Player',
        displayName: 'Pool Player',
        teamId: franchiseIdSchema.parse('team-a'),
        position: positionSchema.parse('PG'),
        playable: [positionSchema.parse('PG')],
        overall: 88,
      },
    ];
  }

  async listHistoricalScenarios() {
    return [
      {
        scenarioId: '1995-96-bulls',
        seasonKey: seasonKeySchema.parse('1995-96'),
        teamId: franchiseIdSchema.parse('bulls'),
        teamName: 'Chicago Bulls',
        title: '72-One',
        premise: 'Chase 72 wins.',
      },
    ];
  }

  async dispatchCommand(request: HotSeatDispatchRequest): Promise<HotSeatWorkerOutcome> {
    this.dispatchRequests.push(request);
    this.activeDispatches += 1;
    this.maxConcurrentDispatches = Math.max(this.maxConcurrentDispatches, this.activeDispatches);
    try {
      if (this.dispatchDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.dispatchDelayMs));
      }
      if (this.failDispatch) throw new Error('simulated worker failure');
      const { state, command, nowIso } = request;
      if (this.rejectNext) {
        this.rejectNext = false;
        return {
          state: structuredClone(state),
          result: hotSeatCommandResultSchema.parse({
            schemaVersion: 1,
            commandId: command.commandId,
            runId: command.runId,
            commandType: command.type,
            status: 'rejected',
            rejection: { code: 'phase-mismatch', message: 'Not now.' },
            revisionBefore: state.revision,
            revisionAfter: state.revision,
            phaseAfter: state.phase,
            seasonYearAfter: state.seasonYear,
            statusAfter: state.status,
            summary: 'Not now.',
            notes: [],
          }),
        };
      }
      const next = structuredClone(state);
      this.onDispatch?.(next, command);
      next.revision = state.revision + 1;
      next.updatedAtIso = nowIso;
      const parsed = hotSeatStateSchema.parse(next);
      return {
        state: parsed,
        result: hotSeatCommandResultSchema.parse({
          schemaVersion: 1,
          commandId: command.commandId,
          runId: command.runId,
          commandType: command.type,
          status: 'accepted',
          rejection: null,
          revisionBefore: state.revision,
          revisionAfter: parsed.revision,
          phaseAfter: parsed.phase,
          seasonYearAfter: parsed.seasonYear,
          statusAfter: parsed.status,
          summary: 'Applied.',
          notes: [],
        }),
      };
    } finally {
      this.activeDispatches -= 1;
    }
  }
}

function makeSession(repository = new MemoryRepository(), worker = new FakeWorker()) {
  let runCounter = 0;
  let commandCounter = 0;
  let rngState = 0x2f6e2b1;
  let clockValue = NOW;
  const clock = {
    get value(): string {
      return clockValue;
    },
    set value(next: string) {
      clockValue = next;
    },
    nowIso: (): string => clockValue,
  };
  const session = new HotSeatSession({
    repository,
    worker,
    clock,
    ids: {
      newRunId: () => `run-${String((runCounter += 1))}`,
      newCommandId: () => `cmd-${String((commandCounter += 1))}`,
    },
    rng: {
      next: () => {
        rngState = (rngState * 1664525 + 1013904223) >>> 0;
        return rngState / 0x1_0000_0000;
      },
    },
  });
  return { session, repository, worker, clock };
}

const ADVANCE: HotSeatCommandDraft = { type: 'advance-hot-seat-regular', slots: 10 };

function startHotSeat(
  session: HotSeatSession,
  scenarioId: HotSeatStartableScenarioId,
): Promise<HotSeatState> {
  return session.startMyNba({ kind: 'hot-seat', scenarioId }, `Save ${scenarioId}`);
}

describe('HotSeatSession', () => {
  test('creates a scenario only through the worker port, as an independent slot', async () => {
    const { session, repository, worker } = makeSession();

    const state = await startHotSeat(session, 'okc-2012');
    expect(worker.createMyNbaRequests).toHaveLength(1);
    expect(worker.createMyNbaRequests[0]).toMatchObject({
      setup: { kind: 'hot-seat', scenarioId: 'okc-2012' },
      runId: 'run-1',
      nowIso: NOW,
    });
    expect(worker.createMyNbaRequests[0]?.runSeed).toMatch(/^[0-9a-f]{32}$/);
    expect(state.header.scenarioId).toBe('okc-2012');
    expect(state.variant).toBe('hot-seat');
    expect(state.revision).toBe(0);
    expect(repository.active?.runId === 'run-1').toBe(true);
    expect(session.getSnapshot().state?.runId === 'run-1').toBe(true);

    // A second start creates a new independent slot rather than refusing or
    // replacing: both saves survive and the newest becomes active.
    const second = await startHotSeat(session, 'det-2023');
    expect(second.header.scenarioId).toBe('det-2023');
    expect(repository.active?.runId).toBe(second.runId);
    expect(repository.slots.size).toBe(2);
    expect(repository.slots.get(state.runId)?.state.header.scenarioId).toBe('okc-2012');
  });

  test('stamps command identity, autosaves accepted commands, and rejects invalid drafts locally', async () => {
    const { session, repository, worker, clock } = makeSession();
    await startHotSeat(session, 'sas-2023');
    clock.value = LATER;

    const outcome = await session.dispatch(ADVANCE);
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.revision).toBe(1);
    expect(worker.dispatchRequests[0]?.command).toMatchObject({
      type: 'advance-hot-seat-regular',
      slots: 10,
      runId: 'run-1',
      expectedRevision: 0,
    });
    expect(repository.saveRunCalls).toEqual([{ revision: 1, expectedRevision: 0 }]);
    expect(repository.active?.revision).toBe(1);

    const invalid = await session
      .dispatch({ type: 'advance-hot-seat-regular', slots: 99 })
      .catch((error: unknown) => error);
    expect(invalid).toBeInstanceOf(HotSeatServiceError);
    expect((invalid as HotSeatServiceError).code).toBe('invalid-command');
    expect(worker.dispatchRequests).toHaveLength(1);
  });

  test('rejected commands and worker failures change neither the snapshot nor storage', async () => {
    const { session, repository, worker } = makeSession();
    await startHotSeat(session, 'bkn-2013');

    worker.rejectNext = true;
    const rejected = await session.dispatch(ADVANCE);
    expect(rejected.result.status).toBe('rejected');
    expect(session.getSnapshot().state?.revision).toBe(0);
    expect(repository.saveRunCalls).toHaveLength(0);

    worker.failDispatch = true;
    const failed = await session.dispatch(ADVANCE).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(HotSeatServiceError);
    expect((failed as HotSeatServiceError).code).toBe('worker');
    expect(session.getSnapshot().state?.revision).toBe(0);
    expect(repository.active?.revision).toBe(0);

    worker.failDispatch = false;
    const retried = await session.dispatch(ADVANCE);
    expect(retried.state.revision).toBe(1);
  });

  test('a save failure keeps the last durable revision and a reload loses nothing', async () => {
    const { session, repository } = makeSession();
    const started = await startHotSeat(session, 'okc-2012');

    repository.failNextSaveRun = true;
    const failed = await session.dispatch(ADVANCE).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(HotSeatServiceError);
    expect((failed as HotSeatServiceError).code).toBe('storage');
    expect(session.getSnapshot().state?.revision).toBe(0);
    expect(repository.active?.revision).toBe(0);

    const reloaded = makeSession(repository).session;
    const snapshot = await reloaded.loadActive();
    expect(snapshot.state).toEqual(started);

    const retried = await session.dispatch(ADVANCE);
    expect(retried.state.revision).toBe(1);
    expect(repository.active?.revision).toBe(1);
  });

  test('serializes concurrent dispatches so revisions never race', async () => {
    const { session, repository, worker } = makeSession();
    await startHotSeat(session, 'det-2023');
    worker.dispatchDelayMs = 25;

    const [first, second] = await Promise.all([
      session.dispatch(ADVANCE),
      session.dispatch(ADVANCE),
    ]);
    expect(first.state.revision).toBe(1);
    expect(second.state.revision).toBe(2);
    expect(worker.maxConcurrentDispatches).toBe(1);
    expect(worker.dispatchRequests[1]?.command.expectedRevision).toBe(1);
    expect(repository.saveRunCalls).toEqual([
      { revision: 1, expectedRevision: 0 },
      { revision: 2, expectedRevision: 1 },
    ]);
  });

  test('supports every scenario through the same API and preserves manual draft/free-agency state on resume', async () => {
    const { session, repository, worker } = makeSession();
    for (const scenarioId of ['okc-2012', 'bkn-2013', 'sas-2023', 'det-2023'] as const) {
      const state = await startHotSeat(session, scenarioId);
      expect(state.header.scenarioId).toBe(scenarioId);
    }

    worker.onDispatch = (state) => {
      state.phase = 'lottery-and-draft';
      state.draft = {
        draftYear: state.seasonYear + 1,
        classSeed: seedSchema.parse('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
        scoutingLevel: 'basic',
        lottery: {
          reveal: [
            {
              finalPick: 1,
              preLotterySlot: 2,
              teamId: TEAM_B,
              displayName: 'Team B',
              oddsPct: 20,
              movement: 1,
            },
            {
              finalPick: 2,
              preLotterySlot: 1,
              teamId: TEAM_A,
              displayName: 'Team A',
              oddsPct: 25,
              movement: -1,
            },
          ],
          conveyances: [],
          resolvedPicks: [
            { finalPick: 1, originalTeamId: TEAM_B, ownerTeamId: TEAM_B },
            { finalPick: 2, originalTeamId: TEAM_A, ownerTeamId: TEAM_A },
          ],
        },
        order: [
          {
            pickNumber: 1,
            round: 1,
            pickId: 'pick-team-b-1',
            originalTeamId: TEAM_B,
            teamId: TEAM_B,
          },
          {
            pickNumber: 2,
            round: 1,
            pickId: 'pick-team-a-1',
            originalTeamId: TEAM_A,
            teamId: TEAM_A,
          },
        ],
        picks: [],
        completed: false,
        lotteryRevealCount: 1,
        workoutProspectIds: ['prospect-a'],
        summerLeagueInviteIds: [],
        summerLeagueLines: [],
        udfaSignedProspectIds: [],
      };
      const freeAgent = state.players[3];
      if (freeAgent === undefined) throw new Error('expected a player');
      state.offseason = {
        optionDecisions: [],
        extensions: [],
        signings: [],
        waves: [],
        expiredPlayerIds: [],
        unsignedPlayerIds: [],
        completed: false,
        stage: 'free-agency',
        delegated: false,
        pendingOptions: [],
        freeAgents: [
          {
            player: structuredClone(freeAgent),
            incumbentTeamId: TEAM_B,
            incumbentTeamName: 'Team B',
            birdRights: true,
            motivation: 'loyalist',
            wave: 'wave-1-star',
            expectedSalaryDollars: 6_000_000,
            franchisePatience: 70,
          },
        ],
        userOffers: [
          {
            offerId: 'offer-1',
            teamId: TEAM_A,
            playerId: freeAgent.playerId,
            contractType: 'bird-rights',
            firstYearSalaryDollars: 6_000_000,
            years: 3,
            option: 'none',
            totalDollars: 18_000_000,
            guaranteedDollars: 18_000_000,
          },
        ],
      };
    };
    const dispatched = await session.dispatch(ADVANCE);

    const resumed = makeSession(repository).session;
    const snapshot = await resumed.loadActive();
    expect(snapshot.state).toEqual(dispatched.state);
    expect(snapshot.state?.draft?.lotteryRevealCount).toBe(1);
    expect(snapshot.state?.draft?.workoutProspectIds).toEqual(['prospect-a']);
    expect(snapshot.state?.offseason?.userOffers).toHaveLength(1);
    expect(snapshot.state?.offseason?.freeAgents).toHaveLength(1);
  });

  test('surfaces frozen final and best per scenario, unchanged by ungraded continuation', async () => {
    const { session, worker } = makeSession();
    await startHotSeat(session, 'okc-2012');

    worker.onDispatch = (state, command) => {
      if (command.type === 'continue-hot-seat-run') {
        state.status = 'continued';
        return;
      }
      state.status = 'completed';
      state.history = [0, 1, 2, 3].map((offset) => ({
        seasonKey:
          `${String(state.seasonYear + offset)}-${String((state.seasonYear + offset + 1) % 100).padStart(2, '0')}` as HotSeatState['seasonKey'],
        seasonYear: state.seasonYear + offset,
        championTeamId: null,
        championTeamName: null,
        userTeamId: state.userTeamId,
        userRegularWins: 50,
        userRegularLosses: 32,
        userPlayoffFinish: 'missed' as const,
        standings: [],
        playoffs: null,
        awards: [],
        leaders: [],
        retirements: [],
      }));
      state.frozenOutcome = frozenOutcomeFor(state, 70, 'B');
    };
    await session.dispatch(ADVANCE);

    let record = await session.loadScenarioRecord('okc-2012');
    expect(record?.best).toMatchObject({ grade: 'B', score: 70 });
    expect(record?.final?.runId).toBe(session.getSnapshot().state?.runId);

    await session.dispatch({ type: 'continue-hot-seat-run' });
    record = await session.loadScenarioRecord('okc-2012');
    expect(record?.best).toMatchObject({ grade: 'B', score: 70 });
    expect(record?.final?.frozenOutcome.reportCard.score).toBe(70);
    expect(session.getSnapshot().state?.status).toBe('continued');
    expect(session.getSnapshot().state?.frozenOutcome?.reportCard.score).toBe(70);
  });

  test('maps unsupported and corrupt storage errors and requires an active run to dispatch', async () => {
    const { session, repository } = makeSession();

    const noRun = await session.dispatch(ADVANCE).catch((error: unknown) => error);
    expect((noRun as HotSeatServiceError).code).toBe('no-active-run');

    repository.loadError = Object.assign(new Error('old save'), { kind: 'unsupported' });
    const unsupported = await session.loadActive().catch((error: unknown) => error);
    expect((unsupported as HotSeatServiceError).code).toBe('unsupported-version');

    repository.loadError = Object.assign(new Error('damaged'), { kind: 'corrupt' });
    const corrupt = await session.loadActive().catch((error: unknown) => error);
    expect((corrupt as HotSeatServiceError).code).toBe('corrupt-save');
  });

  test('startMyNba creates independent named slots and adopts each new run', async () => {
    const { session, repository, worker } = makeSession();

    const franchise = await session.startMyNba(
      { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_B },
      '  Rebuild  ',
    );
    expect(worker.createMyNbaRequests).toHaveLength(1);
    expect(worker.createMyNbaRequests[0]?.setup).toEqual({
      kind: 'franchise',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: TEAM_B,
    });
    expect(franchise.variant).toBe('franchise');
    expect(franchise.userTeamId).toBe(TEAM_B);
    expect(session.getSnapshot().state?.runId).toBe(franchise.runId);

    const historical = await session.startMyNba(
      { kind: 'historical', scenarioId: '1995-96-bulls' },
      '72-One',
    );
    expect(historical.variant).toBe('historical');
    expect(session.getSnapshot().state?.runId).toBe(historical.runId);

    // The first slot survives the second start untouched.
    const slots = await session.listSlots();
    expect(slots).toHaveLength(2);
    expect(slots.map((slot) => slot.name).sort()).toEqual(['72-One', 'Rebuild']);
    const franchiseSlot = slots.find((slot) => slot.runId === franchise.runId);
    expect(franchiseSlot).toMatchObject({
      kind: 'franchise',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: TEAM_B,
      isActive: false,
    });
    expect(franchiseSlot?.scenarioId).toBeUndefined();
    const historicalSlot = slots.find((slot) => slot.runId === historical.runId);
    expect(historicalSlot).toMatchObject({
      kind: 'historical',
      scenarioId: '1995-96-bulls',
      isActive: true,
    });
    expect(repository.active?.runId).toBe(historical.runId);
  });

  test('startMyNba rejects invalid setups and names without touching the worker or storage', async () => {
    const { session, repository, worker } = makeSession();

    const badSeason = await session
      .startMyNba({ kind: 'franchise', seasonKey: 'nope' as never, userTeamId: TEAM_A }, 'Ok')
      .catch((error: unknown) => error);
    expect((badSeason as HotSeatServiceError).code).toBe('invalid-command');

    const emptyName = await session
      .startMyNba({ kind: 'hot-seat', scenarioId: 'okc-2012' }, '   ')
      .catch((error: unknown) => error);
    expect((emptyName as HotSeatServiceError).code).toBe('invalid-command');

    const duplicatePicks = await session
      .startMyNba(
        {
          kind: 'fantasy-draft',
          seasonKey: seasonKeySchema.parse('2012-13'),
          userTeamId: TEAM_A,
          playerIds: ['player-a', 'player-a'] as never,
        },
        'Dupes',
      )
      .catch((error: unknown) => error);
    expect((duplicatePicks as HotSeatServiceError).code).toBe('invalid-command');

    expect(worker.createMyNbaRequests).toHaveLength(0);
    expect(repository.slots.size).toBe(0);
    expect(session.getSnapshot().state).toBeNull();
  });

  test('selectSlot switches to the correct run, and dispatches save against it', async () => {
    const { session, repository } = makeSession();
    const first = await session.startMyNba(
      { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_A },
      'First',
    );
    const second = await session.startMyNba({ kind: 'hot-seat', scenarioId: 'sas-2023' }, 'Second');

    const switched = await session.selectSlot(first.runId);
    expect(switched.runId).toBe(first.runId);
    expect(session.getSnapshot().state?.runId).toBe(first.runId);
    expect(repository.active?.runId).toBe(first.runId);

    const outcome = await session.dispatch(ADVANCE);
    expect(outcome.state.runId).toBe(first.runId);
    expect(repository.slots.get(first.runId)?.state.revision).toBe(1);
    // The other slot is untouched by the dispatch.
    expect(repository.slots.get(second.runId)?.state.revision).toBe(0);

    const missing = await session.selectSlot('run-missing').catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(HotSeatServiceError);
    expect((missing as HotSeatServiceError).code).toBe('storage');
    expect(session.getSnapshot().state?.runId).toBe(first.runId);

    const back = await session.selectSlot(second.runId);
    expect(back.runId).toBe(second.runId);
    const slots = await session.listSlots();
    expect(slots.find((slot) => slot.runId === second.runId)?.isActive).toBe(true);
  });

  test('renameSlot and deleteSlot keep the snapshot honest', async () => {
    const { session, repository } = makeSession();
    const keep = await session.startMyNba(
      { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_A },
      'Keep Me',
    );
    const drop = await session.startMyNba(
      { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_B },
      'Drop Me',
    );

    await session.renameSlot(keep.runId, '  Renamed Kings  ');
    let slots = await session.listSlots();
    expect(slots.find((slot) => slot.runId === keep.runId)?.name).toBe('Renamed Kings');

    // Deleting a non-active slot keeps the current snapshot.
    await session.deleteSlot(keep.runId);
    expect(session.getSnapshot().state?.runId).toBe(drop.runId);
    slots = await session.listSlots();
    expect(slots.map((slot) => slot.runId)).toEqual([drop.runId]);

    // Deleting the active slot clears the snapshot (no auto-select).
    await session.deleteSlot(drop.runId);
    expect(session.getSnapshot().state).toBeNull();
    expect(await session.listSlots()).toEqual([]);
    expect(repository.active).toBeNull();

    const noRun = await session.dispatch(ADVANCE).catch((error: unknown) => error);
    expect((noRun as HotSeatServiceError).code).toBe('no-active-run');
  });

  test('branchSlot copies a slot without activating it or touching the source', async () => {
    const { session, repository } = makeSession();
    const source = await session.startMyNba(
      { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_A },
      'Timeline A',
    );

    const branched = await session.branchSlot(source.runId);
    expect(branched.runId).not.toBe(source.runId);
    expect(branched.name).toBe('Timeline A — branch');
    expect(branched.isActive).toBe(false);
    expect(branched.phase).toBe(source.phase);
    expect(branched.status).toBe(source.status);

    const branchedState = repository.slots.get(branched.runId)?.state;
    expect(branchedState?.runSeed).toBe(source.runSeed);
    expect(branchedState?.revision).toBe(0);
    // Source slot and active snapshot are untouched.
    expect(repository.slots.get(source.runId)?.state.revision).toBe(source.revision);
    expect(session.getSnapshot().state?.runId).toBe(source.runId);

    const missing = await session.branchSlot('run-missing').catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(HotSeatServiceError);
    expect((missing as HotSeatServiceError).code).toBe('storage');
  });

  test('listSlots filters summaries with corrupted seasonKey, userTeamId, or kind', async () => {
    const { session, repository } = makeSession();
    await startHotSeat(session, 'okc-2012');
    const healthy = (await session.listSlots())[0];
    if (healthy === undefined) throw new Error('expected a healthy slot');

    repository.listSlots = async () =>
      [
        healthy,
        { ...healthy, runId: 'run-bad-kind', kind: 'bogus' },
        { ...healthy, runId: 'run-bad-season', seasonKey: '2012/13' },
        { ...healthy, runId: 'run-bad-team', userTeamId: 'Bad Team!' },
        { ...healthy, runId: 'run-bad-kind-type', kind: 42 },
        null,
      ] as unknown as MyNbaSaveSummary[];

    expect(await session.listSlots()).toEqual([healthy]);
  });

  test('catalog passthroughs reach the worker port and surface safe errors', async () => {
    const { session, worker } = makeSession();
    expect(await session.listStartingSeasons()).toEqual([
      {
        seasonKey: seasonKeySchema.parse('2012-13'),
        teams: [
          { teamId: franchiseIdSchema.parse('team-a'), name: 'Team A' },
          { teamId: franchiseIdSchema.parse('team-b'), name: 'Team B' },
        ],
      },
    ]);
    const players = await session.listDraftPlayers('2012-13');
    expect(players[0]).toMatchObject({ playerId: 'pool-2012-13', overall: 88 });
    const scenarios = await session.listHistoricalScenarios();
    expect(scenarios[0]?.scenarioId).toBe('1995-96-bulls');

    const blankSeason = await session.listDraftPlayers('  ').catch((error: unknown) => error);
    expect((blankSeason as HotSeatServiceError).code).toBe('invalid-command');

    worker.failCreateMyNba = true;
    const failed = await session
      .startMyNba(
        { kind: 'franchise', seasonKey: seasonKeySchema.parse('2012-13'), userTeamId: TEAM_A },
        'Nope',
      )
      .catch((error: unknown) => error);
    expect((failed as HotSeatServiceError).code).toBe('worker');
    expect(session.getSnapshot().state).toBeNull();
    expect(worker.createMyNbaRequests).toHaveLength(1);
  });

  test('startMyNba rejects states that declare variant only on the header', async () => {
    const { session, repository, worker } = makeSession();
    worker.variantLocation = 'header-only';

    const failed = await session
      .startMyNba(
        {
          kind: 'franchise',
          seasonKey: seasonKeySchema.parse('2012-13'),
          userTeamId: TEAM_A,
        },
        'Header Only',
      )
      .catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(HotSeatServiceError);
    expect((failed as HotSeatServiceError).code).toBe('worker');
    expect(repository.slots.size).toBe(0);
    expect(session.getSnapshot().state).toBeNull();
  });
});
