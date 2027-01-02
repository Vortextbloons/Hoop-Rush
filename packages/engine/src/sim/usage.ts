import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import type { Rng, WeightedPickTable } from './rng.ts';
import { buildTrustedWeightedPickTable } from './rng.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS, type PositionResponsibilityModifiers } from './constants.ts';
import { creationScore, effectiveThreeSkill, interiorScoringScore, spacingScore } from '../domain/archetypes.ts';
import { ratingSplit } from '../domain/rating-splits.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { creationResponsibility } from './offense.ts';
export type ActionType = 'isolation' | 'pickAndRoll' | 'pickAndRollRoll' | 'postUp' | 'spotUp' | 'cut' | 'transition';
export type PossessionStartType = 'neutral' | 'madeBasket' | 'deadBall' | 'liveTurnover' | 'defensiveRebound' | 'offensiveRebound';
export const ACTION_TYPES: readonly ActionType[] = ['isolation', 'pickAndRoll', 'pickAndRollRoll', 'postUp', 'spotUp', 'cut', 'transition'];
const ACTION_INDEX: Record<ActionType, number> = {
  isolation: 0,
  pickAndRoll: 1,
  pickAndRollRoll: 2,
  postUp: 3,
  spotUp: 4,
  cut: 5,
  transition: 6,
};
export interface ShotSelection {
  shooter: SimulationPlayer;
  initiator: SimulationPlayer;
  passed: boolean;
}
export function initiatorWeight(player: SimulationPlayer, modifiers: PositionResponsibilityModifiers): number {
  return creationResponsibility(player) * modifiers.initiation;
}
export function teamInitiatorWeights(
  team: SimulationTeam,
  positionModifiers: ReadonlyMap<string, PositionResponsibilityModifiers>,
  keyOf: (player: SimulationPlayer) => string = (player) => player.playerId,
): number[] {
  const weights = new Array<number>(team.players.length);
  for (let index = 0; index < team.players.length; index += 1) {
    const player = team.players[index];
    if (player === undefined) {
      weights[index] = 0;
      continue;
    }
    const modifiers = positionModifiers.get(keyOf(player)) ?? positionModifiers.get(player.playerId) ?? identityModifiers;
    weights[index] = initiatorWeight(player, modifiers);
  }
  return weights;
}
export const identityModifiers: PositionResponsibilityModifiers = {
  initiation: 1,
  pnrHandler: 1,
  rollMan: 1,
  postUp: 1,
  rebounding: 1,
  rimProtection: 1,
};
export function spacingWeight(player: SimulationPlayer): number {
  return 0.55 + 0.9 * spacingScore(player);
}
export function actionWeights(initiator: SimulationPlayer, modifiers: PositionResponsibilityModifiers): number[] {
  const t = initiator.tendencies;
  const r = initiator.ratings;
  const transitionSpeed = 0.6 * r.speed + 0.2 * ratingSplit(r, 'acceleration') + 0.2 * ratingSplit(r, 'lateralQuickness');
  const transitionWeight = t.transitionRate * (0.5 + transitionSpeed / 100);
  // Great shot selectors lean away from forced isolation/post touches; this
  // delta is zero for legacy ratings whose shotSelection equals offensiveIq.
  const selectionBias = (ratingSplit(r, 'shotSelection') - r.offensiveIq) / 100;
  const isoWeight = t.isolationRate * Math.max(0.6, 1 - 0.3 * selectionBias);
  const postWeight = t.postUpRate * Math.max(0.65, 1 - 0.2 * selectionBias);
  const spotWeight = t.spotUpRate * Math.max(0.7, 1 + 0.2 * selectionBias);
  const weights = [
    isoWeight,
    t.pickAndRollBallHandlerRate * modifiers.pnrHandler,
    t.pickAndRollRollManRate * modifiers.rollMan,
    postWeight * modifiers.postUp,
    spotWeight,
    t.cutRate,
    transitionWeight,
  ];
  return weights.some((weight) => weight > 0) ? weights : ACTION_TYPES.map(() => 1);
}
export interface ActionStartTables {
  readonly byStart: Record<PossessionStartType, WeightedPickTable>;
}
const ACTION_START_TYPES: readonly PossessionStartType[] = [
  'neutral',
  'madeBasket',
  'deadBall',
  'liveTurnover',
  'defensiveRebound',
  'offensiveRebound',
];
export function scaledActionWeights(weights: readonly number[], start: PossessionStartType): number[] {
  const transitionIndex = ACTION_INDEX.transition;
  const scale = ENGINE_CONSTANTS.transitionStartMultiplier[start];
  const scaled = new Array<number>(ACTION_TYPES.length);
  for (let i = 0; i < ACTION_TYPES.length; i += 1) {
    const raw = weights[i] ?? 0;
    scaled[i] = Math.max(0, i === transitionIndex ? raw * scale : raw);
  }
  return scaled;
}
export function buildActionStartTables(weights: readonly number[]): ActionStartTables {
  const byStart = {} as Record<PossessionStartType, WeightedPickTable>;
  const transitionIndex = ACTION_INDEX.transition;
  for (let startIndex = 0; startIndex < ACTION_START_TYPES.length; startIndex += 1) {
    const start = ACTION_START_TYPES[startIndex]!;
    const scale = ENGINE_CONSTANTS.transitionStartMultiplier[start];
    const clamped = new Array<number>(ACTION_TYPES.length);
    let total = 0;
    for (let i = 0; i < ACTION_TYPES.length; i += 1) {
      const raw = weights[i] ?? 0;
      const value = Math.max(0, i === transitionIndex ? raw * scale : raw);
      clamped[i] = value;
      total += value;
    }
    byStart[start] = { weights: clamped, total };
  }
  return { byStart };
}
export function pickPreparedAction(tables: ActionStartTables, rng: Rng, start: PossessionStartType): ActionType {
  return rng.weightedPickTable(ACTION_TYPES, tables.byStart[start]);
}
export function pickAction(
  _initiator: SimulationPlayer,
  weights: readonly number[],
  rng: Rng,
  start: PossessionStartType = 'neutral',
): ActionType {
  return pickPreparedAction(buildActionStartTables(weights), rng, start);
}
export function passProbability(initiator: SimulationPlayer, action: ActionType): number {
  const actionBase =
    action === 'spotUp' || action === 'cut' || action === 'transition'
      ? 0.9
      : action === 'pickAndRollRoll'
        ? 0.78
        : action === 'pickAndRoll'
          ? 0.53
          : action === 'postUp'
            ? 0.35
            : 0.17;
  const passingFactor = 0.65 + initiator.tendencies.passRate / 100 + creationScore(initiator) * 0.15;
  return Math.min(0.97, Math.max(0.05, actionBase * 1.2 * passingFactor));
}
export interface TeammateShotWeights {
  teammates: SimulationPlayer[];
  weights: number[];
  pickTable: WeightedPickTable;
}
export interface TeammateShots {
  byAction: TeammateShotWeights[];
}
export function teammateShotWeightsFor(
  teammates: SimulationPlayer[],
  action: ActionType,
  positionModifiers: ReadonlyMap<string, PositionResponsibilityModifiers>,
  keyOf: (player: SimulationPlayer) => string,
  demandOf: (player: SimulationPlayer) => number,
  actionFitOf?: (player: SimulationPlayer, action: ActionType) => number,
): TeammateShotWeights {
  const weights = teammates.map(
    (p) =>
      demandOf(p) *
      (actionFitOf !== undefined
        ? actionFitOf(p, action) *
          (action === 'pickAndRollRoll' ? (positionModifiers.get(keyOf(p))?.rollMan ?? positionModifiers.get(p.playerId)?.rollMan ?? 1) : 1)
        : action === 'pickAndRollRoll'
          ? (0.5 + p.tendencies.pickAndRollRollManRate / 50) *
            (0.6 + 0.4 * interiorScoringScore(p)) *
            (positionModifiers.get(keyOf(p))?.rollMan ?? positionModifiers.get(p.playerId)?.rollMan ?? 1)
          : action === 'postUp'
            ? 0.6 + 0.4 * interiorScoringScore(p)
            : spacingWeight(p)),
  );
  return { teammates, weights, pickTable: buildTrustedWeightedPickTable(weights) };
}
export function pickShot(
  shots: TeammateShots,
  initiator: SimulationPlayer,
  action: ActionType,
  rng: Rng,
  passP?: readonly number[],
): ShotSelection {
  const pass =
    passP === undefined ? passProbability(initiator, action) : (passP[ACTION_INDEX[action]] ?? passProbability(initiator, action));
  if (!rng.chance(pass)) {
    return { shooter: initiator, initiator, passed: false };
  }
  const selected = shots.byAction[ACTION_INDEX[action]];
  if (selected === undefined) throw new Error(`missing finishing distribution for ${action}`);
  if (selected.teammates.length === 0) return { shooter: initiator, initiator, passed: false };
  return { shooter: rng.weightedPickTable(selected.teammates, selected.pickTable), initiator, passed: true };
}
export interface DefenderBase {
  weights: number[][];
  /** Per-zone weight floor for glaring weak links hunted by the offense (interaction pass only). */
  huntWeights?: readonly (readonly number[])[];
  rimProtection: number[];
  baseSlots: readonly number[];
}
const defenderWeightCache = new WeakMap<SimulationPlayer, Float64Array>();

