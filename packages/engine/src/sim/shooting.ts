import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { positionDefenseOf, positionOfSlot } from './position-responsibilities.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS } from './constants.ts';
import {
  blendedZoneWeights,
  effectiveThreePointSkill,
  isThreePointZone,
  twoPointZoneSharesFromBlend,
  zoneSkillRating,
  type ActionType,
} from './usage.ts';
import { ratingSplit } from '../domain/rating-splits.ts';
import { fatigueGravityScale, shootingFatiguePenalty } from './shooting-fatigue.ts';
export interface ShotPrep {
  spacing: number;
  twoPointAnchor: number | null;
  defenderResponsibilitySlot?: number;
  /** Excess-volume make-probability penalty for this shooter (see constants.volumeEfficiency). */
  volumePenalty?: number;
}
export function teamSpacing(team: SimulationTeam): number {
  return (
    team.players.reduce((sum, p) => {
      const skill = (effectiveThreePointSkill(p.ratings) / 100) * fatigueGravityScale(p);
      const volume = p.tendencies.threePointRate / 100;
      return sum + skill * (0.4 + 0.6 * volume);
    }, 0) / team.players.length
  );
}
export function shotQualityBonus(action: ActionType, zone: ShotZone): number {
  return ENGINE_CONSTANTS.shotQuality[action][zone];
}

