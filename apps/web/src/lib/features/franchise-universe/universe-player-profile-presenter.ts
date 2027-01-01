import type {
  UniverseCareerEventKind,
  UniverseDevelopmentStats,
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { buildUniverseDevelopmentStats, universeRegularStatsRows } from '@hoop-rush/engine';
import { formatSigned } from '#lib/format.js';
import { formatImpact } from '#lib/player-impact.js';
import { seasonLineOf } from './universe-league.ts';
import {
  playerProfileDeltaLabel,
  previousSeasonKeyOf,
  type PlayerProfileDevelopment,
  type PlayerProfileDevelopmentRow,
  type PlayerProfileRatingGroup,
} from './universe-player-profile.ts';
import type { PlayerProfileCareerChart, PlayerProfileChartKey, PlayerProfileChartPoint } from './universe-profile-charts.ts';

export type PlayerProfileDevelopmentView = 'overview' | PlayerProfileChartKey;

export interface PlayerProfileOverviewTile {
  readonly key: 'two-way' | 'impact' | 'scoring' | 'shooting';
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly tone: 'positive' | 'negative' | 'neutral';
  readonly cta: string;
}

export interface PlayerProfileSeriesTrend {
  readonly latest: PlayerProfileChartPoint;
  readonly delta: number | null;
  readonly first: PlayerProfileChartPoint;
}

export type PlayerProfilePatienceTone = 'default' | 'positive' | 'warning' | 'negative';

export function playerProfileDemandStageLine(demandStage: UniversePlayer['demandStage']): string | null {
  switch (demandStage) {
    case 'formal-demand':
      return 'Formal trade demand — his patience sits in the market band.';
    case 'press-leak':
      return 'Press leak — the frustration is going public.';
    case 'role-pushback':
      return 'Pushing back on his role and minutes.';
    case 'grumbling':
      return 'Grumbling — the mood is sliding.';
    default:
      return null;
  }
}

export function playerProfilePatienceTone(patience: number | null): PlayerProfilePatienceTone {
  if (patience === null) return 'default';
  if (patience >= 65) return 'positive';
  if (patience >= 45) return 'warning';
  return 'negative';
}

export function playerProfileRatingColumnsOf(
  groups: readonly PlayerProfileRatingGroup[],
): readonly [readonly PlayerProfileRatingGroup[], readonly PlayerProfileRatingGroup[]] {
  return [
    groups.filter(
      (group) => group.key === 'scoring' || group.key === 'shot-profile' || group.key === 'finishing' || group.key === 'playmaking',
    ),
    groups.filter((group) => group.key === 'defense' || group.key === 'rebounding' || group.key === 'athleticism'),
  ];
}

export function playerProfileCurrentDevelopmentStatsOf(
  state: UniverseState,
  playerId: UniversePlayer['playerId'],
  impactRow: { readonly index: number; readonly offense: number; readonly defense: number } | null,
): UniverseDevelopmentStats | null {
  return buildUniverseDevelopmentStats(seasonLineOf(universeRegularStatsRows(state), playerId), impactRow);
}

export function playerProfilePriorSeasonStatsOf(
  seasonKey: string,
  priorRegularStats: readonly UniversePlayerSeasonStats[] | undefined,
  playerId: UniversePlayer['playerId'],
): Map<string, UniverseDevelopmentStats> {
  const empty = new Map<string, UniverseDevelopmentStats>();
  const priorKey = previousSeasonKeyOf(seasonKey);
  if (priorKey === null) return empty;
  const priorLine = priorRegularStats?.find((row) => row.playerId === playerId) ?? null;
  const snapshot = buildUniverseDevelopmentStats(priorLine, null);
  return snapshot === null ? empty : new Map([[priorKey, snapshot]]);
}

export function playerProfileMentorNameOf(
  players: readonly Pick<UniversePlayer, 'teamId' | 'playerId' | 'age' | 'summaryRatings' | 'displayName'>[],
  player: Pick<UniversePlayer, 'teamId' | 'playerId'>,
): string | null {
  return (
    players.find(
      (entry) =>
        entry.teamId === player.teamId && entry.playerId !== player.playerId && entry.age >= 30 && entry.summaryRatings.overallRating >= 80,
    )?.displayName ?? null
  );
}

export function playerProfileDetailChartOf(
  charts: readonly PlayerProfileCareerChart[],
  view: PlayerProfileDevelopmentView,
): PlayerProfileCareerChart | null {
  if (view === 'overview') return null;
  return charts.find((chart) => chart.key === view) ?? null;
}

export function playerProfileSeriesTrendOf(
  chart: PlayerProfileCareerChart | undefined,
  seriesKey: string,
): PlayerProfileSeriesTrend | null {
  if (chart === undefined) return null;
  const series = chart.series.find((entry) => entry.key === seriesKey) ?? chart.series[0];
  if (series === undefined) return null;
  const valid = series.points.filter((point) => point.value !== null);
  const first = valid[0];
  const latest = valid.at(-1);
  if (first === undefined || latest === undefined) return null;
  const delta = first !== latest && first.value !== null && latest.value !== null ? latest.value - first.value : null;
  return { latest, delta, first };
}

export function playerProfileSignedDeltaText(value: number, decimals: number, suffix = ''): string {
  return `${formatSigned(value, decimals, { zeroSign: '±' })}${suffix}`;
}

export function playerProfileTrendTone(delta: number | null, neutralBand = 0.05): 'positive' | 'negative' | 'neutral' {
  if (delta === null) return 'neutral';
  if (delta > neutralBand) return 'positive';
  if (delta < -neutralBand) return 'negative';
  return 'neutral';
}

export function playerProfileOverviewTilesOf(
  development: PlayerProfileDevelopment,
  careerCharts: readonly PlayerProfileCareerChart[],
): readonly PlayerProfileOverviewTile[] {
  const impactTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'impact'),
    'impact',
  );
  const scoringTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'scoring'),
    'points',
  );
  const shootingTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'shooting'),
    'true-shooting',
  );
  const latestRow: PlayerProfileDevelopmentRow | undefined = development.rows.at(-1);
  const overallTone = playerProfileTrendTone(development.totalDelta, 0);
  const impactTone = playerProfileTrendTone(impactTrend?.delta ?? null);
  const scoringTone = playerProfileTrendTone(scoringTrend?.delta ?? null);
  const shootingTone = playerProfileTrendTone(shootingTrend?.delta ?? null);
  return [
    {
      key: 'two-way',
      label: 'Overall',
      value: latestRow === undefined ? '—' : String(latestRow.overall),
      detail:
        development.totalDelta !== null && development.firstSeasonKey !== null
          ? `${playerProfileDeltaLabel(development.totalDelta)} since ${development.firstSeasonKey}`
          : 'Baseline season',
      tone: overallTone,
      cta: 'Two-way split',
    },
    {
      key: 'impact',
      label: 'Impact',
      value: impactTrend?.latest.display ?? '—',
      detail:
        impactTrend === null
          ? 'No lineup sample yet'
          : impactTrend.delta !== null
            ? `${formatImpact(impactTrend.delta)} since ${impactTrend.first.seasonKey}`
            : `Tracked from ${impactTrend.latest.seasonKey}`,
      tone: impactTone,
      cta: 'Open impact chart',
    },
    {
      key: 'scoring',
      label: 'Scoring',
      value: scoringTrend?.latest.display ?? '—',
      detail:
        scoringTrend === null
          ? 'No scoring data yet'
          : scoringTrend.delta !== null
            ? `PPG · ${playerProfileSignedDeltaText(scoringTrend.delta, 1)} since ${scoringTrend.first.seasonKey}`
            : `PPG · tracked from ${scoringTrend.latest.seasonKey}`,
      tone: scoringTone,
      cta: 'Open scoring chart',
    },
    {
      key: 'shooting',
      label: 'Shooting',
      value: shootingTrend?.latest.display ?? '—',
      detail:
        shootingTrend === null
          ? 'No shooting data yet'
          : shootingTrend.delta !== null
            ? `TS% · ${playerProfileSignedDeltaText(shootingTrend.delta, 1, ' pts')} since ${shootingTrend.first.seasonKey}`
            : `TS% · tracked from ${shootingTrend.latest.seasonKey}`,
      tone: shootingTone,
      cta: 'Open shooting chart',
    },
  ];
}

