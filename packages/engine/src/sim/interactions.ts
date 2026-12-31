import { playerIdSchema, type SimulationPlayer } from '@hoop-rush/data-contracts';
import { creationScore } from '../domain/archetypes.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { ENGINE_CONSTANTS } from './constants.ts';
import { defenderPressure } from './security.ts';
import { blockComponents } from './shooting.ts';
import type { TeamPrep } from './prepare.ts';
import { ACTION_TYPES, type ActionType } from './usage.ts';

/**
 * Basketball interaction pass: pure matchup tables built at static-prep time
 * and consumed by the Rust kernel through the per-team interaction block.
 * Everything here is deterministic and opponent-aware where basketball
 * demands it (creator vs primary pressure, rim deterrence vs the actual
 * rim protectors, rebounding delta vs the actual glass lineup).
 */

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

export const INTERACTION_ZONE_COUNT = SHOT_ZONES.length;
export const INTERACTION_ACTION_COUNT = ACTION_TYPES.length;
export const INTERACTION_CELLS = INTERACTION_ACTION_COUNT * INTERACTION_ZONE_COUNT;
/** possessionStart index order mirrored in Rust: neutral, made, dead, liveTov, defReb, offReb. */
export const INTERACTION_START_FACTORS: readonly number[] = [1, 1.01, 1.03, 0.88, 0.97, 0.97];

export function interactionBlockOffsets(
  count: number,
  defenders = count,
): {
  readonly pace: number;
  readonly startFactors: number;
  readonly adaptation: number;
  readonly defenderRim: number;
  readonly foulScale: number;
  readonly defenderAvailability: number;
  readonly defenderReboundAvailability: number;
  readonly interactionActive: number;
  readonly size: number;
} {
  const creation = count * INTERACTION_CELLS * 2;
  const actionAndDeterrence = count * INTERACTION_ACTION_COUNT * 2;
  const pace = creation + actionAndDeterrence + 35 + 5 + count * 2;
  const startFactors = pace + 1;
  const adaptation = startFactors + 6;
  const defenderRim = adaptation + 1;
  const foulScale = defenderRim + defenders;
  const defenderAvailability = foulScale + count * defenders * INTERACTION_CELLS;
  const defenderReboundAvailability = defenderAvailability + count * defenders * INTERACTION_ZONE_COUNT;
  const interactionActive = defenderReboundAvailability + defenders;
  return {
    pace,
    startFactors,
    adaptation,
    defenderRim,
    foulScale,
    defenderAvailability,
    defenderReboundAvailability,
    interactionActive,
    size: interactionActive + 1,
  };
}

export function interactionBlockSize(count: number, defenders = count): number {
  return interactionBlockOffsets(count, defenders).size;
}

/** Neutral block for battle paths: every effect is exactly zero / factor 1. */
export function neutralInteractionBlock(count: number, defenders = count): number[] {
  const offsets = interactionBlockOffsets(count, defenders);
  const block = new Array<number>(offsets.size).fill(0);
  block[offsets.pace] = 1;
  for (let i = 0; i < 6; i += 1) block[offsets.startFactors + i] = 1;
  for (let i = 0; i < count * defenders * INTERACTION_CELLS; i += 1) block[offsets.foulScale + i] = 1;
  for (let i = 0; i < count * defenders * INTERACTION_ZONE_COUNT; i += 1) block[offsets.defenderAvailability + i] = 1;
  for (let i = 0; i < defenders; i += 1) block[offsets.defenderReboundAvailability + i] = 1;
  return block;
}

