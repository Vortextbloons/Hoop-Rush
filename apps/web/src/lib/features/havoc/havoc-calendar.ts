import type { HavocGameSummary } from '@hoop-rush/data-contracts';
import { HAVOC_GAME_COUNT } from '@hoop-rush/data-contracts';
import {
  buildSeasonCalendarModel,
  type SeasonCalendarGame,
  type SeasonCalendarMonth,
} from '#lib/components/basketball/season-calendar.ts';
import {
  seasonCalendarDateFromKey,
  seasonGameDayOffsetForSlot,
} from '#lib/season-calendar-dates.js';

/**
 * View model for the two-pass Havoc schedule. The run view only exposes the
 * next game's opponent, so other fixtures are labelled by game number;
 * played fixtures carry their result from the accepted game summaries.
 */
export interface HavocCalendarGame extends SeasonCalendarGame {
  readonly gameNumber: number;
  readonly monthKey: string;
}

export interface HavocCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly HavocCalendarGame[];
  readonly nextGame: HavocCalendarGame | null;
}

export function buildHavocCalendar(input: {
  readonly summaries: readonly HavocGameSummary[];
  /** Games already accepted in this pass, including any whose summary has not loaded yet. */
  readonly throughGame?: number | null;
  readonly seasonKey?: string;
  readonly nextOpponentDisplayName?: string | null;
  readonly nextHumanHome?: boolean | null;
  readonly justPlayedGameNumber?: number | null;
}): HavocCalendarModel {
  const seasonKey = input.seasonKey ?? '2024-25';
  const byNumber = new Map(input.summaries.map((summary) => [summary.gameNumber, summary]));
  const through = input.throughGame ?? input.summaries.length;
  const nextGameNumber = through >= HAVOC_GAME_COUNT ? null : through + 1;

  const entries = [];
  for (let slot = 1; slot <= HAVOC_GAME_COUNT; slot += 1) {
    const summary = byNumber.get(slot) ?? null;
    const isNext = slot === nextGameNumber;
    entries.push({
      date: seasonCalendarDateFromKey(seasonKey, seasonGameDayOffsetForSlot(slot)),
      key: `havoc-${String(slot)}`,
      gameNumber: slot,
      opponentDisplayName:
        isNext && input.nextOpponentDisplayName != null
          ? input.nextOpponentDisplayName
          : `Game ${String(slot)}`,
      isHome:
        summary !== null
          ? summary.humanSide === 'home'
          : isNext && input.nextHumanHome != null
            ? input.nextHumanHome
            : undefined,
      slotLabel: `G${String(slot)}`,
      scoreLabel:
        summary === null ? null : `${String(summary.humanScore)}–${String(summary.opponentScore)}`,
      result: summary?.outcome ?? null,
      isNext,
      justPlayed: slot === input.justPlayedGameNumber,
      detailLabel: summary === null && slot <= through ? 'Played' : null,
    });
  }

  const { months, games, nextGame } = buildSeasonCalendarModel({
    entries,
    // Accepted-but-unloaded games (slot <= through) have no result yet, so the
    // next game is `through + 1`, not the first result-less slot.
    nextGameOf: (built) => (nextGameNumber === null ? null : (built[nextGameNumber - 1] ?? null)),
  });
  return { months, games, nextGame };
}
