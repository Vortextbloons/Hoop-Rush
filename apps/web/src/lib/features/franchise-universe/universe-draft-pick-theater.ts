export { DRAFT_PICK_SPARKS as SPARKS } from './universe-awards-night-fx.js';
export { ordinal } from './universe-ordinal.js';

export function pickTierLabel(pickNumber: number): string {
  if (pickNumber === 1) return 'No. 1 overall';
  if (pickNumber <= 4) return 'Top-four pick';
  if (pickNumber <= 14) return 'Lottery pick';
  return 'First-round pick';
}