export interface InteractionTables {
  readonly creationPassed: number[];
  readonly creationSelf: number[];
  readonly actionRisk: number[];
  readonly rimDeterrence: number[];
  readonly baselineBlock: number[];
  readonly reboundDelta: number[];
  readonly selfVolumePenalty: number[];
  readonly assistedVolumePenalty: number[];
  readonly paceFactor: number;
  /** Share of the handler turnover budget moved to the action-risk check. */
  readonly securityScale: number[];
  /** Extra turnover probability (creation burden) per handler. */
  readonly burden: number[];
  /** Matchup-weighted defensive pressure facing each offensive slot. */
  readonly pressureVsSlot: number[];
  /** Per-defender rim involvement (0..1) for the opposing defense. */
  readonly defenderRim: number[];
  /** Per shooter × defender × action × zone shooting-foul multiplier. */
  readonly foulScale: number[];
  /** Per shooter × defender × zone defensive positioning availability. */
  readonly defenderAvailability: number[];
  /** Per defender availability to establish defensive rebounding position. */
  readonly defenderReboundAvailability: number[];
  /** Per-defender help availability (0..1). */
  readonly defenderHelpAvailability: number[];
  /** Explicit interaction/accounting activation flag (replaces block heuristics). */
  readonly interactionActive: boolean;
  /** Share of the opposing rim protector's help availability this matchup. */
  readonly rimAvailability: number;
}

const RIM_FOUL_ZONE_WEIGHTS: readonly number[] = [1, 0.32, 0.06, 0, 0];
const DEFENDER_AVAILABILITY_ZONE_WEIGHTS: readonly number[] = [1, 0.75, 0.4, 0.2, 0.2];
const POSITION_RANK: Readonly<Record<string, number>> = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 };

const positionRankCache = new WeakMap<SimulationPlayer, number>();

function positionRankOf(player: SimulationPlayer): number {
  const cached = positionRankCache.get(player);
  if (cached !== undefined) return cached;
  let rank = 3;
  for (const position of player.positions) {
    const value = POSITION_RANK[position];
    if (value !== undefined && value > rank) rank = value;
  }
  positionRankCache.set(player, rank);
  return rank;
}

const creationScoreCache = new WeakMap<SimulationPlayer, number>();

function cachedCreationScore(player: SimulationPlayer): number {
  const cached = creationScoreCache.get(player);
  if (cached !== undefined) return cached;
  const score = creationScore(player);
  creationScoreCache.set(player, score);
  return score;
}

const rimRatingCache = new WeakMap<SimulationPlayer, number>();

function rimRatingOf(defender: SimulationPlayer): number {
  const cached = rimRatingCache.get(defender);
  if (cached !== undefined) return cached;
  const rating = defender.ratings.block * 0.45 + defender.ratings.interiorDefense * 0.35 + defender.ratings.defensiveIq * 0.2;
  rimRatingCache.set(defender, rating);
  return rating;
}

const ACTION_CREATION_SCALE: Record<ActionType, number> = {
  isolation: 0.9,
  pickAndRoll: 1.15,
  pickAndRollRoll: 0.7,
  postUp: 0.75,
  spotUp: 0.35,
  cut: 0.5,
  transition: 1.0,
};
const ACTION_SELF_CREATION_SCALE: Record<ActionType, number> = {
  isolation: 1,
  pickAndRoll: 0.9,
  pickAndRollRoll: 0.35,
  postUp: 0.8,
  spotUp: 0.05,
  cut: 0.3,
  transition: 0.75,
};
const ZONE_CREATION_BENEFIT: readonly number[] = [1.25, 1.1, 0.8, 0.9, 0.85];
/** Per-action × zone creation benefit, precomputed from the constants above. */
const CREATION_ZONE_BENEFITS: readonly (readonly number[])[] = ACTION_TYPES.map((action) =>
  SHOT_ZONES.map(
    (_, zoneIndex) =>
      (ZONE_CREATION_BENEFIT[zoneIndex] ?? 1) *
      (zoneIndex === 0 && action === 'pickAndRollRoll' ? 1.18 : zoneIndex === 0 && action === 'pickAndRoll' ? 1.08 : 1),
  ),
);
const ACTION_PRESSURE_SENSITIVITY: Record<ActionType, number> = {
  isolation: 1.2,
  pickAndRoll: 1.6,
  pickAndRollRoll: 1.4,
  postUp: 0.9,
  spotUp: 0.3,
  cut: 0.6,
  transition: 0.8,
};
const REBOUND_AVAILABILITY_ZONE_WEIGHTS: readonly number[] = [1, 1, 0.6, 0.4, 0.4];
const ACTION_DIFFICULTY: Record<ActionType, number> = {
  isolation: 0.5,
  pickAndRoll: 0.8,
  pickAndRollRoll: 1.0,
  postUp: 0.55,
  spotUp: 0.25,
  cut: 0.45,
  transition: 0.7,
};
const ACTION_DRIVE: Record<ActionType, number> = {
  isolation: 1,
  pickAndRoll: 1,
  pickAndRollRoll: 0.9,
  postUp: 0.35,
  spotUp: 0.15,
  cut: 0.8,
  transition: 0.9,
};

