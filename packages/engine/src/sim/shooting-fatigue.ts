import type { ShotZone, SimulationPlayer } from '@hoop-rush/data-contracts';

/**
 * Post-anchor shooting fatigue, registered on the fatigued player copies
 * that rotation-core produces (see `registerShootingFatigue` there).
 *
 * Anchored shooters draw most of their make probability from historical
 * anchors, so rating reductions alone barely move their tired legs —
 * a max-fatigue anchored 80-rated shooter previously lost ~0.1-2.0pp by
 * zone while an identical generated shooter lost ~0.7-6.7pp, and free
 * throws swung 7pp harder for generated players. The zone penalties
 * below are subtracted after the anchor calculation (in shooting.ts
 * component 5) identically for both populations; the rating-side
 * shooting drops in rotation-core were cut at the same time so combined
 * totals stay near the old generated curve instead of stacking.
 *
 * Magnitudes are deliberately forgiving. The eye-catching real split
 * (3P% ~36% in the first 25 minutes falling to 27.9% at 41-45 minutes,
 * ESPN/StatsCube) is confounded by shot difficulty and who is still
 * playing; back-to-back panel studies find roughly 1pp of eFG%, and
 * free-throw studies find no longer-term fatigue effect. Distance
 * exposes tired legs most, hence above-break threes carry the largest
 * penalty and short midrange the smallest.
 */
export const SHOOTING_FATIGUE_MAX_PENALTY: Readonly<Record<ShotZone, number>> = {
  rim: 0.026,
  shortMid: 0.013,
  longMid: 0.022,
  cornerThree: 0.022,
  aboveBreakThree: 0.035,
};

const fractionByPlayer = new WeakMap<SimulationPlayer, number>();

/** Mark a fatigued player copy with its fatigue penalty fraction (0..1). */
export function registerShootingFatigue(player: SimulationPlayer, fraction: number): void {
  if (fraction > 0) fractionByPlayer.set(player, Math.min(1, Math.max(0, fraction)));
}

/** Carry a source player's fatigue registration onto a derived copy. */
export function propagateShootingFatigue(source: SimulationPlayer, copy: SimulationPlayer): void {
  const fraction = fractionByPlayer.get(source);
  if (fraction !== undefined) fractionByPlayer.set(copy, fraction);
}

export function shootingFatigueFractionOf(player: SimulationPlayer): number {
  return fractionByPlayer.get(player) ?? 0;
}

/**
 * How much of a tired shooter's off-ball gravity (defensive attention his
 * reputation commands) exhaustion erodes, at maximum fatigue. Gravity is
 * keyed to the three-point rating, whose fatigue drop is now small (the
 * make-probability cost moved post-anchor), so without this fade exhausted
 * stars would keep warping defenses at full strength and bench depth
 * would stop mattering.
 *
 * Magnitude from sweeps against both fatigue gates: on the bench-depth
 * matchup (fresh 72-rated reserves vs exhausted 84-rated starters, 256
 * matched seeds) fade 0.15 loses, 0.25-0.30 are coin-flips, and 0.35+
 * wins ~141-112; on the four-quarter fade gate (stamina 0 vs 1, 50
 * games) only 0.45 clears the >3.0 late-margin gap (3.96; 0.35/0.40
 * measure 2.5-2.7). 0.45 is the lowest tested value passing both gates,
 * leaving an exhausted elite shooter ~51% of his fresh gravity threat.
 */
export const SHOOTING_GRAVITY_FATIGUE_FADE = 0.45;

/** Gravity/spacing multiplier for a player's registered fatigue (1 = fresh). */
export function fatigueGravityScale(player: SimulationPlayer): number {
  return 1 - SHOOTING_GRAVITY_FATIGUE_FADE * shootingFatigueFractionOf(player);
}

/** Make-probability points this player's fatigue removes in `zone`. */
export function shootingFatiguePenalty(player: SimulationPlayer, zone: ShotZone): number {
  const fraction = fractionByPlayer.get(player);
  return fraction === undefined ? 0 : fraction * (SHOOTING_FATIGUE_MAX_PENALTY[zone] ?? 0);
}
