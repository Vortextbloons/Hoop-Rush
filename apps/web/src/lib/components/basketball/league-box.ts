/** Normalized team box consumed by LeagueBoxScore. */
export interface LeagueBoxTeam<Row> {
  readonly teamId: string;
  readonly displayName: string;
  readonly points: number;
  readonly periods?: readonly number[];
  readonly footnotes?: readonly string[];
  readonly footer?: string | null;
  readonly participants?: readonly Row[];
}
