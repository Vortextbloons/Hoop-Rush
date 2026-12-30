import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
import {
  computeRewriteStandings,
  finishForLostRound,
  seriesNeededWins,
  seriesWinner,
} from './internal.ts';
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
export {
  rewriteFidelity,
  rewriteRealVsSim,
  type RewriteFidelityResult,
  type RewriteRealVsSim,
  type RewriteRealVsSimRow,
} from './stats-fidelity.ts';
export {
  rewriteStoryMoments,
  type RewriteStoryKind,
  type RewriteStoryMoment,
} from './stats-moments.ts';

export interface RewriteRunSummaryResult {
  runId: string;
  scenarioId: RewriteScenario['id'];
  status: RewriteRunState['status'];
  wins: number;
  losses: number;
  playoffFinish: RewriteFidelityResult['playoffFinish'];
  champion: boolean;
  grade: RewriteFidelityResult['grade'];
  directiveMet: boolean;
  revisionist: boolean;
  stamp: RewriteFidelityResult['stamp'];
  winsPaceLabel: string;
}

export function rewriteRunSummary(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteRunSummaryResult {
  const fidelity = rewriteFidelity(state, scenario);
  const tracker = rewriteHistoryTracker(state, scenario);
  return {
    runId: state.runId,
    scenarioId: scenario.id,
    status: state.status,
    wins: fidelity.wins,
    losses: fidelity.losses,
    playoffFinish: fidelity.playoffFinish,
    champion: fidelity.champion,
    grade: fidelity.grade,
    directiveMet: fidelity.directiveMet,
    revisionist: fidelity.revisionist,
    stamp: fidelity.stamp,
    winsPaceLabel: tracker.paceLabel,
  };
}

export {
  computeRewriteStandings as rewriteStandings,
  finishForLostRound,
  seriesNeededWins as rewriteSeriesNeededWins,
  seriesWinner as rewriteSeriesWinner,
};
