import type { TeamIdentity } from '#lib/assets/shared-art.js';
import {
  formatSeasonShortDateFromDate,
  seasonMonthKeyFromDate,
  seasonMonthYearForMonthKey,
  seasonShortMonthForMonthKey,
} from '#lib/season-calendar-dates.js';

/**
 * Mode-neutral view models for a continuous season calendar. A mode owner maps
 * its schedule into {@link SeasonCalendarGame}s (historical dates, results,
 * and next-game state stay with the owner); these helpers only know calendar
 * geometry — weekday alignment and one unbroken week grid across all months.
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

export interface SeasonCalendarOffCell {
  readonly kind: 'off';
  readonly key: string;
  /** `YYYY-MM` month this day belongs to. */
  readonly monthKey: string;
  readonly day: number;
  readonly dateLabel: string;
  /** Optional owner-supplied explanation (practice/rest day) shown as a tooltip. */
  readonly title?: string | null;
}

export interface SeasonCalendarGameCell {
  readonly kind: 'game';
  readonly key: string;
  /** `YYYY-MM` month this day belongs to. */
  readonly monthKey: string;
  readonly day: number;
  /** First game's date label, kept at cell level for day headings. */
  readonly dateLabel: string;
  /** Every game that day, in input order (usually one). */
  readonly games: readonly SeasonCalendarGame[];
}

export type SeasonCalendarCell = SeasonCalendarOffCell | SeasonCalendarGameCell;

/** One continuous board of calendar cells spanning the whole season. */
export interface SeasonCalendarBoard {
  readonly cells: readonly SeasonCalendarCell[];
  /** First rendered cell key for each requested month (month key → cell key). */
  readonly monthAnchors: Readonly<Record<string, string>>;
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

/**
 * One schedule entry before calendar geometry is applied: the mode owner
 * supplies the display `date` plus every mode-neutral game field it can, and
 * any extra mode-specific fields ride along untouched (they are carried onto
 * the built game verbatim). `day`/`dateLabel`/`monthKey` are derived here so
 * they cannot drift between modes.
 */
export interface SeasonCalendarEntryDraft {
  readonly date: Date;
  readonly key: string;
  readonly opponentDisplayName: string;
  readonly opponentTeam?: TeamIdentity | null;
  readonly seasonKey?: string | null;
  readonly isHome?: boolean | null;
  readonly slotLabel?: string | null;
  readonly scoreLabel?: string | null;
  readonly result?: 'win' | 'loss' | null;
  readonly isNext?: boolean;
  readonly selected?: boolean;
  readonly inPreview?: boolean;
  readonly justPlayed?: boolean;
  readonly disabled?: boolean;
  readonly detailLabel?: string | null;
}

/** A built calendar game: its entry fields plus the derived calendar geometry. */
export type SeasonCalendarBuiltGame<TEntry extends SeasonCalendarEntryDraft> = Omit<
  TEntry,
  'date'
> & {
  readonly day: number;
  readonly dateLabel: string;
  readonly monthKey: string;
};

export interface SeasonCalendarModel<TGame extends SeasonCalendarGame = SeasonCalendarGame> {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly TGame[];
  /** First unplayed game unless `nextGameOf` overrides it. */
  readonly nextGame: TGame | null;
  /** Last played game unless `latestGameOf` overrides it. */
  readonly latestGame: TGame | null;
}

/**
 * Shared tail of every mode's season-calendar mapper: derives each game's
 * `day`/`dateLabel`/`monthKey` from its date, buckets months via
 * {@link buildSeasonMonths}, and resolves the next/latest games. Owners only
 * supply per-game facts (opponent, score, result, venue, mode extras); pass
 * `nextGameOf`/`latestGameOf` only when the default (first unplayed / last
 * played) does not match the mode's rule.
 */
export function buildSeasonCalendarModel<TEntry extends SeasonCalendarEntryDraft>(input: {
  readonly entries: readonly TEntry[];
  readonly nextGameOf?: (
    games: readonly SeasonCalendarBuiltGame<TEntry>[],
  ) => SeasonCalendarBuiltGame<TEntry> | null | undefined;
  readonly latestGameOf?: (
    games: readonly SeasonCalendarBuiltGame<TEntry>[],
  ) => SeasonCalendarBuiltGame<TEntry> | null | undefined;
}): SeasonCalendarModel<SeasonCalendarBuiltGame<TEntry>> {
  const games: SeasonCalendarBuiltGame<TEntry>[] = input.entries.map((entry) => {
    const { date, ...rest } = entry;
    return {
      ...rest,
      day: date.getUTCDate(),
      dateLabel: formatSeasonShortDateFromDate(date),
      monthKey: seasonMonthKeyFromDate(date),
    };
  });
  const months = buildSeasonMonths(
    games.map((game) => ({ monthKey: game.monthKey, result: game.result })),
  );
  const resolvedNext = input.nextGameOf?.(games);
  const nextGame =
    resolvedNext === undefined
      ? (games.find((game) => game.result === null || game.result === undefined) ?? null)
      : resolvedNext;
  const resolvedLatest = input.latestGameOf?.(games);
  const latestGame =
    resolvedLatest === undefined
      ? ([...games]
          .reverse()
          .find((game) => game.result !== null && game.result !== undefined) ?? null)
      : resolvedLatest;
  return { months, games, nextGame, latestGame };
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

const MS_PER_DAY = 86_400_000;

function parseMonthKeyStrict(monthKey: string): { year: number; monthIndex: number } | null {
  const match = /^(\d{4})-(\d{1,2})$/.exec(monthKey);
  if (match === null) return null;
  const year = Number.parseInt(match[1] ?? '', 10);
  const month = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isFinite(year) || month < 1 || month > 12) return null;
  return { year, monthIndex: month - 1 };
}

function utcDate(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day));
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