/**
 * Matchup-weighted pressure facing each offensive slot. Uses the defense's
 * long-mid defender weights (a blend of perimeter and interior matchups) so
 * Tony Allen tracks the handler he would actually guard.
 */
export function pressureVsSlots(
  offense: readonly SimulationPlayer[],
  defense: readonly SimulationPlayer[],
  defensePrep: TeamPrep,
): number[] {
  const weights = defensePrep.defenderBase.weights[2] ?? [];
  const teamPressure = defensePrep.pressure;
  const pressures = defense.map((defender) => (defender === undefined ? 0 : defenderPressure(defender)));
  return offense.map((_, slot) => {
    const slotWeights = defensePrep.defenderBase.pickTables[2]?.[slot]?.weights ?? weights;
    let total = 0;
    let weighted = 0;
    for (let d = 0; d < defense.length; d += 1) {
      const defender = defense[d];
      if (defender === undefined) continue;
      const weight = Math.max(0.05, slotWeights[d] ?? 0);
      weighted += weight * (pressures[d] ?? 0);
      total += weight;
    }
    return total > 0 ? 0.8 * (weighted / total) + 0.2 * teamPressure : teamPressure;
  });
}

/**
 * Creation burden: how far a handler's demonstrated creation falls below
 * the initiation work the lineup assigns him. A point center (high
 * creation score) escapes; a traditional rim runner asked to initiate
 * does not. Scales with his share of team initiation.
 */
export function creationBurdenExtrPressure(players: readonly SimulationPlayer[], creatorShares: readonly number[]): number[] {
  const scores = players.map((player) => cachedCreationScore(player));
  const sorted = [...scores].sort((a, b) => b - a);
  const lineupCapacity = ((sorted[0] ?? 0) + (sorted[1] ?? 0)) / 2;
  return players.map((_, index) => {
    const share = creatorShares[index] ?? 0;
    const ownGap = Math.max(0, 0.68 - (scores[index] ?? 0));
    const lineupGap = Math.max(0, 0.66 - lineupCapacity);
    const burden = (ownGap * 0.22 + lineupGap * 0.3) * Math.min(2.2, share * 5);
    return clamp(burden, 0, 0.16);
  });
}

function creatorAdvantage(player: SimulationPlayer, pressure: number): number {
  const tuner = ENGINE_CONSTANTS.interaction;
  const creation = cachedCreationScore(player);
  const raw = (creation - 0.74) * 1.5 + (player.ratings.passing - 72) / 95 + (player.ratings.ballHandling - 74) / 130;
  return raw - (pressure - tuner.pressureNeutral) * tuner.pressureWeight;
}

