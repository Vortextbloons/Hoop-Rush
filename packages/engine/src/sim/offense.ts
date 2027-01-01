import type { EraSimulationProfile, SimulationPlayer } from '@hoop-rush/data-contracts';
import { creationScore } from '../domain/archetypes.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS } from './constants.ts';

export const OFFENSIVE_ALLOCATION_VERSION = 'offensive-allocation-v2';

export interface FinishingDemand {
  attemptsPer36: number;
  observedAttemptsPer36?: number;
  source: 'observed-attempts' | 'derived-attempts' | 'tendency';
  confidence: number;
}

export function finishingDemand(player: SimulationPlayer, evidence?: HavocEvidence): FinishingDemand {
  const parameters = ENGINE_CONSTANTS.offensiveAllocation;
  const anchors = player.anchors;
  if (evidence?.isAuthoritative('offensive-allocation') !== true && player.offensiveLoad !== undefined) {
    return { ...player.offensiveLoad, attemptsPer36: Math.max(parameters.minimumDemand, player.offensiveLoad.attemptsPer36) };
  }
  if (evidence?.isAuthoritative('offensive-allocation') !== true && anchors && anchors.minutesPerGame > 0) {
    const observed = anchors.fieldGoalAttemptsPerGame;
    const attempts = observed ?? (player.tendencies.shotRate * 48) / 100;
    const observedAttemptsPer36 = (attempts * 36) / anchors.minutesPerGame;
    const confidence = Math.min(1, (anchors.gamesPlayed * anchors.minutesPerGame) / parameters.evidenceMinutes);
    const skill = (player.ratings.insideScoring + player.ratings.midrange + player.ratings.threePoint + player.ratings.offensiveIq) / 400;
    const prior = parameters.neutralAttemptsPer36 * (0.5 + 0.5 * skill);
    return {
      attemptsPer36: Math.max(parameters.minimumDemand, observedAttemptsPer36 * confidence + prior * (1 - confidence)),
      observedAttemptsPer36,
      source: observed === undefined ? 'derived-attempts' : 'observed-attempts',
      confidence,
    };
  }
  return {
    attemptsPer36: Math.max(
      parameters.minimumDemand,
      player.tendencies.shotRate * 0.36 * parameters.fallbackShotWeight +
        player.tendencies.usageRate * 0.5 * (1 - parameters.fallbackShotWeight),
    ),
    source: 'tendency',
    confidence: 0.25,
  };
}

/** Team field-goal attempts per 36 minutes implied by the era profile targets. */
export function teamFieldGoalAttemptsPer36(profile: EraSimulationProfile): number {
  const t = profile.targets;
  const fta = t.freeThrowsAttemptedPerGame.value;
  const denom = 2 * t.fieldGoalPct.value + t.threePointRate.value * t.threePointPct.value;
  if (denom <= 0) return 66;
  const fgaPerGame = (t.pointsPerGame.value - fta * t.freeThrowPct.value) / denom;
  return fgaPerGame > 0 ? (fgaPerGame * 36) / 48 : 66;
}

/**
 * How much of the extreme-workload cost a creator still pays, by creation
 * quality (0..1 creationScore). Elite engines (0.9+) pay ~45% of the tier;
 * merely good creators (0.7) pay ~68%; weak creators (0.45) pay ~95%.
 * Shared by the direct volume tier and the interaction-table workload
 * responses so protection differentiates across the whole range.
 */
export function extremeWorkloadModulation(creatorScore: number): number {
  return Math.min(1.25, Math.max(0.4, 1.45 - 1.1 * creatorScore));
}

/** The volume at which this player's efficiency evidence was established. */
export function baselineAttemptsPer36(demand: FinishingDemand): number {
  return demand.observedAttemptsPer36 ?? demand.attemptsPer36;
}

/**
 * Make-probability penalty (points subtracted from every shot) for usage
 * projected above the player's established baseline. Zero at or below the
 * baseline (plus deadband), linear beyond it, capped. See the
 * `volumeEfficiency` tuner in constants.ts.
 */
export function shotVolumePenalty(input: {
  readonly baselineAtt36: number;
  readonly projectedAtt36: number;
  readonly teamFgaPer36: number;
  /** Creator quality 0..1 (creationScore); only used by the extreme tier. */
  readonly creatorScore?: number;
  /** League interaction pass only: price absolute hero-ball workloads. */
  readonly extremeUsage?: boolean;
}): number {
  const tuner = ENGINE_CONSTANTS.volumeEfficiency;
  if (input.teamFgaPer36 <= 0 || input.projectedAtt36 <= 0) return 0;
  let tsPoints = 0;
  if (input.projectedAtt36 > input.baselineAtt36) {
    const excessUsagePoints = ((input.projectedAtt36 - input.baselineAtt36) / input.teamFgaPer36) * 100;
    const effective = Math.max(0, excessUsagePoints - tuner.deadbandUsagePoints);
    tsPoints = Math.min(tuner.maxTsPoints, effective * tuner.tsPointsPerUsagePoint);
  }
  if (input.extremeUsage === true) {
    // Absolute-workload tier: even a player whose established role was
    // huge gets less clean looks when he personally takes >40% of team
    // FGA. Elite creators keep more of their efficiency (they manufacture
    // answers to attention); weak creators pay nearly the full tier.
    const extreme = ENGINE_CONSTANTS.extremeVolume;
    const sharePct = (input.projectedAtt36 / input.teamFgaPer36) * 100;
    const excess = sharePct - extreme.thresholdSharePct;
    if (excess > 0) {
      const modulation = extremeWorkloadModulation(input.creatorScore ?? 0.65);
      tsPoints += Math.min(extreme.maxTsPoints, excess * extreme.tsPointsPerExcessPoint * modulation);
    }
  }
  // A make-probability point is worth roughly a TS point (see shooting.ts
  // calibration), so convert TS points to probability points 1:100.
  return tsPoints / 100;
}

export function creationResponsibility(player: SimulationPlayer): number {
  const style = 0.5 + (player.tendencies.pickAndRollBallHandlerRate + player.tendencies.isolationRate) / 100;
  const passing = 0.6 + player.tendencies.passRate / 100;
  const passingSkill = Math.max(0.5, player.ratings.passing / 70);
  return Math.max(
    0.1,
    creationScore(player) ** 2 * style * passing * passingSkill ** ENGINE_CONSTANTS.offensiveAllocation.creationPassingExponent,
  );
}
