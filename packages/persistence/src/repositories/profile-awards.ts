import type { PlayerBoxScore, StoredRunRecord } from '@hoop-rush/data-contracts';
import {
  evaluateIndividualGameAchievements,
  evaluateRunAchievements,
  individualGameLineFromBoxScore,
  type IndividualGamePlayerLine,
} from '@hoop-rush/engine';
import type { DexieProfileRepository, ProfileRecordOperation } from './profile.ts';

/**
 * Profile achievement recording for challenge runs. The evaluation math
 * lives in `@hoop-rush/engine` (src/profile.ts); these helpers only
 * orchestrate idempotent recording so repositories can call them inside
 * the owning save transaction (see packages/persistence/AGENTS.md).
 */
export type ProfileAwardsPort = Pick<DexieProfileRepository, 'recordSequence'>;

export function individualPlayerLines(
  players: readonly PlayerBoxScore[],
  displayNames: ReadonlyMap<string, string>,
): IndividualGamePlayerLine[] {
  return players.map((line) => individualGameLineFromBoxScore(line, displayNames.get(line.playerId) ?? null));
}

type ChallengeMode = Parameters<typeof evaluateIndividualGameAchievements>[0]['mode'];

/** Record appended challenge games and their individual achievements in one profile write sequence. */
export async function awardChallengeGamesAchievements(input: {
  profiles: ProfileAwardsPort;
  bindingId: string;
  mode: ChallengeMode;
  displayNames: ReadonlyMap<string, string>;
  games: readonly { gameNumber: number; homePlayers: readonly PlayerBoxScore[]; won: boolean }[];
}): Promise<void> {
  const operations: ProfileRecordOperation[] = [];
  for (const game of input.games) {
    const gameNumber = String(game.gameNumber);
    operations.push({ kind: 'game', gameId: gameNumber, facts: { won: game.won, multiplayer: false, players: game.homePlayers } });
    const candidates = evaluateIndividualGameAchievements({
      mode: input.mode,
      players: individualPlayerLines(game.homePlayers, input.displayNames),
    });
    if (candidates.length > 0) operations.push({ kind: 'achievements', eventId: `individual:${gameNumber}`, candidates });
  }
  await input.profiles.recordSequence(input.bindingId, operations);
}

/** Award season and season-individual achievements for a completed challenge run. */
export async function awardChallengeSeasonAchievements(
  profiles: ProfileAwardsPort,
  bindingId: string,
  run: StoredRunRecord['run'],
): Promise<void> {
  const operations: ProfileRecordOperation[] = [];
  const seasonAchievements = evaluateRunAchievements(run);
  if (seasonAchievements.length > 0) operations.push({ kind: 'achievements', eventId: 'season', candidates: seasonAchievements });
  const displayNames = new Map(run.players.map((player) => [player.playerId, player.displayName]));
  const individualAchievements = run.games.flatMap((game) =>
    evaluateIndividualGameAchievements({ mode: run.mode, players: individualPlayerLines(game.home.players, displayNames) }),
  );
  if (individualAchievements.length > 0) {
    operations.push({ kind: 'achievements', eventId: 'season-individual', candidates: individualAchievements });
  }
  await profiles.recordSequence(bindingId, operations);
}
