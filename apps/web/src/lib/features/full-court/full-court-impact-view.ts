import type { FullCourtImpactRow } from '@hoop-rush/engine';

/** Read-only presentation model for the Full Court impact index. */
export interface ImpactFactorView {
  readonly key: string;
  readonly label: string;
  /** 0..100 league percentile; 50 is an average player. */
  readonly percentile: number;
  /** Signed points-per-100 versus league average, for the readable callout. */
  readonly delta: number;
}

export interface FullCourtImpactView {
  readonly playerId: string;
  readonly displayName: string;
  readonly games: number;
  readonly possessions: number;
  readonly sampleMet: boolean;
  /** Composite 0..100 impact score. */
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
  readonly twoWay: number;
  readonly context: number;
  /** Percentile of the composite score among qualified players. */
  readonly percentile: number;
  readonly factors: readonly ImpactFactorView[];
  /** Per-game net rating for the form sparkline. */
  readonly form: readonly number[];
  readonly summary: string;
}

export function fullCourtImpactView(row: FullCourtImpactRow): FullCourtImpactView {
  return {
    playerId: row.player.playerId,
    displayName: row.player.displayName,
    games: row.games,
    possessions: row.possessions,
    sampleMet: row.sampleMet,
    index: row.index,
    offense: row.offense,
    defense: row.defense,
    twoWay: row.twoWay,
    context: row.context,
    percentile: row.index,
    factors: row.factors.map((factor) => ({
      key: factor.key,
      label: factor.label,
      percentile: factor.percentile,
      delta: factor.delta,
    })),
    form: row.form,
    summary: row.summary,
  };
}

export function impactTone(value: number): 'positive' | 'negative' | 'neutral' {
  if (value >= 60) return 'positive';
  if (value <= 40) return 'negative';
  return 'neutral';
}
