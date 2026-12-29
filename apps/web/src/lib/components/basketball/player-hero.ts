import type { SimulationRatings } from '@hoop-rush/data-contracts';

/** One labelled rating bar in the player hero inspector. */
export interface PlayerHeroAttribute {
  readonly label: string;
  readonly value: number;
}

/** One stat tile in the hero's right rail. Tones map to broadcast signal colors. */
export interface PlayerHeroStat {
  readonly label: string;
  readonly value: string;
  readonly subValue?: string | null;
  readonly tone?: 'positive' | 'warning' | 'negative' | 'accent' | 'default';
}

/** Small status tag over the hero nameplate, e.g. ROOKIE / DEV FOCUS / OUT 3G. */
export interface PlayerHeroTag {
  readonly label: string;
  readonly tone?: 'neutral' | 'lime' | 'red';
}

/** One label/value vital under the nameplate, e.g. HT 6'8". */
export interface PlayerHeroVital {
  readonly label: string;
  readonly value: string;
}

export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Broadcast OVR ring color by tier. */
export function overallRingColor(overall: number): string {
  if (overall >= 90) return '#d4f536';
  if (overall >= 82) return '#4ade80';
  if (overall >= 74) return '#f5b82e';
  return '#94a3b8';
}

/** Attribute bar fill color by value. */
export function ratingBarColor(value: number): string {
  if (value >= 88) return '#d4f536';
  if (value >= 78) return '#22c55e';
  if (value >= 66) return '#f5b82e';
  return '#6b7280';
}

/** `82` inches -> `6'10"`. Null/unknown heights render as an em dash. */
export function formatHeightLabel(inches: number | null | undefined): string {
  if (inches === null || inches === undefined || !Number.isFinite(inches)) return '—';
  return `${String(Math.floor(inches / 12))}'${String(inches % 12)}"`;
}

/** The six headline attributes shown on the hero inspector, averaged and clamped. */
export function keyAttributesForRatings(ratings: SimulationRatings): PlayerHeroAttribute[] {
  const r = ratings;
  const groups: readonly (readonly [string, readonly number[]])[] = [
    ['Scoring', [r.insideScoring, r.closeShot, r.midrange, r.threePoint]],
    ['Playmaking', [r.passing, r.ballHandling, r.offensiveIq]],
    ['Perimeter D', [r.perimeterDefense]],
    ['Interior D', [r.interiorDefense, r.block]],
    ['Rebounding', [r.offensiveRebound, r.defensiveRebound]],
    ['Athleticism', [r.speed, r.strength, r.vertical]],
  ];
  return groups.map(([label, values]) => ({
    label,
    value: clampRating(values.reduce((sum, value) => sum + value, 0) / values.length),
  }));
}
