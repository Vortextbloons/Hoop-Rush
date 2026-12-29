import type { TeamIdentity } from '#lib/assets/shared-art.js';

/**
 * Mode-neutral view models for a season month calendar. A mode owner maps its
 * schedule into {@link SeasonCalendarGame}s (historical dates, results, and
 * next-game state stay with the owner); these helpers only know calendar
 * geometry — weekday alignment and trimming whole weeks with no games.
 */
export interface SeasonCalendarGame {
  /** Stable key, echoed back through `onSelectGame`. */
  readonly key: string;
  /** Day of the month, 1-based. Games outside the rendered month are ignored. */
  readonly day: number;
  /** Short date label shown on the tile/row, e.g. "Oct 22". */
  readonly dateLabel: string;
  readonly opponentDisplayName: string;
  /** Shared crest identity (historical lookup via `seasonKey`); omit for no crest. */
  readonly opponentTeam?: TeamIdentity | null;
  readonly seasonKey?: string | null;
  readonly isHome: boolean;
  /** Shown instead of the score on unplayed games, e.g. "G12". */
  readonly slotLabel?: string | null;
  /** Final score label for played games, e.g. "112–108". */
  readonly scoreLabel?: string | null;
  readonly result?: 'win' | 'loss' | null;
  readonly isNext?: boolean;
  readonly selected?: boolean;
  /** Highlighted as part of a sim-to-target span. */
  readonly inPreview?: boolean;
  /** Recently simulated: plays the tile pop animation once. */
  readonly justPlayed?: boolean;
  readonly disabled?: boolean;
  /** Secondary line on the compact row, e.g. a real-history record. */
  readonly detailLabel?: string | null;
}

export interface SeasonCalendarMonth {
  /** `YYYY-MM` key matched against `activeMonthKey`. */
  readonly key: string;
  readonly label: string;
  readonly shortLabel: string;
  /** Tab meta, e.g. "6–2" once games are played or "14G" before tip-off. */
  readonly meta?: string | null;
}

export interface SeasonCalendarEmptyCell {
  readonly kind: 'empty';
  readonly key: string;
}

export interface SeasonCalendarOffCell {
  readonly kind: 'off';
  readonly key: string;
  readonly day: number;
  readonly dateLabel: string;
  /** Optional owner-supplied explanation (practice/rest day) shown as a tooltip. */
  readonly title?: string | null;
}

export interface SeasonCalendarGameCell {
  readonly kind: 'game';
  readonly key: string;
  readonly day: number;
  /** First game's date label, kept at cell level for day headings. */
  readonly dateLabel: string;
  /** Every game that day, in input order (usually one). */
  readonly games: readonly SeasonCalendarGame[];
}

export type SeasonCalendarCell =
  SeasonCalendarEmptyCell | SeasonCalendarOffCell | SeasonCalendarGameCell;

export const SEASON_WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

/**
 * Builds one month of calendar cells for `monthKey` (`YYYY-MM`). Leading and
 * trailing cells pad the first/last week; whole weeks before the first game
 * and after the last game are trimmed (a month with no games renders in
 * full). Every game is kept: same-day games are grouped in the day's single
 * cell (`games`) so the cell count/geometry never changes.
 */
export function buildSeasonMonthCells(options: {
  readonly monthKey: string;
  readonly shortLabel: string;
  readonly games: readonly SeasonCalendarGame[];
  readonly offDayTitle?: (cell: { readonly day: number; readonly label: string }) => string | null;
}): SeasonCalendarCell[] {
  const [yearText = '2024', monthText = '01'] = options.monthKey.split('-');
  const year = Number.parseInt(yearText, 10) || 2024;
  const monthIndex = (Number.parseInt(monthText, 10) || 1) - 1;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const startWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();

  const byDay = new Map<number, SeasonCalendarGame[]>();
  for (const game of options.games) {
    if (game.day < 1 || game.day > daysInMonth) continue;
    const dayGames = byDay.get(game.day);
    if (dayGames) dayGames.push(game);
    else byDay.set(game.day, [game]);
  }

  const cells: SeasonCalendarCell[] = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push({ kind: 'empty', key: `pad-${String(i)}` });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${options.monthKey}-${String(day)}`;
    const dayGames = byDay.get(day);
    const firstGameOfDay = dayGames?.[0];
    if (firstGameOfDay !== undefined && dayGames !== undefined) {
      cells.push({
        kind: 'game',
        key,
        day,
        dateLabel: firstGameOfDay.dateLabel,
        games: dayGames,
      });
    } else {
      const label = `${options.shortLabel} ${String(day)}`;
      cells.push({
        kind: 'off',
        key,
        day,
        dateLabel: label,
        title: options.offDayTitle?.({ day, label }) ?? null,
      });
    }
  }
  const trailing = (7 - (cells.length % 7)) % 7;
  for (let i = 0; i < trailing; i += 1) {
    cells.push({ kind: 'empty', key: `trail-${String(i)}` });
  }

  const firstGame = cells.findIndex((cell) => cell.kind === 'game');
  if (firstGame < 0) return cells;
  let lastGame = cells.length - 1;
  while (cells[lastGame]?.kind !== 'game') lastGame -= 1;
  return cells.slice(Math.floor(firstGame / 7) * 7, (Math.floor(lastGame / 7) + 1) * 7);
}

/** Accessible name for a game tile/row. */
export function seasonGameAriaLabel(game: SeasonCalendarGame): string {
  const parts = [`${game.dateLabel}, ${game.isHome ? 'vs' : 'at'} ${game.opponentDisplayName}`];
  if (game.result !== null && game.result !== undefined) {
    parts.push(game.result === 'win' ? 'won' : 'lost');
    if (game.scoreLabel) parts.push(game.scoreLabel);
  } else if (game.isNext === true) {
    parts.push('next game');
  } else if (game.slotLabel) {
    parts.push(game.slotLabel);
  }
  return parts.join(' ');
}
