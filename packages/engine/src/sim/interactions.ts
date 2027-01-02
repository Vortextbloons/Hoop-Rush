import { playerIdSchema, type SimulationPlayer } from '@hoop-rush/data-contracts';
import { creationScore, interiorScoringScore } from '../domain/archetypes.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { ENGINE_CONSTANTS } from './constants.ts';
import { defenderPressure } from './security.ts';
import { extremeWorkloadModulation } from './offense.ts';
import { fatigueGravityScale } from './shooting-fatigue.ts';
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
/** Modern (2020s) 3PAr baseline; mirrors FULL_COURT_MODERN_3P_RATE in league-game. */
const MODERN_3P_RATE = 0.4036;
/**
 * Era scaling for defensive adaptation strength: low-3PAr eras already
 * produce smaller margins (fewer possessions, lower-variance twos), so the
 * kernel's adaptation response scales down with 3PAr^2.6 instead of
 * compressing those eras' blowout rates below their real band.
 */
export function eraAdaptationScale(threePointRate: number): number {
  return clamp(Math.pow(Math.max(0, threePointRate) / MODERN_3P_RATE, 2.6), 0.08, 1);
}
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
const ACTION_DRIVE_VALUES: readonly number[] = ACTION_TYPES.map((action) => ACTION_DRIVE[action]);
const ACTION_CREATION_VALUES: readonly number[] = ACTION_TYPES.map((action) => ACTION_CREATION_SCALE[action]);
const ACTION_SELF_CREATION_VALUES: readonly number[] = ACTION_TYPES.map((action) => ACTION_SELF_CREATION_SCALE[action]);
const ACTION_PRESSURE_SENSITIVITY_VALUES: readonly number[] = ACTION_TYPES.map((action) => ACTION_PRESSURE_SENSITIVITY[action]);
const ACTION_DIFFICULTY_VALUES: readonly number[] = ACTION_TYPES.map((action) => ACTION_DIFFICULTY[action]);
const CLOSEOUT_ACTION_VALUES: readonly number[] = ACTION_DRIVE_VALUES.map((drive) => Math.min(1, Math.max(0.55, 1 - 0.25 * drive)));
const FOUL_ZONE_WEIGHT_VALUES: readonly number[] = [1, 0.32, 0.06, 0, 0];
const DEFENDER_ZONE_AVAIL_WEIGHTS: readonly number[] = [1, 0.75, 0.4, 0.2, 0.2];
const REBOUND_ZONE_WEIGHT_VALUES: readonly number[] = [1, 1, 0.6, 0.4, 0.4];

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
  const defenseCount = defense.length;
  const pressures = new Array<number>(defenseCount);
  for (let d = 0; d < defenseCount; d += 1) {
    const defender = defense[d];
    pressures[d] = defender === undefined ? 0 : defenderPressure(defender);
  }
  const offenseCount = offense.length;
  const result = new Array<number>(offenseCount);
  const baseSlots = defensePrep.defenderBase.baseSlots;
  const perimeterMatchBonus = ENGINE_CONSTANTS.perimeterMatchBonus;
  for (let slot = 0; slot < offenseCount; slot += 1) {
    const shooterBaseSlot = baseSlots[slot] ?? slot;
    let total = 0;
    let weighted = 0;
    for (let d = 0; d < defenseCount; d += 1) {
      if (defense[d] === undefined) continue;
      const defenderBaseSlot = baseSlots[d] ?? d;
      const match = defenderBaseSlot === shooterBaseSlot ? perimeterMatchBonus : 1;
      const raw = (weights[d] ?? 0) * match;
      const weight = Math.max(0.05, raw < 0 ? 0 : raw);
      weighted += weight * (pressures[d] ?? 0);
      total += weight;
    }
    result[slot] = total > 0 ? 0.8 * (weighted / total) + 0.2 * teamPressure : teamPressure;
  }
  return result;
}

/**
 * Creation burden: how far a handler's demonstrated creation falls below
 * the initiation work the lineup assigns him. A point center (high
 * creation score) escapes; a traditional rim runner asked to initiate
 * does not. Scales with his share of team initiation.
 */
export function creationBurdenExtrPressure(players: readonly SimulationPlayer[], creatorShares: readonly number[]): number[] {
  const count = players.length;
  const scores = new Array<number>(count);
  let top1 = 0;
  let top2 = 0;
  for (let index = 0; index < count; index += 1) {
    const score = cachedCreationScore(players[index]!);
    scores[index] = score;
    if (score > top1) {
      top2 = top1;
      top1 = score;
    } else if (score > top2) {
      top2 = score;
    }
  }
  const lineupCapacity = (top1 + top2) / 2;
  const lineupGapValue = Math.max(0, 0.66 - lineupCapacity);
  const result = new Array<number>(count);
  for (let index = 0; index < count; index += 1) {
    const share = creatorShares[index] ?? 0;
    const ownGap = Math.max(0, 0.68 - (scores[index] ?? 0));
    const burden = (ownGap * 0.22 + lineupGapValue * 0.3) * Math.min(2.2, share * 5);
    const value = burden < 0 ? 0 : burden > 0.16 ? 0.16 : burden;
    result[index] = value;
  }
  return result;
}

/**
 * Workload excess (0..~1.25) for a shooter projected above 40% of team
 * FGA, creator-modulated. Feeds the interaction-table diet responses:
 * creation advantage decays and rim deterrence scales up, so defenses
 * visibly load on concentrated creation instead of the same shots merely
 * missing more often (the direct tier in offense.ts stays small).
 */
