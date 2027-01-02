import type { EraSimulationProfile, SimulationPlayer } from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { stealProbability } from './security.ts';
import { freeThrowProbability } from './fouls.ts';
import type { TeamPrep } from './prepare.ts';
import type { WeightedPickTable } from './rng.ts';
import { ACTION_TYPES, defenderWeightedTable, type PossessionStartType } from './usage.ts';
import { ENGINE_CONSTANTS } from './constants.ts';

export const POSSESSION_STARTS: readonly PossessionStartType[] = [
  'neutral',
  'madeBasket',
  'deadBall',
  'liveTurnover',
  'defensiveRebound',
  'offensiveRebound',
];

export type PickTableWriter = (value: WeightedPickTable, items: readonly unknown[]) => void;

export function zeroTable(count: number): WeightedPickTable {
  return { total: 0, weights: Array.from({ length: count }, () => 0) };
}

export function encodeTeamPickTables(
  data: Pick<number[], 'push'>,
  table: PickTableWriter,
  prep: TeamPrep,
  players: readonly SimulationPlayer[],
  profile: EraSimulationProfile,
): void {
  table(prep.initiatorPickTable, players);
  table(prep.foulerPickTable, players);
  table(prep.stealerPickTable, players);
  table(prep.rebounderPickTables[0], players);
  table(prep.rebounderPickTables[1], players);
  players.forEach((player, index) => {
    data.push(prep.freeThrowP[index] ?? freeThrowProbability(player, profile));
  });
  table(prep.freeThrowShooterPickTable, players);
  data.push(prep.offensiveReboundMean, prep.defensiveReboundMean, prep.spacing, prep.pressure);
  data.push(stealProbability(prep.stealAbility, profile));
}

export function encodeTeamActionAndShotTables(
  data: Pick<number[], 'push'>,
  table: PickTableWriter,
  prep: TeamPrep,
  players: readonly SimulationPlayer[],
  keyOf: (player: SimulationPlayer) => string,
  label: string,
  reuseTableObjects = false,
): void {
  for (const player of players) {
    const tables = prep.actionPickTables.get(keyOf(player));
    if (tables === undefined) throw new Error(`${label}: missing action tables`);
    for (const start of POSSESSION_STARTS) table(tables.byStart[start], ACTION_TYPES);
  }
  for (const player of players) {
    const values = prep.passP.get(keyOf(player));
    if (values === undefined) throw new Error(`${label}: missing pass probabilities`);
    for (const value of values) data.push(value);
  }
  for (const initiator of players) {
    const shots = prep.teammateShots.get(keyOf(initiator));
    if (shots === undefined) throw new Error(`${label}: missing teammate shots`);
    for (const action of ACTION_TYPES) {
      const weights = shots.byAction[ACTION_TYPES.indexOf(action)];
      if (weights === undefined) throw new Error(`${label}: missing teammate weights`);
      table(weights.pickTable, weights.teammates);
    }
  }
  for (const shooter of players) {
    const zones = prep.zonePrep.get(keyOf(shooter));
    if (zones === undefined) throw new Error(`${label}: missing zone preparation`);
    for (const action of ACTION_TYPES) table(zones.actionPickTables[action], SHOT_ZONES);
  }
  const count = players.length;
  const defenderBase = prep.defenderBase;
  const zoneCount = SHOT_ZONES.length;
  if (reuseTableObjects) {
    const scratchWeights = new Array<number>(count);
    const scratchTable: { weights: number[]; total: number } = { weights: scratchWeights, total: 0 };
    for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
      const interior = zoneIndex === 0 || zoneIndex === 1;
      const matchBonus = interior ? ENGINE_CONSTANTS.positionMatchBonus : ENGINE_CONSTANTS.perimeterMatchBonus;
      const zoneWeights = defenderBase.weights[zoneIndex] ?? [];
      const huntWeights = defenderBase.huntWeights?.[zoneIndex];
      const baseSlots = defenderBase.baseSlots;
      for (let shooterSlot = 0; shooterSlot < count; shooterSlot += 1) {
        const shooterBaseSlot = baseSlots[shooterSlot] ?? shooterSlot;
        let total = 0;
        for (let defenderSlot = 0; defenderSlot < count; defenderSlot += 1) {
          const defenderBaseSlot = baseSlots[defenderSlot] ?? defenderSlot;
          const match = defenderBaseSlot === shooterBaseSlot ? matchBonus : 1;
          const rim = interior ? (defenderBase.rimProtection[defenderSlot] ?? 1) : 1;
          const baseWeight = zoneWeights[defenderSlot] ?? 0;
          const huntWeight = huntWeights?.[defenderSlot] ?? 0;
          const value = Math.max(0, Math.max(baseWeight, huntWeight) * match * rim);
          scratchWeights[defenderSlot] = value;
          total += value;
        }
        scratchTable.total = total;
        table(scratchTable, players);
      }
    }
    return;
  }
  for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
    for (let shooterSlot = 0; shooterSlot < count; shooterSlot += 1) {
      table(defenderWeightedTable(defenderBase, zoneIndex, shooterSlot, count), players);
    }
  }
}

export function encodeStruckTables(
  data: Pick<number[], 'push'>,
  table: PickTableWriter,
  prep: TeamPrep,
  pool: readonly SimulationPlayer[],
  roster: readonly SimulationPlayer[],
  shooters: number,
): void {
  data.push(pool.length);
  for (const player of pool) data.push(roster.indexOf(player));
  data.push(prep.defensiveReboundMean);
  table(prep.stealerPickTable, pool);
  table(prep.rebounderPickTables[1], pool);
  for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
    for (let shooterSlot = 0; shooterSlot < shooters; shooterSlot += 1) {
      table(defenderWeightedTable(prep.defenderBase, zoneIndex, shooterSlot, prep.defenderBase.weights[0]?.length ?? 5), pool);
    }
  }
  table(zeroTable(pool.length), pool);
}
