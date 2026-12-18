/** Normalized current-series view shared by the league postseason screens. */
export interface LeagueSeriesGame {
  readonly gameId: string;
  readonly ordinal: number;
  readonly userHome: boolean;
  readonly won: boolean;
  readonly userPoints: number | null;
  readonly opponentPoints: number | null;
  /** Small flag such as an overtime or forfeit marker, when one applies. */
  readonly flagLabel?: string | null;
}

export interface LeagueSeriesView {
  readonly roundLabel: string;
  readonly statusLabel: string;
  readonly active: boolean;
  readonly highTeamId: string;
  readonly lowTeamId: string;
  readonly highWins: number;
  readonly lowWins: number;
  readonly games: readonly LeagueSeriesGame[];
}