function workloadExcessOf(prep: TeamPrep, index: number, player: SimulationPlayer): number {
  const share = prep.offense.shotShares[index] ?? 0;
  const ramp = clamp((share - 0.4) / 0.25, 0, 1);
  return ramp * extremeWorkloadModulation(cachedCreationScore(player));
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
      catchAndShootThree: 70,
      pullUpThree: 70,
      cornerThree: 70,
      shotSelection: 70,
      drivingLayup: 70,
      drivingDunk: 70,
      contactFinishing: 70,
      postScoring: 70,
      passAccuracy: 70,
      courtVision: 70,
      ballSecurity: 70,
      dribbleCreation: 70,
      onBallContainment: 76,
      screenNavigation: 76,
      perimeterContest: 76,
      postDefense: 78,
      rimProtection: 78,
      helpDefense: 74,
      onBallStripping: 62,
      passingLaneAnticipation: 62,
      boxOut: 70,
      lateralQuickness: 72,
      acceleration: 72,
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
  /** Precomputed creationBurdenExtrPressure(offense, creatorShares) when the caller already computed it. */
  readonly burden?: readonly number[];
}): { readonly block: number[]; readonly tables: InteractionTables } {
  const tuner = ENGINE_CONSTANTS.interaction;
  const { offense, offensePrep, defense, defensePrep } = input;
  const count = offense.length;
  const defenseCount = defense.length;
  const cells = INTERACTION_ACTION_COUNT * INTERACTION_ZONE_COUNT;
  const pressure = input.pressureVsSlot !== undefined ? [...input.pressureVsSlot] : pressureVsSlots(offense, defense, defensePrep);
  const burden = input.burden !== undefined ? [...input.burden] : creationBurdenExtrPressure(offense, offensePrep.offense.creatorShares);

  const creationPassed = new Array<number>(count * cells);
  const creationSelf = new Array<number>(count * cells);
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    if (player === undefined) continue;
    const advantage =
      creatorAdvantage(player, pressure[i] ?? tuner.pressureNeutral) -
      tuner.workloadCreationPenalty * workloadExcessOf(offensePrep, i, player);
    const playerBase = i * cells;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const actionScale = ACTION_CREATION_VALUES[actionIndex] ?? 1;
      const selfScale = ACTION_SELF_CREATION_VALUES[actionIndex] ?? 1;
      const zoneBenefits = CREATION_ZONE_BENEFITS[actionIndex];
      const cellBase = playerBase + actionIndex * INTERACTION_ZONE_COUNT;
      for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
        const zoneBenefit = zoneBenefits?.[zoneIndex] ?? 1;
        const cell = cellBase + zoneIndex;
        const passed = advantage * actionScale * zoneBenefit * tuner.passedCreationScale;
        const self = advantage * selfScale * zoneBenefit * tuner.selfCreationScale;
        creationPassed[cell] =
          passed < tuner.creationFloor ? tuner.creationFloor : passed > tuner.passedCreationMax ? tuner.passedCreationMax : passed;
        const floor = tuner.creationFloor * 0.8;
        creationSelf[cell] = self < floor ? floor : self > tuner.selfCreationMax ? tuner.selfCreationMax : self;
      }
    }
  }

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
  const rawRisks = new Array<number>(INTERACTION_ACTION_COUNT);
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    if (player === undefined) continue;
    const totalBudget = input.turnoverBase[i] ?? 0;
    if (totalBudget <= 0) continue;
    const passingWeakness = clamp((82 - player.ratings.passing) / 42, 0.35, 1.9);
    const handlingWeakness = clamp((80 - player.ratings.ballHandling) / 45, 0.4, 1.8);
    const pressureExcess = Math.max(0, (pressure[i] ?? 0.68) - 0.6);
    const playerKey = offensePrep.keyOf(player);
    const actionWeights = offensePrep.actionWeights.get(playerKey) ?? [];
    const passP = offensePrep.passP.get(playerKey) ?? [];
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const passShare = passP[actionIndex] ?? 0;
      const difficulty = ACTION_DIFFICULTY_VALUES[actionIndex] ?? 1;
      const pressureFactor = 0.65 + pressureExcess * 1.3 * (ACTION_PRESSURE_SENSITIVITY_VALUES[actionIndex] ?? 1);
      rawRisks[actionIndex] = difficulty * pressureFactor * (passShare * passingWeakness + (1 - passShare) * 0.5 * handlingWeakness);
    }
    let weightTotal = 0;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) weightTotal += actionWeights[actionIndex] ?? 0;
    let expectedRaw = 0;
    if (weightTotal > 0) {
      for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
        expectedRaw += ((actionWeights[actionIndex] ?? 0) / weightTotal) * (rawRisks[actionIndex] ?? 0);
      }
    }
    const share = clamp(tuner.actionRiskShare * (0.6 + 0.4 * passingWeakness), 0.16, 0.55);
    const actionAllocation = Math.min(totalBudget * 0.85, totalBudget * share);
    const targetConditional = actionAllocation / ACTION_REACH_SHARE;
    const securityProb = clamp((totalBudget - actionAllocation) / Math.max(1e-9, 1 - actionAllocation), 0.005, totalBudget);
    securityScale[i] = securityProb / totalBudget;
    const scale = expectedRaw > 1e-9 ? targetConditional / expectedRaw : 0;
    const riskBase = i * INTERACTION_ACTION_COUNT;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const risk = (rawRisks[actionIndex] ?? 0) * scale;
      actionRisk[riskBase + actionIndex] = risk < 0 ? 0 : risk > 0.3 ? 0.3 : risk;
    }
  }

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

  const defenderAvailability = new Array<number>(count * defenseCount * INTERACTION_ZONE_COUNT);
  const helpAvailabilityByZone: number[][] = [];
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const help = defenderHelpAvailability[defenderIndex] ?? 1;
    const row = new Array<number>(INTERACTION_ZONE_COUNT);
    for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
      const available = 1 - (1 - help) * (DEFENDER_ZONE_AVAIL_WEIGHTS[zoneIndex] ?? 0);
      row[zoneIndex] = available < 0.35 ? 0.35 : available > 1 ? 1 : available;
    }
    helpAvailabilityByZone.push(row);
  }
  for (let shooterIndex = 0; shooterIndex < count; shooterIndex += 1) {
    for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
      const onBall = defenderMatchups[defenderIndex] === shooterIndex;
      const base = (shooterIndex * defenseCount + defenderIndex) * INTERACTION_ZONE_COUNT;
      if (onBall) {
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) defenderAvailability[base + zoneIndex] = 1;
      } else {
        const row = helpAvailabilityByZone[defenderIndex];
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
          defenderAvailability[base + zoneIndex] = row?.[zoneIndex] ?? 1;
        }
      }
    }
  }
  const defenderReboundAvailability = new Array<number>(defenseCount);
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const help = defenderHelpAvailability[defenderIndex] ?? 1;
    const value = 0.5 + 0.5 * help;
    defenderReboundAvailability[defenderIndex] = value < 0.5 ? 0.5 : value > 1 ? 1 : value;
  }
  const rimDeterrence = new Array<number>(count * INTERACTION_ACTION_COUNT);
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    const drive = 0.65 + (player?.tendencies.driveRate ?? 0) / 60;
    const driveFactor = drive < 0.65 ? 0.65 : drive > 1.3 ? 1.3 : drive;
    const base = i * INTERACTION_ACTION_COUNT;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const value =
        deterrenceBase *
        (ACTION_DRIVE_VALUES[actionIndex] ?? 1) *
        driveFactor *
        (1 + tuner.workloadDeterrenceScale * (player === undefined ? 0 : workloadExcessOf(offensePrep, i, player)));
      rimDeterrence[base + actionIndex] = value < 0 ? 0 : value > 0.6 ? 0.6 : value;
    }
  }

  // Shooting-foul adjustments depend on the actual contesting defender's rim
  // involvement, action, and shot zone. Rim protectors pay for contesting
  // drives and, to a lesser degree, floaters; perimeter contests stay
  // neutral unless a rim-bound defender is actually mismatched closing out
  // on a perimeter shooter.
  const foulScale = new Array<number>(count * defenseCount * INTERACTION_CELLS);
  const rimFoulBaseByDefenderAction = new Array<number[]>(defenseCount);
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const rimInvolvement = defenderRim[defenderIndex] ?? 0;
    const row = new Array<number>(INTERACTION_ACTION_COUNT);
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      row[actionIndex] = rimInvolvement * tuner.rimFoulScale * (ACTION_DRIVE_VALUES[actionIndex] ?? 1);
    }
    rimFoulBaseByDefenderAction[defenderIndex] = row;
  }
  for (let shooterIndex = 0; shooterIndex < count; shooterIndex += 1) {
    const shooter = offense[shooterIndex];
    const rawThreat = ((shooter?.ratings.threePoint ?? 68) - 68) / 24;
    const shooterThreat = rawThreat < 0 ? 0 : rawThreat > 1 ? 1 : rawThreat;
    for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
      const defender = defense[defenderIndex];
      const rimInvolvement = defenderRim[defenderIndex] ?? 0;
      const rawCloseout = (78 - (defender?.ratings.perimeterDefense ?? 78)) / 22;
      const closeoutClosing = rawCloseout < 0 ? 0 : rawCloseout > 1 ? 1 : rawCloseout;
      const closeout = rimInvolvement * shooterThreat * closeoutClosing * tuner.closeoutFoulScale;
      const defenderBase = (shooterIndex * defenseCount + defenderIndex) * INTERACTION_CELLS;
      const rimRow = rimFoulBaseByDefenderAction[defenderIndex];
      for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
        const closeoutAction = CLOSEOUT_ACTION_VALUES[actionIndex] ?? 1;
        const rimFoulBase = rimRow?.[actionIndex] ?? 0;
        const actionBase = defenderBase + actionIndex * INTERACTION_ZONE_COUNT;
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
          const zoneWeight = FOUL_ZONE_WEIGHT_VALUES[zoneIndex] ?? 0;
          const scale = zoneIndex < 3 ? 1 + rimFoulBase * zoneWeight : 1 + closeout * closeoutAction;
          foulScale[actionBase + zoneIndex] = scale < 1 ? 1 : scale > 1.6 ? 1.6 : scale;
        }
      }
    }
  }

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
    count === 5 && defense.length === 5
      ? tuner.adaptationStrength *
        eraAdaptationScale(offensePrep.profile?.targets.threePointRate.value ?? MODERN_3P_RATE) *
        (offensePrep.adaptationScale ?? 1)
      : 0,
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

