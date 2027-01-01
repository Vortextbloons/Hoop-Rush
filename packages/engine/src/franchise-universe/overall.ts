import {
  rawSummaryRatingsOfRatings,
  summaryRatingsOfRatings,
  type SimulationRatings,
  type SimulationTendencies,
  type UniverseOverallReview,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { trueShootingAttempts } from '../basketball/statistics/metrics.ts';
import { universeRegularStatsRows } from './awards.ts';
import { buildUniverseLeagueImpact } from './impact.ts';
import { clamp, compareIds } from './util.ts';

export type PositionGroup = 'G' | 'F' | 'C';

export function positionGroupForPlayable(positions: readonly string[]): PositionGroup {
  if (positions.includes('C')) return 'C';
  if (positions.includes('PG') || positions.includes('SG')) return 'G';
  return 'F';
}

export interface AbilitySummary {
  readonly overall: number;
  readonly offense: number;
  readonly defense: number;
}

/**
 * Ability-only evaluation on the displayed overall scale, derived from the
 * player's detailed ratings. The raw skill score is calibrated against the
 * catalog's overall scale so imported and generated players share one scale.
 */
export function abilitySummaryFor(input: {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly positions: readonly string[];
}): AbilitySummary {
  const group = positionGroupForPlayable(input.positions);
  const summary = summaryRatingsOfRatings(input.ratings, input.tendencies, undefined, group);
  return {
    overall: clamp(Math.round(summary.overallRating), 0, 100),
    offense: clamp(Math.round(summary.offenseRating), 0, 100),
    defense: clamp(Math.round(summary.defenseRating), 0, 100),
  };
}

export function rawSkillSummaryFor(input: {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly positions: readonly string[];
}): { overall: number; offense: number; defense: number } {
  const raw = rawSummaryRatingsOfRatings(input.ratings, input.tendencies, undefined, positionGroupForPlayable(input.positions));
  return { overall: raw.overallRating, offense: raw.offenseRating, defense: raw.defenseRating };
}

/** Convert a raw skill-score delta to displayed overall points (an approximation for display/calibration). */

/**
 * Performance evaluation: what overall would this box-score production
 * justify? Built from scoring volume + efficiency over league-average TS,
 * creation, rebounding, stocks and ball security. Anchors are tuned so:
 * 32/7/7 on elite efficiency ≈ 97-98, 25/10/10 ≈ 95-96, 28/5/5 average
 * efficiency/poor defense ≈ 88-90, 20/5/4 elite defense ≈ 87-89,
 * 14/10/2 elite rim protection ≈ 85-87.
 *
 * Production is graded per-36 minutes, not per-game: a sixth man producing
 * elite rates in 24 MPG is graded on rate quality, while sample confidence
 * (games × minutes) shrinks the blend toward ability in
 * `evaluateUniverseOverall` — minutes never act as a downward floor here.
 * The scale is clamped so tiny-minute cameos can't extrapolate without
 * bound, and sustaining efficiency at heavy starter minutes earns a small
 * load bonus (+0 at ≤30 MPG scaling to +2 at 38+) gated by true shooting.
 * Assist credit tapers past ~6 APG (per-36) and turnovers are charged in
 * full, so assist volume alone can't inflate past true impact.
 */
/** Raw performance value before anchor mapping (league-relative normalization input). */
export function performanceValueOf(stats: UniversePlayerSeasonStats | undefined): number | null {
  if (stats === undefined || stats.gamesPlayed <= 0) return null;
  const involvement = stats.fga + stats.fta + stats.assists + stats.rebounds + stats.steals + stats.blocks + stats.turnovers;
  if (involvement <= 0) return null;
  const games = stats.gamesPlayed;
  const mpg = stats.seconds > 0 ? stats.seconds / 60 / games : 0;
  // Sub-16-MPG cameos get a dampened extrapolation: garbage-time rates
  // shrink back toward the raw per-game line instead of scaling a full
  // 36-minute season out of a handful of minutes.
  const rawScale = mpg > 0 ? clamp(36 / mpg, 0.78, 2.4) : 1;
  const scale = mpg > 0 && mpg < 16 ? 1 + (rawScale - 1) * 0.7 : rawScale;
  const ppg = (stats.points / games) * scale;
  const fga = (stats.fga / games) * scale;
  const fta = (stats.fta / games) * scale;
  const tsa = trueShootingAttempts(fga, fta);
  const efficiencyAboveAverage = tsa > 1e-9 ? ppg - 2 * 0.56 * tsa : 0;
  const apg = (stats.assists / games) * scale;
  const assistCredit = apg <= 6 ? apg : 6 + (apg - 6) * 0.42;
  const rpg = (stats.rebounds / games) * scale;
  const spg = (stats.steals / games) * scale;
  const bpg = (stats.blocks / games) * scale;
  const tov = (stats.turnovers / games) * scale;
  return 0.6 * ppg + 0.4 * efficiencyAboveAverage + 0.8 * assistCredit + 0.18 * rpg + 1.2 * spg + 1.5 * bpg - 0.6 * tov;
}

export interface LeaguePerformanceContext {
  readonly meanValue: number;
  readonly sdValue: number;
}

/**
 * Reference league distribution for relative grading: a league-season whose
 * qualified population matches these moments grades identically to the
 * absolute anchors; hotter league-wide environments (more PPG/pace for
 * everyone) no longer lift every performance grade together.
 */
const PERFORMANCE_LEAGUE_MEAN = 13;
const PERFORMANCE_LEAGUE_SD = 6.5;

/** League mean/SD of raw performance values over qualified (≥20 GP) rows. */
export function leaguePerformanceContextOf(rows: Iterable<UniversePlayerSeasonStats>): LeaguePerformanceContext | undefined {
  const values: number[] = [];
  for (const row of rows) {
    if (row.gamesPlayed < 20) continue;
    const value = performanceValueOf(row);
    if (value !== null) values.push(value);
  }
  if (values.length < 30) return undefined;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
  const sd = Math.sqrt(variance);
  return sd > 0 ? { meanValue: mean, sdValue: sd } : undefined;
}

export function performanceOverallOf(
  stats: UniversePlayerSeasonStats | undefined,
  leagueContext?: LeaguePerformanceContext,
): number | null {
  const rawValue = performanceValueOf(stats);
  if (rawValue === null || stats === undefined) return null;
  let value = rawValue;
  if (leagueContext !== undefined) {
    const z = clamp((rawValue - leagueContext.meanValue) / leagueContext.sdValue, -3, 3.5);
    value = PERFORMANCE_LEAGUE_MEAN + z * PERFORMANCE_LEAGUE_SD;
  }
  const baseOverall = interpolateAnchors(PERFORMANCE_ANCHORS, value);
  const games = stats.gamesPlayed;
  const mpg = stats.seconds > 0 ? stats.seconds / 60 / games : 0;
  const rawScale = mpg > 0 ? clamp(36 / mpg, 0.78, 2.4) : 1;
  const scale = mpg > 0 && mpg < 16 ? 1 + (rawScale - 1) * 0.7 : rawScale;
  const ppg = (stats.points / games) * scale;
  const tsa = trueShootingAttempts((stats.fga / games) * scale, (stats.fta / games) * scale);
  const tsPct = tsa > 1e-9 ? ppg / (2 * tsa) : 0;
  const loadBonus = clamp((mpg - 30) / 8, 0, 1) * 2 * clamp((tsPct - 0.5) / 0.06, 0, 1);
  return clamp(Math.round(baseOverall + loadBonus), 0, 100);
}

const PERFORMANCE_ANCHORS: readonly (readonly [value: number, overall: number])[] = [
  [4, 66],
  [6, 72],
  [10.5, 79],
  [15, 83.5],
  [18.8, 86.5],
  [21.5, 89],
  [24.5, 92.5],
  [28.4, 96.5],
  [31, 98],
  [36, 99],
  [50, 99],
];

function interpolateAnchors(anchors: readonly (readonly [number, number])[], x: number): number {
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (first === undefined || last === undefined) return x;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let index = 1; index < anchors.length; index += 1) {
    const high = anchors[index];
    const low = anchors[index - 1];
    if (high === undefined || low === undefined) break;
    if (x > high[0]) continue;
    const span = high[0] - low[0];
    if (span <= 0) return high[1];
    const progress = (x - low[0]) / span;
    return low[1] + (high[1] - low[1]) * progress;
  }
  return last[1];
}

