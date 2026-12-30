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

export function seasonYearFromKey(seasonKey: string): number {
  const year = Number.parseInt(seasonKey.split('-')[0] ?? '', 10);
  return Number.isFinite(year) && year > 0 ? year : 2024;
}

export function seasonCalendarDate(startYear: number, dayOffset: number): Date {
  const date = new Date(Date.UTC(startYear, 9, 24));
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return date;
}

export function seasonCalendarDateFromKey(seasonKey: string, dayOffset: number): Date {
  return seasonCalendarDate(seasonYearFromKey(seasonKey), dayOffset);
}

export function formatSeasonShortDateFromDate(date: Date): string {
  return `${SEASON_MONTH_SHORT[date.getUTCMonth()] ?? 'Oct'} ${String(date.getUTCDate())}`;
}

export function formatSeasonShortDate(startYear: number, dayOffset: number): string {
  return formatSeasonShortDateFromDate(seasonCalendarDate(startYear, dayOffset));
}

export function formatSeasonMonthYearFromDate(date: Date): string {
  return `${SEASON_MONTH_LONG[date.getUTCMonth()] ?? 'October'} ${String(date.getUTCFullYear())}`;
}

export function formatSeasonMonthYear(startYear: number, dayOffset: number): string {
  return formatSeasonMonthYearFromDate(seasonCalendarDate(startYear, dayOffset));
}

export function seasonMonthKeyFromDate(date: Date): string {
  return `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function seasonMonthKey(startYear: number, dayOffset: number): string {
  return seasonMonthKeyFromDate(seasonCalendarDate(startYear, dayOffset));
}

export function parseSeasonMonthKey(monthKey: string): {
  readonly year: number;
  readonly monthIndex: number;
} {
  const [yearText = '2024', monthText = '01'] = monthKey.split('-');
  const year = Number.parseInt(yearText, 10) || 2024;
  const monthIndex = Math.min(11, Math.max(0, (Number.parseInt(monthText, 10) || 1) - 1));
  return { year, monthIndex };
}

export function seasonShortMonthForMonthKey(monthKey: string): string {
  return SEASON_MONTH_SHORT[parseSeasonMonthKey(monthKey).monthIndex] ?? 'Oct';
}

export function seasonMonthYearForMonthKey(monthKey: string): string {
  const { year, monthIndex } = parseSeasonMonthKey(monthKey);
  return `${SEASON_MONTH_LONG[monthIndex] ?? 'October'} ${String(year)}`;
}

export function seasonGameDayOffsetForSlot(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}
