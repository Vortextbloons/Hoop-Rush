export const COUNTING_STAT_FIELDS = [
  'points',
  'rebounds',
  'offRebounds',
  'defRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const;

export type CountingStatField = (typeof COUNTING_STAT_FIELDS)[number];
export type CountingStats = Readonly<Record<CountingStatField, number>>;
export type MutableCountingStats = Record<CountingStatField, number>;

function statMap(valueOf: (field: CountingStatField) => number): MutableCountingStats {
  return Object.fromEntries(
    COUNTING_STAT_FIELDS.map((field) => [field, valueOf(field)]),
  ) as unknown as MutableCountingStats;
}

export function emptyCountingStats(): MutableCountingStats {
  return statMap(() => 0);
}

export function countingStatsOf(source: CountingStats): MutableCountingStats {
  return statMap((field) => source[field]);
}

export function sumCountingStats(left: CountingStats, right: CountingStats): MutableCountingStats {
  return statMap((field) => left[field] + right[field]);
}

export function addCountingStats(target: MutableCountingStats, source: CountingStats): void {
  for (const field of COUNTING_STAT_FIELDS) target[field] += source[field];
}
