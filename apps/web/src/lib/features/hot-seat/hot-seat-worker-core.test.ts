import { describe, expect, test } from 'bun:test';
import {
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  commandIdSchema,
  franchiseIdSchema,
  hotSeatWorkerMessageSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { HotSeatWorkerCore, type HotSeatWorkerPerfReport } from './hot-seat-worker-core.ts';
import { HotSeatWorkerTransport } from './hot-seat-worker-transport.ts';
import {
  PERF_SAVED_STATE_LABEL,
  __setPerfEnabledForTest,
  clearPerfSamples,
  getPerfSnapshot,
  recordPerfSavedState,
  recordPerfSeasonSample,
} from '../../perf/franchise-perf.ts';
import {
  LATER,
  NOW,
  TEST_CATALOG_URL,
  TEST_MANIFEST_URL,
  createFixtureFetch,
  createInProcessWorker,
} from './hot-seat-test-support.ts';

function base(requestId: string) {
  return {
    schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
    requestId,
    catalogUrl: TEST_CATALOG_URL,
    manifestUrl: TEST_MANIFEST_URL,
  };
}

async function createSasRun(core: HotSeatWorkerCore, requestId = 'req-create') {
  const message = await core.handle({
    ...base(requestId),
    type: 'hot-seat-create-my-nba-run',
    setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
    runId: idSchema.parse('run-core-1'),
    runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
    nowIso: NOW,
  });
  if (message?.type !== 'hot-seat-created') {
    throw new Error(`expected created, got ${String(message?.type)}`);
  }
  return message.state;
}

async function dispatch(
  core: HotSeatWorkerCore,
  state: HotSeatState,
  commandFields: Record<string, unknown>,
  requestId: string,
) {
  const message = await core.handle({
    ...base(requestId),
    type: 'hot-seat-dispatch',
    state,
    nowIso: LATER,
    command: {
      commandId: commandIdSchema.parse(`cmd-${requestId}`),
      runId: state.runId,
      expectedRevision: state.revision,
      ...commandFields,
    },
  } as Parameters<HotSeatWorkerCore['handle']>[0]);
  return hotSeatWorkerMessageSchema.parse(message);
}

describe('HotSeatWorkerCore', () => {
  test('reports worker apply and wire-parse timings through the perf reporter', async () => {
    const reports: HotSeatWorkerPerfReport[] = [];
    const core = new HotSeatWorkerCore({
      fetchBytes: createFixtureFetch().fetchBytes,
      perfReporter: (report) => reports.push(report),
    });
    const state = await createSasRun(core, 'req-perf-create');
    const createdReport = reports.at(-1);
    expect(createdReport?.requestType).toBe('hot-seat-create-my-nba-run');
    expect(createdReport?.applyMs).toBeGreaterThanOrEqual(0);
    expect(createdReport?.parseMs).toBeGreaterThanOrEqual(0);

    const dispatched = await dispatch(
      core,
      state,
      { type: 'set-hot-seat-coaching', trainingIntensity: 'heavy' },
      'req-perf-dispatch',
    );
    if (dispatched.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    const dispatchReport = reports.at(-1);
    expect(dispatchReport?.requestType).toBe('hot-seat-dispatch');
    expect(dispatchReport?.applyMs).toBeGreaterThanOrEqual(0);
    expect(dispatchReport?.parseMs).toBeGreaterThanOrEqual(0);
  });

  test('creates a real scenario state and preserves the original scenario id', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const state = await createSasRun(core);
    expect(state.header.scenarioId).toBe('sas-2023');
    expect(state.userTeamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(state.revision).toBe(0);
    expect(state.status).toBe('active');
    expect(state.players.some((player) => player.displayName === 'Victor Wembanyama')).toBe(true);
  });

  test('draft commands run with the historical catalog and the board query never leaks true ratings', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    const created = await createSasRun(core, 'req-create-draft');
    const draftReady = structuredClone(created);
    draftReady.phase = 'lottery-and-draft';
    draftReady.season.completedRegularSlots = 82;
    expect(draftReady.draft).toBeNull();

    // A save that reached the lottery phase without a started draft still
    // answers the lottery view (sealed), instead of null.
    const lotteryMessage = await core.handle({
      ...base('req-lottery-view-first'),
      type: 'hot-seat-lottery-view-query',
      state: draftReady,
    });
    if (lotteryMessage?.type !== 'hot-seat-lottery-view') throw new Error('expected lottery view');
    expect(lotteryMessage.view).not.toBeNull();
    expect(lotteryMessage.view?.revealCount).toBe(0);
    expect(lotteryMessage.view?.fullyRevealed).toBe(false);
    expect(lotteryMessage.view?.totalEntries).toBeGreaterThan(0);

    const revealedMessage = await dispatch(
      core,
      draftReady,
      { type: 'reveal-hot-seat-lottery', entries: 2 },
      'req-reveal',
    );
    if (revealedMessage.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(revealedMessage.result.status).toBe('accepted');
    const revealed = revealedMessage.state;
    expect(revealed.draft?.completed).toBe(false);

    const boardMessage = await core.handle({
      ...base('req-board'),
      type: 'hot-seat-draft-board-query',
      state: revealed,
    });
    if (boardMessage?.type !== 'hot-seat-draft-board') throw new Error('expected board');
    expect(boardMessage.board).not.toBeNull();
    const board = boardMessage.board;
    if (board === null) throw new Error('expected board');
    expect(board.completed).toBe(false);
    expect(board.lotteryFullyRevealed).toBe(true);
    expect(board.entries.some((entry) => entry.historicalPlayerId !== undefined)).toBe(true);
    expect(board.entries.every((entry) => !entry.drafted)).toBe(true);
    expect(JSON.stringify(board)).not.toContain('trueOverall');

    const message = await dispatch(core, revealed, { type: 'run-hot-seat-draft' }, 'req-draft');
    if (message.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(message.result.status).toBe('accepted');
    const drafted = message.state;
    expect(drafted.draft?.completed).toBe(true);
    expect(drafted.draft?.picks.length).toBe(drafted.draft?.order.length);
    const historicalPicks = (drafted.draft?.picks ?? []).filter(
      (pick) => pick.historicalPlayerId !== undefined,
    );
    expect(historicalPicks.length).toBeGreaterThan(0);
    // Catalog was fetched once and cached across all of these requests.
    expect(fetch.state.catalogFetches).toBe(1);
  });

  test('a duplicated dispatch message returns the remembered outcome instead of applying twice', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const created = await createSasRun(core, 'req-create-dupe');
    const command = {
      commandId: commandIdSchema.parse('cmd-dupe-1'),
      runId: created.runId,
      expectedRevision: created.revision,
      type: 'set-hot-seat-coaching',
      trainingIntensity: 'heavy',
    };
    const first = await core.handle({
      ...base('req-dupe-1'),
      type: 'hot-seat-dispatch',
      state: created,
      command: command as never,
      nowIso: LATER,
    });
    const second = await core.handle({
      ...base('req-dupe-2'),
      type: 'hot-seat-dispatch',
      state: created,
      command: command as never,
      nowIso: LATER,
    });
    if (first?.type !== 'hot-seat-dispatched' || second?.type !== 'hot-seat-dispatched') {
      throw new Error('expected dispatched');
    }
    expect(second.result).toEqual(first.result);
    expect(second.state.revision).toBe(1);
  });

  test('trade evaluation preview matches the execution verdict, including the deadline', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const state = await createSasRun(core, 'req-create-eval');
    const weakestUser = [...state.players]
      .filter((player) => player.teamId === state.userTeamId)
      .sort(
        (left, right) =>
          left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    const bestPartner = [...state.players]
      .filter((player) => player.teamId !== state.userTeamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    if (weakestUser === undefined || bestPartner === undefined) {
      throw new Error('missing evaluation players');
    }
    const proposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [weakestUser.playerId], assetIds: [] },
        { teamId: bestPartner.teamId, playerIds: [bestPartner.playerId], assetIds: [] },
      ],
    };
    const before = structuredClone(state);
    const evaluated = await core.handle({
      ...base('req-eval-fleece'),
      type: 'hot-seat-trade-evaluation-query',
      state,
      proposal: proposal,
    });
    expect(state).toEqual(before);
    if (evaluated?.type !== 'hot-seat-trade-evaluation') throw new Error('expected evaluation');
    const evaluation = evaluated.evaluation;
    expect(evaluation.acceptedByAll).toBe(false);
    expect(evaluation.legal && evaluation.partnerAccepted).toBe(false);
    expect(
      evaluation.violations.length > 0 ||
        (evaluation.partner?.vetoes.length ?? 0) > 0 ||
        (evaluation.user?.vetoes.length ?? 0) > 0,
    ).toBe(true);
    const executed = await dispatch(
      core,
      state,
      { type: 'execute-hot-seat-trade', proposal },
      'req-exec-fleece',
    );
    if (executed.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(executed.result.status).toBe('rejected');

    const afterDeadline = structuredClone(state);
    afterDeadline.season.completedRegularSlots = afterDeadline.header.tradeDeadlineSlot;
    const deadlineEvaluated = await core.handle({
      ...base('req-eval-deadline'),
      type: 'hot-seat-trade-evaluation-query',
      state: afterDeadline,
      proposal: proposal,
    });
    if (deadlineEvaluated?.type !== 'hot-seat-trade-evaluation') {
      throw new Error('expected evaluation');
    }
    expect(deadlineEvaluated.evaluation.legal).toBe(false);
    expect(deadlineEvaluated.evaluation.acceptedByAll).toBe(false);
    expect(
      deadlineEvaluated.evaluation.violations.some(
        (violation) => violation.code === 'trade-deadline-passed',
      ),
    ).toBe(true);
    const deadlineExecuted = await dispatch(
      core,
      afterDeadline,
      { type: 'execute-hot-seat-trade', proposal },
      'req-exec-deadline',
    );
    if (deadlineExecuted.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(deadlineExecuted.result.status).toBe('rejected');
    expect(deadlineExecuted.result.rejection?.code).toBe('trade-deadline-passed');
  });

  test('draft-trade preview query prices a live pick swap without mutating state', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const created = await createSasRun(core, 'req-create-preview');
    const draftReady = structuredClone(created);
    draftReady.phase = 'lottery-and-draft';
    draftReady.season.completedRegularSlots = 82;
    const revealedMessage = await dispatch(
      core,
      draftReady,
      { type: 'reveal-hot-seat-lottery', entries: 14 },
      'req-reveal-preview',
    );
    if (revealedMessage.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    const revealed = revealedMessage.state;
    const draft = revealed.draft;
    if (draft === null) throw new Error('expected draft');
    const remaining = draft.order.slice(draft.picks.length);
    const userSlot = remaining.find((slot) => slot.teamId === revealed.userTeamId);
    const partnerSlot = remaining.find((slot) => slot.teamId !== revealed.userTeamId);
    if (userSlot === undefined || partnerSlot === undefined) {
      throw new Error('expected live slots for both teams');
    }
    const proposal = {
      sides: [
        { teamId: revealed.userTeamId, playerIds: [], assetIds: [userSlot.pickId] },
        { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
      ],
    };
    const before = structuredClone(revealed);
    const previewed = await core.handle({
      ...base('req-draft-preview'),
      type: 'hot-seat-draft-trade-preview-query',
      state: revealed,
      proposal,
    });
    expect(revealed).toEqual(before);
    if (previewed?.type !== 'hot-seat-draft-trade-preview') {
      throw new Error('expected draft trade preview');
    }
    expect(previewed.preview.partnerTeamId).toBe(partnerSlot.teamId);
    expect(typeof previewed.preview.legal).toBe('boolean');
    expect(typeof previewed.preview.executable).toBe('boolean');
    expect(previewed.preview.rosterCountsAfter).toHaveLength(2);
  });

  test('remembered dispatches keep only the latest retries for the active run', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const created = await createSasRun(core, 'req-create-cache');
    const later2 = '2026-01-03T00:00:00.000Z';
    const later3 = '2026-01-04T00:00:00.000Z';
    const send = (
      state: HotSeatState,
      command: Record<string, unknown>,
      nowIso: string,
      requestId: string,
    ) =>
      core.handle({
        ...base(requestId),
        type: 'hot-seat-dispatch',
        state,
        nowIso,
        command,
      } as Parameters<HotSeatWorkerCore['handle']>[0]);
    const commandA = {
      commandId: commandIdSchema.parse('cmd-cache-a'),
      runId: created.runId,
      expectedRevision: 0,
      type: 'set-hot-seat-coaching',
      trainingIntensity: 'heavy',
    };
    const first = await send(created, commandA, LATER, 'req-cache-a1');
    if (first?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    const duplicate = await send(created, commandA, later2, 'req-cache-a2');
    if (duplicate?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(duplicate.state.updatedAtIso).toBe(LATER);
    expect(duplicate.result).toEqual(first.result);

    const second = await send(
      first.state,
      {
        ...commandA,
        commandId: commandIdSchema.parse('cmd-cache-b'),
        expectedRevision: 1,
        trainingIntensity: 'light',
      },
      LATER,
      'req-cache-b',
    );
    if (second?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    const third = await send(
      second.state,
      { ...commandA, commandId: commandIdSchema.parse('cmd-cache-c'), expectedRevision: 2 },
      LATER,
      'req-cache-c',
    );
    if (third?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    // Two newer same-run outcomes evict the first, so its retry re-applies
    // against the supplied snapshot instead of replaying the cached state.
    const replayed = await send(created, commandA, later2, 'req-cache-a3');
    if (replayed?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(replayed.state.updatedAtIso).toBe(later2);
    expect(replayed.state.revision).toBe(1);

    // A dispatch for another run evicts retained states from this run.
    const otherRun = await core.handle({
      ...base('req-cache-other-create'),
      type: 'hot-seat-create-my-nba-run',
      setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
      runId: idSchema.parse('run-core-2'),
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      nowIso: NOW,
    });
    if (otherRun?.type !== 'hot-seat-created') throw new Error('expected created');
    const otherDispatch = await send(
      otherRun.state,
      {
        commandId: commandIdSchema.parse('cmd-cache-other'),
        runId: otherRun.state.runId,
        expectedRevision: 0,
        type: 'set-hot-seat-coaching',
        trainingIntensity: 'light',
      },
      LATER,
      'req-cache-other',
    );
    if (otherDispatch?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    const afterOtherRun = await send(created, commandA, later3, 'req-cache-a4');
    if (afterOtherRun?.type !== 'hot-seat-dispatched') throw new Error('expected dispatched');
    expect(afterOtherRun.state.updatedAtIso).toBe(later3);
  });

  test('cancellation discards a request still loading assets', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    const created = await createSasRun(core, 'req-create-cancel');
    const gate = fetch.gateManifestFetch();
    const pending = core.handle({
      ...base('req-cancelled'),
      type: 'hot-seat-dispatch',
      state: created,
      command: {
        commandId: commandIdSchema.parse('cmd-cancel-1'),
        runId: created.runId,
        expectedRevision: created.revision,
        type: 'set-hot-seat-coaching',
        trainingIntensity: 'light',
      },
      nowIso: LATER,
    });
    await Promise.resolve();
    core.cancel('req-cancelled');
    gate.release();
    const message = await pending;
    expect(message).toMatchObject({ type: 'hot-seat-error', code: 'cancelled' });
  });

  test('catalog load retries once with a cache-busted URL and then caches success', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    fetch.failNextCatalogFetch();
    const state = await createSasRun(core, 'req-create-retry');
    expect(state.header.scenarioId).toBe('sas-2023');
    expect(fetch.state.catalogFetches).toBe(2);
    await createSasRun(core, 'req-create-cached');
    expect(fetch.state.catalogFetches).toBe(2);
  });

  test('warm preloads catalog, manifest, and era profile before creating a run', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    const transport = new HotSeatWorkerTransport({
      createWorker: () => createInProcessWorker(core),
      catalogUrl: TEST_CATALOG_URL,
      manifestUrl: TEST_MANIFEST_URL,
    });
    try {
      await transport.warm({ seasonYear: 2023, loadCatalog: true });
      expect(fetch.state.catalogFetches).toBe(1);
      expect(fetch.state.manifestFetches).toBe(1);
      expect(fetch.state.profileFetches).toBe(1);
      const created = await transport.createMyNbaRun({
        setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
        runId: idSchema.parse('run-warmed'),
        runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
        nowIso: NOW,
      });
      expect(created.header.scenarioId).toBe('sas-2023');
      expect(fetch.state.catalogFetches).toBe(1);
      expect(fetch.state.manifestFetches).toBe(1);
      expect(fetch.state.profileFetches).toBe(1);
    } finally {
      transport.dispose();
    }
  });
});

describe('HotSeatWorkerTransport queries', () => {
  test('reuses worker state tokens after create and dispatch instead of resending the full state', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    const posted: Record<string, unknown>[] = [];
    const transport = new HotSeatWorkerTransport({
      createWorker: () =>
        createInProcessWorker(core, (message) => {
          if (typeof message === 'object' && message !== null) {
            posted.push(message as Record<string, unknown>);
          }
        }),
      catalogUrl: TEST_CATALOG_URL,
      manifestUrl: TEST_MANIFEST_URL,
    });
    try {
      const state = await transport.createMyNbaRun({
        setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
        runId: idSchema.parse('run-token'),
        runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
        nowIso: NOW,
      });
      const outcome = await transport.dispatchCommand({
        state,
        command: {
          commandId: commandIdSchema.parse('cmd-token'),
          runId: state.runId,
          expectedRevision: state.revision,
          type: 'set-hot-seat-coaching',
          trainingIntensity: 'heavy',
        } as never,
        nowIso: LATER,
      });
      expect(outcome.result.status).toBe('accepted');
      await transport.rotation(outcome.state, { expectedRevision: outcome.state.revision });
      const followUps = posted
        .slice(1)
        .filter((request) => request.type !== 'hot-seat-cancel') as Array<{
        type?: unknown;
        state?: unknown;
        stateToken?: unknown;
      }>;
      expect(followUps.map((request) => request.type)).toEqual([
        'hot-seat-dispatch',
        'hot-seat-rotation-query',
      ]);
      expect(followUps.every((request) => request.state === undefined)).toBe(true);
      expect(followUps.every((request) => typeof request.stateToken === 'string')).toBe(true);
    } finally {
      transport.dispose();
    }
  });

  test('records worker cold-start and round-trip timings when perf is enabled', async () => {
    __setPerfEnabledForTest(true);
    try {
      const core = new HotSeatWorkerCore({
        fetchBytes: createFixtureFetch().fetchBytes,
        perfReporter: null,
      });
      const transport = new HotSeatWorkerTransport({
        createWorker: () => createInProcessWorker(core),
        catalogUrl: TEST_CATALOG_URL,
        manifestUrl: TEST_MANIFEST_URL,
      });
      try {
        const state = await transport.createMyNbaRun({
          setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
          runId: idSchema.parse('run-perf-transport'),
          runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
          nowIso: NOW,
        });
        const outcome = await transport.dispatchCommand({
          state,
          command: {
            commandId: commandIdSchema.parse('cmd-perf-transport'),
            runId: state.runId,
            expectedRevision: state.revision,
            type: 'set-hot-seat-coaching',
            trainingIntensity: 'heavy',
          } as never,
          nowIso: LATER,
        });
        expect(outcome.result.status).toBe('accepted');
      } finally {
        transport.dispose();
      }
      const labels = new Set(getPerfSnapshot().samples.map((sample) => sample.label));
      expect(labels.has('fu:worker-spawn')).toBe(true);
      expect(labels.has('fu:worker-cold-first')).toBe(true);
      expect(labels.has('fu:worker-request-parse hot-seat-dispatch')).toBe(true);
      expect(labels.has('fu:worker-post hot-seat-dispatch')).toBe(true);
      expect(labels.has('fu:worker-roundtrip hot-seat-dispatch')).toBe(true);
      expect(labels.has('fu:worker-response-parse hot-seat-dispatch')).toBe(true);
    } finally {
      clearPerfSamples();
      __setPerfEnabledForTest(null);
    }
  });

  test('aggregates saved-state byte trend and season rollups', () => {
    __setPerfEnabledForTest(true);
    try {
      recordPerfSeasonSample('2023-24', 'command', 100);
      recordPerfSeasonSample('2023-24', 'command', 300);
      recordPerfSeasonSample('2023-24', 'worker', 60);
      recordPerfSeasonSample('2023-24', 'save', 20);
      recordPerfSavedState('2023-24', 800_000);
      recordPerfSavedState('2023-24', 1_200_000);
      recordPerfSavedState('2024-25', 1_600_000);
      const snapshot = getPerfSnapshot();
      expect(snapshot.byteTrend.map((point) => point.bytes)).toEqual([
        800_000, 1_200_000, 1_600_000,
      ]);
      expect(snapshot.sizes).toContainEqual({
        label: PERF_SAVED_STATE_LABEL,
        count: 3,
        minBytes: 800_000,
        medianBytes: 1_200_000,
        maxBytes: 1_600_000,
        lastBytes: 1_600_000,
      });
      const firstSeason = snapshot.seasons.find((season) => season.seasonKey === '2023-24');
      expect(firstSeason).toMatchObject({
        commandCount: 2,
        commandMedianMs: 300,
        workerMedianMs: 60,
        saveMedianMs: 20,
        savedStateCount: 2,
        savedBytesFirst: 800_000,
        savedBytesLast: 1_200_000,
        savedBytesGrowth: 400_000,
      });
      const secondSeason = snapshot.seasons.find((season) => season.seasonKey === '2024-25');
      expect(secondSeason).toMatchObject({
        commandCount: 0,
        savedBytesFirst: 1_600_000,
        savedBytesLast: 1_600_000,
        savedBytesGrowth: 0,
      });
    } finally {
      clearPerfSamples();
      __setPerfEnabledForTest(null);
    }
  });

  test('runs heavy read queries through the worker and refuses stale revisions locally', async () => {
    const fetch = createFixtureFetch();
    const core = new HotSeatWorkerCore({ fetchBytes: fetch.fetchBytes });
    const transport = new HotSeatWorkerTransport({
      createWorker: () => createInProcessWorker(core),
      catalogUrl: TEST_CATALOG_URL,
      manifestUrl: TEST_MANIFEST_URL,
    });
    const state = await createSasRun(core, 'req-create-transport');
    try {
      const rotation = await transport.rotation(state, { expectedRevision: state.revision });
      expect(rotation.players.length).toBeGreaterThan(0);
      const block = await transport.tradeBlock(state, { expectedRevision: state.revision });
      expect(block.userTeamId).toBe(franchiseIdSchema.parse('spurs'));
      expect(block.players.length).toBeGreaterThan(0);
      await expect(
        transport.rotation(state, { expectedRevision: state.revision + 1 }),
      ).rejects.toThrow(/stale hot seat state/);
      const controller = new AbortController();
      controller.abort();
      await expect(transport.rotation(state, { signal: controller.signal })).rejects.toThrow(
        /cancelled/,
      );
    } finally {
      transport.dispose();
    }
    await expect(transport.rotation(state)).rejects.toThrow(/disposed/);
  });
});

describe('relative asset URLs (P0 regression)', () => {
  test('worker absolutizes root-relative catalog and manifest URLs, including subpath deploys', async () => {
    for (const [iteration, basePath] of ['', '/base'].entries()) {
      const fetch = createFixtureFetch();
      const core = new HotSeatWorkerCore({
        fetchBytes: fetch.fetchBytes,
        baseOrigin: 'https://example.test',
      });
      const urls = {
        catalogUrl: `${basePath}/data/hot-seat/catalog.json`,
        manifestUrl: `${basePath}/data/manifest.json`,
      };
      const created = await core.handle({
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        requestId: `req-rel-create${basePath}`,
        ...urls,
        type: 'hot-seat-create-my-nba-run',
        setup: { kind: 'hot-seat', scenarioId: 'sas-2023' },
        runId: idSchema.parse('run-rel-1'),
        runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
        nowIso: NOW,
      });
      if (created?.type !== 'hot-seat-created') throw new Error('expected created');
      const dispatched = await core.handle({
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        requestId: `req-rel-dispatch${basePath}`,
        ...urls,
        type: 'hot-seat-dispatch',
        state: created.state,
        nowIso: LATER,
        command: {
          commandId: commandIdSchema.parse(`cmd-rel-${String(iteration)}`),
          runId: created.state.runId,
          expectedRevision: created.state.revision,
          type: 'set-hot-seat-coaching',
          trainingIntensity: 'heavy',
        },
      });
      if (dispatched?.type !== 'hot-seat-dispatched') {
        throw new Error(`expected dispatched, got ${JSON.stringify(dispatched)}`);
      }
      expect(dispatched.result.status).toBe('accepted');
      expect(fetch.state.urls).toContain(
        `https://example.test${basePath}/data/hot-seat/catalog.json`,
      );
      expect(fetch.state.urls).toContain(`https://example.test${basePath}/data/manifest.json`);
      expect(fetch.state.urls).toContain(`https://example.test${basePath}/data/era-sim/2020s.json`);
      expect(fetch.state.urls.every((url) => url.startsWith('https://'))).toBe(true);
    }
  });

  test('transport absolutizes root-relative URLs against the page location and preserves absolute ones', async () => {
    const posted: Record<string, unknown>[] = [];
    const recordingWorker = () => {
      const worker = {
        onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
        onerror: null as ((event: ErrorEvent) => void) | null,
        postMessage(message: unknown) {
          const request = message as Record<string, unknown>;
          posted.push(request);
          worker.onmessage?.({
            data: {
              schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
              requestId: request.requestId,
              type: 'hot-seat-error',
              code: 'internal',
              message: 'recorded',
            },
          } as MessageEvent<unknown>);
        },
        terminate() {},
      };
      return worker;
    };
    const bootstrapCore = new HotSeatWorkerCore({
      fetchBytes: createFixtureFetch().fetchBytes,
    });
    const state = await createSasRun(bootstrapCore, 'req-create-absolutize');
    const globalLocation = globalThis as { location?: unknown };
    const previousLocation = globalLocation.location;
    globalLocation.location = {
      href: 'https://example.test/base/hot-seat/',
      origin: 'https://example.test',
    };
    try {
      const relative = new HotSeatWorkerTransport({
        createWorker: recordingWorker,
        catalogUrl: '/base/data/hot-seat/catalog.json',
        manifestUrl: '/base/data/manifest.json',
      });
      await expect(relative.rotation(state)).rejects.toThrow();
      relative.dispose();
      const absolute = new HotSeatWorkerTransport({
        createWorker: recordingWorker,
        catalogUrl: 'https://cdn.example/cat.json',
        manifestUrl: 'https://cdn.example/manifest.json',
      });
      await expect(absolute.rotation(state)).rejects.toThrow();
      absolute.dispose();
    } finally {
      if (previousLocation === undefined) delete globalLocation.location;
      else globalLocation.location = previousLocation;
    }
    expect(posted[0]?.catalogUrl).toBe('https://example.test/base/data/hot-seat/catalog.json');
    expect(posted[0]?.manifestUrl).toBe('https://example.test/base/data/manifest.json');
    expect(posted[1]?.catalogUrl).toBe('https://cdn.example/cat.json');
    expect(posted[1]?.manifestUrl).toBe('https://cdn.example/manifest.json');
  });

  test('creates a franchise MyNBA run tagged with its variant', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const message = await core.handle({
      ...base('req-mynba-franchise'),
      type: 'hot-seat-create-my-nba-run',
      setup: {
        kind: 'franchise',
        seasonKey: seasonKeySchema.parse('2023-24'),
        userTeamId: franchiseIdSchema.parse('spurs'),
      },
      runId: idSchema.parse('run-franchise-1'),
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      nowIso: NOW,
    });
    if (message?.type !== 'hot-seat-created') {
      throw new Error(`expected created, got ${String(message?.type)}`);
    }
    expect(message.state.variant).toBe('franchise');
    expect(String(message.state.seasonKey)).toBe('2023-24');
    expect(message.state.userTeamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(message.state.revision).toBe(0);
    expect(message.state.status).toBe('active');
    expect(message.state.header.scenarioId).toBeUndefined();
  });

  test('answers starting-season picker rows from the catalog', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const message = await core.handle({
      ...base('req-seasons'),
      type: 'hot-seat-starting-seasons-query',
    });
    if (message?.type !== 'hot-seat-starting-seasons') {
      throw new Error(`expected starting seasons, got ${String(message?.type)}`);
    }
    expect(message.seasons.map((season) => String(season.seasonKey))).toEqual([
      '2023-24',
      '2024-25',
    ]);
    const spursSeason = message.seasons.find((season) => season.seasonKey === '2023-24');
    expect(spursSeason?.teams).toContainEqual({
      teamId: franchiseIdSchema.parse('spurs'),
      name: 'Fixture spurs',
    });
  });

  test('franchise runs persist living-AI memory and keep the user team out of AI plans', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const created = await core.handle({
      ...base('req-living-franchise-create'),
      type: 'hot-seat-create-my-nba-run',
      setup: {
        kind: 'franchise',
        seasonKey: seasonKeySchema.parse('2023-24'),
        userTeamId: franchiseIdSchema.parse('spurs'),
      },
      runId: idSchema.parse('run-franchise-living-1'),
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      nowIso: NOW,
    });
    if (created?.type !== 'hot-seat-created') {
      throw new Error(`expected created, got ${String(created?.type)}`);
    }
    expect(created.state.variant).toBe('franchise');
    expect(created.state.livingAi).toBeUndefined();
    const message = await dispatch(
      core,
      created.state,
      { type: 'advance-hot-seat-regular', slots: 1 },
      'req-living-franchise-advance',
    );
    expect(message.type).toBe('hot-seat-dispatched');
    if (message.type !== 'hot-seat-dispatched') return;
    expect(message.result.status).toBe('accepted');
    expect(message.state.season.completedRegularSlots).toBe(1);
    expect(message.state.livingAi?.version).toBe(1);
    expect(message.state.livingAi?.plans).toHaveLength(5);
    expect(
      message.state.livingAi?.plans.some((plan) => plan.teamId === created.state.userTeamId),
    ).toBe(false);
    expect(message.state.livingAi?.plans.some((plan) => plan.teamId === 'celtics')).toBe(true);
  }, 30_000);

  test('standard Hot Seat runs persist living-AI memory and keep the user team out of AI plans', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const created = await createSasRun(core, 'req-living-hot-seat-create');
    expect(created.variant).toBe('hot-seat');
    expect(created.livingAi).toBeUndefined();
    const first = await dispatch(
      core,
      created,
      { type: 'advance-hot-seat-regular', slots: 1 },
      'req-living-hot-seat-advance-1',
    );
    expect(first.type).toBe('hot-seat-dispatched');
    if (first.type !== 'hot-seat-dispatched') return;
    expect(first.result.status).toBe('accepted');
    expect(first.state.season.completedRegularSlots).toBe(1);
    expect(first.state.livingAi?.version).toBe(1);
    expect(first.state.livingAi?.plans.length).toBeGreaterThan(0);
    expect(first.state.livingAi?.plans.some((plan) => plan.teamId === created.userTeamId)).toBe(
      false,
    );
    expect(first.state.livingAi?.plans.some((plan) => plan.teamId === 'celtics')).toBe(true);
    expect(first.state.franchiseSystems?.era?.repriced).toBe(true);
    expect(first.state.franchiseSystems?.staff?.teams).toHaveLength(6);
    expect(first.state.franchiseSystems?.crisis?.teams).toHaveLength(6);

    const second = await dispatch(
      core,
      first.state,
      { type: 'advance-hot-seat-regular', slots: 1 },
      'req-living-hot-seat-advance-2',
    );
    expect(second.type).toBe('hot-seat-dispatched');
    if (second.type !== 'hot-seat-dispatched') return;
    expect(second.result.status).toBe('accepted');
    expect(second.state.season.completedRegularSlots).toBe(2);
    expect(second.state.livingAi?.version).toBe(1);
    expect(second.state.livingAi?.seasonYear).toBe(second.state.seasonYear);
    expect(second.state.livingAi?.plans.some((plan) => plan.teamId === created.userTeamId)).toBe(
      false,
    );
    expect(second.state.franchiseSystems?.era?.repriced).toBe(true);
    expect(second.state.franchiseSystems?.staff?.teams).toHaveLength(6);
    expect(second.state.franchiseSystems?.crisis?.teams).toHaveLength(6);
  }, 60_000);

  test('answers fantasy draft-pool rows for a season, best first', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const message = await core.handle({
      ...base('req-draft-players'),
      type: 'hot-seat-draft-players-query',
      seasonKey: seasonKeySchema.parse('2023-24'),
    });
    if (message?.type !== 'hot-seat-draft-players') {
      throw new Error(`expected draft players, got ${String(message?.type)}`);
    }
    expect(message.players).toHaveLength(72);
    const wemby = message.players.find((player) => player.displayName === 'Victor Wembanyama');
    expect(wemby?.teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(wemby?.overall).toBeGreaterThanOrEqual(60);
    expect(wemby?.playable).toContain(wemby?.position);
    for (let index = 1; index < message.players.length; index += 1) {
      const previous = message.players[index - 1] as (typeof message.players)[number];
      const current = message.players[index] as (typeof message.players)[number];
      expect(previous.overall).toBeGreaterThanOrEqual(current.overall);
    }

    const unknown = await core.handle({
      ...base('req-draft-players-unknown'),
      type: 'hot-seat-draft-players-query',
      seasonKey: seasonKeySchema.parse('1999-00'),
    });
    if (unknown?.type !== 'hot-seat-draft-players') {
      throw new Error(`expected draft players, got ${String(unknown?.type)}`);
    }
    expect(unknown.players).toEqual([]);
  });

  test('creates a fantasy-draft run from catalog player ids', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const poolMessage = await core.handle({
      ...base('req-fantasy-pool'),
      type: 'hot-seat-draft-players-query',
      seasonKey: seasonKeySchema.parse('2023-24'),
    });
    if (poolMessage?.type !== 'hot-seat-draft-players') {
      throw new Error(`expected draft players, got ${String(poolMessage?.type)}`);
    }
    // Best player per primary position first, then fill by overall to 12.
    const picked: string[] = [];
    for (const slot of ['PG', 'SG', 'SF', 'PF', 'C']) {
      const best = poolMessage.players.find(
        (player) => player.position === slot && !picked.includes(player.playerId),
      );
      if (best !== undefined) picked.push(best.playerId);
    }
    for (const player of poolMessage.players) {
      if (picked.length >= 12) break;
      if (!picked.includes(player.playerId)) picked.push(player.playerId);
    }
    expect(picked).toHaveLength(12);

    const message = await core.handle({
      ...base('req-mynba-fantasy'),
      type: 'hot-seat-create-my-nba-run',
      setup: {
        kind: 'fantasy-draft',
        seasonKey: seasonKeySchema.parse('2023-24'),
        userTeamId: franchiseIdSchema.parse('spurs'),
        playerIds: picked.map((playerId) => playerIdSchema.parse(playerId)),
      },
      runId: idSchema.parse('run-fantasy-1'),
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      nowIso: NOW,
    });
    if (message?.type !== 'hot-seat-created') {
      throw new Error(`expected created, got ${String(message?.type)}`);
    }
    expect(message.state.variant).toBe('fantasy-draft');
    expect(message.state.userTeamId).toBe(franchiseIdSchema.parse('spurs'));
    const rosterIds = new Set(message.state.players.map((player) => player.playerId));
    for (const playerId of picked) expect(rosterIds.has(playerId as never)).toBe(true);
  });

  test('lists historical scenarios from the rewrite catalog and creates a historical run', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const rewriteUrl = 'https://example.test/base/data/rewrite/catalog.json';
    const listed = await core.handle({
      ...base('req-historical-list'),
      type: 'hot-seat-historical-scenarios-query',
      rewriteCatalogUrl: rewriteUrl,
    });
    if (listed?.type !== 'hot-seat-historical-scenarios') {
      throw new Error(`expected historical scenarios, got ${String(listed?.type)}`);
    }
    expect(listed.scenarios).toHaveLength(12);
    expect(listed.scenarios.map((scenario) => scenario.scenarioId)).toContain('2023-24-spurs');
    const spurs = listed.scenarios.find((scenario) => scenario.scenarioId === '2023-24-spurs');
    expect(String(spurs?.seasonKey)).toBe('2023-24');
    expect(spurs?.teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(spurs?.title.length).toBeGreaterThan(0);

    const created = await core.handle({
      ...base('req-mynba-historical'),
      type: 'hot-seat-create-my-nba-run',
      rewriteCatalogUrl: rewriteUrl,
      setup: { kind: 'historical', scenarioId: '2023-24-spurs' },
      runId: idSchema.parse('run-historical-1'),
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      nowIso: NOW,
    });
    if (created?.type !== 'hot-seat-created') {
      throw new Error(`expected created, got ${String(created?.type)}: ${JSON.stringify(created)}`);
    }
    expect(created.state.variant).toBe('historical');
    expect(created.state.revision).toBe(0);
  });

  test('transport creates MyNBA runs and lists catalogs over the wire', async () => {
    const core = new HotSeatWorkerCore({ fetchBytes: createFixtureFetch().fetchBytes });
    const transport = new HotSeatWorkerTransport({
      createWorker: () => createInProcessWorker(core),
      catalogUrl: TEST_CATALOG_URL,
      manifestUrl: TEST_MANIFEST_URL,
      rewriteCatalogUrl: 'https://example.test/base/data/rewrite/catalog.json',
    });
    try {
      const seasons = await transport.listStartingSeasons();
      expect(seasons.map((season) => String(season.seasonKey))).toEqual(['2023-24', '2024-25']);

      const players = await transport.listDraftPlayers('2023-24');
      expect(players.some((player) => player.name === 'Victor Wembanyama')).toBe(true);

      const state = await transport.createMyNbaRun({
        setup: {
          kind: 'franchise',
          seasonKey: seasonKeySchema.parse('2023-24'),
          userTeamId: franchiseIdSchema.parse('lakers'),
        },
        runId: idSchema.parse('run-transport-1'),
        runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
        nowIso: NOW,
      });
      expect(state.variant).toBe('franchise');
      expect(state.userTeamId).toBe(franchiseIdSchema.parse('lakers'));
    } finally {
      transport.dispose();
    }
  });
});
