import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  FULL_COURT_HISTORY_SCHEMA_VERSION,
  FULL_COURT_HISTORY_SEASON_FACTS_VERSION,
  canonicalJson,
  fullCourtHistoryRecordSchema,
  fullCourtHistoryVersionPinsSchema,
  seasonDigestHex,
  type FullCourtAchievementUnlock,
  type FullCourtCoachingPlan,
  type FullCourtDraftState,
  type FullCourtHistoryRecord,
  type FullCourtHistorySeasonFacts,
  type FullCourtPlayoffCheckpoint,
  type FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import {
  ENGINE_VERSION,
  buildFullCourtAwards,
  buildFullCourtSeasonStats,
  buildFullCourtSeasonSummary,
  evaluateFullCourtAchievements,
  fullCourtCompletedGameScoreFacts,
  fullCourtPlayoffSeeds,
  fullCourtPlayoffView,
  type FullCourtPlayoffLock,
} from '@hoop-rush/engine';

export interface FullCourtHistoryRepository {
  load(runId: string): Promise<FullCourtHistoryRecord | null>;
  list(limit?: number): Promise<FullCourtHistoryRecord[]>;
  save(record: FullCourtHistoryRecord): Promise<'saved' | 'existing'>;
}

type FullCourtHistoryVersionPins = FullCourtHistorySeasonFacts['versions'];

export interface FullCourtHistoryVersionMetadata {
  readonly engineVersion?: string;
  readonly dataVersion?: string;
  readonly catalogAssetHash?: string;
  readonly profileVersion?: string;
  readonly profileDigest?: string;
}

interface FullCourtHistorySource {
  readonly draft: FullCourtDraftState;
  readonly coaching: FullCourtCoachingPlan;
  readonly lock: FullCourtPlayoffLock;
  readonly checkpoint: FullCourtPlayoffCheckpoint;
  readonly versions?: FullCourtHistoryVersionMetadata;
}

function versionPins(
  lock: FullCourtPlayoffLock,
  overrides: FullCourtHistoryVersionMetadata | undefined,
): FullCourtHistoryVersionPins {
  const season = lock.seasonLock.season;
  const profileJson = canonicalJson(season.profile);
  return fullCourtHistoryVersionPinsSchema.parse({
    engineVersion: overrides?.engineVersion ?? ENGINE_VERSION,
    dataVersion: overrides?.dataVersion ?? season.profile.dataVersion,
    catalogAssetHash:
      overrides?.catalogAssetHash ??
      lock.seasonLock.injuryProfiles?.catalogHash ??
      season.catalog.catalogHash,
    profileVersion: overrides?.profileVersion ?? season.profile.profileVersion,
    profileDigest:
      overrides?.profileDigest ??
      `${seasonDigestHex(`full-court-profile-v1:${profileJson}`)}${seasonDigestHex(`full-court-profile-v2:${profileJson}`)}`,
  });
}

function completedGameFacts(
  score: Pick<FullCourtSeasonScore, 'gameId' | 'homeTeamId' | 'awayTeamId' | 'outcome'>,
  gameNumber: number,
  teamId: string,
) {
  const side = score.homeTeamId === teamId ? 'home' : score.awayTeamId === teamId ? 'away' : null;
  const facts =
    side === null ? null : fullCourtCompletedGameScoreFacts({ score, side, gameNumber });
  return facts === null ? [] : [facts];
}