function defenderWeightRow(player: SimulationPlayer): Float64Array {
  const cached = defenderWeightCache.get(player);
  if (cached !== undefined) return cached;
  const r = player.ratings;
  const interior =
    r.interiorDefense +
    0.3 * (ratingSplit(r, 'rimProtection') - r.interiorDefense) +
    0.2 * (ratingSplit(r, 'postDefense') - r.interiorDefense);
  const perimeter =
    r.perimeterDefense +
    0.3 * (ratingSplit(r, 'onBallContainment') - r.perimeterDefense) +
    0.2 * (ratingSplit(r, 'perimeterContest') - r.perimeterDefense) +
    0.15 * (ratingSplit(r, 'screenNavigation') - r.perimeterDefense);
  const longMid = (interior + perimeter) / 2;
  const row = new Float64Array(SHOT_ZONES.length);
  row[0] = Math.max(0.25, (interior - 45) / 35);
  row[1] = Math.max(0.25, (interior - 45) / 35);
  row[2] = Math.max(0.25, (longMid - 45) / 35);
  row[3] = Math.max(0.25, (perimeter - 45) / 35);
  row[4] = Math.max(0.25, (perimeter - 45) / 35);
  defenderWeightCache.set(player, row);
  return row;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Weak-link hunting: boost the contest share of a defender who falls far
 * below his own team's zone-average defense, bounded to a share of the team
 * mean. Balanced teams (and every interaction-off mode) get no weights, so
 * league-wide defense and seeded fixed-five receipts stay untouched.
 */
function defenderHuntWeights(weights: readonly number[][], count: number, enabled: boolean): number[][] | undefined {
  if (!enabled || count < 2) return undefined;
  const tuner = ENGINE_CONSTANTS.interaction;
  const hunt: number[][] = [];
  let anyHunted = false;
  for (let zoneIndex = 0; zoneIndex < weights.length; zoneIndex += 1) {
    const row = weights[zoneIndex] ?? [];
    let total = 0;
    for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) total += row[defenderSlot] ?? 0;
    const meanWeight = total / count;
    const huntRow = new Array<number>(count).fill(0);
    for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
      const baseWeight = row[defenderSlot] ?? 0;
      const gap = meanWeight - baseWeight;
      if (gap <= tuner.weakLinkGapThreshold) continue;
      const over = clamp01((gap - tuner.weakLinkGapThreshold) / tuner.weakLinkGapRange);
      const target = meanWeight * (tuner.weakLinkMinShare + (tuner.weakLinkMaxShare - tuner.weakLinkMinShare) * over);
      if (target > baseWeight) {
        huntRow[defenderSlot] = target;
        anyHunted = true;
      }
    }
    hunt.push(huntRow);
  }
  return anyHunted ? hunt : undefined;
}