/** How much evidence a stat line carries (games × minutes, tilted toward rotation roles). */
function performanceReliabilityOf(stats: UniversePlayerSeasonStats | undefined): number {
  if (stats === undefined || stats.gamesPlayed <= 0) return 0;
  const involvement = stats.fga + stats.fta + stats.assists + stats.rebounds + stats.steals + stats.blocks + stats.turnovers;
  if (involvement <= 0) return 0;
  const games = stats.gamesPlayed;
  const minutes = stats.seconds / 60;
  const mpg = minutes / games;
  const gamePart = clamp(games / 45, 0, 1);
  const minutePart = clamp(minutes / 1000, 0, 1);
  const roleStability = clamp(0.7 + 0.3 * clamp(mpg / 24, 0, 1), 0.7, 1);
  return clamp((gamePart * 0.6 + minutePart * 0.4) * roleStability, 0, 1);
}

/** Map a lineup-impact index onto the overall scale (league average ~75). */
function impactOverallOf(impactIndex: number | null | undefined): number | null {
  if (impactIndex === null || impactIndex === undefined || !Number.isFinite(impactIndex)) return null;
  return Math.round(clamp(75 + clamp(impactIndex, -12, 12) * 1.8, 40, 99));
}

export function priorQualifyingSeasonsOf(player: Pick<UniversePlayer, 'developmentHistory'>): number {
  const history = player.developmentHistory ?? [];
  let seasons = 0;
  for (const entry of history) {
    if (entry.stats !== undefined && entry.stats.gamesPlayed >= 30) seasons += 1;
  }
  return seasons;
}

