export interface PlayerHeroTag {
  readonly label: string;
  readonly tone?: 'neutral' | 'lime' | 'red';
}

export interface PlayerHeroVital {
  readonly label: string;
  readonly value: string;
}

export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function overallRingColor(overall: number): string {
  if (overall >= 90) return '#d4f536';
  if (overall >= 82) return '#4ade80';
  if (overall >= 74) return '#f5b82e';
  return '#94a3b8';
}

export function ratingBarColor(value: number): string {
  if (value >= 88) return '#d4f536';
  if (value >= 78) return '#22c55e';
  if (value >= 66) return '#f5b82e';
  return '#6b7280';
}

export function formatHeightLabel(inches: number | null | undefined): string {
  if (inches === null || inches === undefined || !Number.isFinite(inches)) return '—';
  return `${String(Math.floor(inches / 12))}'${String(inches % 12)}"`;
}