function skillCurve(rating: number): number {
  const x = (rating - 70) / 30;
  return x + 0.6 * x * Math.abs(x);
}
export function shotComponents(
  shooter: SimulationPlayer,
  profile: EraSimulationProfile,
  zone: ShotZone,
  action: ActionType,
  spacing: number,
  twoPointAnchor: number | null,
  evidence: HavocEvidence | undefined,
  volumePenalty = 0,
): readonly [number, number, number, number, number, number, number] {
  const C = ENGINE_CONSTANTS;
  const three = isThreePointZone(zone);
  const threeAuthoritative = evidence?.isAuthoritative('three-point-accuracy') === true;
  const reconstructed = three && !threeAuthoritative ? shooter.reconstructedThreePoint : undefined;
  const hasReconstructed = reconstructed !== undefined;
  const observed = three && !threeAuthoritative ? shooter.anchors?.threePointPct : null;
  const hasObserved = observed !== null && observed !== undefined;
  const anchor = three ? null : twoPointAnchor;
  const base = three
    ? hasObserved
      ? observed * C.observedThreePointBlend + profile.targets.threePointPct.value * (1 - C.observedThreePointBlend)
      : hasReconstructed
        ? reconstructed.accuracyConservative
        : C.zoneBaseMake[zone]
    : C.zoneBaseMake[zone] * (anchor ?? 1);
  const zoneSkill = zoneSkillRating(shooter, zone, action);
  const skill = three
    ? hasObserved
      ? ((zoneSkill - 70) / 100) * C.anchoredThreePointSkillRange
      : hasReconstructed
        ? skillCurve(zoneSkill) * C.skillRange * 0.5
        : skillCurve(zoneSkill) * C.skillRange
    : skillCurve(zoneSkill) * C.skillRange * (anchor !== null ? C.twoPointAnchorSkillScale : 1);

  const era = anchor !== null || hasObserved || hasReconstructed ? 0 : (profile.parameters.leagueTsPct - 0.55) * C.eraEfficiencyWeight;
  const spacingBonus = three ? 0 : (spacing - 0.5) * C.spacingBonusScale;
  const quality = three ? 0 : shotQualityBonus(action, zone);
  // Post-anchor fatigue (see shooting-fatigue.ts): subtracted after the
  // anchor-based base/skill terms so tired legs cost anchored and
  // generated shooters comparably in every zone.
  const calibration = (three && !hasObserved ? C.threePointCalibrationOffset : 0) - volumePenalty - shootingFatiguePenalty(shooter, zone);
  const floor =
    three && reconstructed !== undefined
      ? zone === 'cornerThree'
        ? reconstructed.zoneFloors.cornerThree
        : reconstructed.zoneFloors.aboveBreakThree
      : C.zoneMakeFloor[zone];
  return [base, skill, era, spacingBonus, quality, calibration, floor];
}
export function blockComponents(
  defender: SimulationPlayer,
  zone: ShotZone,
  action: ActionType,
  evidence: HavocEvidence | undefined,
): readonly [number, number] {
  const c = ENGINE_CONSTANTS;
  const anchors = evidence?.isAuthoritative('block-anchor') ? undefined : defender.anchors;
  const per48 = anchors && anchors.minutesPerGame > 0 ? (anchors.blocksPerGame / anchors.minutesPerGame) * 48 : 0;
  const anchorBonus =
    per48 > c.blockAnchorFloorPer48 ? Math.min(c.blockAnchorMax, (per48 - c.blockAnchorFloorPer48) * c.blockAnchorScale) : 0;
  const attemptFactor = 0.75 + Math.min(20, defender.tendencies.blockAttemptRate) / 40;
  if (zone === 'rim') {
    const base = Math.min(c.blockRimMax, Math.max(0, ((defender.ratings.block - 40) / 60) * c.blockRimMax));
    return [
      (base + (action === 'isolation' || action === 'pickAndRoll' ? c.blockDriveBonus : 0) + anchorBonus) * attemptFactor,
      c.blockRimMax + c.blockDriveBonus + c.blockAnchorMax,
    ];
  }
  if (zone === 'shortMid') {
    return [(Math.max(0, ((defender.ratings.block - 50) / 50) * c.blockMidMax) + anchorBonus * 0.5) * attemptFactor, c.blockMidMax];
  }
  return [Math.max(0, ((defender.ratings.perimeterDefense - 60) / 40) * c.blockThreeMax) * attemptFactor, c.blockThreeMax];
}
export function contestPenalty(defender: SimulationPlayer, zone: ShotZone, responsibilitySlot?: number): number {
  const r = defender.ratings;
  const interior =
    r.interiorDefense +
    0.35 * (ratingSplit(r, 'rimProtection') - r.interiorDefense) +
    0.2 * (ratingSplit(r, 'postDefense') - r.interiorDefense);
  const perimeter =
    r.perimeterDefense +
    0.3 * (ratingSplit(r, 'onBallContainment') - r.perimeterDefense) +
    0.25 * (ratingSplit(r, 'perimeterContest') - r.perimeterDefense) +
    0.1 * (ratingSplit(r, 'screenNavigation') - r.perimeterDefense);
  const iq = r.defensiveIq + 0.35 * (ratingSplit(r, 'helpDefense') - r.defensiveIq);
  let contest: number;
  if (zone === 'rim' || zone === 'shortMid') {
    contest = interior * 0.6 + iq * 0.25 + r.strength * 0.15;
  } else if (zone === 'longMid') {
    contest = interior * 0.35 + perimeter * 0.35 + iq * 0.3;
  } else {
    contest = perimeter * 0.6 + iq * 0.4;
  }
  // Below-pivot defenders blow rotations harder: the ratio steepens under
  // the pivot (above-pivot reads unchanged) so weak defenders cost visibly
  // more than average ones concede. Softened 1.3 → 1.12: at 1.3 the penalty
  // stacked with weakness retention into 30%+ blowout rates.
  const pivotRatio =
    ((contest - ENGINE_CONSTANTS.contestRatioPivot) / ENGINE_CONSTANTS.contestRatioRange) *
    (contest < ENGINE_CONSTANTS.contestRatioPivot ? 1.12 : 1);
  const ratio = Math.min(1, Math.max(ENGINE_CONSTANTS.contestMin / ENGINE_CONSTANTS.contestMax, pivotRatio));
  const perimeterSlotScale =
    responsibilitySlot === undefined ? 1 : positionDefenseOf(defender.ratings, positionOfSlot(responsibilitySlot)).perimeterContestScale;
  const fit = zone === 'rim' || zone === 'shortMid' ? 1 : zone === 'longMid' ? (1 + perimeterSlotScale) / 2 : perimeterSlotScale;
  return Math.max(ENGINE_CONSTANTS.contestMin, ratio * ENGINE_CONSTANTS.contestMax * fit);
}
export function observedTwoPointPct(shooter: SimulationPlayer, evidence?: HavocEvidence): number | null {
  if (evidence?.isAuthoritative('two-point-accuracy') === true) return null;
  const anchors = shooter.anchors;
  if (!anchors) return null;
  const reconstructed = shooter.reconstructedThreePoint;
  const threeRate = anchors.threePointAttemptRate ?? reconstructed?.attemptRateConservative ?? null;
  if (threeRate === null) return null;
  const twoShare = 1 - threeRate;
  if (twoShare < 1e-6) return null;
  const threePct = anchors.threePointPct ?? reconstructed?.accuracyConservative ?? anchors.fieldGoalPct;
  const twoPct = (anchors.fieldGoalPct - threeRate * threePct) / twoShare;
  return Math.min(0.7, Math.max(0.32, twoPct));
}
export function twoPointAnchorFactor(
  shooter: SimulationPlayer,
  profile: EraSimulationProfile,
  blend: readonly number[] = blendedZoneWeights(shooter, profile),
  evidence?: HavocEvidence,
): number | null {
  const observed = observedTwoPointPct(shooter, evidence);
  if (observed === null) return null;
  const shares = twoPointZoneSharesFromBlend(blend);
  const bases = [ENGINE_CONSTANTS.zoneBaseMake.rim, ENGINE_CONSTANTS.zoneBaseMake.shortMid, ENGINE_CONSTANTS.zoneBaseMake.longMid];
  let weighted = 0;
  let total = 0;
  for (let i = 0; i < shares.length; i += 1) {
    const share = shares[i] ?? 0;
    weighted += share * (bases[i] ?? 0);
    total += share;
  }
  if (total <= 0) return null;
  const expected = weighted / total;
  if (expected <= 0) return null;
  const factor = observed / expected;
  return Math.min(ENGINE_CONSTANTS.twoPointAnchorMax, Math.max(ENGINE_CONSTANTS.twoPointAnchorMin, factor));
}
export function blockProbability(
  defender: SimulationPlayer,
  zone: ShotZone,
  action: ActionType,
  evidence?: HavocEvidence,
  pointDelta = 0,
): number {
  const [value, max] = blockComponents(defender, zone, action, evidence);
  return Math.min(max + (pointDelta > 0 ? pointDelta : 0), Math.max(0, value + pointDelta));
}
export interface HavocShotProbabilityAdjustments {
  contestScale?: number;
  contestPointDelta?: number;
  makePointDelta?: number;
  shooterEvidence?: HavocEvidence;
  defenderEvidence?: HavocEvidence;
}
export function makeProbability(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
  zone: ShotZone,
  action: ActionType,
  periodSecondsRemaining: number,
  prep: ShotPrep,
  effectsAdjustment = 0,
  havoc?: HavocShotProbabilityAdjustments,
): number {
  const [base, skill, era, spacing, quality, calibration, floor] = shotComponents(
    shooter,
    profile,
    zone,
    action,
    prep.spacing,
    prep.twoPointAnchor,
    havoc?.shooterEvidence,
    prep.volumePenalty ?? 0,
  );
  const contestScale = havoc?.contestScale ?? 1;
  const contest =
    -contestPenalty(defender, zone, prep.defenderResponsibilitySlot) * contestScale +
    (havoc?.contestPointDelta ?? 0) +
    (havoc?.makePointDelta ?? 0);
  const latePenalty = periodSecondsRemaining <= 4 ? -(0.04 + Math.min(1, Math.max(0, (4 - periodSecondsRemaining) / 4)) * 0.06) : 0;
  const raw = base + skill + contest + era + spacing + quality + latePenalty + calibration + effectsAdjustment;
  return Math.min(0.97, Math.max(floor, Math.max(0.03, raw)));
}
