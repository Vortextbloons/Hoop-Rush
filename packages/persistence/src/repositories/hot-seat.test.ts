import { afterEach, expect, test } from 'bun:test';
import Dexie from 'dexie';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type HotSeatFrozenOutcome,
  type HotSeatGrade,
  type HotSeatScenarioId,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { createHotSeatState, createSyntheticHotSeatPlayer } from '@hoop-rush/engine';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../testing/repo-test-support.ts';
import type { StoredHotSeatActive } from '../schemas/hot-seat-record.ts';
import { HOOP_RUSH_DATABASE_STORES_V35, HoopRushDatabase } from './dexie.ts';
import { createHotSeatRepository } from './hot-seat.ts';
import { SaveConflictError, SaveLoadError, SaveStaleError } from './save-envelope.ts';

afterEach(restoreIndexedDb);

const NOW = '2026-01-01T00:00:00.000Z';
const LATER = '2026-01-02T00:00:00.000Z';
const EVEN_LATER = '2026-01-03T00:00:00.000Z';
const TEAM_A = franchiseIdSchema.parse('team-a');
const TEAM_B = franchiseIdSchema.parse('team-b');

function buildState(input: {
  runId: string;
  scenarioId: HotSeatScenarioId;
  seasonYear: number;
}): HotSeatState {
  const teams = [
    { teamId: TEAM_A, displayName: 'Team A', abbreviation: 'TA', conference: 'east' as const },
    { teamId: TEAM_B, displayName: 'Team B', abbreviation: 'TB', conference: 'west' as const },
  ];
  const seasonKey =
    `${String(input.seasonYear)}-${String((input.seasonYear + 1) % 100).padStart(2, '0')}` as HotSeatState['seasonKey'];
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
        seed: seedSchema.parse(seedFromString(`hot-seat-repo:${playerId}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`hot-seat-repo-career:${playerId}`)),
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
  return createHotSeatState({
    runId: input.runId,
    runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
    nowIso: NOW,
    seasonYear: input.seasonYear,
    userTeamId: TEAM_A,
    clockYears: 4,
    scenarioId: input.scenarioId,
    teams,
    players,
  });
}

function stateWith(base: HotSeatState, mutate: (state: HotSeatState) => void): HotSeatState {
  const next = structuredClone(base);
  mutate(next);
  return hotSeatStateSchema.parse(next);
}

function advanced(base: HotSeatState, revision: number, updatedAtIso: string): HotSeatState {
  return stateWith(base, (state) => {
    state.revision = revision;
    state.updatedAtIso = updatedAtIso;
  });
}

function frozenOutcomeFor(
  state: HotSeatState,
  score: number,
  grade: HotSeatGrade,
): HotSeatFrozenOutcome {
  const scoredSeasons = [0, 1, 2, 3].map(
    (offset) =>
      `${String(state.seasonYear + offset)}-${String((state.seasonYear + offset + 1) % 100).padStart(2, '0')}` as HotSeatFrozenOutcome['scoredSeasons'][number],
  );
  return {
    kind: 'completed',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    scoredSeasons,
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

function completed(
  base: HotSeatState,
  input: { score: number; grade: HotSeatGrade; revision: number; updatedAtIso: string },
): HotSeatState {
  return stateWith(base, (state) => {
    state.revision = input.revision;
    state.updatedAtIso = input.updatedAtIso;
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
    state.frozenOutcome = frozenOutcomeFor(state, input.score, input.grade);
  });
}

function withManualDraftAndFreeAgency(base: HotSeatState): HotSeatState {
  return stateWith(base, (state) => {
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
    const freeAgentPlayer = structuredClone(state.players[3]);
    if (freeAgentPlayer === undefined) throw new Error('expected a rostered player');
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
      pendingOptions: [
        {
          playerId: freeAgentPlayer.playerId,
          displayName: freeAgentPlayer.displayName,
          teamId: TEAM_B,
          optionType: 'team',
          salaryDollars: 4_000_000,
          recommendation: 'Decline and test the market.',
        },
      ],
      freeAgents: [
        {
          player: freeAgentPlayer,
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
          playerId: freeAgentPlayer.playerId,
          contractType: 'bird-rights',
          firstYearSalaryDollars: 6_000_000,
          years: 3,
          option: 'none',
          totalDollars: 18_000_000,
          guaranteedDollars: 18_000_000,
        },
      ],
    };
  });
}

test('saves one active run, refuses a duplicate run, and reloads the exact state', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-active'));
  try {
    const repository = createHotSeatRepository(db);
    const base = buildState({ runId: 'run-1', scenarioId: 'okc-2012', seasonYear: 2012 });
    expect(await repository.loadActiveRun()).toBeNull();

    await repository.createSlot(base, 'MyNBA Save');
    await expect(repository.createSlot(base, 'MyNBA Save')).rejects.toBeInstanceOf(
      SaveConflictError,
    );

    const manual = withManualDraftAndFreeAgency(advanced(base, 1, LATER));
    await repository.saveRun(manual, 0);

    const reopened = createHotSeatRepository(db);
    expect(await reopened.loadActiveRun()).toEqual(manual);

    const pointer = await db.hotSeatActive.get('active');
    expect(pointer?.runId).toBe('run-1');
    const summary = await db.hotSeatSlotSummaries.get('run-1');
    expect(summary?.name).toBe('MyNBA Save');
    const row = await db.hotSeatRuns.get('run-1');
    expect(Object.keys(row?.state ?? {}).sort()).not.toContain('historicalCatalog');
    expect(Object.keys(row?.state ?? {}).sort()).not.toContain('catalog');
  } finally {
    db.close();
  }
});

test('legacy saves with tier coaching and partial minute pins still load and advance', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-legacy-coaching'));
  try {
    const repository = createHotSeatRepository(db);
    const base = buildState({ runId: 'run-legacy', scenarioId: 'okc-2012', seasonYear: 2012 });
    const userPlayers = base.players.filter((player) => player.teamId === TEAM_A);
    const star = userPlayers[0];
    const bench = userPlayers[userPlayers.length - 1];
    if (star === undefined || bench === undefined) throw new Error('missing roster');
    const legacyState = JSON.parse(JSON.stringify(base)) as {
      coaching: Record<string, unknown>;
    } & Record<string, unknown>;
    legacyState.coaching = {
      tiers: { [star.playerId]: 'star', [bench.playerId]: 'bench' },
      minuteTargets: { [star.playerId]: 36, [bench.playerId]: 6 },
      trainingIntensity: 'standard',
    };
    await db.hotSeatRuns.put({
      saveSchemaVersion: 1,
      runId: base.runId,
      updatedAtIso: base.updatedAtIso,
      state: legacyState as unknown as HotSeatState,
    });
    await db.hotSeatSlotSummaries.put({
      saveSchemaVersion: 1,
      runId: base.runId,
      name: 'Legacy Coaching',
      updatedAtIso: base.updatedAtIso,
      seasonKey: base.seasonKey,
      userTeamId: base.userTeamId,
      scenarioId: 'okc-2012',
      kind: 'hot-seat',
    });
    await db.hotSeatActive.put({
      saveSchemaVersion: 1,
      recordId: 'active',
      runId: base.runId,
    });

    const loaded = await repository.loadActiveRun();
    expect(loaded).not.toBeNull();
    if (loaded === null) throw new Error('legacy save did not load');
    expect((loaded.coaching as unknown as Record<string, unknown>)['tiers']).toBeUndefined();
    expect(loaded.coaching.startingFive).toBeUndefined();
    expect(loaded.coaching.minuteTargets?.[star.playerId]).toBe(36);

    const next = advanced(loaded, loaded.revision + 1, LATER);
    await repository.saveRun(next, loaded.revision);
    expect(await repository.loadActiveRun()).toEqual(next);
  } finally {
    db.close();
  }
});

test('saveRun is a revision compare-and-swap and leaves storage untouched on stale writes', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-cas'));
  try {
    const repository = createHotSeatRepository(db);
    const base = buildState({ runId: 'run-1', scenarioId: 'phi-2013', seasonYear: 2013 });
    await repository.createSlot(base, 'MyNBA Save');

    const first = advanced(base, 1, LATER);
    await repository.saveRun(first, 0);

    // Replaying the same expected revision must fail instead of overwriting.
    await expect(repository.saveRun(first, 0)).rejects.toBeInstanceOf(SaveStaleError);
    // Skipping a revision must fail.
    const skipped = advanced(base, 3, EVEN_LATER);
    await expect(repository.saveRun(skipped, 1)).rejects.toBeInstanceOf(SaveConflictError);
    // A different run cannot advance this save.
    const other = buildState({ runId: 'run-2', scenarioId: 'phi-2013', seasonYear: 2013 });
    const otherAdvanced = advanced(other, 1, EVEN_LATER);
    await expect(repository.saveRun(otherAdvanced, 0)).rejects.toBeInstanceOf(SaveConflictError);

    expect(await repository.loadActiveRun()).toEqual(first);
  } finally {
    db.close();
  }
});

test('captures the final frozen report and best grade across replays and continued play', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-capture'));
  try {
    const repository = createHotSeatRepository(db);
    const firstRun = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    const firstFinal = completed(firstRun, {
      score: 70,
      grade: 'B',
      revision: 1,
      updatedAtIso: LATER,
    });
    await repository.createSlot(firstRun, 'First Run');
    await repository.saveRun(firstFinal, 0);

    let record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.best).toMatchObject({ grade: 'B', score: 70, runId: 'run-a' });
    expect(record?.final?.runId).toBe('run-a');
    expect(record?.final?.frozenOutcome ?? null).toEqual(firstFinal.frozenOutcome);

    // Replay: starting a new slot (and discarding the old one) must not erase
    // the scenario record.
    const secondRun = buildState({ runId: 'run-b', scenarioId: 'okc-2012', seasonYear: 2012 });
    await repository.createSlot(secondRun, 'Replay');
    await repository.deleteSlot(firstRun.runId);
    record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.best).toMatchObject({ score: 70, runId: 'run-a' });

    const secondFinal = completed(secondRun, {
      score: 55,
      grade: 'C',
      revision: 1,
      updatedAtIso: EVEN_LATER,
    });
    await repository.saveRun(secondFinal, 0);
    record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.final?.runId).toBe('run-b');
    expect(record?.best).toMatchObject({ score: 70, runId: 'run-a' });

    // Ungraded continuation re-saves the same frozen outcome: capture is a no-op.
    const continued = stateWith(secondFinal, (state) => {
      state.status = 'continued';
      state.revision = 2;
      state.updatedAtIso = EVEN_LATER;
    });
    await repository.saveRun(continued, 1);
    record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.final?.runId).toBe('run-b');
    expect(record?.final?.capturedAtIso).toBe(EVEN_LATER);
    expect(record?.best).toMatchObject({ score: 70, runId: 'run-a' });
    expect((await repository.loadActiveRun())?.frozenOutcome ?? null).toEqual(
      secondFinal.frozenOutcome,
    );

    // Discarding the finished run keeps the scenario record.
    await repository.deleteSlot(secondRun.runId);
    expect(await repository.loadActiveRun()).toBeNull();
    record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.best?.score).toBe(70);
    expect(record?.final?.runId).toBe('run-b');
  } finally {
    db.close();
  }
});

test('tracks best and final independently for all four scenarios', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-scenarios'));
  try {
    const repository = createHotSeatRepository(db);
    const scenarios: readonly {
      id: HotSeatScenarioId;
      year: number;
      score: number;
      grade: HotSeatGrade;
    }[] = [
      { id: 'okc-2012', year: 2012, score: 91, grade: 'A' },
      { id: 'phi-2013', year: 2013, score: 62, grade: 'C+' },
      { id: 'bkn-2013', year: 2013, score: 48, grade: 'D' },
      { id: 'sas-2023', year: 2023, score: 84, grade: 'B+' },
    ];
    for (const scenario of scenarios) {
      const base = buildState({
        runId: `run-${scenario.id}`,
        scenarioId: scenario.id,
        seasonYear: scenario.year,
      });
      await repository.createSlot(base, `Run ${scenario.id}`);
      await repository.saveRun(
        completed(base, {
          score: scenario.score,
          grade: scenario.grade,
          revision: 1,
          updatedAtIso: LATER,
        }),
        0,
      );
    }

    const records = await repository.listScenarioRecords();
    expect(records.map((record) => record.scenarioId)).toEqual([
      'bkn-2013',
      'okc-2012',
      'phi-2013',
      'sas-2023',
    ]);
    for (const scenario of scenarios) {
      const record = await repository.loadScenarioRecord(scenario.id);
      expect(record?.best).toMatchObject({ score: scenario.score, grade: scenario.grade });
      expect(record?.final?.frozenOutcome.reportCard).toMatchObject({
        score: scenario.score,
        grade: scenario.grade,
      });
    }
    expect(await repository.loadScenarioRecord('okc-2012')).not.toBe(
      await repository.loadScenarioRecord('sas-2023'),
    );
  } finally {
    db.close();
  }
});

test('validates saves on read and rejects invalid writes without touching storage', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-corrupt'));
  try {
    const repository = createHotSeatRepository(db);
    const base = buildState({ runId: 'run-1', scenarioId: 'sas-2023', seasonYear: 2023 });

    const invalid = structuredClone(base) as HotSeatState & { catalog?: unknown };
    invalid.catalog = { historical: true };
    const firstPlayer = invalid.players[0];
    if (firstPlayer === undefined) throw new Error('expected a player');
    firstPlayer.age = 99;
    await expect(repository.createSlot(invalid, 'Invalid')).rejects.toThrow();
    expect(await db.hotSeatRuns.count()).toBe(0);
    expect(await db.hotSeatSlotSummaries.count()).toBe(0);
    expect(await db.hotSeatActive.count()).toBe(0);

    await repository.createSlot(base, 'MyNBA Save');
    const row = await db.hotSeatRuns.get('run-1');
    if (row === undefined) throw new Error('expected a stored row');

    await db.hotSeatRuns.put({ ...row, saveSchemaVersion: 99 } as unknown as typeof row);
    const unsupported = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(unsupported).toBeInstanceOf(SaveLoadError);
    expect((unsupported as SaveLoadError).kind).toBe('unsupported');

    const corruptState = structuredClone(row.state);
    const corruptPlayer = corruptState.players[0];
    if (corruptPlayer === undefined) throw new Error('expected a player');
    corruptPlayer.age = 99;
    await db.hotSeatRuns.put({ ...row, state: corruptState });
    const corrupt = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(corrupt).toBeInstanceOf(SaveLoadError);
    expect((corrupt as SaveLoadError).kind).toBe('corrupt');
  } finally {
    db.close();
  }
});

test('creates independent named slots, switches active pointer, and reloads every slot', async () => {
  resetIndexedDb();
  const name = testDatabaseName('hot-seat-slots');
  const db = new HoopRushDatabase(name);
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    const runB = buildState({ runId: 'run-b', scenarioId: 'phi-2013', seasonYear: 2013 });

    await repository.createSlot(runA, '  Thunder Rebuild  ');
    await repository.createSlot(runB, 'Knicks Era');
    expect(await repository.loadActiveRun()).toEqual(runB);
    expect(await repository.loadRun('run-a')).toEqual(runA);
    expect(await repository.loadRun('run-b')).toEqual(runB);
    expect(await repository.loadRun('missing')).toBeNull();

    let slots = await repository.listSlots();
    const initialById = new Map(slots.map((slot) => [slot.runId, slot]));
    expect(initialById.get('run-a')).toEqual({
      runId: 'run-a',
      name: 'Thunder Rebuild',
      updatedAtIso: NOW,
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: TEAM_A,
      scenarioId: 'okc-2012',
      kind: 'hot-seat',
      isActive: false,
      phase: 'regular-season',
      status: 'active',
      wins: 0,
      losses: 0,
      seasonIndex: 1,
    });
    expect(initialById.get('run-b')).toEqual({
      runId: 'run-b',
      name: 'Knicks Era',
      updatedAtIso: NOW,
      seasonKey: seasonKeySchema.parse('2013-14'),
      userTeamId: TEAM_A,
      scenarioId: 'phi-2013',
      kind: 'hot-seat',
      isActive: true,
      phase: 'regular-season',
      status: 'active',
      wins: 0,
      losses: 0,
      seasonIndex: 1,
    });

    const b1 = advanced(runB, 1, LATER);
    await repository.saveRun(b1, 0);
    expect(await repository.loadRun('run-b')).toEqual(b1);
    expect(await repository.loadRun('run-a')).toEqual(runA);
    expect((await repository.listSlots()).find((slot) => slot.runId === 'run-b')?.name).toBe(
      'Knicks Era',
    );

    await repository.selectSlot('run-a');
    expect(await repository.loadActiveRun()).toEqual(runA);
    // A save for the previously active slot cannot write while another slot is active.
    await expect(repository.saveRun(advanced(b1, 2, EVEN_LATER), 1)).rejects.toBeInstanceOf(
      SaveConflictError,
    );
    expect(await repository.loadRun('run-b')).toEqual(b1);

    const a1 = advanced(runA, 1, EVEN_LATER);
    await repository.saveRun(a1, 0);
    expect(await repository.loadRun('run-a')).toEqual(a1);
    expect(await repository.loadRun('run-b')).toEqual(b1);

    await repository.renameSlot('run-b', '  Knicks Dynasty  ');
    slots = await repository.listSlots();
    expect(slots.map((slot) => slot.runId)).toEqual(['run-a', 'run-b']);
    expect(slots.map((slot) => slot.name)).toEqual(['Thunder Rebuild', 'Knicks Dynasty']);
    expect(slots.map((slot) => slot.isActive)).toEqual([true, false]);
    expect(await repository.loadRun('run-b')).toEqual(b1);

    await repository.deleteSlot('run-b');
    expect(await repository.loadRun('run-b')).toBeNull();
    expect(await repository.loadActiveRun()).toEqual(a1);
    slots = await repository.listSlots();
    expect(slots).toHaveLength(1);
    expect(slots[0]?.runId).toBe('run-a');
    expect(slots[0]?.isActive).toBe(true);
  } finally {
    db.close();
  }

  const reopenedDb = new HoopRushDatabase(name);
  try {
    const repository = createHotSeatRepository(reopenedDb);
    const active = await repository.loadActiveRun();
    expect(String(active?.runId)).toBe('run-a');
    expect(active?.revision).toBe(1);
    expect(await repository.loadRun('run-b')).toBeNull();
    const slots = await repository.listSlots();
    expect(slots.map((slot) => [slot.runId, slot.name, slot.isActive])).toEqual([
      ['run-a', 'Thunder Rebuild', true],
    ]);
  } finally {
    reopenedDb.close();
  }
});

test('branchSlot copies state under a new run id without activating it', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-branch'));
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    await repository.createSlot(runA, 'Slot A');
    const a1 = advanced(runA, 1, LATER);
    await repository.saveRun(a1, 0);

    await repository.branchSlot('run-a', 'run-a-branch', 'Slot A — branch', EVEN_LATER);
    const branched = await repository.loadRun('run-a-branch');
    expect(String(branched?.runId)).toBe('run-a-branch');
    expect(branched?.revision).toBe(0);
    expect(branched?.runSeed).toBe(a1.runSeed);
    expect(branched?.updatedAtIso).toBe(EVEN_LATER);
    // Source and active pointer untouched.
    expect(await repository.loadRun('run-a')).toEqual(a1);
    expect(String((await repository.loadActiveRun())?.runId)).toBe('run-a');
    const slots = await repository.listSlots();
    expect(slots.find((slot) => slot.runId === 'run-a-branch')).toMatchObject({
      name: 'Slot A — branch',
      isActive: false,
      phase: 'regular-season',
      status: 'active',
      wins: 0,
      losses: 0,
    });

    await expect(
      repository.branchSlot('run-a', 'run-a-branch', 'Again', EVEN_LATER),
    ).rejects.toBeInstanceOf(SaveConflictError);
    await expect(
      repository.branchSlot('missing', 'run-x', 'Nope', EVEN_LATER),
    ).rejects.toBeInstanceOf(SaveConflictError);
    expect(await repository.listSlots()).toHaveLength(2);
  } finally {
    db.close();
  }
});

test('failed create, switch, rename, and duplicate operations leave storage untouched', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-slot-failures'));
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    const runB = buildState({ runId: 'run-b', scenarioId: 'sas-2023', seasonYear: 2023 });
    await repository.createSlot(runA, 'Slot A');

    await expect(repository.createSlot(runA, 'Duplicate A')).rejects.toBeInstanceOf(
      SaveConflictError,
    );
    await expect(repository.createSlot(runB, '   ')).rejects.toThrow();
    const invalid = structuredClone(runB);
    const invalidPlayer = invalid.players[0];
    if (invalidPlayer === undefined) throw new Error('expected a player');
    invalidPlayer.age = 99;
    await expect(repository.createSlot(invalid, 'Bad State')).rejects.toThrow();
    expect(await db.hotSeatRuns.count()).toBe(1);
    expect(await repository.loadActiveRun()).toEqual(runA);
    expect((await repository.listSlots())[0]?.name).toBe('Slot A');

    await expect(repository.selectSlot('missing')).rejects.toBeInstanceOf(SaveConflictError);
    expect(await repository.loadActiveRun()).toEqual(runA);
    await expect(repository.renameSlot('missing', 'Nope')).rejects.toBeInstanceOf(
      SaveConflictError,
    );
    await expect(repository.renameSlot('run-a', '   ')).rejects.toThrow();
    expect((await repository.listSlots())[0]?.name).toBe('Slot A');

    // Deleting an unknown slot is a no-op and keeps the active pointer.
    await repository.deleteSlot('missing');
    expect(await repository.loadActiveRun()).toEqual(runA);
    expect(await repository.listSlots()).toHaveLength(1);

    await repository.createSlot(runB, 'Slot B');
    await repository.renameSlot('run-b', 'Slot B Renamed');
    expect((await repository.listSlots()).map((slot) => [slot.runId, slot.isActive])).toEqual([
      ['run-b', true],
      ['run-a', false],
    ]);

    // A run id that already exists as an inactive slot still collides.
    await expect(repository.createSlot(runA, 'Duplicate Inactive A')).rejects.toBeInstanceOf(
      SaveConflictError,
    );
    expect(await repository.loadRun('run-a')).toEqual(runA);
    expect(await repository.loadActiveRun()).toEqual(runB);
    expect((await repository.listSlots()).map((slot) => slot.runId).sort()).toEqual([
      'run-a',
      'run-b',
    ]);
  } finally {
    db.close();
  }
});

test('cross-tab stale saves and slot switches reject without overwriting storage', async () => {
  resetIndexedDb();
  const name = testDatabaseName('hot-seat-cross-tab');
  const firstDb = new HoopRushDatabase(name);
  const secondDb = new HoopRushDatabase(name);
  try {
    const first = createHotSeatRepository(firstDb);
    const second = createHotSeatRepository(secondDb);
    const runA = buildState({ runId: 'run-a', scenarioId: 'bkn-2013', seasonYear: 2013 });
    await first.createSlot(runA, 'Slot A');

    const staleCopy = await second.loadActiveRun();
    expect(staleCopy).toEqual(runA);
    const fresh = advanced(runA, 1, LATER);
    await first.saveRun(fresh, 0);

    const staleNext = advanced(runA, 1, EVEN_LATER);
    await expect(second.saveRun(staleNext, 0)).rejects.toBeInstanceOf(SaveStaleError);
    expect(await first.loadActiveRun()).toEqual(fresh);

    const runB = buildState({ runId: 'run-b', scenarioId: 'bkn-2013', seasonYear: 2013 });
    await first.createSlot(runB, 'Slot B');
    // The second tab still holds run-a at revision 1, but run-b is now active.
    await expect(second.saveRun(advanced(fresh, 2, EVEN_LATER), 1)).rejects.toBeInstanceOf(
      SaveConflictError,
    );
    expect(await first.loadRun('run-a')).toEqual(fresh);
    expect(await first.loadActiveRun()).toEqual(runB);

    await second.selectSlot('run-a');
    expect(await first.loadActiveRun()).toEqual(fresh);
  } finally {
    firstDb.close();
    secondDb.close();
  }
});

test('safe delete clears only the matching active pointer and retains scenario records', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-delete'));
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    const runB = buildState({ runId: 'run-b', scenarioId: 'okc-2012', seasonYear: 2012 });
    const runC = buildState({ runId: 'run-c', scenarioId: 'okc-2012', seasonYear: 2012 });

    await repository.createSlot(runA, 'Slot A');
    await repository.saveRun(
      completed(runA, { score: 88, grade: 'A-', revision: 1, updatedAtIso: LATER }),
      0,
    );
    await repository.createSlot(runB, 'Slot B');
    await repository.selectSlot('run-a');

    // Deleting an inactive slot leaves the active pointer and scenario record alone.
    await repository.deleteSlot('run-b');
    expect(await repository.loadRun('run-b')).toBeNull();
    expect(String((await repository.loadActiveRun())?.runId)).toBe('run-a');
    expect((await repository.loadScenarioRecord('okc-2012'))?.best?.score).toBe(88);

    await repository.createSlot(runC, 'Slot C');
    await repository.selectSlot('run-a');
    await repository.deleteSlot('run-a');
    expect(await repository.loadActiveRun()).toBeNull();
    expect(await repository.loadRun('run-a')).toBeNull();
    expect((await repository.listSlots()).map((slot) => [slot.runId, slot.isActive])).toEqual([
      ['run-c', false],
    ]);
    expect((await repository.loadScenarioRecord('okc-2012'))?.final?.runId).toBe('run-a');

    await repository.selectSlot('run-c');
    await repository.deleteSlot('run-c');
    expect(await repository.loadActiveRun()).toBeNull();
    expect(await repository.loadRun('run-c')).toBeNull();
    expect(await repository.listSlots()).toEqual([]);
    expect((await repository.loadScenarioRecord('okc-2012'))?.best?.score).toBe(88);
  } finally {
    db.close();
  }
});

test('corrupt slot state is isolated and healthy slots remain listed and selectable', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-slot-corrupt'));
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'sas-2023', seasonYear: 2023 });
    const runB = buildState({ runId: 'run-b', scenarioId: 'phi-2013', seasonYear: 2013 });
    await repository.createSlot(runA, 'Healthy');
    await repository.createSlot(runB, 'Damaged');
    const stored = await db.hotSeatRuns.get('run-b');
    if (stored === undefined) throw new Error('expected stored run');

    const corruptState = structuredClone(stored.state);
    const corruptPlayer = corruptState.players[0];
    if (corruptPlayer === undefined) throw new Error('expected player');
    corruptPlayer.age = 99;
    await db.hotSeatRuns.put({ ...stored, state: corruptState });

    // listSlots reads only lightweight summaries, so both slots still list.
    let slots = new Map((await repository.listSlots()).map((slot) => [slot.runId, slot]));
    expect(slots.get('run-a')).toMatchObject({ name: 'Healthy', isActive: false });
    expect(slots.get('run-b')).toMatchObject({
      name: 'Damaged',
      isActive: true,
      scenarioId: 'phi-2013',
      kind: 'hot-seat',
    });

    const corruptLoad = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(corruptLoad).toBeInstanceOf(SaveLoadError);
    expect((corruptLoad as SaveLoadError).kind).toBe('corrupt');
    const corruptRun = await repository.loadRun('run-b').catch((error: unknown) => error);
    expect((corruptRun as SaveLoadError).kind).toBe('corrupt');
    expect(await db.hotSeatRuns.get('run-b')).toMatchObject({ state: corruptState });

    // The healthy slot can still be selected even though the active slot is corrupt.
    await repository.selectSlot('run-a');
    expect(await repository.loadActiveRun()).toEqual(runA);
    slots = new Map((await repository.listSlots()).map((slot) => [slot.runId, slot]));
    expect(slots.get('run-a')?.isActive).toBe(true);
    expect(slots.get('run-b')?.isActive).toBe(false);

    await expect(repository.selectSlot('run-b')).rejects.toBeInstanceOf(SaveLoadError);
    expect((await db.hotSeatActive.get('active'))?.runId).toBe('run-a');

    const unsupportedRow = { ...stored, saveSchemaVersion: 99 };
    await db.hotSeatRuns.put(unsupportedRow as unknown as typeof stored);
    const unsupportedLoad = await repository.loadRun('run-b').catch((error: unknown) => error);
    expect(unsupportedLoad).toBeInstanceOf(SaveLoadError);
    expect((unsupportedLoad as SaveLoadError).kind).toBe('unsupported');
    expect((await repository.listSlots()).some((slot) => slot.runId === 'run-b')).toBe(true);

    // Deleting the corrupt slot cleans it up without touching the healthy active slot.
    await repository.deleteSlot('run-b');
    expect(await repository.loadRun('run-b')).toBeNull();
    expect(await db.hotSeatSlotSummaries.get('run-b')).toBeUndefined();
    expect(await repository.loadActiveRun()).toEqual(runA);
    expect((await repository.listSlots()).map((slot) => slot.runId)).toEqual(['run-a']);
  } finally {
    db.close();
  }
});

test('corrupt summary metadata or pointer is isolated in listSlots and healthy saves stay accessible', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-summary-corrupt'));
  try {
    const repository = createHotSeatRepository(db);
    const runA = buildState({ runId: 'run-a', scenarioId: 'okc-2012', seasonYear: 2012 });
    const runB = buildState({ runId: 'run-b', scenarioId: 'sas-2023', seasonYear: 2023 });
    await repository.createSlot(runA, 'Healthy A');
    await repository.createSlot(runB, 'Damaged B');
    const summaryB = await db.hotSeatSlotSummaries.get('run-b');
    if (summaryB === undefined) throw new Error('expected stored summary');
    await db.hotSeatSlotSummaries.put({
      ...summaryB,
      saveSchemaVersion: 99,
    } as unknown as typeof summaryB);

    let slots = await repository.listSlots();
    expect(slots.map((slot) => [slot.runId, slot.name])).toEqual([['run-a', 'Healthy A']]);
    expect(await db.hotSeatSlotSummaries.get('run-b')).toMatchObject({ saveSchemaVersion: 99 });
    expect(await repository.loadRun('run-b')).toEqual(runB);
    await expect(repository.selectSlot('run-b')).rejects.toBeInstanceOf(SaveLoadError);

    await db.hotSeatSlotSummaries.delete('run-b');
    await db.hotSeatRuns.delete('run-b');
    await db.hotSeatActive.put({
      saveSchemaVersion: 1,
      recordId: 'active',
      runId: 'run-a',
      state: runA,
    } as unknown as StoredHotSeatActive);
    const badPointerLoad = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(badPointerLoad).toBeInstanceOf(SaveLoadError);
    expect((badPointerLoad as SaveLoadError).kind).toBe('corrupt');
    slots = await repository.listSlots();
    expect(slots.map((slot) => [slot.runId, slot.isActive])).toEqual([['run-a', false]]);
    await repository.selectSlot('run-a');
    expect(String((await repository.loadActiveRun())?.runId)).toBe('run-a');
    expect((await repository.listSlots())[0]?.isActive).toBe(true);

    await db.hotSeatActive.put({
      saveSchemaVersion: 1,
      recordId: 'active',
      runId: 'missing-run',
    });
    const danglingLoad = await repository.loadActiveRun().catch((error: unknown) => error);
    expect((danglingLoad as SaveLoadError).kind).toBe('corrupt');
    expect((await repository.listSlots()).map((slot) => [slot.runId, slot.isActive])).toEqual([
      ['run-a', false],
    ]);
    const runC = buildState({ runId: 'run-c', scenarioId: 'bkn-2013', seasonYear: 2013 });
    await repository.createSlot(runC, 'Recovered');
    expect(String((await repository.loadActiveRun())?.runId)).toBe('run-c');
    const afterRecover = new Map(
      (await repository.listSlots()).map((slot) => [slot.runId, slot.isActive]),
    );
    expect(afterRecover.get('run-a')).toBe(false);
    expect(afterRecover.get('run-c')).toBe(true);
    await repository.deleteSlot('run-c');
    expect(await repository.loadActiveRun()).toBeNull();
    expect((await repository.listSlots()).map((slot) => slot.runId)).toEqual(['run-a']);
  } finally {
    db.close();
  }
});

test('v35 single-save database resets Hot Seat and drops retired stores on the real v36 upgrade', async () => {
  resetIndexedDb();
  const name = testDatabaseName('hot-seat-v35-upgrade');
  const legacyState = buildState({
    runId: 'legacy-run',
    scenarioId: 'okc-2012',
    seasonYear: 2012,
  });
  const old = new Dexie(name);
  old.version(35).stores(HOOP_RUSH_DATABASE_STORES_V35);
  await old.open();
  await old.table('profiles').put({ id: 'profile-keep', displayName: 'Keep Me' });
  await old.table('profileSelection').put({ id: 'selection', profileId: 'profile-keep' });
  await old.table('classicDrafts').put({ recordId: 'classic-draft', marker: 'keep-classic' });
  await old.table('rewriteActive').put({ recordId: 'active', runId: 'drop-rewrite' });
  await old.table('fullCourtActive').put({ recordId: 'active', runId: 'drop-full-court' });
  await old.table('capRushActive').put({ recordId: 'active', runId: 'keep-cap-rush' });
  await old.table('hotSeatActive').put({
    saveSchemaVersion: 1,
    recordId: 'active',
    runId: 'legacy-run',
    updatedAtIso: legacyState.updatedAtIso,
    state: legacyState,
  });
  await old.table('hotSeatScenarioRecords').put({
    saveSchemaVersion: 1,
    scenarioId: 'okc-2012',
    best: null,
    final: null,
    updatedAtIso: legacyState.updatedAtIso,
  });
  old.close();

  const current = new HoopRushDatabase(name);
  await current.open();
  expect(current.verno).toBe(36);
  const declaredNames = current.tables.map((table) => table.name);
  const underlyingStoreNames = current.backendDB().objectStoreNames;
  expect(underlyingStoreNames.contains('profiles')).toBe(true);
  expect(underlyingStoreNames.contains('fullCourtActive')).toBe(false);
  expect(underlyingStoreNames.contains('rewriteActive')).toBe(false);
  expect(declaredNames).not.toContain('fullCourtActive');
  expect(declaredNames).not.toContain('rewriteActive');
  expect(await current.table('profiles').get('profile-keep')).toEqual({
    id: 'profile-keep',
    displayName: 'Keep Me',
  });
  expect(await current.table('profileSelection').get('selection')).toEqual({
    id: 'selection',
    profileId: 'profile-keep',
  });
  expect(await current.table('classicDrafts').get('classic-draft')).toMatchObject({
    marker: 'keep-classic',
  });
  expect(await current.table('capRushActive').get('active')).toMatchObject({
    runId: 'keep-cap-rush',
  });
  expect(await current.hotSeatActive.count()).toBe(0);
  expect(await current.hotSeatScenarioRecords.count()).toBe(0);
  expect(await current.hotSeatRuns.count()).toBe(0);
  expect(await current.hotSeatSlotSummaries.count()).toBe(0);

  const repository = createHotSeatRepository(current);
  expect(await repository.loadActiveRun()).toBeNull();
  expect(await repository.listSlots()).toEqual([]);
  const fresh = buildState({ runId: 'fresh-run', scenarioId: 'sas-2023', seasonYear: 2023 });
  await repository.createSlot(fresh, 'Fresh Slot');
  const finalState = completed(fresh, {
    score: 81,
    grade: 'B+',
    revision: 1,
    updatedAtIso: LATER,
  });
  await repository.saveRun(finalState, 0);
  current.close();

  const reopened = new HoopRushDatabase(name);
  try {
    const reopenedRepository = createHotSeatRepository(reopened);
    expect(await reopenedRepository.loadActiveRun()).toEqual(finalState);
    expect((await reopenedRepository.listSlots()).map((slot) => [slot.runId, slot.name])).toEqual([
      ['fresh-run', 'Fresh Slot'],
    ]);
    expect((await reopenedRepository.loadScenarioRecord('sas-2023'))?.best).toMatchObject({
      score: 81,
      grade: 'B+',
    });
    expect(await reopened.table('profiles').get('profile-keep')).toEqual({
      id: 'profile-keep',
      displayName: 'Keep Me',
    });
  } finally {
    reopened.close();
  }
});

test('listSlots derives kind from state.variant and omits scenarioId when absent', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-kinds'));
  try {
    const repository = createHotSeatRepository(db);
    const legacy = stateWith(
      buildState({ runId: 'run-legacy', scenarioId: 'okc-2012', seasonYear: 2012 }),
      (state) => {
        delete state.variant;
      },
    );
    const franchise = stateWith(
      buildState({ runId: 'run-franchise', scenarioId: 'okc-2012', seasonYear: 2012 }),
      (state) => {
        state.variant = 'franchise';
        delete state.header.scenarioId;
      },
    );
    const historical = stateWith(
      buildState({ runId: 'run-historical', scenarioId: 'sas-2023', seasonYear: 2023 }),
      (state) => {
        state.variant = 'historical';
      },
    );
    const fantasy = stateWith(
      buildState({ runId: 'run-fantasy', scenarioId: 'phi-2013', seasonYear: 2013 }),
      (state) => {
        state.variant = 'fantasy-draft';
        delete state.header.scenarioId;
      },
    );
    const hotSeat = stateWith(
      buildState({ runId: 'run-hot-seat', scenarioId: 'bkn-2013', seasonYear: 2013 }),
      (state) => {
        state.variant = 'hot-seat';
      },
    );

    await repository.createSlot(legacy, 'Legacy');
    await repository.createSlot(franchise, 'Franchise');
    await repository.createSlot(historical, 'Historical');
    await repository.createSlot(fantasy, 'Fantasy');
    await repository.createSlot(hotSeat, 'Hot Seat');

    const slots = new Map((await repository.listSlots()).map((slot) => [slot.runId, slot]));
    expect(slots.get('run-legacy')?.kind).toBe('hot-seat');
    expect(slots.get('run-legacy')?.scenarioId).toBe('okc-2012');
    expect(slots.get('run-franchise')?.kind).toBe('franchise');
    const franchiseSlot = slots.get('run-franchise');
    expect(franchiseSlot !== undefined && 'scenarioId' in franchiseSlot).toBe(false);
    expect(slots.get('run-historical')?.kind).toBe('historical');
    expect(slots.get('run-historical')?.scenarioId).toBe('sas-2023');
    expect(slots.get('run-fantasy')?.kind).toBe('fantasy-draft');
    const fantasySlot = slots.get('run-fantasy');
    expect(fantasySlot !== undefined && 'scenarioId' in fantasySlot).toBe(false);
    expect(slots.get('run-hot-seat')?.kind).toBe('hot-seat');
    expect(slots.get('run-hot-seat')?.isActive).toBe(true);
    expect(slots.get('run-fantasy')?.isActive).toBe(false);
  } finally {
    db.close();
  }
});

test('listSlots derives current-season seed and season index at save time', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-seed'));
  try {
    const repository = createHotSeatRepository(db);
    const played = stateWith(
      buildState({ runId: 'run-seed', scenarioId: 'okc-2012', seasonYear: 2012 }),
      (state) => {
        state.seasonYear = 2013;
        state.seasonKey = seasonKeySchema.parse('2013-14');
        state.season.games = [
          {
            gameId: 'g1',
            phase: 'regular',
            slot: 0,
            round: null,
            seriesId: null,
            gameOrdinal: null,
            dayOffset: 0,
            homeTeamId: TEAM_A,
            awayTeamId: TEAM_B,
            homePoints: 110,
            awayPoints: 100,
            overtimePeriods: 0,
          },
        ];
      },
    );
    await repository.createSlot(played, 'Seeded');
    const slot = (await repository.listSlots()).find((entry) => entry.runId === 'run-seed');
    expect(slot?.seasonIndex).toBe(2);
    expect(slot?.seed).toBe(1);
    expect(slot?.wins).toBe(1);
    expect(slot?.losses).toBe(0);

    const unplayed = buildState({
      runId: 'run-unplayed',
      scenarioId: 'phi-2013',
      seasonYear: 2013,
    });
    await repository.createSlot(unplayed, 'Unplayed');
    const unplayedSlot = (await repository.listSlots()).find(
      (entry) => entry.runId === 'run-unplayed',
    );
    expect(unplayedSlot?.seasonIndex).toBe(1);
    expect(unplayedSlot?.seed).toBeUndefined();
  } finally {
    db.close();
  }
});
