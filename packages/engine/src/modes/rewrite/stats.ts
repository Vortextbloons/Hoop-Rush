import { computeRewriteStandings, finishForLostRound, seriesNeededWins, seriesWinner } from './internal.ts';
import { rewriteHistoryTracker } from './stats-aggregates.ts';
import { rewriteFidelity, type RewriteFidelityResult } from './stats-fidelity.ts';

export type { RewritePlayerAggregate } from './stats-aggregates.ts';
export {
  rewriteHistoryTracker,
  rewriteLastTenRecord,
  rewriteLeaderboards,
  rewritePlayerAggregates,
  rewriteRosterStats,
  rewriteTeamStats,
  type RewriteHistoryTracker,
  type RewriteLeaderboardBoard,
  type RewriteLeaderboardEntry,
  type RewritePlayerAggregatesOptions,
  type RewriteRosterStats,
  type RewriteRosterStatsRow,
  type RewriteRosterStatsTotals,
  type RewriteStandingRow,
  type RewriteTeamStats,
} from './stats-aggregates.ts';
export {
  rewriteAwards,
  type RewriteAwardBoard,
  type RewriteAwardCandidate,
} from './stats-awards.ts';
export { rewriteFidelity, type RewriteFidelityResult } from './stats-fidelity.ts';
export {
  rewriteStoryMoments,
  type RewriteStoryKind,
  type RewriteStoryMoment,
} from './stats-moments.ts';export {
  computeRewriteStandings as rewriteStandings,
  finishForLostRound,
  seriesNeededWins as rewriteSeriesNeededWins,
  seriesWinner as rewriteSeriesWinner,
};
