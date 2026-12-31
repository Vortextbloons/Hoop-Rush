const fixedFormatters = new Map<number, Intl.NumberFormat>();
const compactFormatters = new Map<number, Intl.NumberFormat>();

function fixedFormatter(digits: number): Intl.NumberFormat {
  const fractionDigits = Math.max(0, Math.min(20, Math.trunc(digits)));
  let formatter = fixedFormatters.get(fractionDigits);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
      useGrouping: false,
    });
    fixedFormatters.set(fractionDigits, formatter);
  }
  return formatter;
}

/** Fixed-decimal number via one shared Intl formatter per precision. */
export function formatFixed(value: number, digits = 1): string {
  return fixedFormatter(digits).format(value);
}

/** Ratio (0–1) as a percent string, e.g. 0.452 → "45.2%". */
export function formatPercent(value: number, digits = 1): string {
  return `${formatFixed(value * 100, digits)}%`;
}

/** Compact count via Intl, e.g. 1250 → "1.3K", 185000 → "185K". */
export function formatCompact(value: number, maximumFractionDigits = 1): string {
  const fractionDigits = Math.max(0, Math.min(20, Math.trunc(maximumFractionDigits)));
  let formatter = compactFormatters.get(fractionDigits);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat('en-US', {
      notation: 'compact',
      minimumFractionDigits: 0,
      maximumFractionDigits: fractionDigits,
    });
    compactFormatters.set(fractionDigits, formatter);
  }
  return formatter.format(value);
}

const countFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Grouped integer via Intl, e.g. 12345 → "12,345". */
export function formatCount(value: number): string {
  return countFormatter.format(value);
}

export function percentOneDecimal(value: number): string {
  return formatPercent(value, 1);
}
export function oneDecimal(value: number): string {
  return formatFixed(value, 1);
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
export interface FormatSignedOptions {
  /** Sign shown when the magnitude rounds to zero (e.g. '±' or '+'). Default: unsigned zero. */
  readonly zeroSign?: string;
  /** Use ASCII '-' instead of '−' for negatives. */
  readonly asciiNegative?: boolean;
}

export function formatSigned(value: number, digits = 1, options: FormatSignedOptions = {}): string {
  const magnitude = formatFixed(Math.abs(value), digits);
  if (Number(magnitude) === 0) return `${options.zeroSign ?? ''}${magnitude}`;
  const sign = value < 0 ? (options.asciiNegative === true ? '-' : '−') : '+';
  return `${sign}${magnitude}`;
}
export function formatMillions(amount: number): string {
  if (!Number.isFinite(amount)) return '—';
  const sign = amount < 0 ? '-' : '';
  const rounded = Math.round(Math.abs(amount) / 100_000);
  if (amount !== 0 && rounded === 0)
    return Math.abs(amount) < 1 ? sign + '<$1' : sign + '$' + formatCount(Math.abs(amount));
  const approximate = Math.abs(amount) !== rounded * 100_000 ? '~' : '';
  const text = formatFixed(rounded / 10, 1).replace(/\.0$/, '');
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
