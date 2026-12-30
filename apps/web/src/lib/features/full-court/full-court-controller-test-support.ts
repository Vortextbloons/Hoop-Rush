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
  DexieFixedFiveRepository,
  DexieFullCourtDraftRepository,
  DexieHavocMultiplayerRepository,
  DexieHavocRepository,
  DexieHotSeatRepository,
  DexieProfileRepository,
  HoopRushDatabase,
  createFullCourtCoachingRepository,
  createFullCourtHistoryRepository,
  createFullCourtNextGamePlanRepository,
  createFullCourtPlayoffRepository,
  createFullCourtSeasonRepository,
  createRewriteRepository,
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
    havocMultiplayerRepository: new DexieHavocMultiplayerRepository(db),
    capRushRepository: new DexieCapRushRepository(db),
    capRushMultiplayerRepository: new DexieCapRushMultiplayerRepository(db),
    fullCourtDraftRepository: new DexieFullCourtDraftRepository(db),
    fullCourtSeasonRepository: createFullCourtSeasonRepository(db),
    fullCourtPlayoffRepository: createFullCourtPlayoffRepository(db),
    fullCourtCoachingRepository: createFullCourtCoachingRepository(db),
    fullCourtHistoryRepository: createFullCourtHistoryRepository(db),
    fullCourtNextGamePlanRepository: createFullCourtNextGamePlanRepository(db),
    rewriteRepository: createRewriteRepository(db),
    hotSeatRepository: new DexieHotSeatRepository(db),
    profileRepository: new DexieProfileRepository(db),
  };
}

type CompletedDraftSeed = {
  readonly runId: ReturnType<typeof idSchema.parse>;
  readonly draft: NonNullable<Awaited<ReturnType<DexieFullCourtDraftRepository['load']>>>;
  readonly assets: {
    readonly catalog: SeasonDraftCatalog;
    readonly catalogSource: ReturnType<typeof capRushTestCatalogSource>;
    readonly catalogAssetHash: string;
    readonly field: CapRushLeagueField[];
    readonly profile: typeof DEFAULT_ERA_SIM_PROFILE;
  };
  readonly lock: FullCourtSeasonLock;
};

type CachedCompletedDraft = CompletedDraftSeed & {
  readonly tableRows: ReadonlyArray<readonly [string, unknown[]]>;
};

let cachedCompletedDraftPromise: Promise<CachedCompletedDraft> | null = null;

async function buildCompletedDraftTemplate(): Promise<CachedCompletedDraft> {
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

  const templateDb = new HoopRushDatabase('fc-controller-seed-template');
  try {
    const repository = new DexieFullCourtDraftRepository(templateDb);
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
          commandId: commandIdSchema.parse(
            `fc-pick-${String(pickIndex)}-${String(draft.revision)}`,
          ),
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
    await createFullCourtSeasonRepository(templateDb).create(createFullCourtSeasonCheckpoint(lock));

    const tableRows: Array<[string, unknown[]]> = [];
    for (const table of templateDb.tables) {
      const rows = await table.toArray();
      if (rows.length > 0) tableRows.push([table.name, rows]);
    }
    return { runId, draft, assets, lock, tableRows };
  } finally {
    await templateDb.delete();
  }
}

function getCompletedDraftTemplate(): Promise<CachedCompletedDraft> {
  if (cachedCompletedDraftPromise === null) {
    cachedCompletedDraftPromise = buildCompletedDraftTemplate();
  }
  return cachedCompletedDraftPromise;
}

export async function seedCompletedDraft(db: HoopRushDatabase): Promise<CompletedDraftSeed> {
  const template = await getCompletedDraftTemplate();
  for (const [tableName, rows] of template.tableRows) {
    await db.table(tableName).bulkPut(structuredClone(rows));
  }
  return {
    runId: template.runId,
    draft: structuredClone(template.draft),
    assets: template.assets,
    lock: structuredClone(template.lock),
  };
}

export type PlayoffSeedMode = 'mid-seed' | 'miss-playoffs' | 'user-away-loses';