export function defenderBase(
  team: SimulationTeam,
  positionModifiers: ReadonlyMap<string, PositionResponsibilityModifiers>,
  keyOf: (player: SimulationPlayer) => string = (player) => player.playerId,
  baseSlotOf: (index: number) => number = (index) => index,
  interactionPass = false,
): DefenderBase {
  const count = team.players.length;
  const baseSlots = new Array<number>(count);
  for (let index = 0; index < count; index += 1) baseSlots[index] = baseSlotOf(index);
  const playerWeights: Float64Array[] = new Array<Float64Array>(count);
  for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
    playerWeights[defenderSlot] = defenderWeightRow(team.players[defenderSlot]!);
  }
  const zoneCount = SHOT_ZONES.length;
  const weights = new Array<number[]>(zoneCount);
  for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
    const row = new Array<number>(count);
    for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
      row[defenderSlot] = playerWeights[defenderSlot]![zoneIndex]!;
    }
    weights[zoneIndex] = row;
  }
  const rimProtection = new Array<number>(count);
  for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
    const defender = team.players[defenderSlot]!;
    rimProtection[defenderSlot] =
      positionModifiers.get(keyOf(defender))?.rimProtection ?? positionModifiers.get(defender.playerId)?.rimProtection ?? 1;
  }
  const huntWeights = defenderHuntWeights(weights, count, interactionPass);
  return { weights, ...(huntWeights === undefined ? {} : { huntWeights }), rimProtection, baseSlots };
}

