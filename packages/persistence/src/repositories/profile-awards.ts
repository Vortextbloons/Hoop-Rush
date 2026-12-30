import type { PlayerBoxScore, StoredRunRecord } from '@hoop-rush/data-contracts';
import {
  evaluateIndividualGameAchievements,
  evaluateRunAchievements,
  individualGameLineFromBoxScore,
  type IndividualGamePlayerLine,
} from '@hoop-rush/engine';
import type { DexieProfileRepository } from './profile.ts';

/**
 * Profile achievement recording for challenge runs. The evaluation math
 * lives in `@hoop-rush/engine` (src/profile.ts); these helpers only
 * orchestrate idempotent recording so repositories can call them inside
 * the owning save transaction (see packages/persistence/AGENTS.md).
 */
export type ProfileAwardsPort = Pick<DexieProfileRepository, 'awardAchievements' | 'recordGame'>;

export function individualPlayerLines(
  players: readonly PlayerBoxScore[],
  displayNames: ReadonlyMap<string, string>,
): IndividualGamePlayerLine[] {
  return players.map((line) =>
    individualGameLineFromBoxScore(line, displayNames.get(line.playerId) ?? null),
  );
}

type ChallengeMode = Parameters<typeof evaluateIndividualGameAchievements>[0]['mode'];

/** Record one appended challenge game and award its individual achievements. */
export async function awardChallengeGameAchievements(input: {
  profiles: ProfileAwardsPort;
  bindingId: string;
  mode: ChallengeMode;
  gameNumber: number;
  homePlayers: readonly PlayerBoxScore[];
  displayNames: ReadonlyMap<string, string>;
  won: boolean;
}): Promise<void> {
  const gameNumber = String(input.gameNumber);
  await input.profiles.recordGame(input.bindingId, gameNumber, {
    won: input.won,
    multiplayer: false,
    players: input.homePlayers,
  });
  await input.profiles.awardAchievements(
    input.bindingId,
    `individual:${gameNumber}`,
    evaluateIndividualGameAchievements({
      mode: input.mode,
      players: individualPlayerLines(input.homePlayers, input.displayNames),
    }),
  );
}

/** Award season and season-individual achievements for a completed challenge run. */
export async function awardChallengeSeasonAchievements(
  profiles: ProfileAwardsPort,
  bindingId: string,
  run: StoredRunRecord['run'],
): Promise<void> {
  await profiles.awardAchievements(bindingId, 'season', evaluateRunAchievements(run));
  const displayNames = new Map(run.players.map((player) => [player.playerId, player.displayName]));
  await profiles.awardAchievements(
    bindingId,
    'season-individual',
    run.games.flatMap((game) =>
      evaluateIndividualGameAchievements({
        mode: run.mode,
        players: individualPlayerLines(game.home.players, displayNames),
      }),
    ),
  );
}
