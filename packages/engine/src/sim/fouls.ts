import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { ratingSplit } from '../domain/rating-splits.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS } from './constants.ts';
import { isThreePointZone } from './usage.ts';
/** Shooter+profile part of the shooting-foul rate (`base * drawsFouls`), factored for reuse across defenders/zones. */
export function shootingFoulShooterFactor(shooter: SimulationPlayer, profile: EraSimulationProfile): number {
  const p = profile.parameters;
  const base = p.foulsPerPossession * p.shootingFoulShare * ENGINE_CONSTANTS.shootingFoulScale;
  const tendencyFactor = 0.5 + shooter.tendencies.freeThrowRate / 100;
  const observedRate = shooter.anchors?.freeThrowAttemptRate;
  const anchorFactor = observedRate === undefined ? 1 : Math.min(2, Math.max(0.4, observedRate / Math.max(1e-9, p.leagueFtaPerFga)));
  const drawsFouls = tendencyFactor * (1 - ENGINE_CONSTANTS.observedFoulDrawBlend) + anchorFactor * ENGINE_CONSTANTS.observedFoulDrawBlend;
  const contactBonus =
    1 +
    (0.18 * (ratingSplit(shooter.ratings, 'contactFinishing') - shooter.ratings.insideScoring) +
      0.1 * (ratingSplit(shooter.ratings, 'shotSelection') - shooter.ratings.offensiveIq)) /
      100;
  return base * drawsFouls * Math.max(0.8, contactBonus);
}

/** Defender part of the shooting-foul rate (profile-independent). */
export function shootingFoulDefenderFactor(defender: SimulationPlayer): number {
  const r = defender.ratings;
  const discipline =
    r.defensiveIq +
    0.35 * (ratingSplit(r, 'helpDefense') - r.defensiveIq) +
    0.2 * (ratingSplit(r, 'onBallContainment') - r.perimeterDefense);
  return (1 - (discipline - 50) / 200) * (0.85 + Math.min(15, defender.tendencies.foulRate) / 50);
}

export function shootingFoulZoneFactor(zone: ShotZone): number {
  return zone === 'rim' ? 1.4 : isThreePointZone(zone) ? 0.7 : 1;
}

export function shootingFoulProbability(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  zone: ShotZone,
  profile: EraSimulationProfile,
): number {
  return Math.min(
    0.25,
    Math.max(0.01, shootingFoulShooterFactor(shooter, profile) * shootingFoulZoneFactor(zone) * shootingFoulDefenderFactor(defender)),
  );
}
export function nonShootingFoulProbability(profile: EraSimulationProfile): number {
  const p = profile.parameters;
  return Math.min(0.3, Math.max(0.01, p.foulsPerPossession * (1 - p.shootingFoulShare)));
}
export function expectedNonShootingFouls(profile: EraSimulationProfile): number {
  const nsfPerTrip = nonShootingFoulProbability(profile);
  const defensiveShare = 1 - ENGINE_CONSTANTS.offensiveFoulShare;
  const continuationPerCheck = nsfPerTrip * defensiveShare;
  const continuationGeometric =
    1 +
    continuationPerCheck +
    continuationPerCheck * continuationPerCheck +
    continuationPerCheck * continuationPerCheck * continuationPerCheck;
  return nsfPerTrip * continuationGeometric;
}
export function foulerWeights(defense: SimulationTeam): number[] {
  const weights = new Array<number>(defense.players.length);
  for (let index = 0; index < defense.players.length; index += 1) {
    const d = defense.players[index]!;
    const r = d.ratings;
    const interior = r.interiorDefense + 0.25 * (ratingSplit(r, 'postDefense') - r.interiorDefense);
    weights[index] = Math.max(0.5, (30 + (r.strength + interior) / 4) * (0.8 + Math.min(20, d.tendencies.foulRate) / 25));
  }
  return weights;
}
export function freeThrowShooterWeights(team: SimulationTeam): number[] {
  const weights = new Array<number>(team.players.length);
  for (let index = 0; index < team.players.length; index += 1) {
    const p = team.players[index]!;
    weights[index] = Math.max(0.5, p.tendencies.freeThrowRate) * (0.6 + 0.8 * (p.ratings.freeThrow / 100));
  }
  return weights;
}
export function freeThrowsForZone(zone: ShotZone): number {
  return isThreePointZone(zone) ? 3 : 2;
}
export function freeThrowProbability(shooter: SimulationPlayer, profile: EraSimulationProfile, evidence?: HavocEvidence): number {
  const anchor = profile.parameters.freeThrowAnchorRating;
  const factor = shooter.ratings.freeThrow / Math.max(1, anchor);
  const ratingProbability = profile.parameters.leagueFtPct * factor;
  const observedProbability = evidence?.isAuthoritative('free-throw-accuracy') ? undefined : shooter.anchors?.freeThrowPct;
  const probability =
    observedProbability === undefined
      ? ratingProbability
      : observedProbability * ENGINE_CONSTANTS.observedFreeThrowBlend + ratingProbability * (1 - ENGINE_CONSTANTS.observedFreeThrowBlend);
  return Math.min(0.97, Math.max(0.1, probability + ENGINE_CONSTANTS.freeThrowCalibrationOffset));
}
