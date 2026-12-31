import type { EraSimulationProfile, SimulationPlayer } from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { meanTripSeconds } from './clock.ts';
import { ENGINE_CONSTANTS as C } from './constants.ts';
import { nonShootingFoulProbability, shootingFoulDefenderFactor, shootingFoulShooterFactor, shootingFoulZoneFactor } from './fouls.ts';
import { eraPossEstimatePerTrip } from './security.ts';
import { POSSESSION_WASM_BYTES } from './wasm/possession-wasm.gen.ts';

let compiled: WebAssembly.Module | undefined;

export function getPossessionWasmModule(): WebAssembly.Module {
  compiled ??= new WebAssembly.Module(POSSESSION_WASM_BYTES);
  return compiled;
}

export function possessionProfileFields(profile: EraSimulationProfile, passingAnchorFactor: number): readonly number[] {
  const eraPoss = eraPossEstimatePerTrip(profile) ?? 1;
  return [
    meanTripSeconds(profile),
    eraPoss,
    passingAnchorFactor,
    C.minimumStartSeconds,
    C.minimumTripSeconds,
    C.shotClockSeconds,
    C.inboundConsumption,
    C.continuationConsumption,
    nonShootingFoulProbability(profile),
    C.offensiveFoulShare,
    C.foulTroubleStart,
    C.foulAvoidancePerFoulSquared,
    C.foulAvoidanceFloor,
    C.bonusFoulsRegulation,
    C.bonusFoulsOvertime,
    C.fouledShotMakeScale,
    profile.parameters.offensiveReboundRate,
    C.offensiveReboundScale,
    C.offensiveReboundRange,
    C.offensiveReboundRimBonus,
    C.offensiveReboundPerimeterPenalty,
  ];
}

const SHOOTING_FOUL_ZONE_FACTORS: readonly number[] = SHOT_ZONES.map(shootingFoulZoneFactor);
const shooterFactorCache = new WeakMap<EraSimulationProfile, WeakMap<SimulationPlayer, number>>();
const defenderFactorCache = new WeakMap<SimulationPlayer, number>();
const pairRatesCache = new WeakMap<EraSimulationProfile, WeakMap<SimulationPlayer, WeakMap<SimulationPlayer, Float64Array>>>();

function shooterFactorFor(shooter: SimulationPlayer, profile: EraSimulationProfile): number {
  let byShooter = shooterFactorCache.get(profile);
  if (byShooter === undefined) {
    byShooter = new WeakMap();
    shooterFactorCache.set(profile, byShooter);
  }
  let shooterFactor = byShooter.get(shooter);
  if (shooterFactor === undefined) {
    shooterFactor = shootingFoulShooterFactor(shooter, profile);
    byShooter.set(shooter, shooterFactor);
  }
  return shooterFactor;
}

function defenderFactorFor(defender: SimulationPlayer): number {
  let defenderFactor = defenderFactorCache.get(defender);
  if (defenderFactor === undefined) {
    defenderFactor = shootingFoulDefenderFactor(defender);
    defenderFactorCache.set(defender, defenderFactor);
  }
  return defenderFactor;
}

export function shootingFoulRatesForPair(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
): Float64Array {
  let byShooterRates = pairRatesCache.get(profile);
  if (byShooterRates === undefined) {
    byShooterRates = new WeakMap();
    pairRatesCache.set(profile, byShooterRates);
  }
  let byDefender = byShooterRates.get(shooter);
  if (byDefender === undefined) {
    byDefender = new WeakMap();
    byShooterRates.set(shooter, byDefender);
  }
  const cachedRates = byDefender.get(defender);
  if (cachedRates !== undefined) return cachedRates;
  const shooterFactor = shooterFactorFor(shooter, profile);
  const defenderFactor = defenderFactorFor(defender);
  const rates = new Float64Array(SHOT_ZONES.length);
  for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
    const zoneFactor = SHOOTING_FOUL_ZONE_FACTORS[zoneIndex];
    if (zoneFactor === undefined) continue;
    rates[zoneIndex] = Math.min(0.25, Math.max(0.01, shooterFactor * zoneFactor * defenderFactor));
  }
  byDefender.set(defender, rates);
  return rates;
}

/** Streaming write of the five shooting-foul zone rates into `target`. */
export function writeShootingFoulRatesInto(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
  target: Float64Array,
  offset: number,
): void {
  const shooterFactor = shooterFactorFor(shooter, profile);
  const defenderFactor = defenderFactorFor(defender);
  for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
    const zoneFactor = SHOOTING_FOUL_ZONE_FACTORS[zoneIndex];
    if (zoneFactor === undefined) continue;
    let value = shooterFactor * zoneFactor * defenderFactor;
    if (value < 0.01) value = 0.01;
    else if (value > 0.25) value = 0.25;
    target[offset + zoneIndex] = value;
  }
}