export interface InteractionBlockWriteResult {
  readonly length: number;
  readonly securityScale: number[];
}

interface InteractionScratch {
  readonly capacity: number;
  readonly rawRisks: number[];
  readonly rimRatings: number[];
  readonly rimSorted: number[];
  readonly defenderRim: number[];
  readonly offenseRanks: number[];
  readonly offenseHeights: number[];
  readonly offenseThreats: number[];
  readonly defenderMatchups: number[];
  readonly defenderHelpAvailability: number[];
  readonly defenderReboundAvailability: number[];
  readonly helpAvailabilityByZone: number[];
}

function createInteractionScratch(capacity: number): InteractionScratch {
  const filled = (length: number): number[] => new Array<number>(length).fill(0);
  return {
    capacity,
    rawRisks: filled(INTERACTION_ACTION_COUNT),
    rimRatings: filled(capacity),
    rimSorted: filled(capacity),
    defenderRim: filled(capacity),
    offenseRanks: filled(capacity),
    offenseHeights: filled(capacity),
    offenseThreats: filled(capacity),
    defenderMatchups: filled(capacity),
    defenderHelpAvailability: filled(capacity),
    defenderReboundAvailability: filled(capacity),
    helpAvailabilityByZone: filled(capacity * INTERACTION_ZONE_COUNT),
  };
}

