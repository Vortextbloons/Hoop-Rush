import { formatImpact } from '#lib/player-impact.js';
import type {
  PlayerProfileDevelopment,
  PlayerProfileDevelopmentRow,
} from './universe-player-profile.ts';

export type PlayerProfileChartKey =
  'overall' | 'two-way' | 'impact' | 'scoring' | 'shooting' | 'playmaking';

export type PlayerProfileChartScale = 'rating' | 'percent' | 'volume' | 'impact';

export interface PlayerProfileChartPoint {
  readonly seasonKey: string;
  readonly label: string;
  readonly value: number | null;
  readonly display: string;
  readonly isCurrent: boolean;
}

export interface PlayerProfileChartSeries {
  readonly key: string;
  readonly label: string;
  readonly color: string;
  readonly dashed: boolean;
  readonly fill: boolean;
  readonly points: readonly PlayerProfileChartPoint[];
  readonly latestDisplay: string | null;
}

export interface PlayerProfileCareerChart {
  readonly key: PlayerProfileChartKey;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly scale: PlayerProfileChartScale;
  readonly series: readonly PlayerProfileChartSeries[];
  readonly min: number;
  readonly max: number;
  readonly decimals: number;
  readonly suffix: string;
  readonly zeroLine: boolean;
  readonly emptyMessage: string;
  readonly note: string | null;
  readonly summary: string;
}

interface SeriesSpec {
  readonly key: string;
  readonly label: string;
  readonly color: string;
  readonly dashed?: boolean;
  readonly fill?: boolean;
  readonly valueOf: (row: PlayerProfileDevelopmentRow) => number | null;
  readonly displayOf?: (value: number) => string;
}

interface ChartSpec {
  readonly key: PlayerProfileChartKey;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly scale: PlayerProfileChartScale;
  readonly rows: readonly PlayerProfileDevelopmentRow[];
  readonly series: readonly SeriesSpec[];
  readonly decimals: number;
  readonly suffix: string;
  readonly zeroLine?: boolean;
  readonly emptyMessage: string;
  readonly note: string | null;
}

const COLORS = {
  gold: '#f7d989',
  potential: '#9ba7bc',
  lime: '#b6e85b',
  blue: '#74b9ff',
  orange: '#ff9b6a',
  teal: '#57d3c2',
  violet: '#c2a3ff',
} as const;

