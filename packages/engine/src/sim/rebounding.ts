import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { ratingSplit } from '../domain/rating-splits.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { ENGINE_CONSTANTS, type PositionResponsibilityModifiers } from './constants.ts';
export function teamMean(
  team: SimulationTeam,
  rating: keyof SimulationPlayer['ratings'],
  options?: { reachOf?: (player: SimulationPlayer) => number; divisor?: number },
): number {
  const divisor = options?.divisor ?? team.players.length;
  return (
    team.players.reduce((sum, p) => {
      const tendencyFactor = rating === 'offensiveRebound' ? 0.75 + p.tendencies.crashOffensiveGlassRate / 40 : 1;
      const r = p.ratings;
      const boxOutDelta = ratingSplit(r, 'boxOut') - r.defensiveRebound;
      const effectiveRating =
        rating === 'defensiveRebound'
          ? r.defensiveRebound + 0.25 * boxOutDelta
          : rating === 'offensiveRebound'
            ? r.offensiveRebound + 0.12 * boxOutDelta
            : r[rating];
      const contribution = effectiveRating * tendencyFactor;
      const reach = options?.reachOf?.(p) ?? 0;
      return sum + (reach === 0 ? contribution : Math.max(0, contribution + reach));
    }, 0) / Math.max(1e-9, divisor)
  );
}
export function offensiveReboundProbability(offMean: number, defMean: number, zone: ShotZone, profile: EraSimulationProfile): number {
  const c = ENGINE_CONSTANTS;
  const ratio = (offMean - defMean) / c.offensiveReboundRange;
  const zoneAdjust = zone === 'rim' || zone === 'shortMid' ? c.offensiveReboundRimBonus : -c.offensiveReboundPerimeterPenalty;
  const base = profile.parameters.offensiveReboundRate + ratio * c.offensiveReboundScale + zoneAdjust;
  return Math.min(0.45, Math.max(0.12, base));
}
export function rebounderWeights(
  team: SimulationTeam,
  offensive: boolean,
  positionModifiers?: ReadonlyMap<string, PositionResponsibilityModifiers>,
  keyOf: (player: SimulationPlayer) => string = (player) => player.playerId,
  evidenceOf?: (player: SimulationPlayer) => HavocEvidence | undefined,
  weightScale?: (player: SimulationPlayer) => number,
): number[] {
  const rating = offensive ? 'offensiveRebound' : 'defensiveRebound';
  const weights = new Array<number>(team.players.length);
  for (let index = 0; index < team.players.length; index += 1) {
    const p = team.players[index]!;
    const authoritative = evidenceOf?.(p)?.isAuthoritative('rebound-weights') ?? false;
    const anchors = authoritative ? undefined : p.anchors;
    const heightContribution = p.heightInches === null ? 0 : Math.max(0, p.heightInches - 72) * 0.8;
    const weightContribution = p.weightLbs === null ? 0 : Math.max(0, p.weightLbs - 180) * 0.03;
    const responsibility = positionModifiers?.get(keyOf(p))?.rebounding ?? positionModifiers?.get(p.playerId)?.rebounding ?? 1;
    const scale = weightScale?.(p) ?? 1;
    const crash = offensive ? 0.75 + p.tendencies.crashOffensiveGlassRate / 40 : 1;
    let evidenceScale = 1;
    if (anchors && anchors.minutesPerGame > 0 && anchors.gamesPlayed > 0) {
      const c = ENGINE_CONSTANTS;
      const minutes = anchors.gamesPlayed * anchors.minutesPerGame;
      const confidence = Math.min(1, minutes / c.reboundEvidenceMinutes) * c.reboundEvidenceMaxWeight;
      const rateRatio = Math.min(
        c.reboundEvidenceMaxRateRatio,
        (anchors.reboundsPerGame * 36) / (anchors.minutesPerGame * c.reboundEvidenceReferencePer36),
      );
      evidenceScale += confidence * (rateRatio - 1);
    }
    const boxOutDelta = ratingSplit(p.ratings, 'boxOut') - p.ratings.defensiveRebound;
    const effectiveRating =
      rating === 'defensiveRebound' ? p.ratings.defensiveRebound + 0.25 * boxOutDelta : p.ratings.offensiveRebound + 0.12 * boxOutDelta;
    const weight = effectiveRating * crash * evidenceScale + p.ratings.vertical * 0.25 + heightContribution + weightContribution;
    weights[index] = Math.max(0.5, weight) * responsibility * scale;
  }
  return weights;
}