export function fullCourtHistoryFromSeason(
  input: FullCourtHistorySource & { readonly completedAtIso: string },
): FullCourtHistoryRecord | null {
  const { draft, coaching, lock, checkpoint } = input;
  const view = fullCourtPlayoffView(lock, checkpoint);
  if (
    view.nextGame !== null ||
    view.championTeamId === null ||
    view.userOutcome.status === 'pending'
  )
    return null;
  const { runId, userTeamId, teams } = lock.seasonLock.season;
  const userPlayoffGames = checkpoint.games.filter(
    (score) => score.homeTeamId === userTeamId || score.awayTeamId === userTeamId,
  );
  const summary = buildFullCourtSeasonSummary({
    runId,
    userTeamId,
    variant: draft.variant,
    regularScores: lock.regularScores,
    series: view.series,
    championTeamId: view.championTeamId,
    completedGames: [
      ...lock.regularScores.flatMap((score) => completedGameFacts(score, score.slot, userTeamId)),
      ...userPlayoffGames.flatMap((score, index) =>
        completedGameFacts(score, NBA_REGULAR_SEASON_GAMES_PER_TEAM + index + 1, userTeamId),
      ),
    ],
  });
  if (!summary.completion.complete || summary.postseason === null) return null;

  const { standings } = lock;
  const seeds = fullCourtPlayoffSeeds(standings);
  const playoffGames = view.series.flatMap((series) => series.games);
  const awards = buildFullCourtAwards({
    teams,
    regularScores: lock.regularScores,
    standings,
    completedSlots: NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    playoffGames,
    championTeamId: view.championTeamId,
  });
  const seasonStats = buildFullCourtSeasonStats({
    userTeamId,
    regularScores: lock.regularScores,
    series: view.series,
  });
  const achievements = mergeAchievements(
    summary.achievements.map((achievement) => ({
      id: achievement.id,
      evidence: achievement.evidence,
    })),
    evaluateFullCourtAchievements({
      draft,
      coaching,
      teams,
      userTeamId,
      regularScores: lock.regularScores,
      series: view.series,
      standings,
      seeds,
      awards,
      seasonStats,
      regularSeason: summary.regularSeason,
      bench: summary.bench,
      championTeamId: view.championTeamId,
      userOutcome: view.userOutcome.status,
      injuriesEnabled: lock.seasonLock.injuryProfiles !== undefined,
    }),
  );
  const achievementEvidence: Partial<Record<(typeof achievements)[number]['id'], string>> = {};
  for (const achievement of achievements) {
    achievementEvidence[achievement.id] = achievement.evidence;
  }
  const bench = summary.bench ?? {
    gamesRecorded: 0,
    totalBenchPoints: 0,
    averageBenchPoints: 0,
    bestGame: null,
  };

  return fullCourtHistoryRecordSchema.parse({
    schemaVersion: FULL_COURT_HISTORY_SCHEMA_VERSION,
    runId,
    completedAtIso: input.completedAtIso,
    draft,
    teamId: userTeamId,
    teamName: teams.find((team) => team.teamId === userTeamId)?.displayName ?? userTeamId,
    coaching,
    regularSeason: summary.regularSeason,
    bench: {
      gamesRecorded: bench.gamesRecorded,
      totalBenchPoints: bench.totalBenchPoints,
      averageBenchPoints: bench.averageBenchPoints,
      bestGame:
        bench.bestGame === null
          ? null
          : {
              gameId: bench.bestGame.gameId,
              gameNumber: bench.bestGame.gameNumber,
              benchPoints: bench.bestGame.benchPoints,
            },
    },
    seasonFacts: {
      version: FULL_COURT_HISTORY_SEASON_FACTS_VERSION,
      versions: versionPins(lock, input.versions),
      teams: teams.map(({ teamId, displayName, roster }) => ({ teamId, displayName, roster })),
      standings,
      awards,
      playoffs: {
        series: view.series,
        championTeamId: view.championTeamId,
      },
    },
    playoffs: {
      status: view.userOutcome.status,
      championTeamId: view.championTeamId,
      championName:
        teams.find((team) => team.teamId === view.championTeamId)?.displayName ??
        view.championTeamId,
      seriesWon: summary.postseason.userSeries.filter((series) => series.won === true).length,
      eliminatedRound: summary.postseason.eliminatedRound,
    },
    achievements: achievements.map((achievement) => achievement.id),
    ...(achievements.length === 0 ? {} : { achievementEvidence }),
  });
}

function mergeAchievements(
  ...groups: readonly (readonly FullCourtAchievementUnlock[])[]
): FullCourtAchievementUnlock[] {
  const byId = new Map<FullCourtAchievementUnlock['id'], string>();
  for (const group of groups) {
    for (const achievement of group) {
      if (!byId.has(achievement.id)) byId.set(achievement.id, achievement.evidence);
    }
  }
  return [...byId.entries()].map(([id, evidence]) => ({ id, evidence }));
}

export async function archiveFullCourtRun(
  input: FullCourtHistorySource & { readonly completedAtIso?: string },
  repository: FullCourtHistoryRepository,
): Promise<FullCourtHistoryRecord | null> {
  const runId = input.lock.seasonLock.season.runId;
  const existing = await repository.load(runId);
  if (existing !== null) return existing;
  const record = fullCourtHistoryFromSeason({
    ...input,
    completedAtIso: input.completedAtIso ?? new Date().toISOString(),
  });
  if (record === null) return null;
  if ((await repository.save(record)) === 'saved') return record;
  return (await repository.load(runId)) ?? record;
}
