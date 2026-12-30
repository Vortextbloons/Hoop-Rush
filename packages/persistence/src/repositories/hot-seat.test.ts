import { afterEach, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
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
import { HoopRushDatabase } from './dexie.ts';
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

test('saves one active run, refuses a second new run, and reloads the exact state', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('hot-seat-active'));
  try {
    const repository = createHotSeatRepository(db);
    const base = buildState({ runId: 'run-1', scenarioId: 'okc-2012', seasonYear: 2012 });
    expect(await repository.loadActiveRun()).toBeNull();

    await repository.saveNewRun(base);
    await expect(repository.saveNewRun(base)).rejects.toBeInstanceOf(SaveConflictError);

    const manual = withManualDraftAndFreeAgency(advanced(base, 1, LATER));
    await repository.saveRun(manual, 0);

    const reopened = createHotSeatRepository(db);
    expect(await reopened.loadActiveRun()).toEqual(manual);

    const row = await db.hotSeatActive.get('active');
    expect(row?.runId).toBe('run-1');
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
    await db.hotSeatActive.put({
      saveSchemaVersion: 1,
      recordId: 'active',
      runId: base.runId,
      updatedAtIso: base.updatedAtIso,
      state: legacyState as unknown as HotSeatState,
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
    await repository.saveNewRun(base);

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
    await repository.saveNewRun(firstRun);
    await repository.saveRun(firstFinal, 0);

    let record = await repository.loadScenarioRecord('okc-2012');
    expect(record?.best).toMatchObject({ grade: 'B', score: 70, runId: 'run-a' });
    expect(record?.final?.runId).toBe('run-a');
    expect(record?.final?.frozenOutcome ?? null).toEqual(firstFinal.frozenOutcome);

    // Replay: replacing the active save must not erase the scenario record.
    const secondRun = buildState({ runId: 'run-b', scenarioId: 'okc-2012', seasonYear: 2012 });
    await repository.replaceActiveRun(secondRun);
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
    await repository.clearActiveRun();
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
      await repository.replaceActiveRun(base);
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
    await expect(repository.saveNewRun(invalid)).rejects.toThrow();
    expect(await db.hotSeatActive.count()).toBe(0);

    await repository.saveNewRun(base);
    const row = await db.hotSeatActive.get('active');
    if (row === undefined) throw new Error('expected a stored row');

    await db.hotSeatActive.put({ ...row, saveSchemaVersion: 99 } as unknown as typeof row);
    const unsupported = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(unsupported).toBeInstanceOf(SaveLoadError);
    expect((unsupported as SaveLoadError).kind).toBe('unsupported');

    const corruptState = structuredClone(row.state);
    const corruptPlayer = corruptState.players[0];
    if (corruptPlayer === undefined) throw new Error('expected a player');
    corruptPlayer.age = 99;
    await db.hotSeatActive.put({ ...row, state: corruptState });
    const corrupt = await repository.loadActiveRun().catch((error: unknown) => error);
    expect(corrupt).toBeInstanceOf(SaveLoadError);
    expect((corrupt as SaveLoadError).kind).toBe('corrupt');
  } finally {
    db.close();
  }
});