let interactionScratch = createInteractionScratch(16);

function ensureInteractionScratch(needed: number): InteractionScratch {
  if (needed > interactionScratch.capacity) {
    interactionScratch = createInteractionScratch(Math.max(needed, interactionScratch.capacity * 2));
  }
  return interactionScratch;
}

const foulScaleBlockCache = new Map<number, Float64Array>();
const FOUL_SCALE_BLOCK_CACHE_LIMIT = 8192;

function foulScaleBlockFor(
  threePoint: number,
  block: number,
  interiorDefense: number,
  defensiveIq: number,
  perimeterDefense: number,
): Float64Array {
  const key = (((threePoint * 101 + block) * 101 + interiorDefense) * 101 + defensiveIq) * 101 + perimeterDefense;
  const cached = foulScaleBlockCache.get(key);
  if (cached !== undefined) return cached;
  const tuner = ENGINE_CONSTANTS.interaction;
  const rimRating = block * 0.45 + interiorDefense * 0.35 + defensiveIq * 0.2;
  const rimValue = clamp((rimRating - tuner.defenderRimPivot) / tuner.defenderRimRange, 0, 1);
  const rawThreat = (threePoint - 68) / 24;
  const shooterThreat = rawThreat < 0 ? 0 : rawThreat > 1 ? 1 : rawThreat;
  const rawCloseout = (78 - perimeterDefense) / 22;
  const closeoutClosing = rawCloseout < 0 ? 0 : rawCloseout > 1 ? 1 : rawCloseout;
  const closeout = rimValue * shooterThreat * closeoutClosing * tuner.closeoutFoulScale;
  const result = new Float64Array(INTERACTION_CELLS);
  const FOUL_ZONE_0 = FOUL_ZONE_WEIGHT_VALUES[0] ?? 0;
  const FOUL_ZONE_1 = FOUL_ZONE_WEIGHT_VALUES[1] ?? 0;
  const FOUL_ZONE_2 = FOUL_ZONE_WEIGHT_VALUES[2] ?? 0;
  for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
    const closeoutAction = CLOSEOUT_ACTION_VALUES[actionIndex] ?? 1;
    const rimFoulBase = rimValue * tuner.rimFoulScale * (ACTION_DRIVE_VALUES[actionIndex] ?? 1);
    const base = actionIndex * INTERACTION_ZONE_COUNT;
    const scale0 = 1 + rimFoulBase * FOUL_ZONE_0;
    result[base] = scale0 < 1 ? 1 : scale0 > 1.6 ? 1.6 : scale0;
    const scale1 = 1 + rimFoulBase * FOUL_ZONE_1;
    result[base + 1] = scale1 < 1 ? 1 : scale1 > 1.6 ? 1.6 : scale1;
    const scale2 = 1 + rimFoulBase * FOUL_ZONE_2;
    result[base + 2] = scale2 < 1 ? 1 : scale2 > 1.6 ? 1.6 : scale2;
    const scaleCloseout = 1 + closeout * closeoutAction;
    const clampedCloseout = scaleCloseout < 1 ? 1 : scaleCloseout > 1.6 ? 1.6 : scaleCloseout;
    result[base + 3] = clampedCloseout;
    result[base + 4] = clampedCloseout;
  }
  if (foulScaleBlockCache.size >= FOUL_SCALE_BLOCK_CACHE_LIMIT) foulScaleBlockCache.clear();
  foulScaleBlockCache.set(key, result);
  return result;
}

/**
 * Streaming variant of `buildInteractionBlock` that writes the wire block
 * directly into `target` at `offset`. Used by the league static-table path
 * where the intermediate 1.5k-element JS array and its copy into wasm memory
 * are pure overhead; tests pin byte-for-byte equality with the array builder.
 */
