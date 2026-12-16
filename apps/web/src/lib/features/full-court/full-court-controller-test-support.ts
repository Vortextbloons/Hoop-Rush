import '../../../../../../packages/persistence/src/test-setup.ts';
import { mock } from 'bun:test';
import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  FULL_COURT_DEFAULT_MONEY,
  FULL_COURT_HEALTH_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  commandIdSchema,
  franchiseIdSchema,
  fullCourtCreateDraftCommandSchema,
  idSchema,
  playerVersionId,
  seedSchema,
  type FullCourtSeasonScore,
  type SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import { submitFullCourtDraftCommand } from '@hoop-rush/application/full-court';
import {
  buildFullCourtRegularSeason,
  createEngineContext,
  createFullCourtSeasonCheckpoint,
  fullCourtDraftIndexOf,
  lockFullCourtRegularSeason,
  simulateFullCourtPlayoffGame,
  simulateFullCourtSeasonSlot,
  simulateFullCourtTrainingCamp,
  type CapRushLeagueField,
  type FullCourtSeasonLock,
  type FullCourtSeasonSlotOptions,
  type FullCourtSeasonSlotOutcome,
} from '@hoop-rush/engine';
import {
  DexieCapRushMultiplayerRepository,
  DexieCapRushRepository,
  DexieChallengeRepository,
  DexieDraftDuelRepository,
  DexieFixedFiveRepository,
  DexieFullCourtDraftRepository,
  DexieHavocMultiplayerRepository,
  DexieHavocRepository,
  DexieProfileRepository,
  HoopRushDatabase,
  createFullCourtBlueprintRepository,
  createFullCourtCoachingRepository,
  createFullCourtHistoryRepository,
  createFullCourtNextGamePlanRepository,
  createFullCourtPlayoffRepository,
  createFullCourtSeasonRepository,
  createHoopLegacyLibraryRepository,
  createHoopLegacyUniverseRepository,
} from '@hoop-rush/persistence';
import {
  DEFAULT_ERA_SIM_PROFILE,
  buildCapRushTestCatalog,
  capRushTestCatalogSource,
} from '@hoop-rush/test-fixtures';
import type { Persistence } from '#lib/persistence.js';
import { FullCourtController } from './full-court-controller.svelte.ts';
import type { FullCourtWorkerRunner } from './full-court-worker-runner.ts';

export function repositoriesFor(db: HoopRushDatabase): Persistence {
  return {
    db,
    challengeRepository: new DexieChallengeRepository(db),
    fixedFiveRepository: new DexieFixedFiveRepository(db),
    havocRepository: new DexieHavocRepository(db),
    draftDuelRepository: new DexieDraftDuelRepository(db),
    havocMultiplayerRepository: new DexieHavocMultiplayerRepository(db),
    capRushRepository: new DexieCapRushRepository(db),
    capRushMultiplayerRepository: new DexieCapRushMultiplayerRepository(db),
    fullCourtDraftRepository: new DexieFullCourtDraftRepository(db),
    fullCourtSeasonRepository: createFullCourtSeasonRepository(db),
    fullCourtPlayoffRepository: createFullCourtPlayoffRepository(db),
    fullCourtBlueprintRepository: createFullCourtBlueprintRepository(db),
    fullCourtCoachingRepository: createFullCourtCoachingRepository(db),
    fullCourtHistoryRepository: createFullCourtHistoryRepository(db),
    fullCourtNextGamePlanRepository: createFullCourtNextGamePlanRepository(db),
    hoopLegacyUniverseRepository: createHoopLegacyUniverseRepository(db),
    hoopLegacyLibraryRepository: createHoopLegacyLibraryRepository(db),
    profileRepository: new DexieProfileRepository(db),
  };
}

