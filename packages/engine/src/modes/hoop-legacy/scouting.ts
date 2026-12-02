import type { Position, SimulationRatings, SimulationTendencies } from '@hoop-rush/data-contracts';
import type { Archetype } from '../../domain/archetypes.ts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng } from '../../sim/rng.ts';
import {
  assertHoopLegacyPreDraftProspect,
  type HoopLegacyAgentPriorityFact,
  type HoopLegacyPreDraftReport,
  type HoopLegacyShowcaseResult,
} from './pre-draft.ts';
import type { HoopLegacyProspect } from './prospect.ts';

export type HoopLegacyScoutField = keyof SimulationRatings | keyof SimulationTendencies;

export interface HoopLegacyScoutEvidence {
  readonly field: HoopLegacyScoutField;
  readonly value: number;
}

export type HoopLegacyScoutStrengthCode =
  | 'elite-spacing'
  | 'plus-spacing'
  | 'interior-scoring'
  | 'playmaking'
  | 'perimeter-defense'
  | 'rim-protection'
  | 'glass-work'
  | 'athleticism'
  | 'free-throw-touch'
  | 'midrange-touch';

export type HoopLegacyScoutWeaknessCode =
  | 'no-three-point-range'
  | 'poor-free-throw'
  | 'turnover-risk'
  | 'foul-risk'
  | 'limited-playmaking'
  | 'weak-perimeter-defense'
  | 'weak-interior-defense'
  | 'poor-rebounding'
  | 'low-athleticism';

export interface HoopLegacyScoutStrength {
  readonly code: HoopLegacyScoutStrengthCode;
  readonly evidence: readonly HoopLegacyScoutEvidence[];
}

export interface HoopLegacyScoutWeakness {
  readonly code: HoopLegacyScoutWeaknessCode;
  readonly evidence: readonly HoopLegacyScoutEvidence[];
}

export type HoopLegacyScoutConfidence = 'low' | 'medium' | 'high';

export interface HoopLegacyPotentialEstimate {
  /** Estimated floor, in overall points. Never a promise. */
  readonly low: number;
  /** Estimated ceiling, in overall points. Never a promise. */
  readonly high: number;
  readonly confidence: HoopLegacyScoutConfidence;
  readonly label: string;
}

export type HoopLegacyDraftRangeTier = 'lottery' | 'first-round' | 'second-round' | 'undrafted';

export interface HoopLegacyDraftRangeEstimate {
  readonly lowPick: number;
  readonly highPick: number;
  readonly tier: HoopLegacyDraftRangeTier;
  readonly confidence: HoopLegacyScoutConfidence;
  readonly couldGoUndrafted: boolean;
  readonly label: string;
}