type CachedPlayoffSeason = {
  readonly checkpointRow: {
    readonly saveSchemaVersion: typeof FULL_COURT_SEASON_SAVE_SCHEMA_VERSION;
    readonly runId: FullCourtSeasonLock['season']['runId'];
    readonly checkpoint: {
      readonly schemaVersion: typeof FULL_COURT_SEASON_SAVE_SCHEMA_VERSION;
      readonly runId: FullCourtSeasonLock['season']['runId'];
      readonly lockDigest: FullCourtSeasonLock['digest'];
      readonly completedThroughSlot: number;
      readonly healthByTeam: ReturnType<typeof createFullCourtSeasonCheckpoint>['healthByTeam'];
    };
  };
  readonly scoreRows: ReadonlyArray<{
    readonly saveSchemaVersion: typeof FULL_COURT_SEASON_SAVE_SCHEMA_VERSION;
    readonly runId: FullCourtSeasonLock['season']['runId'];
    readonly gameId: FullCourtSeasonScore['gameId'];
    readonly score: FullCourtSeasonScore;
  }>;
};

const cachedPlayoffSeasons = new Map<PlayoffSeedMode, CachedPlayoffSeason>();

function getPlayoffSeasonTemplate(
  lock: FullCourtSeasonLock,
  mode: PlayoffSeedMode,
): CachedPlayoffSeason {
  const existing = cachedPlayoffSeasons.get(mode);
  if (existing !== undefined) return existing;

  const userTeamId = lock.season.userTeamId;
  const initial = createFullCourtSeasonCheckpoint(lock);
  const slot82Health = { ...initial.healthByTeam };
  const scoreRows: Array<{
    saveSchemaVersion: typeof FULL_COURT_SEASON_SAVE_SCHEMA_VERSION;
    runId: FullCourtSeasonLock['season']['runId'];
    gameId: FullCourtSeasonScore['gameId'];
    score: FullCourtSeasonScore;
  }> = [];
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
      mode === 'user-away-loses'
        ? fixture.awayTeamId !== userTeamId
        : mode === 'miss-playoffs'
          ? userInGame
            ? fixture.homeTeamId !== userTeamId
            : fixture.homeTeamId < fixture.awayTeamId
          : userInGame
            ? fixture.slot % 4 !== 0
              ? fixture.homeTeamId === userTeamId
              : fixture.awayTeamId === userTeamId
            : fixture.homeTeamId < fixture.awayTeamId;
    const score: FullCourtSeasonScore = {
      ...fixture,
      outcome: {
        kind: 'played',
        homePoints: homeWins ? 100 : 90,
        awayPoints: homeWins ? 90 : 100,
      },
    };
    scoreRows.push({
      saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
      runId: lock.season.runId,
      gameId: score.gameId,
      score,
    });
  }
  const built: CachedPlayoffSeason = {
    checkpointRow: {
      saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
      runId: lock.season.runId,
      checkpoint: {
        schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
        runId: lock.season.runId,
        lockDigest: lock.digest,
        completedThroughSlot: CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
        healthByTeam: slot82Health,
      },
    },
    scoreRows,
  };
  cachedPlayoffSeasons.set(mode, built);
  return built;
}

export async function seedPlayoffSeasonRows(
  db: HoopRushDatabase,
  lock: FullCourtSeasonLock,
  mode: PlayoffSeedMode = 'mid-seed',
): Promise<void> {
  const template = getPlayoffSeasonTemplate(lock, mode);
  await db.fullCourtSeasonCheckpoints.put(structuredClone(template.checkpointRow));
  await db.fullCourtSeasonScores.bulkPut(structuredClone(template.scoreRows));
}

export async function seedPlayoffReadyDraft(
  db: HoopRushDatabase,
  mode: PlayoffSeedMode = 'mid-seed',
): Promise<CompletedDraftSeed> {
  const seeded = await seedCompletedDraft(db);
  await seedPlayoffSeasonRows(db, seeded.lock, mode);
  return seeded;
}

interface FullCourtTestWorkerHooks {
  readonly mapSlotOutcome?: (
    outcome: FullCourtSeasonSlotOutcome,
    lock: FullCourtSeasonLock,
    checkpoint: Parameters<FullCourtWorkerRunner['simulateSlot']>[1],
    options: FullCourtSeasonSlotOptions | undefined,
  ) => FullCourtSeasonSlotOutcome | Promise<FullCourtSeasonSlotOutcome>;
}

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

type FullCourtTestWorker = ReturnType<typeof createFullCourtTestWorker>;

export function createFullCourtTestController(options: {
  readonly db: HoopRushDatabase;
  readonly assets: CompletedDraftSeed['assets'];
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
