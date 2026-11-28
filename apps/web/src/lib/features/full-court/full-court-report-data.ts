import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  type FullCourtHistoryPlayoffs,
  type FullCourtHistoryRecord,
  type FullCourtHistorySeasonFacts,
  type FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import {
  buildFullCourtAwards,
  type FullCourtAwardsBoard,
  type FullCourtPlayerSeasonRow,
  type FullCourtStandings,
} from '@hoop-rush/engine';
import { getPersistence, type Persistence } from '#lib/persistence.js';

/** Everything a finished run can still prove from its own archived records. */
export interface FullCourtReportData {
  readonly record: FullCourtHistoryRecord;
  readonly seasonFacts: FullCourtHistorySeasonFacts;
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  readonly standings: FullCourtStandings;
  readonly playerRows: readonly FullCourtPlayerSeasonRow[];
  readonly awards: FullCourtAwardsBoard;
  readonly bracket: FullCourtHistoryPlayoffs;
}

/**
 * Reads a completed run from its archived history record and saved score rows.
 * The archived season facts pin the teams, standings, bracket, and versions, so
 * the report never rebuilds a lock from today's packaged catalog or profile.
 */
export async function loadFullCourtReport(
  runId: string,
  persistence: Pick<
    Persistence,
    'fullCourtHistoryRepository' | 'fullCourtSeasonRepository'
  > = getPersistence(),
): Promise<FullCourtReportData | null> {
  const record = await persistence.fullCourtHistoryRepository.load(runId);
  if (record === null) return null;

  const regularScores = (await persistence.fullCourtSeasonRepository.listScores(runId)).filter(
    (score) => score.slot <= NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  );
  if (regularScores.length === 0) return null;

  const { seasonFacts } = record;
  const { standings, playoffs } = seasonFacts;
  const awards = buildFullCourtAwards({
    teams: seasonFacts.teams,
    regularScores,
    standings,
    completedSlots: NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    playoffGames: playoffs.series.flatMap((series) => series.games),
    championTeamId: playoffs.championTeamId,
  });

  return {
    record,
    seasonFacts,
    userTeamId: record.teamId,
    regularScores,
    standings,
    playerRows: awards.playerRows,
    awards,
    bracket: playoffs,
  };
}