export interface HoopLegacyScoutReport {
  readonly prospectId: string;
  readonly displayName: string;
  readonly age: number;
  readonly positions: readonly Position[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly archetype: Archetype;
  readonly overall: number;
  readonly potential: HoopLegacyPotentialEstimate;
  readonly draftRange: HoopLegacyDraftRangeEstimate;
  readonly strengths: readonly HoopLegacyScoutStrength[];
  readonly weaknesses: readonly HoopLegacyScoutWeakness[];
  /** Persisted V1.5 pre-draft facts, when the prospect chose a priority. */
  readonly preDraft?: {
    readonly agentPriority: HoopLegacyAgentPriorityFact;
    readonly showcase: HoopLegacyShowcaseResult;
  };
  /** Reminder for the scouting screen: both projections are estimates. */
  readonly estimateNote: string;
}

export interface HoopLegacyScoutOptions {
  /** Total picks in the first draft; the standard NBA draft uses 60. */
  readonly pickCount?: number;
  /**
   * The actual draft class, including the user's prospect. When supplied, the
   * range is a consensus rank against that class instead of an absolute band.
   */
  readonly classProspects?: readonly HoopLegacyProspect[];
  /** Optional one-time combine/interview receipt for this prospect. */
  readonly preDraftReport?: HoopLegacyPreDraftReport;
}

function confidenceForAge(age: number): HoopLegacyScoutConfidence {
  if (age <= 19) return 'low';
  if (age <= 21) return 'medium';
  return 'high';
}

function potentialSpreadForAge(age: number): number {
  if (age <= 18) return 7;
  if (age === 19) return 6;
  if (age === 20) return 5;
  if (age === 21) return 4;
  if (age === 22) return 3;
  return 2;
}

function evidence(field: HoopLegacyScoutField, value: number): HoopLegacyScoutEvidence {
  return { field, value };
}

/**
 * Public potential range. The hidden `truePotentialOverall` remains a league
 * fact; this only reports a realistic estimate whose width shrinks with age.
 */
export function estimateHoopLegacyPotential(
  prospect: HoopLegacyProspect,
): HoopLegacyPotentialEstimate {
  const rng = createRng(`hoop-legacy-scout-v1:${prospect.seed}:${prospect.prospectId}:potential`);
  const spread = potentialSpreadForAge(prospect.age);
  const gap = prospect.truePotentialOverall - prospect.overall;
  const midpoint = prospect.overall + Math.round(gap * 0.75);
  const jitter = rng.nextInt(-1, 1);
  const low = Math.round(clamp(midpoint - spread + jitter, prospect.overall, 99));
  const high = Math.round(clamp(midpoint + spread + jitter, low, 99));
  const confidence = confidenceForAge(prospect.age);
  return {
    low,
    high,
    confidence,
    label: `${String(low)}–${String(high)} OVR potential (estimate)`,
  };
}

function draftRangeBand(score: number): {
  readonly low: number;
  readonly high: number;
  readonly tier: HoopLegacyDraftRangeTier;
} {
  if (score >= 84) return { low: 1, high: 4, tier: 'lottery' };
  if (score >= 80) return { low: 2, high: 8, tier: 'lottery' };
  if (score >= 76) return { low: 5, high: 14, tier: 'lottery' };
  if (score >= 72) return { low: 10, high: 24, tier: 'first-round' };
  if (score >= 68) return { low: 18, high: 36, tier: 'first-round' };
  if (score >= 64) return { low: 28, high: 46, tier: 'second-round' };
  if (score >= 60) return { low: 40, high: 56, tier: 'second-round' };
  return { low: 48, high: 60, tier: 'undrafted' };
}

/**
 * A consensus-style range from current readiness, estimated potential, and age.
 * With a supplied class it ranks against those prospects; without one it uses
 * an absolute band. Both are seeded estimates, never a promise of the pick.
 */
export function estimateHoopLegacyDraftRange(
  prospect: HoopLegacyProspect,
  options: HoopLegacyScoutOptions = {},
): HoopLegacyDraftRangeEstimate {
  const pickCount = options.pickCount ?? 60;
  if (!Number.isInteger(pickCount) || pickCount < 1) {
    throw new Error(
      `hoop legacy: pick count must be a positive integer (got ${String(pickCount)})`,
    );
  }
  const rng = createRng(`hoop-legacy-scout-v1:${prospect.seed}:${prospect.prospectId}:range`);
  const jitter = rng.nextInt(-2, 2);
  if (options.preDraftReport !== undefined) {
    assertHoopLegacyPreDraftProspect(options.preDraftReport, prospect);
  }
  const scoutingAdjustment = Math.round(
    clamp(options.preDraftReport?.scoutingAdjustment ?? 0, -2, 2),
  );
  const classProspects = options.classProspects;
  if (classProspects !== undefined && classProspects.length > 1) {
    const ranked = classProspects
      .map((entry) => ({
        prospectId: entry.prospectId,
        score:
          consensusScore(entry) +
          (entry.prospectId === prospect.prospectId ? scoutingAdjustment : 0),
      }))
      .sort((left, right) => {
        const score = right.score - left.score;
        return score !== 0 ? score : compareStrings(left.prospectId, right.prospectId);
      });
    const rank = ranked.findIndex((entry) => entry.prospectId === prospect.prospectId) + 1;
    if (rank > 0) {
      const lowPick = Math.round(clamp(rank - 2 + jitter, 1, pickCount));
      const highPick = Math.round(clamp(rank + 3 + jitter, lowPick, pickCount));
      const tier: HoopLegacyDraftRangeTier =
        rank > pickCount
          ? 'undrafted'
          : rank <= 14
            ? 'lottery'
            : rank <= 30
              ? 'first-round'
              : 'second-round';
      return {
        lowPick,
        highPick,
        tier,
        confidence: confidenceForAge(prospect.age),
        couldGoUndrafted: rank > pickCount,
        label: `${draftTierLabel(tier)} · picks ${String(lowPick)}–${String(highPick)} (estimate)`,
      };
    }
  }

  const band = draftRangeBand(consensusScore(prospect));
  const perceptionShift = -scoutingAdjustment;
  const lowPick = Math.round(clamp(band.low + jitter + perceptionShift, 1, pickCount));
  const highPick = Math.round(clamp(band.high + jitter + perceptionShift, lowPick, pickCount));
  const couldGoUndrafted = band.tier === 'undrafted' || highPick >= pickCount - 1;
  const tier: HoopLegacyDraftRangeTier = band.tier === 'undrafted' ? 'undrafted' : band.tier;
  return {
    lowPick,
    highPick,
    tier,
    confidence: confidenceForAge(prospect.age),
    couldGoUndrafted,
    label: `${draftTierLabel(tier)} · picks ${String(lowPick)}–${String(highPick)} (estimate)`,
  };
}

function consensusScore(prospect: HoopLegacyProspect): number {
  const potential = estimateHoopLegacyPotential(prospect);
  const potentialMid = (potential.low + potential.high) / 2;
  const ageBonus = prospect.age <= 19 ? 4 : prospect.age <= 20 ? 2 : 0;
  return Math.round(prospect.overall * 0.52 + potentialMid * 0.4 + ageBonus);
}

function draftTierLabel(tier: HoopLegacyDraftRangeTier): string {
  switch (tier) {
    case 'lottery':
      return 'Lottery range';
    case 'first-round':
      return 'First-round range';
    case 'second-round':
      return 'Second-round range';
    case 'undrafted':
      return 'Undrafted risk';
  }
}

function scoutStrengths(
  ratings: SimulationRatings,
  tendencies: SimulationTendencies,
): HoopLegacyScoutStrength[] {
  const strengths: HoopLegacyScoutStrength[] = [];
  if (ratings.threePoint >= 78 && tendencies.threePointRate >= 25) {
    strengths.push({
      code: 'elite-spacing',
      evidence: [
        evidence('threePoint', ratings.threePoint),
        evidence('threePointRate', tendencies.threePointRate),
      ],
    });
  } else if (ratings.threePoint >= 68 && tendencies.threePointRate >= 18) {
    strengths.push({
      code: 'plus-spacing',
      evidence: [
        evidence('threePoint', ratings.threePoint),
        evidence('threePointRate', tendencies.threePointRate),
      ],
    });
  }
  if (ratings.insideScoring >= 75) {
    strengths.push({
      code: 'interior-scoring',
      evidence: [evidence('insideScoring', ratings.insideScoring)],
    });
  }
  if (ratings.passing >= 74 || ratings.ballHandling >= 78) {
    strengths.push({
      code: 'playmaking',
      evidence: [
        evidence('passing', ratings.passing),
        evidence('ballHandling', ratings.ballHandling),
      ],
    });
  }
  if (ratings.perimeterDefense >= 74) {
    strengths.push({
      code: 'perimeter-defense',
      evidence: [evidence('perimeterDefense', ratings.perimeterDefense)],
    });
  }
  if (ratings.interiorDefense >= 72 && ratings.block >= 65) {
    strengths.push({
      code: 'rim-protection',
      evidence: [
        evidence('interiorDefense', ratings.interiorDefense),
        evidence('block', ratings.block),
      ],
    });
  }
  if (ratings.offensiveRebound >= 72 || ratings.defensiveRebound >= 74) {
    strengths.push({
      code: 'glass-work',
      evidence: [
        evidence('offensiveRebound', ratings.offensiveRebound),
        evidence('defensiveRebound', ratings.defensiveRebound),
      ],
    });
  }
  if (ratings.speed >= 80 || ratings.vertical >= 80) {
    strengths.push({
      code: 'athleticism',
      evidence: [evidence('speed', ratings.speed), evidence('vertical', ratings.vertical)],
    });
  }
  if (ratings.freeThrow >= 78) {
    strengths.push({
      code: 'free-throw-touch',
      evidence: [evidence('freeThrow', ratings.freeThrow)],
    });
  }
  if (ratings.midrange >= 75) {
    strengths.push({
      code: 'midrange-touch',
      evidence: [evidence('midrange', ratings.midrange)],
    });
  }
  return strengths;
}

function scoutWeaknesses(
  ratings: SimulationRatings,
  tendencies: SimulationTendencies,
): HoopLegacyScoutWeakness[] {
  const weaknesses: HoopLegacyScoutWeakness[] = [];
  if (ratings.threePoint < 55) {
    weaknesses.push({
      code: 'no-three-point-range',
      evidence: [
        evidence('threePoint', ratings.threePoint),
        evidence('threePointRate', tendencies.threePointRate),
      ],
    });
  }
  if (ratings.freeThrow < 60) {
    weaknesses.push({
      code: 'poor-free-throw',
      evidence: [evidence('freeThrow', ratings.freeThrow)],
    });
  }
  if (tendencies.turnoverRate >= 18) {
    weaknesses.push({
      code: 'turnover-risk',
      evidence: [evidence('turnoverRate', tendencies.turnoverRate)],
    });
  }
  if (tendencies.foulRate >= 10) {
    weaknesses.push({
      code: 'foul-risk',
      evidence: [evidence('foulRate', tendencies.foulRate)],
    });
  }
  if (ratings.passing < 55) {
    weaknesses.push({
      code: 'limited-playmaking',
      evidence: [evidence('passing', ratings.passing)],
    });
  }
  if (ratings.perimeterDefense < 55) {
    weaknesses.push({
      code: 'weak-perimeter-defense',
      evidence: [evidence('perimeterDefense', ratings.perimeterDefense)],
    });
  }
  if (ratings.interiorDefense < 55 && ratings.block < 55) {
    weaknesses.push({
      code: 'weak-interior-defense',
      evidence: [
        evidence('interiorDefense', ratings.interiorDefense),
        evidence('block', ratings.block),
      ],
    });
  }
  if (ratings.offensiveRebound < 50 && ratings.defensiveRebound < 50) {
    weaknesses.push({
      code: 'poor-rebounding',
      evidence: [
        evidence('offensiveRebound', ratings.offensiveRebound),
        evidence('defensiveRebound', ratings.defensiveRebound),
      ],
    });
  }
  if (ratings.speed < 55 && ratings.vertical < 55) {
    weaknesses.push({
      code: 'low-athleticism',
      evidence: [evidence('speed', ratings.speed), evidence('vertical', ratings.vertical)],
    });
  }
  return weaknesses;
}

/**
 * The scout reads only real build facts. Potential and draft range are labeled
 * estimates; strengths and weaknesses quote the ratings or tendencies that
 * produced them so the route can explain the basketball reason.
 */
export function scoutHoopLegacyProspect(
  prospect: HoopLegacyProspect,
  options: HoopLegacyScoutOptions = {},
): HoopLegacyScoutReport {
  const ratings = prospect.player.ratings;
  const tendencies = prospect.player.tendencies;
  const preDraft =
    options.preDraftReport?.agentPriority === undefined ||
    options.preDraftReport.showcase === undefined
      ? undefined
      : {
          agentPriority: options.preDraftReport.agentPriority,
          showcase: options.preDraftReport.showcase,
        };
  return {
    prospectId: prospect.prospectId,
    displayName: prospect.player.displayName,
    age: prospect.age,
    positions: prospect.player.positions,
    heightInches: prospect.player.heightInches,
    weightLbs: prospect.player.weightLbs,
    archetype: prospect.archetype,
    overall: prospect.overall,
    potential: estimateHoopLegacyPotential(prospect),
    draftRange: estimateHoopLegacyDraftRange(prospect, options),
    strengths: scoutStrengths(ratings, tendencies),
    weaknesses: scoutWeaknesses(ratings, tendencies),
    ...(preDraft === undefined ? {} : { preDraft }),
    estimateNote:
      'Potential and draft range are estimates based on the build and age, not promises. Team fit can move the actual pick.',
  };
}