export interface PlayerCareerMemoryLine {
  readonly seasonKey: string;
  readonly kind: UniverseCareerEventKind;
  readonly kindLabel: string;
  readonly summary: string;
}

const CAREER_EVENT_LABELS: Readonly<Record<UniverseCareerEventKind, string>> = {
  drafted: 'Drafted',
  traded: 'Traded',
  signed: 'Signed',
  waived: 'Waived',
  champion: 'Champion',
  'major-injury': 'Major injury',
  'promise-kept': 'Promise kept',
  'promise-broken': 'Promise unfulfilled',
  'promise-concluded': 'Commitment concluded',
};

/** Remembered career beats (newest first) recorded by the engine during this run. */
export function playerProfileCareerMemoryOf(player: UniversePlayer): readonly PlayerCareerMemoryLine[] {
  return [...(player.careerEvents ?? [])]
    .reverse()
    .map((event) => ({ seasonKey: event.seasonKey, kind: event.kind, kindLabel: CAREER_EVENT_LABELS[event.kind], summary: event.summary }));
}

/**
 * What this player currently values most, derived from age/contract/
 * mood facts � the priorities that explain extension, demand, and
 * free-agency behavior around the league.
 */
export function playerProfilePriorityOf(player: UniversePlayer): string | null {
  if (player.demandStage === 'formal-demand') return 'Fresh start � wants a new home';
  if (player.age >= 33) return 'Ring chase in the late-career window';
  const gap = Math.round(player.potentialOverall) - Math.round(player.summaryRatings.overallRating);
  if (player.age <= 23 && gap >= 6) return 'Development minutes over everything right now';
  if (player.contract.yearsRemaining === 1 && !player.contract.rookieScale && player.starPatience < 45) {
    return 'May test the market this summer';
  }
  if (player.contract.birdRights && player.contract.yearsRemaining <= 2 && player.starPatience >= 70) {
    return 'Stability has value � the extension path is warm';
  }
  if (player.age >= 30 && player.summaryRatings.overallRating >= 78) return 'Winning now is the priority';
  return null;
}
