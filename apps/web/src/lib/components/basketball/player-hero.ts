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

/**
 * Rush Heat — the overall color system (single owner for every OVR ring/bar).
 *
 * Deliberately not the 2K metallic ladder (bronze → silver → gold → diamond):
 * the arc is a heat trail that warms as it sweeps. Hue walks cool → hot
 * (slate → frost → teal → emerald → signal lime → amber → Rush orange →
 * white-hot) while saturation and tip brightness climb, so "higher" still
 * reads at a glance in grayscale. The top tiers are anchored in Hoop Rush's
 * own brand tokens — broadcast lime `--bcast-signal` (#d4f536) sits at Star,
 * amber at Superstar, and the default-mode primary hsl(13 100% 62%) (#ff6a3d)
 * owns MVP Rush, ending in a near-white White Hot tip reserved for 95+.
 *
 * `from` is the dim tail where the arc starts (top), `to` the hot leading
 * edge, `tip` the near-white cap on the leading edge, and `solid` the vivid
 * mid used wherever a single paint color is required (SVG strokes, bars).
 */
export interface OverallTier {
  /** Lowest overall (inclusive) in this tier. */
  readonly min: number;
  readonly label: string;
  readonly from: string;
  readonly to: string;
  readonly tip: string;
  readonly solid: string;
}

export const OVERALL_TIERS: readonly OverallTier[] = [
  { min: 95, label: 'White Hot', from: '#ff7a1a', to: '#ffd34d', tip: '#ffffff', solid: '#ffdf6b' },
  { min: 90, label: 'MVP Rush', from: '#f04e23', to: '#ff9a3d', tip: '#ffe9d2', solid: '#ff6a3d' },
  { min: 85, label: 'Superstar', from: '#d97706', to: '#ffc93c', tip: '#fff3c9', solid: '#f5b82e' },
  { min: 80, label: 'Star', from: '#84cc16', to: '#e4ff54', tip: '#fbffd9', solid: '#d4f536' },
  { min: 75, label: 'Impact', from: '#0ea968', to: '#5ee89a', tip: '#d9ffd9', solid: '#4ade80' },
  { min: 70, label: 'Starter', from: '#0e9f92', to: '#3fe3cf', tip: '#cffff5', solid: '#22c8b6' },
  { min: 65, label: 'Rotation', from: '#2f6fbe', to: '#7cc4ff', tip: '#d6f0ff', solid: '#4ea1f2' },
  { min: 0, label: 'Deep Bench', from: '#5b6779', to: '#97a5bc', tip: '#c3cedf', solid: '#7d8ca3' },
];

export function overallTierFor(overall: number): OverallTier {
  const value = clampRating(overall);
  return OVERALL_TIERS.find((tier) => value >= tier.min) ?? OVERALL_TIERS[OVERALL_TIERS.length - 1]!;
}

/**
 * Overdrive — the animated crown above White Hot. Ratings of 99+ (and a
 * perfect 100 above all) get the molten rotation treatment in the rings;
 * at ~0.1–1% of players they are rare enough that motion reads as prestige,
 * never wallpaper. Single owner for the threshold so every ring agrees.
 */
export const OVERDRIVE_MIN_OVERALL = 99;

export function isOverdriveOverall(overall: number): boolean {
  return clampRating(overall) >= OVERDRIVE_MIN_OVERALL;
}

export function isPerfectOverall(overall: number): boolean {
  return clampRating(overall) >= 100;
}

/**
 * Deep Freeze — Overdrive's cold mirror. Ratings of 50 and below get the
 * frozen treatment in the rings: a slow backward creep (the heat trail
 * going in reverse) with a dimming, desaturating pulse toward slate,
 * like a player who is ice cold. Single owner for the threshold, same as
 * the overdrive helpers above.
 */
export const FREEZE_MAX_OVERALL = 50;

export function isFrozenOverall(overall: number): boolean {
  return clampRating(overall) <= FREEZE_MAX_OVERALL;
}

/** Vivid single-color paint for a rating (bars, SVG stroke fallbacks). */
export function overallRingColor(overall: number): string {
  return overallTierFor(overall).solid;
}

/** Tail → leading-edge CSS gradient for a rating (ring arcs, filled bars). */
export function overallRingGradient(overall: number): string {
  const tier = overallTierFor(overall);
  return `linear-gradient(90deg, ${tier.from} 0%, ${tier.to} 100%)`;
}

export function ratingBarColor(value: number): string {
  return overallRingColor(value);
}

/** Gradient form of {@link ratingBarColor} for filled rating bars. */
export function ratingBarGradient(value: number): string {
  return overallRingGradient(value);
}

export function formatHeightLabel(inches: number | null | undefined): string {
  if (inches === null || inches === undefined || !Number.isFinite(inches)) return '—';
  return `${String(Math.floor(inches / 12))}'${String(inches % 12)}"`;
}
