/**
 * Shared season-calendar dates. Every league mode anchors its regular season
 * on opening night (Oct 24 UTC of the season start year) and counts forward
 * in day offsets, so month labels, short dates, and month keys cannot drift
 * between modes. Rewrite's slot spacing
 * (`slot * 3 - (slot % 11 === 0 ? 2 : 0)`, mirroring the engine schedule)
 * lives here too — this only mirrors the mapping for display; engine
 * outputs stay authoritative.
 */

export const SEASON_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const SEASON_MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Season start year from a season key ("1995-96" → 1995) or month key. */
export function seasonYearFromKey(seasonKey: string): number {
  const year = Number.parseInt(seasonKey.split('-')[0] ?? '', 10);
  return Number.isFinite(year) && year > 0 ? year : 2024;
}

/** Calendar date for a season day offset, anchored on Oct 24 UTC. */
export function seasonCalendarDate(startYear: number, dayOffset: number): Date {
  const date = new Date(Date.UTC(startYear, 9, 24));
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return date;
}

/** Calendar date from a season key ("1995-96") + day offset. */
export function seasonCalendarDateFromKey(seasonKey: string, dayOffset: number): Date {
  return seasonCalendarDate(seasonYearFromKey(seasonKey), dayOffset);
}

/** "Oct 22" for a calendar date. */
export function formatSeasonShortDateFromDate(date: Date): string {
  return `${SEASON_MONTH_SHORT[date.getUTCMonth()] ?? 'Oct'} ${String(date.getUTCDate())}`;
}

/** "Oct 22" for a season start year + day offset. */
export function formatSeasonShortDate(startYear: number, dayOffset: number): string {
  return formatSeasonShortDateFromDate(seasonCalendarDate(startYear, dayOffset));
}

/** "October 2024" for a calendar date. */
export function formatSeasonMonthYearFromDate(date: Date): string {
  return `${SEASON_MONTH_LONG[date.getUTCMonth()] ?? 'October'} ${String(date.getUTCFullYear())}`;
}

/** "October 2024" for a season start year + day offset. */
export function formatSeasonMonthYear(startYear: number, dayOffset: number): string {
  return formatSeasonMonthYearFromDate(seasonCalendarDate(startYear, dayOffset));
}

/** "Oct" for a calendar date. */
export function seasonShortMonthFromDate(date: Date): string {
  return SEASON_MONTH_SHORT[date.getUTCMonth()] ?? 'Oct';
}

/** `YYYY-MM` month key for a calendar date. */
export function seasonMonthKeyFromDate(date: Date): string {
  return `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** `YYYY-MM` month key for a season start year + day offset. */
export function seasonMonthKey(startYear: number, dayOffset: number): string {
  return seasonMonthKeyFromDate(seasonCalendarDate(startYear, dayOffset));
}

/** Parse a `YYYY-MM` month key into year and 0-based month index. */
export function parseSeasonMonthKey(monthKey: string): {
  readonly year: number;
  readonly monthIndex: number;
} {
  const [yearText = '2024', monthText = '01'] = monthKey.split('-');
  const year = Number.parseInt(yearText, 10) || 2024;
  const monthIndex = Math.min(11, Math.max(0, (Number.parseInt(monthText, 10) || 1) - 1));
  return { year, monthIndex };
}

/** Short month label ("Oct") for a `YYYY-MM` month key. */
export function seasonShortMonthForMonthKey(monthKey: string): string {
  return SEASON_MONTH_SHORT[parseSeasonMonthKey(monthKey).monthIndex] ?? 'Oct';
}

/** Month/year label ("October 2024") for a `YYYY-MM` month key. */
export function seasonMonthYearForMonthKey(monthKey: string): string {
  const { year, monthIndex } = parseSeasonMonthKey(monthKey);
  return `${SEASON_MONTH_LONG[monthIndex] ?? 'October'} ${String(year)}`;
}

/**
 * Day offset for a 1-based regular-season slot, matching Rewrite's engine
 * schedule: three days per slot, minus two on every eleventh slot.
 * Display-only mirror — never feed this back into simulation.
 */
export function seasonGameDayOffsetForSlot(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}