export function writeInteractionBlockInto(
  input: {
    readonly offense: readonly SimulationPlayer[];
    readonly offensePrep: TeamPrep;
    readonly defense: readonly SimulationPlayer[];
    readonly defensePrep: TeamPrep;
    readonly turnoverBase: readonly number[];
    readonly pressureVsSlot?: readonly number[];
    readonly burden?: readonly number[];
  },
  target: Float64Array,
  offset: number,
): InteractionBlockWriteResult {
  const tuner = ENGINE_CONSTANTS.interaction;
  const { offense, offensePrep, defense, defensePrep } = input;
  const count = offense.length;
  const defenseCount = defense.length;
  const cells = INTERACTION_ACTION_COUNT * INTERACTION_ZONE_COUNT;
  const pressure = input.pressureVsSlot ?? pressureVsSlots(offense, defense, defensePrep);

  let cursor = offset;
  const passedStart = cursor;
  cursor += count * cells;
  const selfStart = cursor;
  cursor += count * cells;
  const actionRiskStart = cursor;
  cursor += count * INTERACTION_ACTION_COUNT;
  const rimDeterrenceStart = cursor;
  cursor += count * INTERACTION_ACTION_COUNT;
  const baselineStart = cursor;
  cursor += INTERACTION_CELLS;
  const reboundStart = cursor;
  cursor += INTERACTION_ZONE_COUNT;
  const selfVolumeStart = cursor;
  cursor += count;
  const assistedVolumeStart = cursor;
  cursor += count;
  const paceIndex = cursor;
  cursor += 1;
  const startFactorsIndex = cursor;
  cursor += 6;
  const adaptationIndex = cursor;
  cursor += 1;
  const defenderRimStart = cursor;
  cursor += defenseCount;
  const foulScaleStart = cursor;
  cursor += count * defenseCount * INTERACTION_CELLS;
  const defenderAvailabilityStart = cursor;
  cursor += count * defenseCount * INTERACTION_ZONE_COUNT;
  const defenderReboundAvailabilityStart = cursor;
  cursor += defenseCount;
  const interactionActiveIndex = cursor;
  cursor += 1;

  const passedCreationScale = tuner.passedCreationScale;
  const selfCreationScale = tuner.selfCreationScale;
  const creationFloor = tuner.creationFloor;
  const selfCreationFloor = creationFloor * 0.8;
  const passedCreationMax = tuner.passedCreationMax;
  const selfCreationMax = tuner.selfCreationMax;
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    if (player === undefined) continue;
    const advantage =
      creatorAdvantage(player, pressure[i] ?? tuner.pressureNeutral) -
      tuner.workloadCreationPenalty * workloadExcessOf(offensePrep, i, player);
    let passedDst = passedStart + i * cells;
    let selfDst = selfStart + i * cells;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const actionScale = ACTION_CREATION_VALUES[actionIndex] ?? 1;
      const selfScale = ACTION_SELF_CREATION_VALUES[actionIndex] ?? 1;
      const zoneBenefits = CREATION_ZONE_BENEFITS[actionIndex];
      if (zoneBenefits === undefined) {
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
          const passed = advantage * actionScale * 1 * passedCreationScale;
          const self = advantage * selfScale * 1 * selfCreationScale;
          target[passedDst + zoneIndex] = passed < creationFloor ? creationFloor : passed > passedCreationMax ? passedCreationMax : passed;
          target[selfDst + zoneIndex] = self < selfCreationFloor ? selfCreationFloor : self > selfCreationMax ? selfCreationMax : self;
        }
      } else {
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
          const zoneBenefit = zoneBenefits[zoneIndex] ?? 1;
          const passed = advantage * actionScale * zoneBenefit * passedCreationScale;
          const self = advantage * selfScale * zoneBenefit * selfCreationScale;
          target[passedDst + zoneIndex] = passed < creationFloor ? creationFloor : passed > passedCreationMax ? passedCreationMax : passed;
          target[selfDst + zoneIndex] = self < selfCreationFloor ? selfCreationFloor : self > selfCreationMax ? selfCreationMax : self;
        }
      }
      passedDst += INTERACTION_ZONE_COUNT;
      selfDst += INTERACTION_ZONE_COUNT;
    }
  }

  const ACTION_REACH_SHARE = 0.95;
  const maxPlayers = Math.max(count, defenseCount);
  const scratch = ensureInteractionScratch(maxPlayers);
  const rawRisks = scratch.rawRisks;
  const securityScale = new Array<number>(count).fill(1);
  for (let i = 0; i < count * INTERACTION_ACTION_COUNT; i += 1) target[actionRiskStart + i] = 0;
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    if (player === undefined) continue;
    const totalBudget = input.turnoverBase[i] ?? 0;
    if (totalBudget <= 0) continue;
    const passingWeakness = clamp((82 - player.ratings.passing) / 42, 0.35, 1.9);
    const handlingWeakness = clamp((80 - player.ratings.ballHandling) / 45, 0.4, 1.8);
    const pressureExcess = Math.max(0, (pressure[i] ?? 0.68) - 0.6);
    const playerKey = offensePrep.keyOf(player);
    const actionWeights = offensePrep.actionWeights.get(playerKey) ?? [];
    const passP = offensePrep.passP.get(playerKey) ?? [];
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const passShare = passP[actionIndex] ?? 0;
      const difficulty = ACTION_DIFFICULTY_VALUES[actionIndex] ?? 1;
      const pressureFactor = 0.65 + pressureExcess * 1.3 * (ACTION_PRESSURE_SENSITIVITY_VALUES[actionIndex] ?? 1);
      rawRisks[actionIndex] = difficulty * pressureFactor * (passShare * passingWeakness + (1 - passShare) * 0.5 * handlingWeakness);
    }
    let weightTotal = 0;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) weightTotal += actionWeights[actionIndex] ?? 0;
    let expectedRaw = 0;
    if (weightTotal > 0) {
      for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
        expectedRaw += ((actionWeights[actionIndex] ?? 0) / weightTotal) * (rawRisks[actionIndex] ?? 0);
      }
    }
    const share = clamp(tuner.actionRiskShare * (0.6 + 0.4 * passingWeakness), 0.16, 0.55);
    const actionAllocation = Math.min(totalBudget * 0.85, totalBudget * share);
    const targetConditional = actionAllocation / ACTION_REACH_SHARE;
    const securityProb = clamp((totalBudget - actionAllocation) / Math.max(1e-9, 1 - actionAllocation), 0.005, totalBudget);
    securityScale[i] = securityProb / totalBudget;
    const scale = expectedRaw > 1e-9 ? targetConditional / expectedRaw : 0;
    const riskBase = actionRiskStart + i * INTERACTION_ACTION_COUNT;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const risk = (rawRisks[actionIndex] ?? 0) * scale;
      target[riskBase + actionIndex] = risk < 0 ? 0 : risk > 0.3 ? 0.3 : risk;
    }
  }

  const rimRatings = scratch.rimRatings;
  const defenderRim = scratch.defenderRim;
  for (let i = 0; i < defenseCount; i += 1) {
    const rating = rimRatingOf(defense[i]!);
    rimRatings[i] = rating;
    const rimValue = clamp((rating - tuner.defenderRimPivot) / tuner.defenderRimRange, 0, 1);
    defenderRim[i] = rimValue;
    target[defenderRimStart + i] = rimValue;
  }
  const rimRestCount = Math.max(0, defenseCount - 1);
  // Insertion-sort descending into a reusable scratch array (defenseCount is tiny).
  const rimSorted = scratch.rimSorted;
  for (let i = 0; i < defenseCount; i += 1) {
    const value = rimRatings[i] ?? 0;
    let position = i - 1;
    while (position >= 0 && (rimSorted[position] ?? 0) < value) {
      rimSorted[position + 1] = rimSorted[position] ?? 0;
      position -= 1;
    }
    rimSorted[position + 1] = value;
  }
  const rimTop = rimSorted[0] ?? 70;
  let rimRestSum = 0;
  for (let i = 1; i < defenseCount; i += 1) rimRestSum += rimSorted[i] ?? 0;
  const rimStrength = rimRestCount === 0 ? rimTop : (2 * rimTop) / 3 + rimRestSum / rimRestCount / 3;

  let protectorIndex = 0;
  for (let index = 1; index < defenseCount; index += 1) {
    if ((rimRatings[index] ?? 0) > (rimRatings[protectorIndex] ?? 0)) protectorIndex = index;
  }
  const offenseRanks = scratch.offenseRanks;
  const offenseHeights = scratch.offenseHeights;
  const offenseThreats = scratch.offenseThreats;
  for (let index = 0; index < count; index += 1) {
    const player = offense[index]!;
    offenseRanks[index] = positionRankOf(player);
    offenseHeights[index] = player.heightInches ?? 0;
    offenseThreats[index] = shootingThreat(player);
  }
  const defenderMatchups = scratch.defenderMatchups;
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const defender = defense[defenderIndex]!;
    const defenderRank = positionRankOf(defender);
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestHeight = -1;
    for (let index = 0; index < count; index += 1) {
      const distance = Math.abs((offenseRanks[index] ?? 3) - defenderRank);
      const height = offenseHeights[index] ?? 0;
      if (distance < bestDistance || (distance === bestDistance && height > bestHeight)) {
        best = index;
        bestDistance = distance;
        bestHeight = height;
      }
    }
    defenderMatchups[defenderIndex] = best;
  }
  const defenderHelpAvailability = scratch.defenderHelpAvailability;
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const defender = defense[defenderIndex]!;
    const threat = offenseThreats[defenderMatchups[defenderIndex] ?? 0] ?? 0;
    const pull = clamp((threat - tuner.stretchPullThreshold) / tuner.stretchPullRange, 0, 1);
    const mobility = clamp((defender.ratings.perimeterDefense - 50) / 40, 0, 1);
    const displacement = pull * (1 - tuner.stretchMobilityRecovery * mobility);
    defenderHelpAvailability[defenderIndex] = clamp(1 - (1 - tuner.rimAvailabilityMin) * displacement, tuner.rimAvailabilityMin, 1);
  }
  const rimAvailability = defenderHelpAvailability[protectorIndex] ?? 1;
  const deterrenceBase =
    clamp((rimStrength - tuner.rimDeterrencePivot) / tuner.rimDeterrenceRange, 0, 1) * tuner.rimDeterrenceMax * rimAvailability;

  const helpAvailabilityByZone = scratch.helpAvailabilityByZone;
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const help = defenderHelpAvailability[defenderIndex] ?? 1;
    const rowOffset = defenderIndex * INTERACTION_ZONE_COUNT;
    for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
      const available = 1 - (1 - help) * (DEFENDER_ZONE_AVAIL_WEIGHTS[zoneIndex] ?? 0);
      helpAvailabilityByZone[rowOffset + zoneIndex] = available < 0.35 ? 0.35 : available > 1 ? 1 : available;
    }
  }
  for (let shooterIndex = 0; shooterIndex < count; shooterIndex += 1) {
    for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
      const onBall = defenderMatchups[defenderIndex] === shooterIndex;
      const base = defenderAvailabilityStart + (shooterIndex * defenseCount + defenderIndex) * INTERACTION_ZONE_COUNT;
      if (onBall) {
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) target[base + zoneIndex] = 1;
      } else {
        const rowOffset = defenderIndex * INTERACTION_ZONE_COUNT;
        for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
          target[base + zoneIndex] = helpAvailabilityByZone[rowOffset + zoneIndex] ?? 1;
        }
      }
    }
  }
  const defenderReboundAvailability = scratch.defenderReboundAvailability;
  for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
    const help = defenderHelpAvailability[defenderIndex] ?? 1;
    const value = 0.5 + 0.5 * help;
    const clampedValue = value < 0.5 ? 0.5 : value > 1 ? 1 : value;
    defenderReboundAvailability[defenderIndex] = clampedValue;
    target[defenderReboundAvailabilityStart + defenderIndex] = clampedValue;
  }
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    const drive = 0.65 + (player?.tendencies.driveRate ?? 0) / 60;
    const driveFactor = drive < 0.65 ? 0.65 : drive > 1.3 ? 1.3 : drive;
    const base = rimDeterrenceStart + i * INTERACTION_ACTION_COUNT;
    for (let actionIndex = 0; actionIndex < INTERACTION_ACTION_COUNT; actionIndex += 1) {
      const value =
        deterrenceBase *
        (ACTION_DRIVE_VALUES[actionIndex] ?? 1) *
        driveFactor *
        (1 + tuner.workloadDeterrenceScale * (player === undefined ? 0 : workloadExcessOf(offensePrep, i, player)));
      target[base + actionIndex] = value < 0 ? 0 : value > 0.6 ? 0.6 : value;
    }
  }

  for (let shooterIndex = 0; shooterIndex < count; shooterIndex += 1) {
    const shooter = offense[shooterIndex];
    const threePoint = shooter?.ratings.threePoint ?? 68;
    for (let defenderIndex = 0; defenderIndex < defenseCount; defenderIndex += 1) {
      const defender = defense[defenderIndex]!;
      const ratings = defender.ratings;
      const block = foulScaleBlockFor(threePoint, ratings.block, ratings.interiorDefense, ratings.defensiveIq, ratings.perimeterDefense);
      target.set(block, foulScaleStart + (shooterIndex * defenseCount + defenderIndex) * INTERACTION_CELLS);
    }
  }

  cachedBaselineBlock ??= baselineBlockTable();
  for (let i = 0; i < cachedBaselineBlock.length; i += 1) target[baselineStart + i] = cachedBaselineBlock[i]!;

  const ratio = clamp((offensePrep.offensiveReboundMean - defensePrep.defensiveReboundMean) / 50, -1.3, 1.3);
  const defRebWeights = defensePrep.rebounderWeights[1] ?? [];
  let defRebWeightTotal = 0;
  for (let i = 0; i < defRebWeights.length; i += 1) defRebWeightTotal += defRebWeights[i] ?? 0;
  let teamReboundAvailability = 0;
  if (defRebWeightTotal > 0) {
    for (let index = 0; index < defenseCount; index += 1) {
      teamReboundAvailability += (defRebWeights[index] ?? 0) * (defenderReboundAvailability[index] ?? 1);
    }
    teamReboundAvailability /= defRebWeightTotal;
  } else {
    let availabilitySum = 0;
    for (let index = 0; index < defenseCount; index += 1) availabilitySum += defenderReboundAvailability[index] ?? 1;
    teamReboundAvailability = availabilitySum / Math.max(1, defenseCount);
  }
  const reboundAvailabilityPenalty = (1 - teamReboundAvailability) * tuner.reboundAvailabilityScale;
  for (let zoneIndex = 0; zoneIndex < INTERACTION_ZONE_COUNT; zoneIndex += 1) {
    const zoneExtra = zoneIndex < 2 ? tuner.reboundExtraScale * 0.22 : -tuner.reboundExtraScale * 0.18;
    const availabilityExtra = reboundAvailabilityPenalty * (REBOUND_ZONE_WEIGHT_VALUES[zoneIndex] ?? 0);
    target[reboundStart + zoneIndex] = clamp(ratio * tuner.reboundExtraScale + zoneExtra + availabilityExtra, -0.045, 0.075);
  }
  for (let i = 0; i < count; i += 1) {
    const player = offense[i];
    if (player === undefined) continue;
    const key = offensePrep.keyOf(player);
    target[selfVolumeStart + i] = offensePrep.selfVolumePenalty.get(key) ?? 0;
    target[assistedVolumeStart + i] = offensePrep.assistedVolumePenalty.get(key) ?? 0;
  }
  target[paceIndex] = teamPaceFactor(offense, pressure);
  for (let i = 0; i < 6; i += 1) target[startFactorsIndex + i] = INTERACTION_START_FACTORS[i]!;
  target[adaptationIndex] =
    count === 5 && defenseCount === 5
      ? tuner.adaptationStrength *
        eraAdaptationScale(offensePrep.profile?.targets.threePointRate.value ?? MODERN_3P_RATE) *
        (offensePrep.adaptationScale ?? 1)
      : 0;
  target[interactionActiveIndex] = 1;
  return { length: cursor - offset, securityScale };
}

