import type { TeamIdentity } from '#lib/assets/shared-art.js';
import {
  seasonMonthYearForMonthKey,
  seasonShortMonthForMonthKey,
} from '#lib/season-calendar-dates.js';

/**
 * Mode-neutral view models for a season month calendar. A mode owner maps its
 * schedule into {@link SeasonCalendarGame}s (historical dates, results, and
 * next-game state stay with the owner); these helpers only know calendar
 * geometry — weekday alignment, month bucketing, and trimming whole weeks
 * with no games.
 */
export interface SeasonCalendarGame {
  /** Stable key, echoed back through `onSelectGame`. */
  readonly key: string;
  /** `YYYY-MM` bucket this game belongs to. Required by the continuous calendar. */
  readonly monthKey?: string | null;
  /** Day of the month, 1-based. Games outside the rendered month are ignored. */
  readonly day: number;
  /** Short date label shown on the tile/row, e.g. "Oct 22". */
  readonly dateLabel: string;
  readonly opponentDisplayName: string;
  /** Shared crest identity (historical lookup via `seasonKey`); omit for no crest. */
  readonly opponentTeam?: TeamIdentity | null;
  readonly seasonKey?: string | null;
  /**
   * Venue from the featured team's perspective. Omit (or null) for neutral
   * fixtures with no home/away (e.g. a Challenge bracket): no HOME/AWAY
   * tint, no "vs"/"@" prefix.
   */
  readonly isHome?: boolean | null;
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
  /** `YYYY-MM` key matched against each game's `monthKey`. */
  readonly key: string;
  readonly label: string;
  readonly shortLabel: string;
  /** Month meta, e.g. "6–2" once games are played or "14G" before tip-off. */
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

/** One rendered month inside the continuous season calendar. */
export interface SeasonCalendarSection {
  readonly month: SeasonCalendarMonth;
  readonly cells: readonly SeasonCalendarCell[];
}

export const SEASON_WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

/** Venue bucket for styling/aria: neutral fixtures carry no home/away tint. */
export type SeasonGameVenue = 'home' | 'away' | 'neutral';

export function seasonGameVenue(game: Pick<SeasonCalendarGame, 'isHome'>): SeasonGameVenue {
  if (game.isHome === true) return 'home';
  if (game.isHome === false) return 'away';
  return 'neutral';
}

/** "HOME" / "AWAY" badge text, or null for neutral fixtures. */
export function seasonGameVenueLabel(game: Pick<SeasonCalendarGame, 'isHome'>): string | null {
  const venue = seasonGameVenue(game);
  return venue === 'home' ? 'HOME' : venue === 'away' ? 'AWAY' : null;
}

/** Opponent prefix: "vs" at home, "@" away, "" for neutral fixtures. */
export function seasonGameOpponentPrefix(game: Pick<SeasonCalendarGame, 'isHome'>): string {
  const venue = seasonGameVenue(game);
  return venue === 'home' ? 'vs' : venue === 'away' ? '@' : '';
}

export interface SeasonMonthBucketInput {
  /** `YYYY-MM` bucket key. */
  readonly monthKey: string;
  /** Full label ("October 2024"); derived from `monthKey` when omitted. */
  readonly monthLabel?: string | null;
  /** Short label ("Oct"); derived from `monthKey` when omitted. */
  readonly monthShortLabel?: string | null;
  /** Result for played games; drives the month's W–L meta. */
  readonly result?: 'win' | 'loss' | null;
}

/**
 * Buckets schedule entries into month view models in first-appearance order.
 * Meta is "W–L" once any game in the month is played, otherwise the month's
 * game count ("14G"). Labels derive from the `YYYY-MM` key unless the entry
 * supplies its own.
 */
export function buildSeasonMonths(
  entries: readonly SeasonMonthBucketInput[],
): SeasonCalendarMonth[] {
  const seen = new Map<
    string,
    { month: SeasonCalendarMonth; count: number; wins: number; losses: number }
  >();
  for (const entry of entries) {
    let bucket = seen.get(entry.monthKey);
    if (bucket === undefined) {
      const label = entry.monthLabel ?? seasonMonthYearForMonthKey(entry.monthKey);
      bucket = {
        month: {
          key: entry.monthKey,
          label,
          shortLabel:
            entry.monthShortLabel ??
            label.split(' ')[0]?.slice(0, 3) ??
            seasonShortMonthForMonthKey(entry.monthKey),
          meta: null,
        },
        count: 0,
        wins: 0,
        losses: 0,
      };
      seen.set(entry.monthKey, bucket);
    }
    bucket.count += 1;
    if (entry.result === 'win') bucket.wins += 1;
    else if (entry.result === 'loss') bucket.losses += 1;
  }
  return [...seen.values()].map(({ month, count, wins, losses }) => ({
    ...month,
    meta: wins + losses > 0 ? `${String(wins)}–${String(losses)}` : `${String(count)}G`,
  }));
}

/** One header metric on the season sim surface (record, seed, date…). */
export interface SeasonSimMetric {
  readonly label: string;
  readonly value: string;
}

/** Latest simulated result shown on the live sim status line. */
export interface SeasonSimLatestResult {
  readonly won: boolean;
  /** Opponent label, e.g. "BOS" or "vs BOS". */
  readonly label: string;
  /** Score from the featured team's perspective, e.g. "112–108". */
  readonly scoreLabel?: string | null;
}

/**
 * One-line live sim status, e.g.
 * "SIMULATING · Game 12 of 82 · 7–4 · vs BOS 112–108".
 * Returns null when nothing is simulating and no explicit line is given.
 */
export function formatSeasonSimStatus(options: {
  readonly simulating: boolean;
  readonly statusLabel?: string | null;
  readonly recordLabel?: string | null;
  readonly latest?: SeasonSimLatestResult | null;
  readonly explicitLine?: string | null;
}): string | null {
  if (options.explicitLine) return options.explicitLine;
  if (!options.simulating) return null;
  const parts: string[] = ['SIMULATING'];
  if (options.statusLabel) parts.push(options.statusLabel);
  if (options.recordLabel) parts.push(options.recordLabel);
  if (options.latest) {
    const score = options.latest.scoreLabel ? ` ${options.latest.scoreLabel}` : '';
    parts.push(`${options.latest.won ? 'W' : 'L'} ${options.latest.label}${score}`);
  }
  return parts.join(' · ');
}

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

/**
 * Builds every month of the season as one continuous calendar. Each game is
 * bucketed by its `monthKey`; months without a matching game still render in
 * full so the calendar geometry never collapses.
 */
export function buildSeasonCalendarSections(options: {
  readonly months: readonly SeasonCalendarMonth[];
  readonly games: readonly SeasonCalendarGame[];
  readonly offDayTitle?: (cell: {
    readonly monthKey: string;
    readonly day: number;
    readonly label: string;
  }) => string | null;
}): SeasonCalendarSection[] {
  const gamesByMonth = new Map<string, SeasonCalendarGame[]>();
  for (const game of options.games) {
    if (!game.monthKey) continue;
    const list = gamesByMonth.get(game.monthKey);
    if (list) list.push(game);
    else gamesByMonth.set(game.monthKey, [game]);
  }
  const { offDayTitle } = options;
  return options.months.map((month) => ({
    month,
    cells: buildSeasonMonthCells({
      monthKey: month.key,
      shortLabel: month.shortLabel,
      games: gamesByMonth.get(month.key) ?? [],
      offDayTitle: offDayTitle
        ? ({ day, label }) => offDayTitle({ monthKey: month.key, day, label })
        : undefined,
    }),
  }));
}

/** Accessible name for a game tile/row. */
export function seasonGameAriaLabel(game: SeasonCalendarGame): string {
  const prefix = seasonGameOpponentPrefix(game);
  const ariaPrefix = prefix === '@' ? 'at' : prefix;
  const venuePart =
    ariaPrefix === '' ? game.opponentDisplayName : `${ariaPrefix} ${game.opponentDisplayName}`;
  const parts = [`${game.dateLabel}, ${venuePart}`];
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