export async function seedCompletedDraft(db: HoopRushDatabase) {
  const field: CapRushLeagueField[] = CAP_RUSH_FRANCHISE_ALIGNMENT.map(({ franchiseId }) => ({
    teamId: franchiseId,
    displayName: franchiseId,
  }));
  const base = buildCapRushTestCatalog({ overalls: [70, 71, 72, 73, 74, 75] });
  const catalog: SeasonDraftCatalog = {
    ...base,
    candidates: field.flatMap(({ teamId }) =>
      base.candidates.map((player) => ({
        ...player,
        franchiseId: franchiseIdSchema.parse(teamId),
        playerVersionId: playerVersionId(player.playerId, teamId, player.eraId, player.seasonKey),
      })),
    ),
  };
  const catalogSource = capRushTestCatalogSource(catalog);
  const index = fullCourtDraftIndexOf(catalog, catalogSource);
  const repository = new DexieFullCourtDraftRepository(db);
  const runId = idSchema.parse('full-court-controller-replay-run');
  await submitFullCourtDraftCommand(
    fullCourtCreateDraftCommandSchema.parse({
      command: 'create-full-court-draft',
      commandId: commandIdSchema.parse('fc-create'),
      runId,
      runSeed: seedSchema.parse('a'.repeat(32)),
      variant: 'standard',
      catalog: catalogSource,
      money: { ...FULL_COURT_DEFAULT_MONEY, capLineDollars: 0, firstApronDollars: 0 },
    }),
    { repository, index },
  );
  let draft = await repository.load(runId);
  if (draft === null) throw new Error('Missing created draft');
  const poolIds =
    draft.pool?.playerVersionIds ??
    base.candidates
      .filter((player) => player.positions.primary === 'PG')
      .map((player) => player.playerVersionId);
  if (poolIds.length < 6) throw new Error('Full Court controller test needs a six-player pool');
  for (const [pickIndex, playerVersionIdValue] of poolIds.slice(0, 6).entries()) {
    await submitFullCourtDraftCommand(
      {
        command: 'pick-full-court-player',
        commandId: commandIdSchema.parse(`fc-pick-${String(pickIndex)}-${String(draft.revision)}`),
        runId: draft.runId,
        expectedRevision: draft.revision,
        playerVersionId: playerVersionIdValue,
      },
      { repository, index },
    );
    draft = await repository.load(runId);
    if (draft === null) throw new Error('Missing draft after pick');
  }
  await submitFullCourtDraftCommand(
    {
      command: 'finish-full-court-draft',
      commandId: commandIdSchema.parse('fc-finish'),
      runId: draft.runId,
      expectedRevision: draft.revision,
    },
    { repository, index },
  );
  draft = await repository.load(runId);
  if (draft === null) throw new Error('Missing finished draft');

  await repository.saveActiveRunId(runId);
  const assets = {
    catalog,
    catalogSource,
    catalogAssetHash: '0'.repeat(64),
    field,
    profile: DEFAULT_ERA_SIM_PROFILE,
  };
  const lock = lockFullCourtRegularSeason(buildFullCourtRegularSeason({ ...assets, draft }));
  await createFullCourtSeasonRepository(db).create(createFullCourtSeasonCheckpoint(lock));
  return { runId, draft, assets, lock };
}

export type FullCourtTestAssets = Awaited<ReturnType<typeof seedCompletedDraft>>['assets'];

