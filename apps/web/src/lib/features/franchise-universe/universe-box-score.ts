import type { FranchiseUniverseTeam, UniverseGameBoxScoreLine } from '@hoop-rush/data-contracts';

export interface UniverseBoxScoreModalPayload {
  readonly awayTeam: FranchiseUniverseTeam;
  readonly homeTeam: FranchiseUniverseTeam;
  readonly awayPoints: number;
  readonly homePoints: number;
  readonly overtimePeriods: number;
  readonly gameLabel: string;
  readonly boxScore: readonly UniverseGameBoxScoreLine[] | null;
}