function shortSeasonLabel(seasonKey: string): string {
  return seasonKey.length > 5 ? seasonKey.slice(2) : seasonKey;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function pct100(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Math.round(value * 1000) / 10;
}

function scaleFor(
  values: readonly number[],
  scale: PlayerProfileChartScale,
): { readonly min: number; readonly max: number } {
  if (values.length === 0) return { min: 0, max: 1 };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (scale === 'rating') {
    const pad = Math.max(2, Math.round((hi - lo) * 0.2));
    const min = Math.max(0, Math.floor(lo - pad));
    const max = Math.min(100, Math.ceil(hi + pad));
    return { min, max: max > min ? max : Math.min(100, min + 1) };
  }
  if (scale === 'percent') {
    const pad = Math.max(5, Math.round((hi - lo) * 0.2));
    const min = Math.max(0, Math.floor((lo - pad) / 5) * 5);
    const max = Math.min(100, Math.ceil((hi + pad) / 5) * 5);
    if (max > min) return { min, max };
    const fallbackMin = Math.max(0, min - 5);
    const fallbackMax = Math.min(100, min + 5);
    return { min: fallbackMin, max: Math.max(fallbackMin + 1, fallbackMax) };
  }
  if (scale === 'impact') {
    const pad = Math.max(1, round1((hi - lo) * 0.2));
    const min = Math.floor((Math.min(0, lo) - pad) * 10) / 10;
    const max = Math.ceil((Math.max(0, hi) + pad) * 10) / 10;
    return max > min ? { min, max } : { min: min - 1, max: max + 1 };
  }
  const max = Math.max(1, Math.ceil(hi * 1.15 * 10) / 10);
  return { min: 0, max };
}

function statHistoryNote(rows: readonly PlayerProfileDevelopmentRow[]): string | null {
  const firstStatIndex = rows.findIndex((row) => row.stats !== null);
  if (firstStatIndex === -1) return null;
  const trackedRows = rows.filter((row) => row.stats !== null).length;
  if (firstStatIndex > 0) return 'Earlier seasons only carry ratings history.';
  if (trackedRows < 2)
    return 'Stats are tracked after each completed season — the trend builds from here.';
  return null;
}

function buildChart(spec: ChartSpec): PlayerProfileCareerChart {
  const series: PlayerProfileChartSeries[] = spec.series.map((seriesSpec) => {
    const points: PlayerProfileChartPoint[] = spec.rows.map((row) => {
      const raw = seriesSpec.valueOf(row);
      const value = raw === null || !Number.isFinite(raw) ? null : raw;
      const display =
        value === null
          ? '—'
          : seriesSpec.displayOf !== undefined
            ? seriesSpec.displayOf(value)
            : `${value.toFixed(spec.decimals)}${spec.suffix}`;
      return {
        seasonKey: row.seasonKey,
        label: shortSeasonLabel(row.seasonKey),
        value,
        display,
        isCurrent: row.isCurrent,
      };
    });
    let latestDisplay: string | null = null;
    for (let index = points.length - 1; index >= 0; index -= 1) {
      const point = points[index];
      if (point?.value !== null && point !== undefined) {
        latestDisplay = point.display;
        break;
      }
    }
    return {
      key: seriesSpec.key,
      label: seriesSpec.label,
      color: seriesSpec.color,
      dashed: seriesSpec.dashed === true,
      fill: seriesSpec.fill === true,
      points,
      latestDisplay,
    };
  });
  const values = series.flatMap((entry) =>
    entry.points.flatMap((point) => (point.value === null ? [] : [point.value])),
  );
  const scale = scaleFor(values, spec.scale);
  const summaryParts = series
    .map((entry) => {
      const valid = entry.points.filter((point) => point.value !== null);
      const first = valid[0];
      const last = valid.at(-1);
      if (first === undefined || last === undefined) return null;
      return `${entry.label} ${first.display} in ${first.seasonKey} to ${last.display} in ${last.seasonKey}`;
    })
    .filter((part): part is string => part !== null);
  const summary =
    summaryParts.length > 0
      ? `${spec.title}: ${summaryParts.join('; ')}.`
      : `${spec.title}: ${spec.emptyMessage}`;
  return {
    key: spec.key,
    title: spec.title,
    subtitle: spec.subtitle,
    description: spec.description,
    scale: spec.scale,
    series,
    min: scale.min,
    max: scale.max,
    decimals: spec.decimals,
    suffix: spec.suffix,
    zeroLine: spec.zeroLine === true,
    emptyMessage: spec.emptyMessage,
    note: spec.note,
    summary,
  };
}

/**
 * Builds every career chart shown on the Development tab, in display order.
 * Rating charts use the always-recorded snapshots; stat charts use the
 * per-season stat snapshots and degrade to empty/partial states on older
 * saves that only carry ratings history.
 */
export function playerProfileCareerChartsOf(
  development: PlayerProfileDevelopment,
): readonly PlayerProfileCareerChart[] {
  const rows = development.rows;
  const trendNote = rows.length < 2 ? 'Another season needed to draw a full trend.' : null;
  const statsNote = statHistoryNote(rows);

  return [
    buildChart({
      key: 'overall',
      title: 'Overall trajectory',
      subtitle: 'Overall rating against potential ceiling',
      description:
        'The headline arc: how the player’s overall rating has climbed, plateaued, or slipped against his ceiling. Use the subtabs for the detail charts behind the curve.',
      scale: 'rating',
      rows,
      decimals: 0,
      suffix: '',
      emptyMessage: 'No development history recorded yet.',
      note: trendNote,
      series: [
        {
          key: 'overall',
          label: 'Overall',
          color: COLORS.gold,
          fill: true,
          valueOf: (row) => row.overall,
          displayOf: (value) => `${Math.round(value)}`,
        },
        {
          key: 'potential',
          label: 'Potential',
          color: COLORS.potential,
          dashed: true,
          valueOf: (row) => row.potentialOverall,
          displayOf: (value) => `${Math.round(value)}`,
        },
      ],
    }),
    buildChart({
      key: 'impact',
      title: 'Impact',
      subtitle: 'All-in-one impact per 100 possessions',
      description:
        'All-in-one value added per 100 possessions versus an average rotation player. Positive impact leans on offense or defense — watch which side carries the growth.',
      scale: 'impact',
      rows,
      decimals: 1,
      suffix: '',
      zeroLine: true,
      emptyMessage: 'Impact is tracked from recorded games — no lineup sample yet.',
      note: statsNote,
      series: [
        {
          key: 'impact',
          label: 'Impact',
          color: COLORS.lime,
          valueOf: (row) => row.stats?.impact ?? null,
          displayOf: (value) => formatImpact(value),
        },
        {
          key: 'impact-offense',
          label: 'Offense',
          color: COLORS.orange,
          valueOf: (row) => row.stats?.impactOffense ?? null,
          displayOf: (value) => formatImpact(value),
        },
        {
          key: 'impact-defense',
          label: 'Defense',
          color: COLORS.blue,
          valueOf: (row) => row.stats?.impactDefense ?? null,
          displayOf: (value) => formatImpact(value),
        },
      ],
    }),
    buildChart({
      key: 'scoring',
      title: 'Scoring',
      subtitle: 'Points per game by season',
      description:
        'Points per game tracks role and shot volume together. A rising line usually means more minutes and a bigger offensive burden; a dip can signal a smaller role or aging.',
      scale: 'volume',
      rows,
      decimals: 1,
      suffix: '',
      emptyMessage: 'No scoring data recorded yet.',
      note: statsNote,
      series: [
        {
          key: 'points',
          label: 'PTS',
          color: COLORS.gold,
          fill: true,
          valueOf: (row) => row.stats?.pointsPerGame ?? null,
        },
      ],
    }),
    buildChart({
      key: 'shooting',
      title: 'Shooting',
      subtitle: 'True shooting, three-point and free-throw accuracy',
      description:
        'True shooting blends twos, threes, and free throws into one efficiency number. The 3P% and FT% lines show where the shot profile is improving as the career develops.',
      scale: 'percent',
      rows,
      decimals: 1,
      suffix: '%',
      emptyMessage: 'No shooting splits recorded yet.',
      note: statsNote,
      series: [
        {
          key: 'true-shooting',
          label: 'TS%',
          color: COLORS.lime,
          fill: true,
          valueOf: (row) => pct100(row.stats?.trueShootingPct),
        },
        {
          key: 'three-point',
          label: '3P%',
          color: COLORS.blue,
          valueOf: (row) => pct100(row.stats?.tpPct),
        },
        {
          key: 'free-throw',
          label: 'FT%',
          color: COLORS.violet,
          valueOf: (row) => pct100(row.stats?.ftPct),
        },
      ],
    }),
    buildChart({
      key: 'playmaking',
      title: 'Playmaking & rebounding',
      subtitle: 'Assists and rebounds per game',
      description:
        'Assists and rebounds per game show whether the player is growing into a creator, a glass presence, or both — the secondary production that shapes his role.',
      scale: 'volume',
      rows,
      decimals: 1,
      suffix: '',
      emptyMessage: 'No assist or rebound data recorded yet.',
      note: statsNote,
      series: [
        {
          key: 'assists',
          label: 'AST',
          color: COLORS.blue,
          fill: true,
          valueOf: (row) => row.stats?.assistsPerGame ?? null,
        },
        {
          key: 'rebounds',
          label: 'REB',
          color: COLORS.teal,
          valueOf: (row) => row.stats?.reboundsPerGame ?? null,
        },
      ],
    }),
    buildChart({
      key: 'two-way',
      title: 'Offense & defense',
      subtitle: 'Offense and defense rating by season',
      description:
        'Offense and defense ratings come from the same season-by-season snapshot as the overall curve — see which side of the floor is driving the rise or fall.',
      scale: 'rating',
      rows,
      decimals: 0,
      suffix: '',
      emptyMessage: 'No two-way rating history recorded yet.',
      note: trendNote,
      series: [
        {
          key: 'offense-rating',
          label: 'Offense',
          color: COLORS.orange,
          fill: true,
          valueOf: (row) => row.offense,
          displayOf: (value) => `${Math.round(value)}`,
        },
        {
          key: 'defense-rating',
          label: 'Defense',
          color: COLORS.blue,
          valueOf: (row) => row.defense,
          displayOf: (value) => `${Math.round(value)}`,
        },
      ],
    }),
  ];
}
