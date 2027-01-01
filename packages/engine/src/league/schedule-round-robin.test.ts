import { describe, expect, test } from 'bun:test';
import { seedFromString, seedSchema } from '@hoop-rush/data-contracts';
import { buildRoundRobinSeasonSchedule } from './schedule.ts';

describe('round-robin schedule sizing', () => {
  test('odd historical league sizes give every team equal games and home dates', () => {
    for (const size of [9, 17, 23, 25, 27, 29]) {
      const teams = Array.from({ length: size }, (_, index) => ({ teamId: `t${String(index)}` }));
      const { games } = buildRoundRobinSeasonSchedule({ teams, runSeed: seedSchema.parse(seedFromString('odd-round-robin')), slots: 82 });
      expect(games.some((game) => game.homeTeamId === game.awayTeamId)).toBe(false);
      const teamsSeen = new Set(games.flatMap((game) => [game.homeTeamId, game.awayTeamId]));
      expect(teamsSeen.size).toBe(size);
      const appearances = new Map<string, number>();
      const homeGames = new Map<string, number>();
      const pairMeetings = new Map<string, number>();
      for (const game of games) {
        appearances.set(game.homeTeamId, (appearances.get(game.homeTeamId) ?? 0) + 1);
        appearances.set(game.awayTeamId, (appearances.get(game.awayTeamId) ?? 0) + 1);
        homeGames.set(game.homeTeamId, (homeGames.get(game.homeTeamId) ?? 0) + 1);
        const pairKey = [game.homeTeamId, game.awayTeamId].sort().join('|');
        pairMeetings.set(pairKey, (pairMeetings.get(pairKey) ?? 0) + 1);
      }
      const distinctTotals = new Set(appearances.values());
      expect(distinctTotals.size).toBe(1);
      const gamesPerTeam = [...distinctTotals][0] ?? 0;
      expect(gamesPerTeam).toBeGreaterThan(0);
      expect(new Set(homeGames.values())).toEqual(new Set([gamesPerTeam / 2]));
      const meetingCounts = [...pairMeetings.values()];
      expect(Math.max(...meetingCounts) - Math.min(...meetingCounts)).toBeLessThanOrEqual(1);
      const slotsPresent = new Set(games.map((game) => game.slot));
      expect(slotsPresent.size).toBe(82);
      for (let slot = 1; slot <= 82; slot += 1) {
        const slotGames = games.filter((game) => game.slot === slot);
        const participants = slotGames.flatMap((game) => [game.homeTeamId, game.awayTeamId]);
        expect(new Set(participants).size).toBe(participants.length);
        // Odd fields idle one team per slot, occasionally three, so the
        // totals above can stay equal inside the fixed 82 slots.
        expect([size - 1, size - 3]).toContain(participants.length);
      }
    }
  });

  test('odd schedules are deterministic for a seed', () => {
    const teams = Array.from({ length: 17 }, (_, index) => ({ teamId: `t${String(index)}` }));
    const runSeed = seedSchema.parse(seedFromString('odd-deterministic'));
    const first = buildRoundRobinSeasonSchedule({ teams, runSeed, slots: 82 }).games;
    const second = buildRoundRobinSeasonSchedule({ teams, runSeed, slots: 82 }).games;
    expect(second).toEqual(first);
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
