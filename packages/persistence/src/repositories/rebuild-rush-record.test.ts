import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_STATE_SCHEMA_VERSION,
  commandIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeSetupSchema,
  type UniverseCommand,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  applyUniverseCommand,
  createEngineContext,
  createUniverseState,
  reconcileRebuildRushState,
  rebuildRushScenarioDefinition,
  type UniverseCommandEnvironment,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
} from '@hoop-rush/engine';
import { hotSeatScenarioRecordSchema } from '../schemas/universe-record.ts';

const RUN_SEED = seedSchema.parse(seedFromString('rr-persistence-test'));
const NOW = '2026-01-01T00:00:00.000Z';

function makePlayer(name: string, teamId: string, index: number): UniverseHistoricalPlayer {
  const base = buildSeasonDraftCandidate({ franchiseId: teamId, eraId: '2020s', index });
  const playerId = playerIdSchema.parse(`p-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, teamId, '2020s', '2026-27'),
    franchiseId: franchiseIdSchema.parse(teamId),
    seasonKey: seasonKeySchema.parse('2026-27'),
    displayName: name,
    summaryRatings: { overallRating: 68, offenseRating: 68, defenseRating: 68 },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function catalogFixture(): UniverseHistoricalCatalog {
  const teams: readonly [string, string, 'east' | 'west'][] = [
    ['pistons', 'DET', 'east'],
    ['hornets', 'CHA', 'east'],
    ['celtics', 'BOS', 'east'],
    ['suns', 'PHX', 'west'],
    ['lakers', 'LAL', 'west'],
    ['kings', 'SAC', 'west'],
    ['rockets', 'HOU', 'west'],
    ['heat', 'MIA', 'east'],
  ];
  return {
    schemaVersion: 1,
    catalogVersion: 'rr-persist-fixture',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse('2026-27'),
        seasonYear: 2026,
        teams: teams.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) => makePlayer(`${abbreviation} Player ${String(index + 1)}`, teamId, index)),
        })),
      },
    ],
  };
}

function winterScenario(id: string, runId: string): UniverseState {
  return createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'hot-seat', scenarioId: id }),
    catalog: catalogFixture(),
    runId,
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

function completeState(state: UniverseState, wins = 46): UniverseState {
  const definition = rebuildRushScenarioDefinition(state.challenge!.scenarioId);
  const opponent = state.teams.find((team) => team.teamId !== state.userTeamId)!.teamId;
  state.season.completedRegularSlots = 82;
  state.phase = 'playoffs';
  state.season.games = Array.from({ length: 82 }, (_, index) => {
    const slot = index + 1;
    const userHome = slot % 2 === 0;
    const userWon = slot <= wins;
    const userPoints = userWon ? 108 : 96;
    const opponentPoints = userWon ? 96 : 108;
    return {
      gameId: `p-${state.runId}-${String(slot)}`,
      phase: 'regular' as const,
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: slot,
      homeTeamId: userHome ? state.userTeamId : opponent,
      awayTeamId: userHome ? opponent : state.userTeamId,
      homePoints: userHome ? userPoints : opponentPoints,
      awayPoints: userHome ? opponentPoints : userPoints,
      overtimePeriods: 0,
    };
  });
  state.playoffs = {
    totalRounds: 2,
    championTeamId: state.userTeamId,
    userFinish: 'champion',
    series: [
      {
        seriesId: 'r1-e0',
        round: 1,
        seriesSlot: 0,
        highSeed: 1,
        lowSeed: 2,
        highTeamId: state.userTeamId,
        lowTeamId: opponent,
        games: Array.from({ length: 4 }, (_, index) => ({
          gameId: `p-series-${String(index)}`,
          gameOrdinal: index + 1,
          homeTeamId: state.userTeamId,
          awayTeamId: opponent,
          dayOffset: 200 + index,
          homePoints: 100,
          awayPoints: 90,
          winnerTeamId: state.userTeamId,
        })),
      },
    ],
  };
  state.updatedAtIso = NOW;
  reconcileRebuildRushState(state, definition);
  return state;
}

describe('Rebuild Rush persistence records', () => {
  test('tracks attempts, completions, best result and fastest completion without double counting', async () => {
    const fake = await import('fake-indexeddb');
    (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
    (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
    const { HoopRushDatabase } = await import('./dexie.ts');
    const { DexieUniverseRepository } = await import('./franchise-universe.ts');
    const db = new HoopRushDatabase();
    const repository = new DexieUniverseRepository(db);
    try {
      const attemptOne = winterScenario('start-with-nothing', 'run-attempt-one');
      await repository.createSlot(attemptOne, 'Attempt one');
      let record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.rebuildRush?.attempts).toBe(1);
      expect(record?.rebuildRush?.completions).toBe(0);

      const completed = completeState(structuredClone(attemptOne), 46);
      completed.revision = 1;
      completed.updatedAtIso = '2026-01-02T00:00:00.000Z';
      await repository.saveRun(completed, 0);
      record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.rebuildRush?.attempts).toBe(1);
      expect(record?.rebuildRush?.completions).toBe(1);
      expect(record?.rebuildRush?.bestResult?.grade).toBeTruthy();
      expect(record?.rebuildRush?.fastest?.seasonsTaken).toBe(1);
      // Saving continued play with the same frozen result does not double count.
      const resumed = structuredClone(completed);
      resumed.status = 'continued';
      resumed.revision = 2;
      resumed.updatedAtIso = '2026-01-03T00:00:00.000Z';
      await repository.saveRun(resumed, 1);
      record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.rebuildRush?.completions).toBe(1);

      // A second attempt increments attempts; a slower/lower completion keeps the best.
      const attemptTwo = winterScenario('start-with-nothing', 'run-attempt-two');
      await repository.createSlot(attemptTwo, 'Attempt two');
      const slower = completeState(structuredClone(attemptTwo), 47);
      slower.revision = 1;
      slower.updatedAtIso = '2026-01-04T00:00:00.000Z';
      await repository.saveRun(slower, 0);
      record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.rebuildRush?.attempts).toBe(2);
      expect(record?.rebuildRush?.completions).toBe(2);
      expect(record?.rebuildRush?.bestResult?.score).toBeGreaterThanOrEqual(50);

      // Deleting a slot retains the scenario records.
      await repository.deleteSlot('run-attempt-two');
      record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.rebuildRush?.attempts).toBe(2);
      expect(record?.rebuildRush?.completions).toBe(2);
    } finally {
      db.close();
    }
  });

  test('legacy Hot Seat scenario record shape still parses unchanged', () => {
    const parsed = hotSeatScenarioRecordSchema.parse({
      saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
      scenarioId: 'okc-2012',
      best: null,
      final: null,
      updatedAtIso: NOW,
    });
    expect(parsed.rebuildRush).toBeUndefined();
    expect(parsed.scenarioId).toBe('okc-2012');
  });

  test('a Rebuild Rush run survives IndexedDB save, reload, and continued play in a fresh engine context', async () => {
    const fake = await import('fake-indexeddb');
    (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
    (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
    const { HoopRushDatabase } = await import('./dexie.ts');
    const { DexieUniverseRepository } = await import('./franchise-universe.ts');
    const db = new HoopRushDatabase();
    const repository = new DexieUniverseRepository(db);
    try {
      const fixtureCatalog = catalogFixture();
      const envFor = (): UniverseCommandEnvironment => ({
        nowIso: NOW,
        profile: DEFAULT_ERA_SIM_PROFILE,
        context: createEngineContext(),
        historicalCatalog: fixtureCatalog,
      });
      const cmd = (state: UniverseState, payload: Record<string, unknown>): UniverseCommand =>
        ({
          ...payload,
          commandId: commandIdSchema.parse(`cmd-${String(state.revision + 1)}-${String(payload.type).slice(0, 12)}`),
          runId: state.runId,
          expectedRevision: state.revision,
        }) as unknown as UniverseCommand;
      const tinyOnRoster = (state: UniverseState): boolean =>
        state.players.some((player) => player.teamId === state.userTeamId && player.displayName === 'Tiny Towers');

      let state = winterScenario('five-foot-franchise', 'run-persist-resume');
      await repository.createSlot(state, 'Resume test');
      // The repository CAS advances exactly one revision per save, mirroring
      // the application session persisting after every accepted command.
      let storedRevision = state.revision;
      const persist = async (next: UniverseState): Promise<void> => {
        await repository.saveRun(next, storedRevision);
        storedRevision = next.revision;
      };

      for (let guard = 0; guard < 12 && state.phase === 'regular-season'; guard += 1) {
        const regular = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-regular', slots: 10 }), envFor());
        expect(regular.result.status).toBe('accepted');
        state = regular.state;
        await persist(state);
      }
      expect(state.phase).toBe('playoffs');
      const playoffs = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-playoffs', finish: true }), envFor());
      expect(playoffs.result.status).toBe('accepted');
      state = playoffs.state;
      await persist(state);
      expect(state.phase).toBe('lottery-and-draft');
      expect(state.challenge?.seasonLog).toHaveLength(1);
      expect(tinyOnRoster(state)).toBe(true);

      const loaded = await repository.loadRun('run-persist-resume');
      expect(loaded).not.toBeNull();
      state = loaded!;
      expect(state.revision).toBe(storedRevision);
      expect(state.challenge?.seasonLog).toHaveLength(1);
      expect(state.challenge?.contentVersion).toBe(1);
      expect(tinyOnRoster(state)).toBe(true);

      let outcome = applyUniverseCommand(state, cmd(state, { type: 'run-hot-seat-draft' }), envFor());
      expect(outcome.result.status).toBe('accepted');
      state = outcome.state;
      await persist(state);
      outcome = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-offseason' }), envFor());
      expect(outcome.result.status).toBe('accepted');
      state = outcome.state;
      await persist(state);
      if (state.phase === 'options-extensions-fa') {
        outcome = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-offseason' }), envFor());
        expect(outcome.result.status).toBe('accepted');
        state = outcome.state;
        await persist(state);
      }
      outcome = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-progression' }), envFor());
      expect(outcome.result.status).toBe('accepted');
      state = outcome.state;
      await persist(state);
      outcome = applyUniverseCommand(state, cmd(state, { type: 'advance-hot-seat-next-season' }), envFor());
      expect(outcome.result.status).toBe('accepted');
      state = outcome.state;
      await persist(state);
      expect(state.seasonYear).toBe(2027);
      expect(state.challenge?.seasonLog).toHaveLength(1);
      expect(tinyOnRoster(state)).toBe(true);
      const reloaded = await repository.loadRun('run-persist-resume');
      expect(reloaded?.seasonYear).toBe(2027);
      expect(reloaded !== null && tinyOnRoster(reloaded)).toBe(true);
      const active = await repository.loadActiveRun();
      expect(active?.runId).toBe(state.runId);
    } finally {
      db.close();
    }
  }, 30_000);
});
