import {
  REBUILD_RUSH_GRADE_TITLES,
  rebuildRushGradeForScore,
  type RebuildRushChallengeState,
  type RebuildRushGradingCategoryDefinition,
  type RebuildRushResult,
  type RebuildRushResultBonus,
  type RebuildRushScoringCategory,
  type RebuildRushSnapshot,
  type RebuildRushTimelineEntry,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { clamp, round1 } from '../../util.ts';
import { rebuildRushDraftedPlayerSummary } from './evaluation.ts';

function money(millions: number): string {
  return `$${millions.toFixed(1)}M`;
}

function bestPlayoffRun(timeline: readonly RebuildRushTimelineEntry[]): { score: number; label: string; seasonKey: string | null } {
  const scoreOf = (entry: RebuildRushTimelineEntry): number => {
    if (entry.champion || entry.playoffFinish === 'champion') return 1;
    switch (entry.playoffFinish) {
      case 'finals':
        return 0.88;
      case 'conference-finals':
        return 0.7;
      case 'semifinals':
        return 0.4;
      case 'first-round':
        return 0.15;
      default:
        return 0;
    }
  };
  let best: RebuildRushTimelineEntry | null = null;
  let bestScore = -1;
  for (const entry of timeline) {
    const score = scoreOf(entry);
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  if (best === null) return { score: 0, label: 'no playoff run', seasonKey: null };
  return {
    score: bestScore,
    label: best.champion || best.playoffFinish === 'champion' ? 'NBA championship' : best.playoffFinish.replaceAll('-', ' '),
    seasonKey: best.seasonKey,
  };
}

interface MetricResult {
  readonly points: number;
  readonly detail: string;
}

function metricSpeed(
  maxPoints: number,
  seasonsTaken: number,
  speedCurve: { readonly eliteSeason: number; readonly zeroSeason: number },
): MetricResult {
  if (seasonsTaken <= speedCurve.eliteSeason) {
    return {
      points: maxPoints,
      detail: `Completed in ${String(seasonsTaken)} season(s) — at or better than the ${String(speedCurve.eliteSeason)}-season elite benchmark.`,
    };
  }
  if (seasonsTaken >= speedCurve.zeroSeason) {
    return {
      points: 0,
      detail: `Completed in ${String(seasonsTaken)} seasons — past the ${String(speedCurve.zeroSeason)}-season scoring curve (no deadline; completion still counts).`,
    };
  }
  const ratio = (speedCurve.zeroSeason - seasonsTaken) / (speedCurve.zeroSeason - speedCurve.eliteSeason);
  const points = round1(maxPoints * clamp(ratio, 0, 1));
  return {
    points,
    detail: `${String(seasonsTaken)} seasons vs. ${String(speedCurve.eliteSeason)}-season elite benchmark (${String(round1(ratio * 100))}% of the speed curve).`,
  };
}

function metricTeamPerformance(maxPoints: number, timeline: readonly RebuildRushTimelineEntry[]): MetricResult {
  const bestWins = Math.max(0, ...timeline.map((entry) => entry.wins));
  const winScore = clamp(bestWins / 60, 0, 1);
  const run = bestPlayoffRun(timeline);
  const points = round1(maxPoints * (0.5 * winScore + 0.5 * run.score));
  return {
    points,
    detail: `Best regular season ${String(bestWins)} wins (60+ earns full win credit) · best playoff run: ${run.label}${run.seasonKey ? ` (${run.seasonKey})` : ''}.`,
  };
}

function metricDraftDevelopment(maxPoints: number, state: UniverseState): MetricResult {
  const drafted = rebuildRushDraftedPlayerSummary(state);
  const developmentScore = clamp((drafted.bestOverall - 60) / 25, 0, 1);
  const pipelineScore = clamp(drafted.rotationCount / 3, 0, 1);
  const points = round1(maxPoints * (0.6 * developmentScore + 0.4 * pipelineScore));
  return {
    points,
    detail:
      drafted.bestName === null
        ? 'No drafted players yet — draft and develop a young core.'
        : `Best drafted player ${drafted.bestName} at ${String(drafted.bestOverall)} OVR (85+ earns full development credit) · ${String(drafted.rotationCount)} drafted 70+ OVR player(s) on roster (3 earns full pipeline credit).`,
  };
}

function metricFinancialRecovery(maxPoints: number, timeline: readonly RebuildRushTimelineEntry[]): MetricResult {
  const belowTax = timeline.filter((entry) => entry.belowTax);
  if (belowTax.length === 0) {
    return { points: 0, detail: 'No season finished below the luxury-tax threshold.' };
  }
  const best = [...belowTax].sort((a, b) => a.payrollDollars - b.payrollDollars)[0]!;
  const basePoints = round1(maxPoints * 0.4);
  const reliefSpan = Math.max(1, best.taxLineDollars - best.salaryCapDollars);
  const reliefRatio = clamp((best.taxLineDollars - best.payrollDollars) / reliefSpan, 0, 1);
  const points = round1(basePoints + maxPoints * 0.6 * reliefRatio);
  return {
    points,
    detail: `Below-tax season in ${best.seasonKey} at ${money(best.payrollDollars / 1_000_000)} payroll vs. ${money(best.taxLineDollars / 1_000_000)} tax line and ${money(best.salaryCapDollars / 1_000_000)} cap — ${String(round1(reliefRatio * 100))}% of the relief curve to the cap line.`,
  };
}

function metricDraftPickCapital(maxPoints: number, after: RebuildRushSnapshot): MetricResult {
  const count = after.firstRoundPickCount;
  const points = round1(maxPoints * clamp(count / 5, 0, 1));
  return {
    points,
    detail: `${String(count)} first-round pick(s) owned in the next five drafts (3 meets the objective; 5 earns full credit).`,
  };
}

function metricPlayoffRun(maxPoints: number, timeline: readonly RebuildRushTimelineEntry[]): MetricResult {
  const run = bestPlayoffRun(timeline);
  const points = round1(maxPoints * clamp(run.score, 0, 1));
  return { points, detail: `Best playoff run: ${run.label}${run.seasonKey ? ` (${run.seasonKey})` : ''} (champion = full credit).` };
}

function metricRosterBalanceRebounding(
  maxPoints: number,
  timeline: readonly RebuildRushTimelineEntry[],
  after: RebuildRushSnapshot,
): MetricResult {
  const ranked = timeline.filter((entry) => entry.reboundingRank !== null);
  const bestRank = ranked.length === 0 ? 30 : Math.min(...ranked.map((entry) => entry.reboundingRank ?? 30));
  const rankScore = clamp((30 - bestRank) / 25, 0, 1);
  const tallCount = after.roster.filter((player) => (player.heightInches ?? 0) >= 78).length;
  const balanceScore = clamp(tallCount / 4, 0, 1);
  const points = round1(maxPoints * (0.6 * rankScore + 0.4 * balanceScore));
  return {
    points,
    detail: `Best team rebounding rank #${String(bestRank)} (top 5 earns full rank credit) · ${String(tallCount)} player(s) 6'6\" or taller on the final roster (4 earns full balance credit).`,
  };
}

function metricBonuses(maxPoints: number, bonuses: readonly RebuildRushResultBonus[]): MetricResult {
  const earned = bonuses.filter((bonus) => bonus.earned);
  const points = round1(
    clamp(
      earned.reduce((sum, bonus) => sum + bonus.points, 0),
      0,
      maxPoints,
    ),
  );
  return {
    points,
    detail: `Earned ${String(earned.length)} of ${String(bonuses.length)} bonus achievement(s) (${String(points)} / ${String(maxPoints)} pts).`,
  };
}

function evaluateCategory(input: {
  readonly category: RebuildRushGradingCategoryDefinition;
  readonly state: UniverseState;
  readonly seasonsTaken: number;
  readonly timeline: readonly RebuildRushTimelineEntry[];
  readonly after: RebuildRushSnapshot;
  readonly bonuses: readonly RebuildRushResultBonus[];
  readonly speedCurve: { readonly eliteSeason: number; readonly zeroSeason: number };
}): RebuildRushScoringCategory {
  const { category } = input;
  let metric: MetricResult;
  switch (category.metric) {
    case 'speed':
      metric = metricSpeed(category.maxPoints, input.seasonsTaken, input.speedCurve);
      break;
    case 'team-performance':
      metric = metricTeamPerformance(category.maxPoints, input.timeline);
      break;
    case 'draft-development':
      metric = metricDraftDevelopment(category.maxPoints, input.state);
      break;
    case 'financial-recovery':
      metric = metricFinancialRecovery(category.maxPoints, input.timeline);
      break;
    case 'draft-pick-capital':
      metric = metricDraftPickCapital(category.maxPoints, input.after);
      break;
    case 'playoff-run':
      metric = metricPlayoffRun(category.maxPoints, input.timeline);
      break;
    case 'roster-balance-rebounding':
      metric = metricRosterBalanceRebounding(category.maxPoints, input.timeline, input.after);
      break;
    case 'bonuses':
      metric = metricBonuses(category.maxPoints, input.bonuses);
      break;
  }
  return {
    id: category.id,
    label: category.label,
    metric: category.metric,
    maxPoints: category.maxPoints,
    points: round1(clamp(metric.points, 0, category.maxPoints)),
    detail: metric.detail.slice(0, 320),
  };
}

export function liveRebuildRushSpeedScore(input: {
  readonly definition: {
    readonly speedCurve: { readonly eliteSeason: number; readonly zeroSeason: number };
    readonly grading: { readonly categories: readonly RebuildRushGradingCategoryDefinition[] };
  };
  readonly seasonsTaken: number;
}): { readonly points: number; readonly maxPoints: number } {
  const category = input.definition.grading.categories.find((entry) => entry.metric === 'speed');
  if (category === undefined) return { points: 0, maxPoints: 0 };
  return { points: metricSpeed(category.maxPoints, input.seasonsTaken, input.definition.speedCurve).points, maxPoints: category.maxPoints };
}

export function buildRebuildRushResult(input: {
  readonly state: UniverseState;
  readonly definition: {
    readonly id: RebuildRushResult['scenarioId'];
    readonly contentVersion: number;
    readonly speedCurve: { readonly eliteSeason: number; readonly zeroSeason: number };
    readonly grading: { readonly categories: readonly RebuildRushGradingCategoryDefinition[] };
    readonly bonuses: readonly { readonly id: string; readonly label: string }[];
  };
  readonly challenge: RebuildRushChallengeState;
  readonly timeline: readonly RebuildRushTimelineEntry[];
  readonly seasonsTaken: number;
  readonly after: RebuildRushSnapshot;
}): RebuildRushResult {
  const { state, definition, challenge, timeline, seasonsTaken, after } = input;
  const labelsById = new Map(definition.bonuses.map((bonus) => [bonus.id, bonus.label]));
  const bonusResults: RebuildRushResultBonus[] = challenge.bonuses.map((bonus) => ({
    id: bonus.id,
    label: labelsById.get(bonus.id) ?? bonus.id,
    points: bonus.earned ? bonus.points : 0,
    earned: bonus.earned,
    status: bonus.earned ? 'earned' : (bonus.status ?? 'unmet'),
    detail: bonus.detail,
  }));
  const categories = definition.grading.categories.map((category) =>
    evaluateCategory({ category, state, seasonsTaken, timeline, after, bonuses: bonusResults, speedCurve: definition.speedCurve }),
  );
  const score = round1(
    clamp(
      categories.reduce((sum, category) => sum + category.points, 0),
      0,
      100,
    ),
  );
  const grade = rebuildRushGradeForScore(score);
  const highlights: string[] = [];
  const bestSeason = [...timeline].sort((a, b) => b.wins - a.wins || a.losses - b.losses)[0];
  if (bestSeason !== undefined) highlights.push(`Best season: ${bestSeason.seasonKey} — ${bestSeason.headline}.`);
  const championSeason = timeline.find((entry) => entry.champion);
  if (championSeason !== undefined) highlights.push(`Championship raised in ${championSeason.seasonKey}.`);
  for (const bonus of bonusResults.filter((entry) => entry.earned)) {
    highlights.push(`Bonus earned — ${bonus.label}: ${bonus.detail}`);
  }
  if (highlights.length < 8)
    highlights.push(
      `Completed in ${String(seasonsTaken)} season(s) at ${score.toFixed(1)} / 100 (${grade} — ${REBUILD_RUSH_GRADE_TITLES[grade]}).`,
    );
  return {
    scenarioId: definition.id,
    contentVersion: definition.contentVersion,
    grade,
    score,
    gradeTitle: REBUILD_RUSH_GRADE_TITLES[grade],
    completedSeasonKey: state.seasonKey,
    completedSeasonYear: state.seasonYear,
    seasonsTaken,
    categories,
    bonuses: bonusResults,
    objectives: [...challenge.objectives],
    timeline: timeline.map((entry) => ({ ...entry })),
    before: challenge.baseline,
    after,
    highlights: highlights.slice(0, 8).map((line) => line.slice(0, 240)),
  };
}
