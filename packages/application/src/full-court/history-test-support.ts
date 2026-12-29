import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  FULL_COURT_DEFAULT_MONEY,
  FULL_COURT_HEALTH_VERSION,
  commandIdSchema,
  franchiseIdSchema,
  fullCourtCreateDraftCommandSchema,
  playerVersionId,
  seedSchema,
  type FullCourtPlayoffCheckpoint,
  type FullCourtSeasonScore,
  type SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import {
  applyFullCourtCommand,
  buildFullCourtRegularSeason,
  createFullCourtDraftState,
  createFullCourtPlayoffCheckpoint,
  createFullCourtSeasonCheckpoint,
  fullCourtDraftIndexOf,
  fullCourtPlayoffView,
  lockFullCourtPlayoffs,
  lockFullCourtRegularSeason,
} from '@hoop-rush/engine';
import {
  DEFAULT_ERA_SIM_PROFILE,
  buildCapRushTestCatalog,
  capRushTestCatalogSource,
} from '@hoop-rush/test-fixtures';

export function buildCompletedDraft(runId = 'fc-app-history') {
  const field = CAP_RUSH_FRANCHISE_ALIGNMENT.map(({ franchiseId }) => ({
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
  let draft = createFullCourtDraftState(
    fullCourtCreateDraftCommandSchema.parse({
      command: 'create-full-court-draft',
      commandId: commandIdSchema.parse('create'),
      runId,
      runSeed: seedSchema.parse('b'.repeat(32)),
      variant: 'standard',
      catalog: catalogSource,
      money: { ...FULL_COURT_DEFAULT_MONEY, capLineDollars: 0, firstApronDollars: 0 },
    }),
    index,
    { pool: 'open' },
  );
  for (const candidate of base.candidates.filter((player) => player.positions.primary === 'PG')) {
    draft = applyFullCourtCommand(
      draft,
      {
        command: 'pick-full-court-player',
        commandId: commandIdSchema.parse(`pick-${String(draft.revision)}`),
        runId: draft.runId,
        expectedRevision: draft.revision,
        playerVersionId: candidate.playerVersionId,
      },
      { index },
    ).state;
  }
  draft = applyFullCourtCommand(
    draft,
    {
      command: 'finish-full-court-draft',
      commandId: commandIdSchema.parse('finish'),
      runId: draft.runId,
      expectedRevision: draft.revision,
    },
    { index },
  ).state;
  return { draft, field, catalog, catalogSource };
}

export type HistoryScoreStyle = 'unsigned' | 'signed';

export function buildPlayoffRun(options: {
  readonly runId?: string;
  readonly userQualifies?: boolean;
  readonly scoreStyle?: HistoryScoreStyle;
}) {
  const signed = options.scoreStyle === 'signed';
  const { draft, field, catalog, catalogSource } = buildCompletedDraft(options.runId);
  const seasonLock = lockFullCourtRegularSeason(
    buildFullCourtRegularSeason({
      draft,
      field,
      catalog,
      catalogSource,
      profile: DEFAULT_ERA_SIM_PROFILE,
    }),
  );
  const regular = createFullCourtSeasonCheckpoint(seasonLock);
  regular.completedThroughSlot = CAP_RUSH_CONFERENCE_GAMES_PER_TEAM;
  const userTeamId = seasonLock.season.userTeamId;
  const scores: FullCourtSeasonScore[] = seasonLock.season.games.map((fixture) => {
    if (fixture.slot === regular.completedThroughSlot) {
      for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
        regular.healthByTeam[teamId] = {
          teamId,
          version: FULL_COURT_HEALTH_VERSION,
          throughDay: fixture.dayOffset,
          players: {},
        };
      }
    }
    const isUser = fixture.homeTeamId === userTeamId || fixture.awayTeamId === userTeamId;
    const userHome = fixture.homeTeamId === userTeamId;
    const homeWins = isUser
      ? signed
        ? true
        : options.userQualifies
          ? userHome
          : !userHome
      : fixture.homeTeamId < fixture.awayTeamId;
    const winnerPoints = signed ? 100 : 120;
    const homePoints = homeWins ? winnerPoints : 90;
    const awayPoints = homeWins ? 90 : winnerPoints;
    const userOutcome = signed
      ? {
          benchPoints: { home: userHome ? -1 : 50, away: userHome ? 50 : -1 },
          benchPlayers: { home: 1, away: 1 },
          starterPoints: {
            home: userHome ? homePoints + 1 : homePoints - 50,
            away: userHome ? awayPoints - 50 : awayPoints + 1,
          },
        }
      : {
          benchPoints: { home: userHome ? 50 : 20, away: userHome ? 20 : 50 },
          benchPlayers: { home: 4, away: 4 },
          ...(fixture.slot === 1
            ? {
                teamBonusPoints: {
                  home: userHome ? 4 : 0,
                  away: userHome ? 0 : 4,
                },
              }
            : {}),
        };
    return {
      ...fixture,
      outcome: {
        kind: 'played',
        homePoints,
        awayPoints,
        ...(isUser ? userOutcome : {}),
      },
    };
  });
  const lock = lockFullCourtPlayoffs(seasonLock, regular, scores);
  const checkpoint: FullCourtPlayoffCheckpoint = createFullCourtPlayoffCheckpoint(lock);
  return { draft, lock, initialCheckpoint: checkpoint };
}

export function finishPlayoffs(
  lock: ReturnType<typeof buildPlayoffRun>['lock'],
  initial: FullCourtPlayoffCheckpoint,
  options?: { readonly userBenchPoints?: number | ((checkpointGameIndex: number) => number) },
): FullCourtPlayoffCheckpoint {
  const userTeamId = lock.seasonLock.season.userTeamId;
  let checkpoint = initial;
  for (;;) {
    const view = fullCourtPlayoffView(lock, checkpoint);
    if (view.nextGame === null) return checkpoint;
    const fixture = view.nextGame;
    const winnerTeamId = fixture.homeTeamId;
    const homeHealth = checkpoint.healthByTeam[fixture.homeTeamId];
    const awayHealth = checkpoint.healthByTeam[fixture.awayTeamId];
    if (homeHealth === undefined || awayHealth === undefined) {
      throw new Error('Missing playoff team health');
    }
    const isUser = fixture.homeTeamId === userTeamId || fixture.awayTeamId === userTeamId;
    const userHome = fixture.homeTeamId === userTeamId;
    const userBenchPoints =
      typeof options?.userBenchPoints === 'function'
        ? options.userBenchPoints(checkpoint.games.length)
        : options?.userBenchPoints;
    checkpoint = {
      ...checkpoint,
      games: [
        ...checkpoint.games,
        {
          gameId: fixture.gameId,
          dayOffset: fixture.dayOffset,
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
          winnerTeamId,
          outcome: {
            kind: 'played',
            homePoints: 105,
            awayPoints: 95,
            ...(isUser && userBenchPoints !== undefined
              ? {
                  benchPoints: {
                    home: userHome ? userBenchPoints : 20,
                    away: userHome ? 20 : userBenchPoints,
                  },
                  benchPlayers: { home: 4, away: 4 },
                }
              : {}),
          },
        },
      ],
      healthByTeam: {
        ...checkpoint.healthByTeam,
        [fixture.homeTeamId]: { ...homeHealth, throughDay: fixture.dayOffset },
        [fixture.awayTeamId]: { ...awayHealth, throughDay: fixture.dayOffset },
      },
    };
  }
}
