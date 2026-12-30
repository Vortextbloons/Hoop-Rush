export { evaluateRewriteAchievements } from './achievements.ts';
export {
  applyRewriteCoaching,
  computeRewriteMinutePlan,
  createRewriteRun,
  rewriteGameplanPreview,
  rewritePlayerIdentityFit,
} from './coaching.ts';
export { buildRewriteSchedule, rewritePlayoffDayOffset } from './schedule.ts';
export {
  advanceRewritePlayoffs,
  advanceRewriteRegular,
  rewriteNextUserFixture,
} from './simulate.ts';
export {
  rewriteAwards,
  rewriteFidelity,
  rewriteHistoryTracker,
  rewriteLastTenRecord,
  rewriteLeaderboards,
  rewritePlayerAggregates,
  rewriteRealVsSim,
  rewriteRosterStats,
  rewriteRunSummary,
  rewriteSeriesNeededWins,
  rewriteSeriesWinner,
  rewriteStandings,
  rewriteStoryMoments,
  rewriteTeamStats,
} from './stats.ts';
export type { RewriteRosterStatsRow } from './stats.ts';
export {
  buildStorySparkReport,
  detectStorySparks,
  type StorySparkDetectorOptions,
} from './story-sparks.ts';