export function defenderWeightedTable(base: DefenderBase, zoneIndex: number, shooterSlot: number, count: number): WeightedPickTable {
  const interior = zoneIndex === 0 || zoneIndex === 1;
  const matchBonus = interior ? ENGINE_CONSTANTS.positionMatchBonus : ENGINE_CONSTANTS.perimeterMatchBonus;
  const zoneWeights = base.weights[zoneIndex] ?? [];
  const huntWeights = base.huntWeights?.[zoneIndex];
  const baseSlots = base.baseSlots;
  const shooterBaseSlot = baseSlots[shooterSlot] ?? shooterSlot;
  const slotWeights = new Array<number>(count);
  let total = 0;
  for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
    const defenderBaseSlot = baseSlots[defenderSlot] ?? defenderSlot;
    const match = defenderBaseSlot === shooterBaseSlot ? matchBonus : 1;
    const rim = interior ? (base.rimProtection[defenderSlot] ?? 1) : 1;
    const baseWeight = zoneWeights[defenderSlot] ?? 0;
    const huntWeight = huntWeights?.[defenderSlot] ?? 0;
    const value = Math.max(0, Math.max(baseWeight, huntWeight) * match * rim);
    slotWeights[defenderSlot] = value;
    total += value;
  }
  return { weights: slotWeights, total };
}
export function threePointTarget(shooter: SimulationPlayer, profile: EraSimulationProfile, evidence?: HavocEvidence): number {
  const f = shooter.tendencies;
  const eraThreeRate = profile.parameters.league3PARate;
  const observedRate = evidence?.isAuthoritative('three-point-volume') ? undefined : shooter.anchors?.threePointAttemptRate;
  const observedPct = shooter.anchors?.threePointPct;
  const reconstructed = evidence?.isAuthoritative('three-point-volume') ? undefined : shooter.reconstructedThreePoint;
  if (observedRate === undefined) {
    return Math.min(
      0.65,
      Math.max(
        0.01,
        (f.threePointRate / 100) * ENGINE_CONSTANTS.threePointRateWeight + eraThreeRate * (1 - ENGINE_CONSTANTS.threePointRateWeight),
      ),
    );
  }
  if (observedRate === null && reconstructed !== undefined) {
    return Math.min(0.65, Math.max(0.01, reconstructed.attemptRateConservative));
  }
  if (observedPct === null || observedRate === null || observedRate < ENGINE_CONSTANTS.threePointEvidenceMinimum) {
    return 0;
  }
  if (observedRate < ENGINE_CONSTANTS.threePointLowVolumeThreshold) {
    return Math.min(
      ENGINE_CONSTANTS.threePointLowVolumeCap,
      Math.max(0, observedRate + eraThreeRate * ENGINE_CONSTANTS.threePointLowVolumeEraPull),
    );
  }
  return Math.min(
    0.65,
    Math.max(0.01, observedRate * (1 - ENGINE_CONSTANTS.threePointEraPull) + eraThreeRate * ENGINE_CONSTANTS.threePointEraPull),
  );
}
export function blendedZoneWeights(shooter: SimulationPlayer, profile: EraSimulationProfile): number[] {
  const f = shooter.tendencies;
  const eraMix = profile.parameters.zoneMix;
  const tendencyWeights = [f.rimFrequency, f.shortMidFrequency, f.longMidFrequency, f.cornerThreeFrequency, f.aboveBreakThreeFrequency];
  const tendencyTotal = tendencyWeights.reduce((sum, value) => sum + value, 0);
  const tendencyMix = tendencyWeights.map((value) => value / Math.max(1e-9, tendencyTotal));
  const eraWeights = [eraMix.rim, eraMix.shortMid, eraMix.longMid, eraMix.cornerThree, eraMix.aboveBreakThree];
  const blend = ENGINE_CONSTANTS.eraZoneMixBlend;
  return eraWeights.map((value, index) => value * (1 - blend) + (tendencyMix[index] ?? 0) * blend);
}
export function rescaleZoneWeights(blend: readonly number[], targetThreeRate: number): number[] {
  let currentTwo = 0;
  let currentThree = 0;
  const weights = new Array<number>(blend.length);
  for (let index = 0; index < blend.length; index += 1) {
    const value = blend[index] ?? 0;
    weights[index] = value;
    if (index < 3) currentTwo += value;
    else if (index < 5) currentThree += value;
  }
  if (currentTwo < 1e-9) currentTwo = 1e-9;
  const targetTwoRate = 1 - targetThreeRate;
  const threeScale = targetThreeRate / Math.max(1e-9, currentThree);
  const twoScale = targetTwoRate / currentTwo;
  for (let index = 0; index < weights.length; index += 1) {
    weights[index] = (weights[index] ?? 0) * (index < 3 ? twoScale : threeScale);
  }
  return weights;
}
export interface ZonePrep {
  blend: number[];
  threePointTarget: number;
  driveRate: number;
  base: number[];
  actionPickTables: Record<ActionType, WeightedPickTable>;
}
const zonePrepCache = new WeakMap<EraSimulationProfile, WeakMap<object, Map<string, ZonePrep>>>();
const zonePrepObjectIds = new WeakMap<object, number>();
let nextZonePrepObjectId = 1;
function zonePrepObjectId(value: object | undefined | null): number {
  if (value === undefined || value === null) return 0;
  const existing = zonePrepObjectIds.get(value);
  if (existing !== undefined) return existing;
  const id = nextZonePrepObjectId;
  nextZonePrepObjectId += 1;
  zonePrepObjectIds.set(value, id);
  return id;
}

