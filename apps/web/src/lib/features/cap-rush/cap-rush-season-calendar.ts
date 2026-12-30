import type { CapRushGameSummary, CapRushScheduleEntry } from '@hoop-rush/data-contracts';
import type { TeamIdentity } from '#lib/assets/shared-art.js';
import {
  buildSeasonMonths,
  type SeasonCalendarGame,
  type SeasonCalendarMonth,
} from '#lib/components/basketball/season-calendar.ts';
import {
  formatSeasonShortDate,
  seasonCalendarDate,
  seasonGameDayOffsetForSlot,
  seasonMonthKey,
} from '#lib/season-calendar-dates.js';

/** Synthetic season anchor for Cap Rush calendar display (2024-25). */
export const CAP_RUSH_CALENDAR_SEASON_YEAR = 2024;

export interface CapRushCalendarGame extends SeasonCalendarGame {
  readonly gameNumber: number;
  readonly monthKey: string;
}

export interface CapRushSeasonCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly CapRushCalendarGame[];
  readonly nextGame: CapRushCalendarGame | null;
  readonly latestGame: CapRushCalendarGame | null;
}

/**
 * Maps the locked 82-game schedule plus accepted summaries into shared
 * calendar view models. Dates are display-only (shared slot spacing anchored
 * on the 2024 season); engine outputs stay authoritative.
 */
export function buildCapRushSeasonCalendar(input: {
  readonly schedule: readonly CapRushScheduleEntry[];
  readonly summaries: readonly CapRushGameSummary[];
  readonly opponentNameOf: (opponentId: string) => string;
  readonly opponentTeamOf?: (opponentId: string) => TeamIdentity | null;
  readonly opponentSeasonOf?: (opponentId: string) => string | null;
  readonly selectedGameNumber?: number | null;
  readonly justPlayedGameNumber?: number | null;
}): CapRushSeasonCalendarModel {
  const summaryByNumber = new Map(input.summaries.map((game) => [game.gameNumber, game]));
  const nextGameNumber =
    input.schedule.find((entry) => !summaryByNumber.has(entry.gameNumber))?.gameNumber ?? null;

  const games: CapRushCalendarGame[] = input.schedule.map((entry) => {
    const slot = entry.gameNumber;
    const dayOffset = seasonGameDayOffsetForSlot(slot);
    const date = seasonCalendarDate(CAP_RUSH_CALENDAR_SEASON_YEAR, dayOffset);
    const summary = summaryByNumber.get(slot) ?? null;
    const team = input.opponentTeamOf?.(entry.opponentId) ?? null;
    return {
      key: String(slot),
      gameNumber: slot,
      day: date.getUTCDate(),
      dateLabel: formatSeasonShortDate(CAP_RUSH_CALENDAR_SEASON_YEAR, dayOffset),
      monthKey: seasonMonthKey(CAP_RUSH_CALENDAR_SEASON_YEAR, dayOffset),
      opponentDisplayName: input.opponentNameOf(entry.opponentId),
      opponentTeam: team,
      seasonKey: input.opponentSeasonOf?.(entry.opponentId) ?? null,
      isHome: summary?.humanHome ?? entry.humanHome,
      slotLabel: `G${String(slot)}`,
      scoreLabel:
        summary === null
          ? null
          : `${String(summary.humanPoints)}–${String(summary.opponentPoints)}`,
      result: summary === null ? null : summary.won ? 'win' : 'loss',
      isNext: slot === nextGameNumber,
      selected: input.selectedGameNumber === slot,
      justPlayed: input.justPlayedGameNumber === slot,
    };
  });

  const months = buildSeasonMonths(
    games.map((game) => ({ monthKey: game.monthKey, result: game.result })),
  );
  const nextGame = games.find((game) => game.gameNumber === nextGameNumber) ?? null;
  const latestGame = [...games].reverse().find((game) => game.result !== null) ?? null;
  return { months, games, nextGame, latestGame };
}