export function teamPaceFactor(players: readonly SimulationPlayer[], pressureVsSlot?: readonly number[]): number {
  const tuner = ENGINE_CONSTANTS.interaction;
  const count = players.length;
  let transition = 0;
  let speed = 0;
  let post = 0;
  let pass = 0;
  let drive = 0;
  let three = 0;
  for (let index = 0; index < count; index += 1) {
    const player = players[index]!;
    transition += player.tendencies.transitionRate;
    speed += player.ratings.speed;
    post += player.tendencies.postUpRate;
    pass += player.tendencies.passRate;
    drive += player.tendencies.driveRate;
    three += player.tendencies.threePointRate;
  }
  const divisor = Math.max(1, count);
  const transitionMean = transition / divisor;
  const speedMean = speed / divisor;
  const postMean = post / divisor;
  const passMean = pass / divisor;
  const driveMean = drive / divisor;
  const threeRateMean = three / divisor;
  let pressureMean = 0.68;
  if (pressureVsSlot !== undefined) {
    let sum = 0;
    for (let index = 0; index < pressureVsSlot.length; index += 1) sum += pressureVsSlot[index] ?? 0;
    pressureMean = sum / Math.max(1, pressureVsSlot.length);
  }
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
  const skill = clamp((player.ratings.threePoint - 52) / 38, 0, 1.25) * fatigueGravityScale(player);
  const volume = clamp(player.tendencies.threePointRate / 26, 0.12, 1.15);
  const offBall = clamp((player.tendencies.spotUpRate + player.tendencies.cutRate) / 36, 0.55, 1.25);
  const threat = skill * volume * offBall;
  shootingThreatCache.set(player, threat);
  return threat;
}