function baselineBlockTable(): number[] {
  const averageDefender: SimulationPlayer = {
    playerId: playerIdSchema.parse('league-average-defender'),
    displayName: 'League Average Defender',
    positions: ['SF'],
    heightInches: 79,
    weightLbs: 220,
    ratings: {
      insideScoring: 70,
      closeShot: 70,
      midrange: 70,
      threePoint: 70,
      freeThrow: 70,
      ballHandling: 70,
      passing: 70,
      offensiveIq: 70,
      defensiveIq: 74,
      perimeterDefense: 76,
      interiorDefense: 78,
      block: 76,
      steal: 62,
      offensiveRebound: 65,
      defensiveRebound: 70,
      vertical: 70,
      strength: 72,
      speed: 72,
    },
    tendencies: {
      rimFrequency: 30,
      shortMidFrequency: 25,
      longMidFrequency: 15,
      cornerThreeFrequency: 12,
      aboveBreakThreeFrequency: 18,
      threePointRate: 25,
      shotRate: 50,
      usageRate: 20,
      passRate: 30,
      driveRate: 20,
      postUpRate: 5,
      isolationRate: 10,
      pickAndRollBallHandlerRate: 15,
      pickAndRollRollManRate: 10,
      spotUpRate: 20,
      cutRate: 10,
      freeThrowRate: 20,
      transitionRate: 12,
      turnoverRate: 12,
      stealAttemptRate: 8,
      blockAttemptRate: 8,
      crashOffensiveGlassRate: 15,
      foulRate: 8,
    },
    overall: 74,
  };
  const table: number[] = [];
  for (const action of ACTION_TYPES) {
    for (const zone of SHOT_ZONES) table.push(blockComponents(averageDefender, zone, action, undefined)[0]);
  }
  return table;
}

let cachedBaselineBlock: number[] | null = null;

