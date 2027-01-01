import { LINEUP_STRUCTURE, POSITIONS, type Position, type SimulationRatings } from '@hoop-rush/data-contracts';
import { ratingSplit } from '../domain/rating-splits.ts';
import { clamp } from '../domain/math.ts';
import { ENGINE_CONSTANTS, type PositionResponsibilityModifiers } from './constants.ts';
export function positionOfSlot(slot: number): Position {
  const position = LINEUP_STRUCTURE[slot];
  if (position === undefined) {
    throw new Error(`position-responsibilities: no position for slot ${String(slot)}`);
  }
  return position;
}
export function boundResponsibilityModifiers(modifiers: PositionResponsibilityModifiers, bound: number): PositionResponsibilityModifiers {
  const clamped = (value: number): number => clamp(value, 1 - bound, 1 + bound);
  return {
    initiation: clamped(modifiers.initiation),
    pnrHandler: clamped(modifiers.pnrHandler),
    rollMan: clamped(modifiers.rollMan),
    postUp: clamped(modifiers.postUp),
    rebounding: clamped(modifiers.rebounding),
    rimProtection: clamped(modifiers.rimProtection),
  };
}
const slotModifiersCache = new Map<number, PositionResponsibilityModifiers>();

export function responsibilityModifiersForSlot(slot: number): PositionResponsibilityModifiers {
  const cached = slotModifiersCache.get(slot);
  if (cached !== undefined) return cached;
  const table = ENGINE_CONSTANTS.positionResponsibility[positionOfSlot(slot)];
  const modifiers = boundResponsibilityModifiers(table, ENGINE_CONSTANTS.positionResponsibilityBound);
  slotModifiersCache.set(slot, modifiers);
  return modifiers;
}
export function positionMatchWeight(defenderSlot: number, shooterSlot: number, interior = true): number {
  return defenderSlot === shooterSlot ? (interior ? ENGINE_CONSTANTS.positionMatchBonus : ENGINE_CONSTANTS.perimeterMatchBonus) : 1;
}

export function positionDefenseOf(ratings: Pick<SimulationRatings, 'speed' | 'lateralQuickness' | 'acceleration'>, position: Position) {
  const responsibility = responsibilityModifiersForSlot(POSITIONS.indexOf(position));
  const perimeterExposure = position === 'C' ? 0 : position === 'PF' ? 0.25 : 1;
  const mobility = 0.6 * ratings.speed + 0.2 * ratingSplit(ratings, 'lateralQuickness') + 0.2 * ratingSplit(ratings, 'acceleration');
  const mobilityGap = clamp((75 - mobility) / 100, 0, 0.25);
  return { rimHelpWeight: responsibility.rimProtection, perimeterContestScale: 1 - perimeterExposure * mobilityGap };
}