const interiorThreatCache = new WeakMap<SimulationPlayer, number>();

/**
 * Interior gravity: how much a post hub or vertical lob/roll finisher
 * collapses help into the paint and opens perimeter looks for teammates.
 * Built from finishing role (post-up + roll/cut tendencies), interior
 * scoring, vertical/rim frequency, and anchored FG% efficiency; not raw
 * overall rating, so a slow low-efficiency big does not get lob gravity.
 */
export function interiorGravityThreat(player: SimulationPlayer): number {
  const cached = interiorThreatCache.get(player);
  if (cached !== undefined) return cached;
  const r = player.ratings;
  const t = player.tendencies;
  const interior = interiorScoringScore(player);
  const post = Math.min(1.3, t.postUpRate / 26) * Math.min(1.3, r.postScoring / 80) * interior;
  const roll = (t.pickAndRollRollManRate * 0.85 + t.cutRate * 0.5) / 38;
  const anchorFg = player.anchors?.fieldGoalPct ?? 0.5;
  const efficiency = 0.75 + clamp((anchorFg - 0.48) / 0.22, 0, 0.45);
  const lob = Math.min(1.4, roll) * (0.55 + Math.min(0.75, r.vertical / 100)) * (0.5 + Math.min(0.8, t.rimFrequency / 70)) * efficiency;
  // Lob gravity is weighted slightly above post gravity because the roll
  // threat forces weakside help to stay attached for the entire action.
  const threat = post * 0.9 + lob * 1.25;
  interiorThreatCache.set(player, threat);
  return threat;
}