export function buildInteractionBlock(input: {
  readonly offense: readonly SimulationPlayer[];
  readonly offensePrep: TeamPrep;
  readonly defense: readonly SimulationPlayer[];
  readonly defensePrep: TeamPrep;
  readonly turnoverBase: readonly number[];
  /** Precomputed pressureVsSlots(offense, defense, defensePrep) when the caller already computed it. */
  readonly pressureVsSlot?: readonly number[];
}): { readonly block: number[]; readonly tables: InteractionTables } {
  const tuner = ENGINE_CONSTANTS.interaction;
  const { offense, offensePrep, defense, defensePrep } = input;
  const count = offense.length;
  const cells = INTERACTION_ACTION_COUNT * INTERACTION_ZONE_COUNT;
  const pressure = input.pressureVsSlot !== undefined ? [...input.pressureVsSlot] : pressureVsSlots(offense, defense, defensePrep);
  const burden = creationBurdenExtrPressure(offense, offensePrep.offense.creatorShares);

  const creationPassed = new Array<number>(count * cells).fill(0);
  const creationSelf = new Array<number>(count * cells).fill(0);
  offense.forEach((player, i) => {
    const advantage = creatorAdvantage(player, pressure[i] ?? tuner.pressureNeutral);
    ACTION_TYPES.forEach((action, actionIndex) => {
      SHOT_ZONES.forEach((_, zoneIndex) => {
        const zoneBenefit = CREATION_ZONE_BENEFITS[actionIndex]?.[zoneIndex] ?? 1;
        const cell = (i * INTERACTION_ACTION_COUNT + actionIndex) * INTERACTION_ZONE_COUNT + zoneIndex;
        creationPassed[cell] = clamp(
          advantage * ACTION_CREATION_SCALE[action] * zoneBenefit * tuner.passedCreationScale,
          tuner.creationFloor,
          tuner.passedCreationMax,
        );
        creationSelf[cell] = clamp(
          advantage * ACTION_SELF_CREATION_SCALE[action] * zoneBenefit * tuner.selfCreationScale,
          tuner.creationFloor * 0.8,
          tuner.selfCreationMax,
        );
      });
    });
  });

  // Action-specific turnover risk. The kernel checks security first, then
  // action risk only for survivors, so the two stages are conditional:
  //   P(turnover) = s + (1 - s) * reach * E[a | reached]
  // Let A = reach * E[a | reached] be the unconditional action allocation
  // (a share of the handler budget). Solving s = (T - A) / (1 - A) makes the
  // combined probability equal the budget T exactly, including the share of
  // trips that never reach the action check.
  // Defensive pressure sensitivity is action-specific (pick-and-roll
  // deliveries suffer most from pressure; spot-ups least) so pressure
  // discriminates between actions instead of normalizing away.
  const ACTION_REACH_SHARE = 0.95;
  const actionRisk = new Array<number>(count * INTERACTION_ACTION_COUNT).fill(0);
  const securityScale = new Array<number>(count).fill(1);
  offense.forEach((player, i) => {
    const totalBudget = input.turnoverBase[i] ?? 0;
    if (totalBudget <= 0) return;
    const passingWeakness = clamp((82 - player.ratings.passing) / 42, 0.35, 1.9);
    const handlingWeakness = clamp((80 - player.ratings.ballHandling) / 45, 0.4, 1.8);
    const pressureExcess = Math.max(0, (pressure[i] ?? 0.68) - 0.6);
    const actionWeights = offensePrep.actionWeights.get(offensePrep.keyOf(player)) ?? [];
    const passP = offensePrep.passP.get(offensePrep.keyOf(player)) ?? [];
    const rawRisks = ACTION_TYPES.map((action, actionIndex) => {
      const passShare = passP[actionIndex] ?? 0;
      const difficulty = ACTION_DIFFICULTY[action];
      const pressureFactor = 0.65 + pressureExcess * 1.3 * ACTION_PRESSURE_SENSITIVITY[action];
      return difficulty * pressureFactor * (passShare * passingWeakness + (1 - passShare) * 0.5 * handlingWeakness);
    });
    const weightTotal = actionWeights.reduce((sum, value) => sum + value, 0);
    const expectedRaw =
      weightTotal > 0 ? ACTION_TYPES.reduce((sum, _, a) => sum + ((actionWeights[a] ?? 0) / weightTotal) * (rawRisks[a] ?? 0), 0) : 0;
    const share = clamp(tuner.actionRiskShare * (0.6 + 0.4 * passingWeakness), 0.16, 0.55);
    const actionAllocation = Math.min(totalBudget * 0.85, totalBudget * share);
    const targetConditional = actionAllocation / ACTION_REACH_SHARE;
    const securityProb = clamp((totalBudget - actionAllocation) / Math.max(1e-9, 1 - actionAllocation), 0.005, totalBudget);
    securityScale[i] = securityProb / totalBudget;
    const scale = expectedRaw > 1e-9 ? targetConditional / expectedRaw : 0;
    ACTION_TYPES.forEach((_, actionIndex) => {
      actionRisk[i * INTERACTION_ACTION_COUNT + actionIndex] = clamp((rawRisks[actionIndex] ?? 0) * scale, 0, 0.3);
    });
  });

  // Rim deterrence from the actual defensive lineup's rim protection. The
  // primary protector carries two-thirds of the strength and the rest of the
  // lineup shares the remaining third, so overlapping interior defenders
  // add less and less rather than stacking linearly.
  const rimRatings = defense.map((defender) => rimRatingOf(defender));
  const defenderRim = rimRatings.map((rating) => clamp((rating - tuner.defenderRimPivot) / tuner.defenderRimRange, 0, 1));
  const rimSorted = [...rimRatings].sort((a, b) => b - a);
  const rimTop = rimSorted[0] ?? 70;
  const rimRest = rimSorted.slice(1);
  const rimStrength = rimRest.length === 0 ? rimTop : (2 * rimTop) / 3 + mean(rimRest) / 3;

  // Defensive positioning availability: each defender matched against a
  // credible perimeter shooter (especially a stretch five) is pulled away
  // from help, contests, blocks, and the glass. Mobile defenders recover more
  // often than rim-bound anchors.
  let protectorIndex = 0;
  for (let index = 1; index < rimRatings.length; index += 1) {
    if ((rimRatings[index] ?? 0) > (rimRatings[protectorIndex] ?? 0)) protectorIndex = index;
  }
  const offenseRanks = offense.map((player) => positionRankOf(player));
  const offenseHeights = offense.map((player) => player.heightInches ?? 0);
  const defenderMatchups = defense.map((defender) => {
    const defenderRank = positionRankOf(defender);
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestHeight = -1;
    for (let index = 0; index < offense.length; index += 1) {
      const distance = Math.abs((offenseRanks[index] ?? 3) - defenderRank);
      const height = offenseHeights[index] ?? 0;
      if (distance < bestDistance || (distance === bestDistance && height > bestHeight)) {
        best = index;
        bestDistance = distance;
        bestHeight = height;
      }
    }
    return best;
  });
  const offenseThreats = offense.map((player) => shootingThreat(player));
  const defenderHelpAvailability = defense.map((defender, defenderIndex) => {
    const threat = offenseThreats[defenderMatchups[defenderIndex] ?? 0] ?? 0;
    const pull = clamp((threat - tuner.stretchPullThreshold) / tuner.stretchPullRange, 0, 1);
    const mobility = clamp((defender.ratings.perimeterDefense - 50) / 40, 0, 1);
    const displacement = pull * (1 - tuner.stretchMobilityRecovery * mobility);
    return clamp(1 - (1 - tuner.rimAvailabilityMin) * displacement, tuner.rimAvailabilityMin, 1);
  });
  const rimAvailability = defenderHelpAvailability[protectorIndex] ?? 1;
  const deterrenceBase =
    clamp((rimStrength - tuner.rimDeterrencePivot) / tuner.rimDeterrenceRange, 0, 1) * tuner.rimDeterrenceMax * rimAvailability;

  const defenderAvailability = new Array<number>(count * defense.length * INTERACTION_ZONE_COUNT).fill(1);
  const helpAvailabilityByZone = defenderHelpAvailability.map((help) =>
    SHOT_ZONES.map((_, zoneIndex) => clamp(1 - (1 - help) * (DEFENDER_AVAILABILITY_ZONE_WEIGHTS[zoneIndex] ?? 0), 0.35, 1)),
  );
  const onBallAvailabilityByZone = SHOT_ZONES.map((_, zoneIndex) =>
    clamp(1 - (1 - 1) * (DEFENDER_AVAILABILITY_ZONE_WEIGHTS[zoneIndex] ?? 0), 0.35, 1),
  );
  offense.forEach((_shooter, shooterIndex) => {
    defense.forEach((_defender, defenderIndex) => {
      const onBall = defenderMatchups[defenderIndex] === shooterIndex;
      SHOT_ZONES.forEach((_zone, zoneIndex) => {
        const available = onBall ? (onBallAvailabilityByZone[zoneIndex] ?? 1) : (helpAvailabilityByZone[defenderIndex]?.[zoneIndex] ?? 1);
        const cell = (shooterIndex * defense.length + defenderIndex) * INTERACTION_ZONE_COUNT + zoneIndex;
        defenderAvailability[cell] = available;
      });
    });
  });
  const defenderReboundAvailability = defenderHelpAvailability.map((help) => clamp(0.5 + 0.5 * help, 0.5, 1));
  const rimDeterrence = new Array<number>(count * INTERACTION_ACTION_COUNT).fill(0);
  offense.forEach((player, i) => {
    const driveFactor = clamp(0.65 + player.tendencies.driveRate / 60, 0.65, 1.3);
    ACTION_TYPES.forEach((action, actionIndex) => {
      rimDeterrence[i * INTERACTION_ACTION_COUNT + actionIndex] = clamp(deterrenceBase * ACTION_DRIVE[action] * driveFactor, 0, 0.6);
    });
  });

  // Shooting-foul adjustments depend on the actual contesting defender's rim
  // involvement, action, and shot zone. Rim protectors pay for contesting
  // drives and, to a lesser degree, floaters; perimeter contests stay
  // neutral unless a rim-bound defender is actually mismatched closing out
  // on a perimeter shooter.
  const foulScale = new Array<number>(count * defense.length * INTERACTION_CELLS).fill(1);
  const closeoutActionByAction = ACTION_TYPES.map((action) => clamp(1 - 0.25 * ACTION_DRIVE[action], 0.55, 1));
  const rimFoulBaseByDefenderAction = defense.map((_, defenderIndex) => {
    const rimInvolvement = defenderRim[defenderIndex] ?? 0;
    return ACTION_TYPES.map((action) => rimInvolvement * tuner.rimFoulScale * ACTION_DRIVE[action]);
  });
  offense.forEach((shooter, shooterIndex) => {
    const shooterThreat = clamp((shooter.ratings.threePoint - 68) / 24, 0, 1);
    defense.forEach((defender, defenderIndex) => {
      const rimInvolvement = defenderRim[defenderIndex] ?? 0;
      const closeout =
        rimInvolvement * shooterThreat * clamp((78 - defender.ratings.perimeterDefense) / 22, 0, 1) * tuner.closeoutFoulScale;
      ACTION_TYPES.forEach((_action, actionIndex) => {
        const closeoutAction = closeoutActionByAction[actionIndex] ?? 1;
        const rimFoulBase = rimFoulBaseByDefenderAction[defenderIndex]?.[actionIndex] ?? 0;
        SHOT_ZONES.forEach((_zone, zoneIndex) => {
          const zoneWeight = RIM_FOUL_ZONE_WEIGHTS[zoneIndex] ?? 0;
          const scale = zoneIndex < 3 ? 1 + rimFoulBase * zoneWeight : 1 + closeout * closeoutAction * (zoneIndex === 2 ? 0.35 : 1);
          const cell = ((shooterIndex * defense.length + defenderIndex) * INTERACTION_ACTION_COUNT + actionIndex) * INTERACTION_ZONE_COUNT;
          foulScale[cell + zoneIndex] = clamp(scale, 1, 1.6);
        });
      });
    });
  });

  cachedBaselineBlock ??= baselineBlockTable();
  const baselineBlock = [...cachedBaselineBlock];

  const ratio = clamp((offensePrep.offensiveReboundMean - defensePrep.defensiveReboundMean) / 50, -1.3, 1.3);
  const defRebWeights = defensePrep.rebounderWeights[1] ?? [];
  const defRebWeightTotal = defRebWeights.reduce((sum, value) => sum + value, 0);
  const teamReboundAvailability =
    defRebWeightTotal > 0
      ? defense.reduce((sum, _defender, index) => sum + (defRebWeights[index] ?? 0) * (defenderReboundAvailability[index] ?? 1), 0) /
        defRebWeightTotal
      : mean(defenderReboundAvailability);
  const reboundAvailabilityPenalty = (1 - teamReboundAvailability) * tuner.reboundAvailabilityScale;
  const reboundDelta = SHOT_ZONES.map((_zone, zoneIndex) => {
    const zoneExtra = zoneIndex < 2 ? tuner.reboundExtraScale * 0.22 : -tuner.reboundExtraScale * 0.18;
    const availabilityExtra = reboundAvailabilityPenalty * (REBOUND_AVAILABILITY_ZONE_WEIGHTS[zoneIndex] ?? 0);
    return clamp(ratio * tuner.reboundExtraScale + zoneExtra + availabilityExtra, -0.045, 0.075);
  });

  const selfVolumePenalty = offense.map((player) => offensePrep.selfVolumePenalty.get(offensePrep.keyOf(player)) ?? 0);
  const assistedVolumePenalty = offense.map((player) => offensePrep.assistedVolumePenalty.get(offensePrep.keyOf(player)) ?? 0);

  const paceFactor = teamPaceFactor(offense, pressure);

  const block = [
    ...creationPassed,
    ...creationSelf,
    ...actionRisk,
    ...rimDeterrence,
    ...baselineBlock,
    ...reboundDelta,
    ...selfVolumePenalty,
    ...assistedVolumePenalty,
    paceFactor,
    ...INTERACTION_START_FACTORS,
    count === 5 && defense.length === 5 ? tuner.adaptationStrength : 0,
    ...defenderRim,
    ...foulScale,
    ...defenderAvailability,
    ...defenderReboundAvailability,
    1,
  ];
  const tables: InteractionTables = {
    creationPassed,
    creationSelf,
    actionRisk,
    rimDeterrence,
    baselineBlock,
    reboundDelta,
    selfVolumePenalty,
    assistedVolumePenalty,
    paceFactor,
    securityScale,
    burden,
    pressureVsSlot: pressure,
    defenderRim,
    foulScale,
    defenderAvailability,
    defenderReboundAvailability,
    defenderHelpAvailability,
    interactionActive: true,
    rimAvailability,
  };
  return { block, tables };
}

