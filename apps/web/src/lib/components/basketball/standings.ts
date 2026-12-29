export interface StandingsTableRow {
  readonly teamId: string;
  readonly displayName: string;
  readonly abbreviation?: string;
  readonly wins: number;
  readonly losses: number;
  readonly pointDifferential: number;
  readonly seed: number;
  readonly qualified: boolean;
}

export type StandingsColumnTone = 'positive' | 'negative' | 'muted' | 'accent' | 'foreground';

/** Optional mode-specific column (win%, games back, streak, real-history delta, …) appended after Diff. */
export interface StandingsExtraColumn<Row extends StandingsTableRow = StandingsTableRow> {
  readonly key: string;
  readonly label: string;
  readonly value: (row: Row) => string | number;
  readonly align?: 'left' | 'center' | 'right';
  readonly hideBelow?: 'sm' | 'md';
  readonly tone?: (row: Row) => StandingsColumnTone | undefined;
  readonly cellClass?: string;
}