const GRAVITY_WEIGHTS: readonly number[] = [1, 0.72, 0.5, 0.34];

function descendingOrder(values: readonly number[]): number[] {
  const count = values.length;
  const order = new Array<number>(count);
  for (let slot = 0; slot < count; slot += 1) {
    const value = values[slot] ?? 0;
    let position = slot - 1;
    while (position >= 0 && (values[order[position]!] ?? 0) < value) {
      order[position + 1] = order[position]!;
      position -= 1;
    }
    order[position + 1] = slot;
  }
  return order;
}

/**
 * Zone-specific spacing bonus per shooter from the OTHER four players'
 * gravity, with diminishing returns. Returns [shooter][zone] make-prob
 * points. The shooter never contributes to his own gravity.
 */
export function gravityBonuses(players: readonly SimulationPlayer[], includeNewDifferentials = true): number[][] {
  const tuner = ENGINE_CONSTANTS.interaction;
  const count = players.length;
  const threats = new Array<number>(count);
  const interiorThreats = new Array<number>(count);
  const creationScores = new Array<number>(count);
  for (let index = 0; index < count; index += 1) {
    const player = players[index]!;
    threats[index] = shootingThreat(player);
    interiorThreats[index] = interiorGravityThreat(player);
    creationScores[index] = cachedCreationScore(player);
  }
  // Sort slot indices descending once; each shooter's "others" ranking is
  // that order with the shooter skipped (ties carry equal values).
  const order = descendingOrder(threats);
  const interiorOrder = descendingOrder(interiorThreats);
  const creationOrder = descendingOrder(creationScores);
  const bonuses = new Array<number[]>(count);
  for (let shooterSlot = 0; shooterSlot < count; shooterSlot += 1) {
    let gravity = 0;
    let rank = 0;
    for (let index = 0; index < count; index += 1) {
      const other = order[index]!;
      if (other === shooterSlot) continue;
      gravity += (GRAVITY_WEIGHTS[rank] ?? 0.2) * (threats[other] ?? 0);
      rank += 1;
    }
    const rimBonus = 0.044 * Math.tanh((gravity - 1.3) / 0.8);
    // Dominant paint/lob threats pull weakside help and open perimeter
    // looks. Only the strongest two other interior threats count, with the
    // second discounted, and the effect is zero below the league pivot.
    let firstInterior = 0;
    let secondInterior = 0;
    let interiorRank = 0;
    for (let index = 0; index < count; index += 1) {
      const other = interiorOrder[index]!;
      if (other === shooterSlot) continue;
      if (interiorRank === 0) firstInterior = interiorThreats[other] ?? 0;
      else if (interiorRank === 1) secondInterior = interiorThreats[other] ?? 0;
      interiorRank += 1;
      if (interiorRank >= 2) break;
    }
    const interiorGravity = firstInterior + tuner.interiorGravitySecondWeight * secondInterior;
    const interiorBonus = includeNewDifferentials
      ? tuner.interiorGravityMax * clamp((interiorGravity - tuner.interiorGravityPivot) / tuner.interiorGravityRange, 0, 1)
      : 0;
    // Elite creators lift teammates' shot quality (cleaner assisted looks),
    // independently of spacing gravity. Only the positive side applies, so
    // creator-less lineups keep their existing read.
    let bestOtherCreation = 0;
    let secondOtherCreation = 0;
    for (let index = 0; index < count; index += 1) {
      const other = creationOrder[index]!;
      if (other === shooterSlot) continue;
      if (bestOtherCreation === 0) bestOtherCreation = creationScores[other] ?? 0;
      else {
        secondOtherCreation = creationScores[other] ?? 0;
        break;
      }
    }
    const creationLift = 0.016 * Math.max(0, Math.tanh((bestOtherCreation - 0.72) / 0.16));
    // Secondary creation is signed around the lineup-median second creator:
    // a real connector (e.g. Draymond/Diaw) unlocks 4-on-3 threes and
    // layups, while a pure 3&D forward leaves the primary star to create
    // alone. Signed centering keeps average lineups' scoring mean intact.
    const secondaryCreationLift = includeNewDifferentials
      ? tuner.secondaryCreationScale * Math.tanh((secondOtherCreation - tuner.secondaryCreationPivot) / tuner.secondaryCreationRange)
      : 0;
    bonuses[shooterSlot] = [
      rimBonus + creationLift + secondaryCreationLift * 0.25,
      rimBonus * 0.95 + creationLift * 0.9 + secondaryCreationLift * 0.35 + interiorBonus * 0.15,
      rimBonus * 0.6 + creationLift * 0.5 + secondaryCreationLift * 0.45 + interiorBonus * 0.5,
      rimBonus * 0.4 + secondaryCreationLift * 0.85 + interiorBonus,
      rimBonus * 0.4 + secondaryCreationLift * 0.85 + interiorBonus,
    ];
  }
  return bonuses;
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
