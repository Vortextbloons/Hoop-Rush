import type { EraSimulationProfile, SimulationPlayer } from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { meanTripSeconds } from './clock.ts';
import { ENGINE_CONSTANTS as C } from './constants.ts';
import { nonShootingFoulProbability, shootingFoulProbability } from './fouls.ts';
import { eraPossEstimatePerTrip } from './security.ts';
import { POSSESSION_WASM_BYTES } from './wasm/possession-wasm.gen.ts';

let compiled: WebAssembly.Module | undefined;

export function getPossessionWasmModule(): WebAssembly.Module {
  compiled ??= new WebAssembly.Module(POSSESSION_WASM_BYTES);
  return compiled;
}

/**
 * Profile-derived scalar fields shared by the trip and battle kernel layouts.
 * `passingAnchorFactor` is the only caller-dependent value.
 */
export function possessionProfileFields(
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
): readonly number[] {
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

const shootingFoulCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, WeakMap<SimulationPlayer, Float64Array>>
>();

export function shootingFoulRatesForPair(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
): Float64Array {
  let byShooter = shootingFoulCache.get(profile);
  if (byShooter === undefined) {
    byShooter = new WeakMap();
    shootingFoulCache.set(profile, byShooter);
  }
  let byDefender = byShooter.get(shooter);
  if (byDefender === undefined) {
    byDefender = new WeakMap();
    byShooter.set(shooter, byDefender);
  }
  let rates = byDefender.get(defender);
  if (rates === undefined) {
    rates = new Float64Array(SHOT_ZONES.length);
    for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      rates[zoneIndex] = shootingFoulProbability(shooter, defender, zone, profile);
    }
    byDefender.set(defender, rates);
  }
  return rates;
}