export function teamPaceFactor(players: readonly SimulationPlayer[], pressureVsSlot?: readonly number[]): number {
  const tuner = ENGINE_CONSTANTS.interaction;
  const transitionMean = mean(players.map((p) => p.tendencies.transitionRate));
  const speedMean = mean(players.map((p) => p.ratings.speed));
  const postMean = mean(players.map((p) => p.tendencies.postUpRate));
  const passMean = mean(players.map((p) => p.tendencies.passRate));
  const driveMean = mean(players.map((p) => p.tendencies.driveRate));
  const threeRateMean = mean(players.map((p) => p.tendencies.threePointRate));
  const pressureMean = pressureVsSlot !== undefined ? mean(pressureVsSlot) : 0.68;
  // The factor multiplies trip duration: transition/speed/outlet passing
  // and early three-point volume shorten possessions; post-up grinding,
  // halfcourt driving and defensive pressure extend them. Pivots are set
  // on catalog tendency scales (means across archetype fives).
  const factor =
    1 -
    0.1 * clamp((transitionMean - 16.5) / 6, -1.2, 1.2) -
    0.1 * clamp((speedMean - 67) / 10, -1.2, 1.2) +
    0.09 * clamp((postMean - 12) / 6, -1, 1.3) -
    0.04 * clamp((passMean - 10) / 8, -1.2, 1.2) +
    0.05 * clamp((driveMean - 18) / 12, -1.2, 1.2) -
    0.06 * clamp((threeRateMean - 32) / 14, -1.2, 1.2) +
    0.07 * clamp((pressureMean - 0.68) / 0.2, -1, 1);
  return clamp(factor, tuner.paceFactorMin, tuner.paceFactorMax);
}

