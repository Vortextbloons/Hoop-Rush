export function percentOneDecimal(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
export function oneDecimal(value: number): string {
  return value.toFixed(1);
}
export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
}
export function ratioPct(made: number, attempted: number): string {
  return attempted === 0 ? '—' : percentOneDecimal(made / attempted);
}

export function trueShootingRate(
  points: number,
  fieldGoalsAttempted: number,
  freeThrowsAttempted: number,
): number | null {
  const denominator = 2 * (fieldGoalsAttempted + 0.44 * freeThrowsAttempted);
  return denominator <= 0 ? null : points / denominator;
}
export function trueShootingPct(
  points: number,
  fieldGoalsAttempted: number,
  freeThrowsAttempted: number,
): string {
  const rate = trueShootingRate(points, fieldGoalsAttempted, freeThrowsAttempted);
  return rate === null ? '—' : percentOneDecimal(rate);
}
export function usagePossessions(
  fieldGoalsAttempted: number,
  freeThrowsAttempted: number,
  turnovers: number,
): number {
  return fieldGoalsAttempted + 0.44 * freeThrowsAttempted + turnovers;
}
export function usagePct(playerPossessions: number, teamPossessions: number): string {
  return teamPossessions <= 0 ? '—' : percentOneDecimal(playerPossessions / teamPossessions);
}
export function usageSharePct(
  row: {
    readonly minutes: number;
    readonly fga: number;
    readonly fta: number;
    readonly turnovers: number;
  },
  teamRows: readonly {
    readonly minutes: number;
    readonly fga: number;
    readonly fta: number;
    readonly turnovers: number;
  }[],
): string {
  if (row.minutes <= 0) return '—';
  const teamMinutes = teamRows.reduce((sum, line) => sum + line.minutes, 0);
  const teamPossessions = teamRows.reduce(
    (sum, line) => sum + usagePossessions(line.fga, line.fta, line.turnovers),
    0,
  );
  if (teamMinutes <= 0 || teamPossessions <= 0) return '—';
  const playerPossessions = usagePossessions(row.fga, row.fta, row.turnovers);
  return percentOneDecimal(
    (playerPossessions * (teamMinutes / 5)) / (row.minutes * teamPossessions),
  );
}
export function perGameText(total: number, games: number): string {
  return oneDecimal(total / Math.max(1, games));
}
export function formatSigned(value: number, digits = 1): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}`;
}
export function formatMillions(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const rounded = Math.round(Math.abs(amount) / 100_000);
  const approximate = Math.abs(amount) !== rounded * 100_000 ? '~' : '';
  const text = (rounded / 10).toFixed(1).replace(/\.0$/, '');
  return `${approximate}${sign}$${text}M`;
}
export function recordLabel(wins: number, losses: number): string {
  return `${String(wins)}–${String(losses)}`;
}
export function formatAverage(total: number, games: number): string {
  return games <= 0 ? '—' : perGameText(total, games);
}
export function formatShootingPercentage(made: number, attempted: number): string {
  return ratioPct(made, attempted);
}
