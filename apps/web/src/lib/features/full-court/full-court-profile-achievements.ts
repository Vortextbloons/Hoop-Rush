import type {
  FullCourtHistoryRecord,
  FullCourtPlayoffCheckpoint,
  FullCourtPlayerGameStats,
  FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import {
  evaluateIndividualGameAchievements,
  evaluateIndividualSeasonAchievements,
  type FullCourtPlayoffLock,
  type IndividualAchievement,
  type IndividualGamePlayerLine,
} from '@hoop-rush/engine';
import { randomUUID } from '#lib/ids.js';
import type { Persistence } from '#lib/persistence.js';

function playerLine(
  stats: FullCourtPlayerGameStats,
  displayName: string | null,
): IndividualGamePlayerLine {
  return {
    playerId: stats.playerId,
    displayName,
    points: stats.points,
    rebounds: { total: stats.rebounds, offensive: stats.offRebounds },
    assists: stats.assists,
    steals: stats.steals,
    blocks: stats.blocks,
    turnovers: stats.turnovers,
    fieldGoals: { made: stats.fgm, attempted: stats.fga },
    threes: { made: stats.tpm, attempted: stats.tpa },
  };
}

function userPlayerStats(
  score: Pick<FullCourtSeasonScore, 'homeTeamId' | 'awayTeamId' | 'outcome'>,
  userTeamId: string,
): readonly FullCourtPlayerGameStats[] {
  if (score.outcome.kind !== 'played') return [];
  const side =
    score.homeTeamId === userTeamId ? 'home' : score.awayTeamId === userTeamId ? 'away' : null;
  return side === null ? [] : (score.outcome.playerStats?.[side] ?? []);
}

/** Awards the individual stat-line badges from a completed Full Court run. */
export async function awardFullCourtIndividualAchievements(
  lock: FullCourtPlayoffLock,
  checkpoint: FullCourtPlayoffCheckpoint,
  profiles: Persistence['profileRepository'],
): Promise<void> {
  const { runId, userTeamId, teams } = lock.seasonLock.season;
  const names = new Map<string, string>(
    (teams.find((team) => team.teamId === userTeamId)?.roster ?? []).map((player) => [
      player.playerId,
      player.displayName,
    ]),
  );
  const scores = [...lock.regularScores, ...checkpoint.games];
  const gameAchievements: IndividualAchievement[] = [];
  const seasonTotals = new Map<
    string,
    {
      displayName: string | null;
      gamesPlayed: number;
      points: number;
      rebounds: number;
      assists: number;
      fieldGoalsAttempted: number;
    }
  >();

  for (const score of scores) {
    const lines = userPlayerStats(score, userTeamId).map((stats) =>
      playerLine(stats, names.get(stats.playerId) ?? null),
    );
    gameAchievements.push(
      ...evaluateIndividualGameAchievements({ mode: 'full-court', players: lines }),
    );
    for (const line of lines) {
      const total = seasonTotals.get(line.playerId) ?? {
        displayName: line.displayName,
        gamesPlayed: 0,
        points: 0,
        rebounds: 0,
        assists: 0,
        fieldGoalsAttempted: 0,
      };
      total.gamesPlayed += 1;
      total.points += line.points;
      total.rebounds += line.rebounds.total;
      total.assists += line.assists;
      total.fieldGoalsAttempted += line.fieldGoals.attempted;
      seasonTotals.set(line.playerId, total);
    }
  }

  const seasonAchievements = evaluateIndividualSeasonAchievements({
    mode: 'full-court',
    players: [...seasonTotals.entries()].map(([playerId, total]) => ({
      playerId,
      displayName: total.displayName ?? playerId,
      gamesPlayed: total.gamesPlayed,
      points: total.points,
      rebounds: total.rebounds,
      assists: total.assists,
      fieldGoals: { made: 0, attempted: total.fieldGoalsAttempted },
    })),
  });

  if (gameAchievements.length === 0 && seasonAchievements.length === 0) return;
  const bindingId = `full-court:${runId}`;
  if ((await profiles.loadBound(bindingId)) === null) {
    await profiles.initialize(randomUUID());
    await profiles.bind(bindingId);
  }
  if (gameAchievements.length > 0) {
    await profiles.awardAchievements(bindingId, 'individual-games', gameAchievements);
  }
  if (seasonAchievements.length > 0) {
    await profiles.awardAchievements(bindingId, 'individual-season', seasonAchievements);
  }
}

/** Awards the roster, coaching, injury, championship, and front-office badges. */
export async function awardFullCourtSeasonAchievements(
  record: FullCourtHistoryRecord,
  profiles: Persistence['profileRepository'],
): Promise<void> {
  if (record.achievements.length === 0) return;
  const bindingId = `full-court:${record.runId}`;
  if ((await profiles.loadBound(bindingId)) === null) {
    await profiles.initialize(randomUUID());
    await profiles.bind(bindingId);
  }
  await profiles.awardAchievements(
    bindingId,
    'season-achievements',
    record.achievements.map((id) => ({
      id,
      evidence: record.achievementEvidence?.[id] ?? 'Completed a Full Court season.',
    })),
  );
}
