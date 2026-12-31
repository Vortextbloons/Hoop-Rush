import type { SimulationPlayer } from '@hoop-rush/data-contracts';
export function creationScore(player: SimulationPlayer): number {
  const r = player.ratings;
  return (r.ballHandling * 0.4 + r.passing * 0.35 + r.offensiveIq * 0.25) / 100;
}
export function spacingScore(player: SimulationPlayer): number {
  const skill = player.ratings.threePoint / 100;
  const volume = player.tendencies.threePointRate / 100;
  return skill * 0.6 + volume * 0.4;
}
export function interiorScoringScore(player: SimulationPlayer): number {
  const r = player.ratings;
  return (r.insideScoring * 0.5 + r.closeShot * 0.3 + r.vertical * 0.2) / 100;
}
