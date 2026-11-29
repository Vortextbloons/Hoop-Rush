import { describe, expect, it } from 'bun:test';
import { CAP_RUSH_FRANCHISE_ALIGNMENT } from '@hoop-rush/data-contracts';
import { fullCourtTestSeed } from '../full-court/game-test-support.ts';
import {
  buildHoopLegacyLeagueSchedule,
  HOOP_LEGACY_GAMES_PER_SLATE,
  hoopLegacyScheduleSlotForOrder,
  validateHoopLegacyLeagueField,
  validateHoopLegacyLeagueSchedule,
} from './league.ts';

const field = CAP_RUSH_FRANCHISE_ALIGNMENT.map((alignment) => ({
  teamId: alignment.franchiseId,
  displayName: alignment.franchiseId,
}));

describe('hoop legacy league schedule', () => {
  it('builds the shared 30-team, 82-game NBA schedule', () => {
    validateHoopLegacyLeagueField(field);
    const schedule = buildHoopLegacyLeagueSchedule({
      runSeed: fullCourtTestSeed('hoop-legacy-league'),
      field,
    });

    expect(schedule.teams).toHaveLength(30);
    expect(schedule.games).toHaveLength(1230);
    expect(new Set(schedule.games.map((game) => game.gameId)).size).toBe(1230);
    expect(schedule.games.every((game) => game.gameId.startsWith('hll-'))).toBe(true);
    expect(new Set(schedule.games.map((game) => game.slot)).size).toBe(82);
    for (const [scheduleOrder, game] of schedule.games.entries()) {
      expect(hoopLegacyScheduleSlotForOrder(scheduleOrder)).toBe(game.slot);
    }
    for (let slot = 1; slot <= 82; slot += 1) {
      const slate = schedule.games.filter((game) => game.slot === slot);
      expect(slate).toHaveLength(HOOP_LEGACY_GAMES_PER_SLATE);
      expect(new Set(slate.flatMap((game) => [game.homeTeamId, game.awayTeamId]))).toEqual(
        new Set(schedule.teams.map((team) => team.teamId)),
      );
    }
    expect(validateHoopLegacyLeagueSchedule(schedule.games, field)).toEqual([]);
  });

  it('rejects an incomplete league field', () => {
    expect(() => validateHoopLegacyLeagueField(field.slice(0, 29))).toThrow('30 franchises');
  });
});