interface OverallEvaluationInput {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly positions: readonly string[];
  readonly age: number;
  readonly currentOverall: number;
  readonly seasonKey: string;
  readonly stats?: UniversePlayerSeasonStats | undefined;
  readonly impactIndex?: number | null | undefined;
  /**
   * Most recent reliable impact evaluation carried over between reviews
   * (already on the overall scale). In-season checks run every ten games
   * played while lineup impact is rebuilt only at scheduled marks, so a
   * player whose cadence misses the midseason mark keeps his last real
   * impact read instead of silently losing the signal at the next check.
   */
  readonly impactOverallOverride?: number | null | undefined;
  readonly priorSeasons?: number;
  readonly mode: 'in-season' | 'offseason' | 'free-agent';
  readonly slot?: number | null;
  readonly previousReview?: UniverseOverallReview | undefined;
  /** Ability carried from the previous evaluation (progression anchors skill delta 1:1 to OVR pace). */
  readonly abilityOverride?: number | undefined;
  /** League-relative performance grading context (see leaguePerformanceContextOf). */
  readonly leaguePerformance?: LeaguePerformanceContext | undefined;
  readonly offenseAbilityOverride?: number | undefined;
  readonly defenseAbilityOverride?: number | undefined;
}

interface OverallEvaluationResult {
  readonly abilityOverall: number;
  readonly offenseAbility: number;
  readonly defenseAbility: number;
  readonly performanceOverall: number | null;
  readonly impactOverall: number | null;
  readonly overall: number;
  readonly reliability: number;
  readonly weights: { readonly ability: number; readonly performance: number; readonly impact: number };
  readonly reasons: readonly string[];
  readonly review: UniverseOverallReview;
}

