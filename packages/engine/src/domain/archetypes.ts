import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { ratingSplit } from './rating-splits.ts';

export function effectiveThreeSkill(ratings: SimulationPlayer['ratings']): number {
  const three = ratings.threePoint;
  return (
    0.45 * three +
    0.2 * ratingSplit(ratings, 'catchAndShootThree') +
    0.2 * ratingSplit(ratings, 'pullUpThree') +
    0.15 * ratingSplit(ratings, 'cornerThree')
  );
}

export function creationScore(player: SimulationPlayer): number {
  const r = player.ratings;
  const handle =
    r.ballHandling + 0.3 * (ratingSplit(r, 'dribbleCreation') - r.ballHandling) + 0.2 * (ratingSplit(r, 'ballSecurity') - r.ballHandling);
  const passing = r.passing + 0.3 * (ratingSplit(r, 'courtVision') - r.passing) + 0.3 * (ratingSplit(r, 'passAccuracy') - r.passing);
  const iq = r.offensiveIq + 0.3 * (ratingSplit(r, 'shotSelection') - r.offensiveIq);
  return (handle * 0.4 + passing * 0.35 + iq * 0.25) / 100;
}
export function spacingScore(player: SimulationPlayer): number {
  const skill = effectiveThreeSkill(player.ratings) / 100;
  const volume = player.tendencies.threePointRate / 100;
  return skill * 0.6 + volume * 0.4;
}
export function interiorScoringScore(player: SimulationPlayer): number {
  const r = player.ratings;
  const inside =
    r.insideScoring +
    0.3 * (ratingSplit(r, 'contactFinishing') - r.insideScoring) +
    0.2 * (ratingSplit(r, 'postScoring') - r.insideScoring);
  const closeShot = r.closeShot + 0.3 * (ratingSplit(r, 'postScoring') - r.insideScoring);
  return (inside * 0.5 + closeShot * 0.3 + r.vertical * 0.2) / 100;
}