const shootingThreatCache = new WeakMap<SimulationPlayer, number>();

/** Off-ball shooting threat: how much defensive attention a player demands. */
export function shootingThreat(player: SimulationPlayer): number {
  const cached = shootingThreatCache.get(player);
  if (cached !== undefined) return cached;
  const skill = clamp((player.ratings.threePoint - 52) / 38, 0, 1.25);
  const volume = clamp(player.tendencies.threePointRate / 26, 0.12, 1.15);
  const offBall = clamp((player.tendencies.spotUpRate + player.tendencies.cutRate) / 36, 0.55, 1.25);
  const threat = skill * volume * offBall;
  shootingThreatCache.set(player, threat);
  return threat;
}

const GRAVITY_WEIGHTS: readonly number[] = [1, 0.72, 0.5, 0.34];

/**
 * Zone-specific spacing bonus per shooter from the OTHER four players'
 * gravity, with diminishing returns. Returns [shooter][zone] make-prob
 * points. The shooter never contributes to his own gravity.
 */
export function gravityBonuses(players: readonly SimulationPlayer[]): number[][] {
  const threats = players.map(shootingThreat);
  return players.map((_, shooterSlot) => {
    const others = threats.filter((_, index) => index !== shooterSlot).sort((a, b) => b - a);
    const gravity = others.reduce((sum, threat, rank) => sum + (GRAVITY_WEIGHTS[rank] ?? 0.2) * threat, 0);
    const rimBonus = 0.034 * Math.tanh((gravity - 1.3) / 0.8);
    return [rimBonus, rimBonus * 0.95, rimBonus * 0.6, rimBonus * 0.4, rimBonus * 0.4];
  });
}

/** Action fit for assisted-shot allocation (on-ball vs off-ball demand). */
export function receiverActionFit(player: SimulationPlayer, action: ActionType): number {
  const t = player.tendencies;
  switch (action) {
    case 'spotUp':
      return 0.45 + t.spotUpRate / 22 + player.ratings.threePoint / 220;
    case 'cut':
      return 0.45 + t.cutRate / 20 + player.ratings.insideScoring / 220;
    case 'transition':
      return 0.5 + t.transitionRate / 18 + player.ratings.speed / 240;
    case 'postUp':
      return 0.55 + t.postUpRate / 26 + player.ratings.insideScoring / 220;
    case 'pickAndRollRoll':
      return 0.6 + t.pickAndRollRollManRate / 50;
    default:
      return 0.5 + player.ratings.threePoint / 200;
  }
}
