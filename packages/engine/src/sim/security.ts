import type { EraSimulationProfile, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { ratingSplit } from '../domain/rating-splits.ts';
import { expectedNonShootingFouls } from './fouls.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS } from './constants.ts';
export function defenderPressure(defender: SimulationPlayer): number {
  const r = defender.ratings;
  const perimeter =
    r.perimeterDefense +
    0.3 * (ratingSplit(r, 'onBallContainment') - r.perimeterDefense) +
    0.2 * (ratingSplit(r, 'perimeterContest') - r.perimeterDefense) +
    0.15 * (ratingSplit(r, 'screenNavigation') - r.perimeterDefense);
  const steals =
    r.steal + 0.3 * (ratingSplit(r, 'onBallStripping') - r.steal) + 0.25 * (ratingSplit(r, 'passingLaneAnticipation') - r.steal);
  const iq = r.defensiveIq + 0.35 * (ratingSplit(r, 'helpDefense') - r.defensiveIq);
  return (perimeter * 0.5 + steals * 0.3 + iq * 0.2) / 100;
}
export function eraPossEstimatePerTrip(profile: EraSimulationProfile): number | null {
  const t = profile.targets;
  const fta = t.freeThrowsAttemptedPerGame.value;
  const tov = t.turnoversPerGame.value;
  const poss = t.possessionsPerGame.value;
  const ftPct = t.freeThrowPct.value;
  const fgPct = t.fieldGoalPct.value;
  const threeRate = t.threePointRate.value;
  const threePct = t.threePointPct.value;
  const points = t.pointsPerGame.value;
  const denom = 2 * fgPct + threeRate * threePct;
  if (poss <= 0 || denom <= 0) return null;
  const freeThrowMade = fta * ftPct;
  const fga = (points - freeThrowMade) / denom;
  const possEstimate = fga + 0.44 * fta + tov;
  return possEstimate / poss;
}
function eligibleTurnoverRate(totalRate: number, profile: EraSimulationProfile): number {
  const foulRate = expectedNonShootingFouls(profile) * ENGINE_CONSTANTS.offensiveFoulShare;
  return (totalRate - foulRate) / (1 - foulRate);
}
export function turnoverProbability(
  handler: SimulationPlayer,
  pressure: number,
  possEstimatePerTrip: number,
  profile: EraSimulationProfile,
  extraPressure = 0,
  effectsAdjustment = 0,
  evidence?: HavocEvidence,
): number {
  const c = ENGINE_CONSTANTS;
  const eraBase = profile.parameters.turnoverPerPossession;
  const tendency = handler.tendencies.turnoverRate / 100;
  const tendencyPerTrip = tendency * possEstimatePerTrip;
  const r = handler.ratings;
  const effectiveHandling = r.ballHandling + 0.35 * (ratingSplit(r, 'ballSecurity') - r.ballHandling);
  const effectivePassing =
    r.passing + 0.3 * (ratingSplit(r, 'passAccuracy') - r.passing) + 0.2 * (ratingSplit(r, 'courtVision') - r.passing);
  const handling = (effectiveHandling - 50) / 50;
  const passing = (effectivePassing - 50) / 100;
  const observedBlend = evidence?.isAuthoritative('turnover-blend') ? 1 : c.turnoverObservedBlend;
  // Below-neutral ball security is charged harder than above-neutral
  // security is rewarded, so weak handlers' mistakes separate from
  // replacement-level ones instead of both sitting near league average.
  // Softened 1.35 → 1.15 alongside the contest/retention softening.
  const handlingTerm =
    (handling - c.turnoverNeutralHandling) * c.turnoverHandlingWeight * (handling < c.turnoverNeutralHandling ? 1.15 : 1);
  const totalRate =
    eraBase * (1 - observedBlend) +
    tendencyPerTrip * observedBlend +
    (pressure - c.turnoverNeutralPressure) * c.turnoverPressureWeight -
    handlingTerm -
    (passing - c.turnoverNeutralPassing) * c.turnoverPassingWeight +
    extraPressure +
    effectsAdjustment;
  const raw = eligibleTurnoverRate(totalRate, profile);
  return Math.min(c.turnoverMax, Math.max(c.turnoverMin, raw));
}
export function stealProbability(stealAbility: number, profile: EraSimulationProfile): number {
  const totalRate = profile.parameters.turnoverPerPossession;
  const eligible = Math.max(ENGINE_CONSTANTS.turnoverMin, eligibleTurnoverRate(totalRate, profile));
  const p =
    ((profile.parameters.stealShareOfTurnovers * totalRate) / eligible) * (1 + (stealAbility - ENGINE_CONSTANTS.stealNeutralAbility) / 100);
  return Math.min(0.9, Math.max(0.3, p));
}
export function stealerWeights(defense: SimulationTeam): number[] {
  const weights = new Array<number>(defense.players.length);
  for (let index = 0; index < defense.players.length; index += 1) {
    const d = defense.players[index]!;
    const r = d.ratings;
    const steal =
      r.steal + 0.3 * (ratingSplit(r, 'onBallStripping') - r.steal) + 0.25 * (ratingSplit(r, 'passingLaneAnticipation') - r.steal);
    weights[index] = Math.max(0.5, steal * (0.6 + d.tendencies.stealAttemptRate / 20));
  }
  return weights;
}
