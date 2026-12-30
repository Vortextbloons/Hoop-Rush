import {
  buildSeasonMonths,
  type SeasonCalendarGame,
  type SeasonCalendarMonth,
} from '#lib/components/basketball/season-calendar.ts';
import {
  formatSeasonShortDateFromDate,
  seasonCalendarDateFromKey,
  seasonGameDayOffsetForSlot,
  seasonMonthKeyFromDate,
} from '#lib/season-calendar-dates.js';
import type { CapRushSeatScheduleCell } from './cap-rush-multiplayer-presentation.js';

/** Calendar view model for one seat's shared-season schedule. */
export interface CapRushMultiplayerCalendarGame extends SeasonCalendarGame {
  readonly slot: number;
  readonly gameId: string;
  readonly monthKey: string;
  readonly h2h: boolean;
}

export interface CapRushMultiplayerCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly CapRushMultiplayerCalendarGame[];
  readonly nextGame: CapRushMultiplayerCalendarGame | null;
  readonly latestGame: CapRushMultiplayerCalendarGame | null;
}

export function buildCapRushMultiplayerCalendar(input: {
  readonly cells: readonly CapRushSeatScheduleCell[];
  readonly opponentNameOf: (opponentId: string) => string;
  readonly seasonKey?: string;
}): CapRushMultiplayerCalendarModel {
  const seasonKey = input.seasonKey ?? '2024-25';
  const nextSlot = input.cells.find((cell) => cell.won === null)?.slot ?? null;
  const games: CapRushMultiplayerCalendarGame[] = input.cells.map((cell) => {
    const date = seasonCalendarDateFromKey(seasonKey, seasonGameDayOffsetForSlot(cell.slot));
    return {
      key: cell.gameId,
      gameId: cell.gameId,
      slot: cell.slot,
      h2h: cell.h2h,
      day: date.getUTCDate(),
      dateLabel: formatSeasonShortDateFromDate(date),
      monthKey: seasonMonthKeyFromDate(date),
      opponentDisplayName: input.opponentNameOf(cell.opponentId),
      isHome: cell.humanHome,
      slotLabel: cell.h2h ? `G${String(cell.slot)} · H2H` : `G${String(cell.slot)}`,
      scoreLabel:
        cell.pointsFor === null || cell.pointsAgainst === null
          ? null
          : `${String(cell.pointsFor)}–${String(cell.pointsAgainst)}`,
      result: cell.won === null ? null : cell.won ? 'win' : 'loss',
      isNext: cell.slot === nextSlot,
    };
  });
  const nextGame = games.find((game) => game.result === null) ?? null;
  const latestGame = [...games].reverse().find((game) => game.result !== null) ?? null;
  return {
    months: buildSeasonMonths(
      games.map((game) => ({ monthKey: game.monthKey, result: game.result })),
    ),
    games,
    nextGame,
    latestGame,
  };
}