export function zonePrep(shooter: SimulationPlayer, profile: EraSimulationProfile, evidence?: HavocEvidence): ZonePrep {
  // Zone preparation reads tendencies/anchors (not ratings), so fatigue
  // variants of the same player share it.
  let cacheKey: string | null = null;
  if (evidence === undefined) {
    let byTendencies = zonePrepCache.get(profile);
    if (byTendencies === undefined) {
      byTendencies = new WeakMap();
      zonePrepCache.set(profile, byTendencies);
    }
    let byKey = byTendencies.get(shooter.tendencies);
    if (byKey === undefined) {
      byKey = new Map();
      byTendencies.set(shooter.tendencies, byKey);
    }
    cacheKey = `${String(zonePrepObjectId(shooter.anchors))}|${String(zonePrepObjectId(shooter.reconstructedThreePoint))}`;
    const cached = byKey.get(cacheKey);
    if (cached !== undefined) return cached;
  }
  const blend = blendedZoneWeights(shooter, profile);
  const targetThreeRate = threePointTarget(shooter, profile, evidence);
  const driveRate = shooter.tendencies.driveRate;
  const base = rescaleZoneWeights(blend, targetThreeRate);
  const actionPickTables = {} as Record<ActionType, WeightedPickTable>;
  for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) {
    const action = ACTION_TYPES[actionIndex]!;
    actionPickTables[action] = buildTrustedWeightedPickTable(applyZonePulls(action, base, driveRate));
  }
  const result: ZonePrep = { blend, threePointTarget: targetThreeRate, driveRate, base, actionPickTables };
  if (cacheKey !== null) zonePrepCache.get(profile)?.get(shooter.tendencies)?.set(cacheKey, result);
  return result;
}
export function twoPointZoneSharesFromBlend(weights: readonly number[]): [number, number, number] {
  const total = (weights[0] ?? 0) + (weights[1] ?? 0) + (weights[2] ?? 0) || 1;
  return [(weights[0] ?? 0) / Math.max(1e-9, total), (weights[1] ?? 0) / Math.max(1e-9, total), (weights[2] ?? 0) / Math.max(1e-9, total)];
}
export function applyZonePulls(action: ActionType, base: readonly number[], driveRate: number): number[] {
  const weights = base.slice();
  weights[0] = (weights[0] ?? 0) * (action === 'transition' ? 1.1 : action === 'postUp' ? 1.02 : 1);
  if (action === 'isolation' || action === 'pickAndRoll') {
    weights[0] = weights[0] * (0.9 + Math.min(40, driveRate) / 100);
  }
  weights[1] = (weights[1] ?? 0) * (action === 'postUp' ? 1.05 : 1);
  return weights;
}
export function isThreePointZone(zone: ShotZone): boolean {
  return zone === 'cornerThree' || zone === 'aboveBreakThree';
}
export function zoneSkillRating(player: SimulationPlayer, zone: ShotZone, action?: ActionType): number {
  const r = player.ratings;
  const catchShoot = ratingSplit(r, 'catchAndShootThree');
  const pullUp = ratingSplit(r, 'pullUpThree');
  const corner = ratingSplit(r, 'cornerThree');
  const contact = ratingSplit(r, 'contactFinishing');
  const post = ratingSplit(r, 'postScoring');
  const layup = ratingSplit(r, 'drivingLayup');
  const dunk = ratingSplit(r, 'drivingDunk');
  switch (zone) {
    case 'rim': {
      const base = r.insideScoring;
      if (action === 'postUp') return base + 0.5 * (post - base);
      if (action === 'isolation' || action === 'pickAndRoll') {
        return base + 0.35 * (layup - base) + 0.15 * (contact - base);
      }
      if (action === 'cut' || action === 'transition' || action === 'pickAndRollRoll') {
        return base + 0.35 * (dunk - base) + 0.15 * (contact - base);
      }
      return base + 0.2 * (contact - base);
    }
    case 'shortMid': {
      const base = r.closeShot;
      return action === 'postUp' ? base + 0.35 * (post - base) : base;
    }
    case 'longMid':
      return r.midrange;
    case 'cornerThree': {
      const base = r.threePoint;
      let value = base + 0.55 * (corner - base);
      if (action === 'spotUp' || action === 'cut' || action === 'transition') value += 0.35 * (catchShoot - base);
      else if (action === 'isolation' || action === 'pickAndRoll') value += 0.3 * (pullUp - base);
      return value;
    }
    case 'aboveBreakThree': {
      const base = r.threePoint;
      let value = base;
      if (action === 'spotUp' || action === 'cut' || action === 'transition') value += 0.4 * (catchShoot - base);
      else if (action === 'isolation' || action === 'pickAndRoll') value += 0.45 * (pullUp - base);
      return value;
    }
  }
}

export function effectiveThreePointSkill(ratings: SimulationPlayer['ratings']): number {
  return effectiveThreeSkill(ratings);
}
