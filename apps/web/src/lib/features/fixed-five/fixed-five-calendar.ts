import type { FixedFiveWorkerResultEntry } from '@hoop-rush/data-contracts';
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

/**
 * The local player's season calendar for Fixed Five Season mode, folded from
 * the revealed entries (own lane plus the shared head-to-head games).
 */
export interface FixedFiveCalendarGame extends SeasonCalendarGame {
  readonly gameNumber: number;
  readonly monthKey: string;
}

export interface FixedFiveCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly FixedFiveCalendarGame[];
  readonly revealedCount: number;
  readonly nextGame: FixedFiveCalendarGame | null;
  readonly latestGame: FixedFiveCalendarGame | null;
}

export function buildFixedFiveCalendar(input: {
  readonly entries: readonly FixedFiveWorkerResultEntry[];
  readonly selfId: 'p1' | 'p2';
  readonly totalGames?: number;
  readonly seasonKey?: string;
}): FixedFiveCalendarModel {
  const totalGames = input.totalGames ?? 82;
  const seasonKey = input.seasonKey ?? '2024-25';
  const { selfId } = input;

  const byGameNumber = new Map<number, FixedFiveWorkerResultEntry>();
  for (const entry of input.entries) {
    if (entry.tag !== selfId && entry.tag !== 'h2h') continue;
    byGameNumber.set(entry.game.gameNumber, entry);
  }

  let nextGameNumber: number | null = null;
  for (let slot = 1; slot <= totalGames; slot += 1) {
    if (!byGameNumber.has(slot)) {
      nextGameNumber = slot;
      break;
    }
  }

  const games: FixedFiveCalendarGame[] = [];
  for (let slot = 1; slot <= totalGames; slot += 1) {
    const entry = byGameNumber.get(slot) ?? null;
    const date = seasonCalendarDateFromKey(seasonKey, seasonGameDayOffsetForSlot(slot));
    let opponentDisplayName = 'Opponent';
    let isHome: boolean | undefined;
    let scoreLabel: string | null = null;
    let result: 'win' | 'loss' | null = null;
    if (entry !== null) {
      const game = entry.game;
      const homeIsSelf = entry.tag === 'h2h' ? selfId === 'p1' : game.home.teamId === selfId;
      isHome = homeIsSelf;
      opponentDisplayName = homeIsSelf ? game.away.displayName : game.home.displayName;
      const selfWon =
        entry.tag === 'h2h'
          ? selfId === 'p1'
            ? game.winner === 'home'
            : game.winner === 'away'
          : game.winner === 'home';
      result = selfWon ? 'win' : 'loss';
      scoreLabel = homeIsSelf
        ? `${String(game.home.box.points)}–${String(game.away.box.points)}`
        : `${String(game.away.box.points)}–${String(game.home.box.points)}`;
    }
    games.push({
      key: `fixed-five-${String(slot)}`,
      gameNumber: slot,
      day: date.getUTCDate(),
      dateLabel: formatSeasonShortDateFromDate(date),
      monthKey: seasonMonthKeyFromDate(date),
      opponentDisplayName,
      isHome,
      slotLabel: `G${String(slot)}`,
      scoreLabel,
      result,
      isNext: slot === nextGameNumber,
    });
  }

  const latestGameNumber = Math.max(0, ...byGameNumber.keys());
  const revealed = games.filter((game) => game.result !== null);
  const latestGame = latestGameNumber > 0 ? (games[latestGameNumber - 1] ?? null) : null;
  const nextGame = games.find((game) => game.result === null) ?? null;

  return {
    months: buildSeasonMonths(
      games.map((game) => ({ monthKey: game.monthKey, result: game.result })),
    ),
    games,
    revealedCount: revealed.length,
    nextGame,
    latestGame,
  };
}