/**
 * Three-signal overall evaluation. At full evidence with established
 * prior seasons, sustained performance can carry close to half the blend
 * and — at offseason reviews — also teach the ability anchor itself, so a
 * player who proves for multiple seasons that the ratings underrate him
 * is eventually *rated* on that evidence rather than re-corrected from
 * the same anchor every review. Small samples and young players still
 * lean on ability, and movement stays capped per review so one hot
 * stretch cannot compound into runaway ratings.
 */
export function evaluateUniverseOverall(input: OverallEvaluationInput): OverallEvaluationResult {
  const group = positionGroupForPlayable(input.positions);
  const abilitySummary = summaryRatingsOfRatings(input.ratings, input.tendencies, undefined, group);
  const performance = performanceOverallOf(input.stats, input.leaguePerformance);
  const freshImpact = impactOverallOf(input.impactIndex);
  const impact =
    freshImpact ??
    (input.impactOverallOverride === null || input.impactOverallOverride === undefined
      ? null
      : clamp(Math.round(input.impactOverallOverride), 40, 99));
  const reliability = input.mode === 'free-agent' ? 0 : performanceReliabilityOf(input.stats);
  const mappedAbility = clamp(Math.round(abilitySummary.overallRating), 0, 100);
  let ability = clamp(Math.round(input.abilityOverride ?? mappedAbility), 0, 100);
  const startAbility = ability;
  // Reconcile an inaccurate starting evaluation gradually with real evidence:
  // in-season ability is stable; offseason reviews move it toward the skill
  // mapping only as far as the player's demonstrated sample supports.
  if (input.abilityOverride !== undefined && input.mode === 'offseason' && reliability > 0) {
    const gap = mappedAbility - ability;
    const maxMove = reliability >= 0.65 ? 3 : reliability >= 0.35 ? 2 : reliability >= 0.15 ? 1 : 0;
    const rawMove = Math.round(gap * reliability * 0.5);
    const move = clamp(rawMove, -maxMove, maxMove);
    ability = clamp(ability + move, 0, 100);
  }
  // Sustained production teaches the ability anchor: with a reliable sample
  // and at least one prior qualifying season, the anchor itself moves
  // toward demonstrated performance (never more than the total-move cap
  // below), so established over/under-rated players converge instead of
  // being re-derived from the same wrong anchor every year.
  const priorForLearning = clamp(input.priorSeasons ?? 0, 0, 3);
  if (input.mode === 'offseason' && reliability >= 0.5 && performance !== null && input.abilityOverride !== undefined) {
    const rate = 0.22 + 0.08 * priorForLearning;
    const maxLearn = priorForLearning >= 2 ? 3 : priorForLearning === 1 ? 2 : 1;
    const learn = clamp(Math.round((performance - ability) * rate), -maxLearn, maxLearn);
    ability = clamp(ability + learn, 0, 100);
  }
  if (input.mode === 'offseason' && input.abilityOverride !== undefined) {
    const maxTotalMove = priorForLearning >= 2 ? 4 : 3;
    ability = clamp(ability, startAbility - maxTotalMove, startAbility + maxTotalMove);
  }
  const offenseAbility = clamp(Math.round(input.offenseAbilityOverride ?? abilitySummary.offenseRating), 0, 100);
  const defenseAbility = clamp(Math.round(input.defenseAbilityOverride ?? abilitySummary.defenseRating), 0, 100);
  const reasons: string[] = [];
  if (performance === null || reliability <= 0) {
    const review: UniverseOverallReview = {
      seasonKey: input.seasonKey,
      abilityOverall: ability,
      performanceOverall: performance,
      impactOverall: impact,
      overall: ability,
      previousOverall: clamp(Math.round(input.currentOverall), 0, 100),
      delta: ability - clamp(Math.round(input.currentOverall), 0, 100),
      sampleGames: input.stats?.gamesPlayed ?? 0,
      reasons: ['No meaningful sample yet — overall follows underlying ability.'],
      ...(input.slot === undefined ? {} : { updatedAtSlot: input.slot }),
    };
    return {
      abilityOverall: ability,
      offenseAbility,
      defenseAbility,
      performanceOverall: performance,
      impactOverall: impact,
      overall: ability,
      reliability: 0,
      weights: { ability: 1, performance: 0, impact: 0 },
      reasons: review.reasons,
      review,
    };
  }

  const games = input.stats?.gamesPlayed ?? 0;
  const minutes = (input.stats?.seconds ?? 0) / 60;
  const mpg = games > 0 ? minutes / games : 0;
  const prior = clamp(input.priorSeasons ?? 0, 0, 3);
  const ageFactor = input.age <= 21 ? 0.65 : input.age <= 23 ? 0.82 : input.age <= 32 ? 1 : 0.9;
  const roleFactor = mpg >= 26 ? 1.05 : mpg >= 18 ? 1 : mpg < 12 ? 0.78 : 0.9;
  const evidenceFactor = 1 + 0.18 * Math.min(prior, 3);
  const rawPerformanceWeight = clamp(0.32 * reliability * ageFactor * roleFactor * evidenceFactor, 0, 0.46);
  const rawImpactWeight = impact === null ? 0 : clamp(0.24 * reliability * (input.mode === 'offseason' ? 1 : 0.85), 0, 0.28);
  const adjustment = rawPerformanceWeight * ((performance ?? ability) - ability) + rawImpactWeight * ((impact ?? ability) - ability);
  const previousCorrection = input.previousReview === undefined ? 0 : input.previousReview.overall - input.previousReview.abilityOverall;
  // Performance corrects evaluation discrepancies from ability, with
  // diminishing force when the previous review already agreed in direction.
  const damping = previousCorrection !== 0 && Math.sign(previousCorrection) === Math.sign(adjustment) ? 0.88 : 1;
  let correction = clamp(adjustment * damping, -6, 6);
  if (input.previousReview !== undefined) {
    const previousDelta = input.previousReview.delta;
    if (previousDelta !== 0 && Math.sign(previousDelta) === Math.sign(correction)) correction *= 0.92;
  }
  const totalEvidenceWeight = rawPerformanceWeight + rawImpactWeight;
  const weights = { ability: 1 - totalEvidenceWeight, performance: rawPerformanceWeight, impact: rawImpactWeight };
  let target = ability + correction;
  const movementCap = input.mode === 'in-season' ? (games >= 45 ? 2 : 1) : 4;
  let capped = false;
  if (input.mode === 'in-season') {
    const clampedTarget = clamp(target, input.currentOverall - movementCap, input.currentOverall + movementCap);
    if (Math.round(clampedTarget) !== Math.round(target)) capped = true;
    target = clampedTarget;
  } else if (Math.abs(correction) > 6) {
    capped = true;
  }
  const overall = clamp(Math.round(target), 0, 100);
  const previousOverall = clamp(Math.round(input.currentOverall), 0, 100);
  const delta = overall - previousOverall;
  if (performance !== ability) {
    reasons.push(`Production ${performance} vs ability ${ability} (${performance > ability ? '+' : ''}${String(performance - ability)}).`);
  }
  if (impact !== null && impact !== ability) {
    reasons.push(
      `Lineup impact ${
        input.impactIndex !== undefined && input.impactIndex !== null
          ? `${input.impactIndex >= 0 ? '+' : ''}${input.impactIndex.toFixed(1)}`
          : 'carried from last impact check'
      } (${impact}).`,
    );
  }
  if (games < 20) reasons.push(`Small sample (${String(games)} G) — ability carries more weight.`);
  if (delta >= 2) reasons.push(`Sustained production lifted overall ${String(previousOverall)} → ${String(overall)}.`);
  else if (delta <= -2) reasons.push(`Production/ability decline moved overall ${String(previousOverall)} → ${String(overall)}.`);
  else reasons.push(`Held near ability (${String(ability)}).`);
  if (capped) {
    reasons.push(
      input.mode === 'in-season'
        ? `Review movement limited to ±${String(movementCap)} this check.`
        : 'Performance correction capped at ±6 this review.',
    );
  }
  const review: UniverseOverallReview = {
    seasonKey: input.seasonKey,
    abilityOverall: ability,
    performanceOverall: performance,
    impactOverall: impact,
    overall,
    previousOverall,
    delta,
    sampleGames: games,
    reasons: reasons.slice(0, 6),
    ...(input.slot === undefined ? {} : { updatedAtSlot: input.slot }),
  };
  return {
    abilityOverall: ability,
    offenseAbility,
    defenseAbility,
    performanceOverall: performance,
    impactOverall: impact,
    overall,
    reliability,
    weights,
    reasons: review.reasons,
    review,
  };
}

