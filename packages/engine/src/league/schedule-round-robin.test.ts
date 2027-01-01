import { describe, expect, test } from 'bun:test';
import { seedFromString, seedSchema } from '@hoop-rush/data-contracts';
import { buildRoundRobinSeasonSchedule } from './schedule.ts';

describe('round-robin schedule sizing', () => {
  test('odd historical league sizes rotate a bye and never self-schedule', () => {
    const teams = Array.from({ length: 17 }, (_, index) => ({ teamId: `t${String(index)}` }));
    const { games } = buildRoundRobinSeasonSchedule({ teams, runSeed: seedSchema.parse(seedFromString('odd-round-robin')), slots: 82 });
    expect(games.length).toBeGreaterThan(0);
    expect(games.some((game) => game.homeTeamId === game.awayTeamId)).toBe(false);
    const teamsSeen = new Set(games.flatMap((game) => [game.homeTeamId, game.awayTeamId]));
    expect(teamsSeen.size).toBe(17);
    for (let slot = 1; slot <= 82; slot += 1) {
      const slotGames = games.filter((game) => game.slot === slot);
      expect(slotGames).toHaveLength(8);
      const participants = slotGames.flatMap((game) => [game.homeTeamId, game.awayTeamId]);
      expect(new Set(participants).size).toBe(16);
    }
  });

  test('even league sizes still play every team each slot', () => {
    const teams = Array.from({ length: 30 }, (_, index) => ({ teamId: `t${String(index)}` }));
    const { games } = buildRoundRobinSeasonSchedule({ teams, runSeed: seedSchema.parse(seedFromString('even-round-robin')), slots: 82 });
    expect(games.filter((game) => game.slot === 1)).toHaveLength(15);
    const appearances = new Map<string, number>();
    for (const game of games) {
      appearances.set(game.homeTeamId, (appearances.get(game.homeTeamId) ?? 0) + 1);
      appearances.set(game.awayTeamId, (appearances.get(game.awayTeamId) ?? 0) + 1);
    }
    expect(new Set(appearances.values())).toEqual(new Set([82]));
  });
});