export async function seedPlayoffReadyDraft(
  db: HoopRushDatabase,
  mode: 'mid-seed' | 'miss-playoffs' = 'mid-seed',
): Promise<Awaited<ReturnType<typeof seedCompletedDraft>>> {
  const seeded = await seedCompletedDraft(db);
  const { lock } = seeded;
  const userTeamId = lock.season.userTeamId;
  const seasonRepo = createFullCourtSeasonRepository(db);
  const initial = createFullCourtSeasonCheckpoint(lock);
  await seasonRepo.create(initial);
  const slot82Health = { ...initial.healthByTeam };
  const allScores: FullCourtSeasonScore[] = [];
  for (const fixture of lock.season.games) {
    if (fixture.slot === CAP_RUSH_CONFERENCE_GAMES_PER_TEAM) {
      for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
        slot82Health[teamId] = {
          teamId,
          version: FULL_COURT_HEALTH_VERSION,
          throughDay: fixture.dayOffset,
          players: {},
        };
      }
    }
    const userInGame = fixture.homeTeamId === userTeamId || fixture.awayTeamId === userTeamId;
    const homeWins =
      mode === 'miss-playoffs'
        ? userInGame
          ? fixture.homeTeamId !== userTeamId
          : fixture.homeTeamId < fixture.awayTeamId
        : userInGame
          ? fixture.slot % 4 !== 0
            ? fixture.homeTeamId === userTeamId
            : fixture.awayTeamId === userTeamId
          : fixture.homeTeamId < fixture.awayTeamId;
    allScores.push({
      ...fixture,
      outcome: {
        kind: 'played',
        homePoints: homeWins ? 100 : 90,
        awayPoints: homeWins ? 90 : 100,
      },
    });
  }
  await db.fullCourtSeasonCheckpoints.put({
    saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
    runId: lock.season.runId,
    checkpoint: {
      schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
      runId: lock.season.runId,
      lockDigest: lock.digest,
      completedThroughSlot: CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
      healthByTeam: slot82Health,
    },
  });
  await db.fullCourtSeasonScores.bulkPut(
    allScores.map((score) => ({
      saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
      runId: lock.season.runId,
      gameId: score.gameId,
      score,
    })),
  );
  return seeded;
}

export interface FullCourtTestWorkerHooks {
  /** Transforms the simulated slot outcome before the controller sees it. */
  readonly mapSlotOutcome?: (
    outcome: FullCourtSeasonSlotOutcome,
    lock: FullCourtSeasonLock,
    checkpoint: Parameters<FullCourtWorkerRunner['simulateSlot']>[1],
    options: FullCourtSeasonSlotOptions | undefined,
  ) => FullCourtSeasonSlotOutcome | Promise<FullCourtSeasonSlotOutcome>;
}

/**
 * Builds a worker runner backed by the real engine functions. Calls are
 * recorded by the bun mocks (`simulateSlotMock`/`simulateGameMock`), so
 * scenarios read `mock.calls` instead of parallel tracking arrays and can
 * stub one call with `mockImplementationOnce` when needed.
 */
export function createFullCourtTestWorker(hooks: FullCourtTestWorkerHooks = {}) {
  const simulateSlotMock = mock<FullCourtWorkerRunner['simulateSlot']>(
    async (lock, checkpoint, options) => {
      const outcome = await Promise.resolve(
        simulateFullCourtSeasonSlot(lock, checkpoint, createEngineContext(), options),
      );
      return hooks.mapSlotOutcome
        ? hooks.mapSlotOutcome(outcome, lock, checkpoint, options)
        : outcome;
    },
  );
  const simulateGameMock = mock<FullCourtWorkerRunner['simulateGame']>(
    async (lock, checkpoint, options) =>
      Promise.resolve(
        simulateFullCourtPlayoffGame(lock, checkpoint, createEngineContext(), options),
      ),
  );

  const createWorker = (): FullCourtWorkerRunner => ({
    simulateSlot: (lock, checkpoint, options, overlapAiGames) =>
      simulateSlotMock(lock, checkpoint, options, overlapAiGames),
    simulateGame: (lock, checkpoint, options) => simulateGameMock(lock, checkpoint, options),
    simulatePractice: (lock, input) =>
      Promise.resolve(simulateFullCourtTrainingCamp(lock.season, input, createEngineContext())),
    dispose: () => {},
  });

  return { createWorker, simulateSlotMock, simulateGameMock };
}

export type FullCourtTestWorker = ReturnType<typeof createFullCourtTestWorker>;

/** Creates a controller wired to seeded assets, a test database, and an optional test worker. */
export function createFullCourtTestController(options: {
  readonly db: HoopRushDatabase;
  readonly assets: FullCourtTestAssets;
  readonly worker?: FullCourtTestWorker;
  readonly repositories?: Persistence;
}): FullCourtController {
  return new FullCourtController({
    loadAssets: () => Promise.resolve(options.assets),
    loadHealthProfiles: () => Promise.resolve(null),
    repositories: options.repositories ?? repositoriesFor(options.db),
    ...(options.worker ? { createWorker: options.worker.createWorker } : {}),
  });
}