/** Current ability anchor for a player (last evaluated ability, or the current displayed rating as the prior). */
export function currentAbilityForPlayer(player: Pick<UniversePlayer, 'summaryRatings' | 'overallReview'>): number {
  if (player.overallReview !== undefined) return player.overallReview.abilityOverall;
  return clamp(Math.round(player.summaryRatings.overallRating), 0, 100);
}

/** Apply an overall review result back onto a mutable player record. */
export function applyOverallEvaluation(
  player: Pick<UniversePlayer, 'summaryRatings' | 'overallReview'>,
  result: OverallEvaluationResult,
): void {
  player.summaryRatings = { overallRating: result.overall, offenseRating: result.offenseAbility, defenseRating: result.defenseAbility };
  player.overallReview = result.review;
}

/**
 * Schedule slot for the midseason full-impact check. Players are reviewed
 * every ten games *played*, so a healthy ever-present player is reviewed
 * at games 10/20/30/40/50… and would never be due at slot 41 — the check
 * that carries the lineup-impact signal. Forcing every rotation player
 * due at this mark (once per season) is what makes the midseason read
 * actually reach them; outside the mark their cadence is untouched.
 */
export const UNIVERSE_MIDSEASON_IMPACT_SLOT = 41;

/**
 * Shape-preserving league talent thermostat: protects the top ~15 players
 * outright (the 90+/95+ superstar tier stays scarce but real), and
 * compresses only the non-protected 78+ bulge toward the catalog pivot
 * until the 80+ share fits its rail (~27%). Uniform compression around
 * the drifted league mean was crushing the peak (zero 95+ players in long
 * saves) while leaving the mushy 80–89 middle untouched — flattening
 * playoff favorites into coin flips. `minK` floors the compression for
 * light mid-season dampers (in-season reviews re-inflate between
 * progression passes, so the light pass keeps the bulge from re-forming).
 */
