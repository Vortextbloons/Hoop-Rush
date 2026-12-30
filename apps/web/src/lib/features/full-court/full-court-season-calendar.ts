import type { TeamIdentity } from '#lib/assets/shared-art.js';
import {
  buildSeasonCalendarModel,
  type SeasonCalendarGame,
  type SeasonCalendarMonth,
} from '#lib/components/basketball/season-calendar.ts';
import { seasonCalendarDate } from '#lib/season-calendar-dates.js';
import type { FullCourtScheduleCell } from './full-court-season-presenter.ts';

/** Synthetic season anchor for Full Court calendar display (2024-25). */
export const FULL_COURT_CALENDAR_SEASON_YEAR = 2024;

export interface FullCourtCalendarGame extends SeasonCalendarGame {
  readonly slot: number;
  readonly gameId: string;
  readonly monthKey: string;
}

export interface FullCourtSeasonCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly FullCourtCalendarGame[];
  readonly nextGame: FullCourtCalendarGame | null;
  readonly latestGame: FullCourtCalendarGame | null;
}

/**
 * Maps the user's locked schedule (with display day offsets) into shared
 * calendar view models anchored on the 2024 season.
 */
export function buildFullCourtSeasonCalendar(input: {
  readonly schedule: readonly FullCourtScheduleCell[];
  readonly opponentTeamOf?: (opponentId: string) => TeamIdentity | null;
  readonly opponentSeasonOf?: (opponentId: string) => string | null;
  readonly selectedSlot?: number | null;
  readonly justPlayedSlot?: number | null;
}): FullCourtSeasonCalendarModel {
  return buildSeasonCalendarModel({
    entries: input.schedule.map((cell) => {
      const result = cell.result;
      return {
        date: seasonCalendarDate(FULL_COURT_CALENDAR_SEASON_YEAR, cell.dayOffset),
        key: String(cell.slot),
        slot: cell.slot,
        gameId: cell.gameId,
        opponentDisplayName: cell.opponentName,
        opponentTeam: input.opponentTeamOf?.(cell.opponentId) ?? null,
        seasonKey: input.opponentSeasonOf?.(cell.opponentId) ?? null,
        isHome: cell.userHome,
        slotLabel: `G${String(cell.slot)}`,
        scoreLabel:
          result === null ? null : result.forfeit ? result.compactLabel : result.scoreLabel,
        result: result === null ? null : result.won ? 'win' : 'loss',
        selected: input.selectedSlot === cell.slot,
        justPlayed: input.justPlayedSlot === cell.slot,
      };
    }),
  });
}