function utcMonthKey(date: Date): string {
  return `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Builds the whole season as one continuous calendar board: every date from
 * the Sunday of the first game's week through the Saturday of the last game's
 * week appears in a single seven-column grid, flowing across month boundaries
 * without per-month resets or padding. Each month's first rendered day is
 * recorded in `monthAnchors` so the UI can still jump between months.
 */
export function buildSeasonCalendarBoard(options: {
  readonly months: readonly SeasonCalendarMonth[];
  readonly games: readonly SeasonCalendarGame[];
  readonly offDayTitle?: (cell: {
    readonly monthKey: string;
    readonly day: number;
    readonly label: string;
  }) => string | null;
}): SeasonCalendarBoard {
  const shortLabelByMonth = new Map(options.months.map((month) => [month.key, month.shortLabel]));

  const gamesByDate = new Map<string, SeasonCalendarGame[]>();
  let firstDate: Date | null = null;
  let lastDate: Date | null = null;
  for (const game of options.games) {
    if (game.monthKey === null || game.monthKey === undefined) continue;
    const parsed = parseMonthKeyStrict(game.monthKey);
    if (parsed === null) continue;
    const daysInMonth = utcDate(parsed.year, parsed.monthIndex + 1, 0).getUTCDate();
    if (!Number.isInteger(game.day) || game.day < 1 || game.day > daysInMonth) continue;
    const date = utcDate(parsed.year, parsed.monthIndex, game.day);
    const key = `${game.monthKey}-${String(game.day)}`;
    const list = gamesByDate.get(key);
    if (list) list.push(game);
    else gamesByDate.set(key, [game]);
    if (firstDate === null || date.getTime() < firstDate.getTime()) firstDate = date;
    if (lastDate === null || date.getTime() > lastDate.getTime()) lastDate = date;
  }

  if (firstDate === null || lastDate === null) {
    for (const month of options.months) {
      const parsed = parseMonthKeyStrict(month.key);
      if (parsed === null) continue;
      const monthStart = utcDate(parsed.year, parsed.monthIndex, 1);
      const monthEnd = utcDate(parsed.year, parsed.monthIndex + 1, 0);
      if (firstDate === null || monthStart.getTime() < firstDate.getTime()) firstDate = monthStart;
      if (lastDate === null || monthEnd.getTime() > lastDate.getTime()) lastDate = monthEnd;
    }
  }

  if (firstDate === null || lastDate === null) return { cells: [], monthAnchors: {} };

  const rangeStart = addUtcDays(firstDate, -firstDate.getUTCDay());
  const rangeEnd = addUtcDays(lastDate, 6 - lastDate.getUTCDay());
  const cells: SeasonCalendarCell[] = [];
  for (
    let cursor = rangeStart;
    cursor.getTime() <= rangeEnd.getTime();
    cursor = addUtcDays(cursor, 1)
  ) {
    const monthKey = utcMonthKey(cursor);
    const day = cursor.getUTCDate();
    const key = `${monthKey}-${String(day)}`;
    const games = gamesByDate.get(key);
    if (games !== undefined) {
      const firstGame = games[0];
      cells.push({
        kind: 'game',
        key,
        monthKey,
        day,
        dateLabel:
          firstGame?.dateLabel ??
          `${shortLabelByMonth.get(monthKey) ?? seasonShortMonthForMonthKey(monthKey)} ${String(day)}`,
        games,
      });
    } else {
      const label = `${shortLabelByMonth.get(monthKey) ?? seasonShortMonthForMonthKey(monthKey)} ${String(day)}`;
      cells.push({
        kind: 'off',
        key,
        monthKey,
        day,
        dateLabel: label,
        title: options.offDayTitle?.({ monthKey, day, label }) ?? null,
      });
    }
  }

  const requestedMonths = new Set(options.months.map((month) => month.key));
  const monthAnchors: Record<string, string> = {};
  for (const cell of cells) {
    if (!requestedMonths.has(cell.monthKey) || monthAnchors[cell.monthKey] !== undefined) continue;
    monthAnchors[cell.monthKey] = cell.key;
  }

  return { cells, monthAnchors };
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