export const TALENT_THERMOSTAT_80_SHARE = 0.27;
const TALENT_THERMOSTAT_PROTECT_TOP = 15;
const TALENT_THERMOSTAT_PIVOT = 74;

export function applyLeagueTalentThermostat(players: readonly UniversePlayer[], options?: { readonly minK?: number }): void {
  if (players.length === 0) return;
  const minK = options?.minK ?? 0.3;
  const ranked = [...players].sort(
    (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating || compareIds(a.playerId, b.playerId),
  );
  // Tier A: the very top (4 players) is fully protected — generational
  // peaks stay peaks. Tier B (ranks 5–15) is protected from the middle
  // compression but capped at the 95 line when the 95+ population exceeds
  // its rail (~0.8%), so protected peaks cannot accumulate into 10+
  // simultaneous 95+ icons. Everyone else at 78+ is the compressible bulge.
  const tierAIds = new Set(ranked.slice(0, 4).map((p) => p.playerId as string));
  const allowed95 = Math.max(4, Math.round(players.length * 0.008));
  const peakCapK = new Map<string, number>();
  {
    let seen95 = 0;
    for (const player of ranked) {
      const ovr = player.summaryRatings.overallRating;
      if (ovr < 95) break;
      seen95 += 1;
      if (seen95 <= allowed95 || tierAIds.has(player.playerId as string)) continue;
      const k = (94 - TALENT_THERMOSTAT_PIVOT) / Math.max(1, ovr - TALENT_THERMOSTAT_PIVOT);
      peakCapK.set(player.playerId as string, Math.max(0.3, Math.min(1, k)));
    }
  }
  const isProtected = (player: UniversePlayer): boolean =>
    tierAIds.has(player.playerId as string) ||
    (ranked.indexOf(player) < TALENT_THERMOSTAT_PROTECT_TOP && !peakCapK.has(player.playerId as string));
  const target80 = players.length * TALENT_THERMOSTAT_80_SHARE;
  const scaledOverall = (player: UniversePlayer, k: number): number => {
    const ovr = player.summaryRatings.overallRating;
    const capK = peakCapK.get(player.playerId as string);
    if (capK !== undefined) return TALENT_THERMOSTAT_PIVOT + (ovr - TALENT_THERMOSTAT_PIVOT) * capK;
    if (isProtected(player) || ovr < 78) return ovr;
    return TALENT_THERMOSTAT_PIVOT + (ovr - TALENT_THERMOSTAT_PIVOT) * k;
  };
  const meetsRails = (k: number): boolean => {
    let n80 = 0;
    for (const player of players) if (scaledOverall(player, k) >= 80) n80 += 1;
    return n80 <= target80;
  };
  const needsMiddleCompression = !meetsRails(1);
  if (!needsMiddleCompression && peakCapK.size === 0) return;
  // Largest feasible k for the middle bulge: lo stays feasible, hi infeasible.
  let lo = minK;
  let hi = 1;
  for (let iter = 0; iter < 28; iter += 1) {
    const mid = (lo + hi) / 2;
    if (meetsRails(mid)) lo = mid;
    else hi = mid;
  }
  const k = needsMiddleCompression ? lo : 1;
  const keys = Object.keys(players[0]!.detailedRatings) as (keyof UniversePlayer['detailedRatings'])[];
  const keyMeans = new Map<string, number>();
  for (const key of keys) {
    keyMeans.set(key, players.reduce((sum, p) => sum + (p.detailedRatings[key] as number), 0) / players.length);
  }
  const offMean = players.reduce((s, p) => s + p.summaryRatings.offenseRating, 0) / players.length;
  const defMean = players.reduce((s, p) => s + p.summaryRatings.defenseRating, 0) / players.length;
  const scaleTowardK = (value: number, center: number, factor: number): number =>
    Math.max(0, Math.min(100, Math.round(center + (value - center) * factor)));
  for (const player of players) {
    const capK = peakCapK.get(player.playerId as string);
    const factor = capK ?? (isProtected(player) || player.summaryRatings.overallRating < 78 ? undefined : k);
    if (factor === undefined || factor >= 0.999) continue;
    const scaled: Record<string, number> = {};
    for (const key of keys) {
      scaled[key] = scaleTowardK(player.detailedRatings[key] as number, keyMeans.get(key) ?? 0, factor);
    }
    player.detailedRatings = scaled as UniversePlayer['detailedRatings'];
    player.summaryRatings = {
      overallRating: scaleTowardK(player.summaryRatings.overallRating, TALENT_THERMOSTAT_PIVOT, factor),
      offenseRating: scaleTowardK(player.summaryRatings.offenseRating, offMean, factor),
      defenseRating: scaleTowardK(player.summaryRatings.defenseRating, defMean, factor),
    };
  }
}

export function reviewUniverseSeasonOveralls(
  state: UniverseState,
  options?: { readonly slot?: number | null; readonly includeImpact?: boolean; readonly minGamesStep?: number },
): number {
  const statsByPlayer = new Map(universeRegularStatsRows(state).map((row) => [row.playerId, row] as const));
  if (statsByPlayer.size === 0) return 0;
  const leaguePerformance = state.challenge === undefined ? leaguePerformanceContextOf(statsByPlayer.values()) : undefined;
  const step = options?.minGamesStep ?? 10;
  const slot = options?.slot ?? state.season.completedRegularSlots;
  const midseasonMark = options?.includeImpact === true && slot === UNIVERSE_MIDSEASON_IMPACT_SLOT;
  const due = state.players.filter((player) => {
    const stats = statsByPlayer.get(player.playerId);
    if (stats === undefined || stats.gamesPlayed <= 0) return false;
    const review = player.overallReview;
    const reviewedGames = review?.seasonKey === state.seasonKey ? review.sampleGames : 0;
    if (stats.gamesPlayed - reviewedGames >= step) return true;
    // Midseason: a rotation player with a real sample who has not yet had
    // this season's impact check is due now regardless of his ten-game
    // cadence, so impact does not depend on whose next threshold lands
    // exactly on slot 41.
    if (!midseasonMark || stats.gamesPlayed < 20) return false;
    if (review?.seasonKey !== state.seasonKey) return true;
    return (review.updatedAtSlot ?? 0) < UNIVERSE_MIDSEASON_IMPACT_SLOT;
  });
  if (due.length === 0) return 0;
  const impactByPlayer = new Map<string, number>();
  if (options?.includeImpact === true) {
    for (const row of buildUniverseLeagueImpact(state).rows) {
      if (row.sampleMet) impactByPlayer.set(row.player.playerId, row.index);
    }
  }
  let updated = 0;
  for (const player of due) {
    const stats = statsByPlayer.get(player.playerId);
    if (stats === undefined) continue;
    const review = player.overallReview;
    const sameSeasonReview = review?.seasonKey === state.seasonKey ? review : undefined;
    const impactIndex = impactByPlayer.get(player.playerId);
    // Between impact marks, retain the player's most recent reliable
    // same-season impact read instead of dropping the signal at the next
    // ten-game check (which then overwrote it with null).
    const retainedImpactOverall =
      impactIndex === undefined &&
      sameSeasonReview !== undefined &&
      sameSeasonReview.impactOverall !== null &&
      sameSeasonReview.sampleGames >= 20
        ? sameSeasonReview.impactOverall
        : undefined;
    const result = evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: player.positions.playable,
      age: player.age,
      currentOverall: player.summaryRatings.overallRating,
      seasonKey: state.seasonKey,
      stats,
      ...(impactIndex === undefined ? {} : { impactIndex }),
      ...(retainedImpactOverall === undefined ? {} : { impactOverallOverride: retainedImpactOverall }),
      priorSeasons: priorQualifyingSeasonsOf(player),
      mode: 'in-season',
      slot,
      abilityOverride: currentAbilityForPlayer(player),
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
      ...(leaguePerformance === undefined ? {} : { leaguePerformance }),
      ...(sameSeasonReview === undefined ? {} : { previousReview: sameSeasonReview }),
    });
    applyOverallEvaluation(player, result);
    updated += 1;
  }
  // Light mid-season damper: in-season anchor learning re-inflates the
  // 78+ bulge between progression passes; trim it back toward the rail
  // (floored at k=0.85 so reviews stay gentle) without touching the peak.
  // Rebuild Rush challenge states opt out (authored scenario balance).
  if (updated > 0 && state.challenge === undefined) applyLeagueTalentThermostat(state.players, { minK: 0.7 });
  return updated;
}
