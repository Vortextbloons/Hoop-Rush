export type CourtInnovationGameRule =
  'standard' | 'twenty-second-clock' | 'deep-four' | 'first-to-seven-overtime';
export const DEEP_FOUR_SPLIT = 0.2;
export const DEEP_FOUR_MAKE_SCALE = 0.75;
export const DEEP_FOUR_FT_MISS = 4;
export const TWENTY_SECOND_LATE_WINDOW = 4;
export const TWENTY_SECOND_LATE_PRESSURE = 0.1;
export function twentySecondClockPressure(shotClockRemaining: number): number {
  if (shotClockRemaining >= TWENTY_SECOND_LATE_WINDOW) return 1;
  const clamped = Math.max(0, shotClockRemaining);
  return 1 - TWENTY_SECOND_LATE_PRESSURE * (1 - clamped / TWENTY_SECOND_LATE_WINDOW);
}
