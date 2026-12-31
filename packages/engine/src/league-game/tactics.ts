import {
  FULL_COURT_DEFAULT_TACTICS,
  type EraSimulationProfile,
  type FullCourtOffensiveHierarchy,
  type FullCourtTactics,
  type ShotZone,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import type { EffectsHook } from '../game/effects.ts';
import { withShotVolumePenalties, type TeamPrep } from '../sim/prepare.ts';
import type { SideIndex } from '../sim/recorder.ts';
import { buildTrustedWeightedPickTable } from '../sim/rng.ts';
import { twoPointAnchorFactor } from '../sim/shooting.ts';
import {
  ACTION_TYPES,
  rescaleZoneWeights,
  type ActionType,
  type TeammateShots,
  type TeammateShotWeights,
  type ZonePrep,
} from '../sim/usage.ts';

const PACE_SCALE: Readonly<Record<FullCourtTactics['pace'], number>> = { slow: 0.94, balanced: 1, fast: 1.06 };

// Tactical tilts only: player tendencies already encode how a roster shoots,
// so scheme scales nudge the diet rather than rewriting it.
const OFFENSE_ZONE_SCALE: Readonly<Record<'perimeter' | 'interior', Readonly<Record<ShotZone, number>>>> = {
  perimeter: { rim: 0.92, shortMid: 0.95, longMid: 0.9, cornerThree: 1.12, aboveBreakThree: 1.1 },
  interior: { rim: 1.15, shortMid: 1.08, longMid: 0.9, cornerThree: 0.88, aboveBreakThree: 0.92 },
};

const PROTECT_PAINT_ZONE_SCALE: Readonly<Record<ShotZone, number>> = {
  rim: 0.9,
  shortMid: 0.95,
  longMid: 1,
  cornerThree: 1.06,
  aboveBreakThree: 1.07,
};

const BALL_MOVEMENT_PASS_DELTA = 0.08;
const BALL_MOVEMENT_ASSIST_MILLIONTHS = 40_000;
const BALL_MOVEMENT_TURNOVER_MILLIONTHS = 11_000;
const BALL_MOVEMENT_MAKE_MILLIONTHS = 10_000;

const PRESSURE_DEFENSE_PRESSURE_DELTA = 0.08;
const PRESSURE_STEAL_ABILITY_DELTA = 8;
const PRESSURE_DEFENSIVE_REBOUND_SCALE = 0.92;
const PRESSURE_ENERGY_SCALE = 1.15;
const PRESSURE_MAKE_CONCESSION_MILLIONTHS = 6_000;

const PROTECT_PAINT_DEFENSE_PRESSURE_DELTA = 0.05;
const PROTECT_PAINT_STEAL_ABILITY_DELTA = 6;
const PROTECT_PAINT_DEFENSIVE_REBOUND_SCALE = 1.04;

type OffensiveHierarchyRole = 'primary' | 'secondary' | 'floor-general';

interface OffensiveRoleScale {
  readonly finish: number;
  readonly initiate: number;
  readonly pass: number;
}

const IDENTITY_ROLE_SCALE: OffensiveRoleScale = { finish: 1, initiate: 1, pass: 1 };

const HIERARCHY_ROLE_MULTIPLIERS: Readonly<Record<OffensiveHierarchyRole, OffensiveRoleScale>> = {
  primary: { finish: 1.34, initiate: 1.14, pass: 0.9 },
  secondary: { finish: 1.14, initiate: 1.05, pass: 0.97 },
  'floor-general': { finish: 0.96, initiate: 1.26, pass: 1.1 },
};

const HIERARCHY_SCALE_FLOOR = 0.85;
const HIERARCHY_SCALE_CEILING = 1.4;
const HIERARCHY_READINESS_FLOOR = 0.7;
const HIERARCHY_USAGE_REFERENCE = 40;
const HIERARCHY_MATCHUP_FLOOR = 0.92;
const HIERARCHY_MATCHUP_CEILING = 1.08;

export function resolveFullCourtTactics(tactics: FullCourtTactics | undefined): FullCourtTactics {
  if (tactics === undefined) return FULL_COURT_DEFAULT_TACTICS;
  return {
    ...(tactics.ballMovement === true ? { ballMovement: true } : {}),
    pace: tacticValue(tactics.pace, ['slow', 'balanced', 'fast'], 'balanced', 'pace'),
    offense: tacticValue(tactics.offense, ['balanced', 'perimeter', 'interior', 'ball-movement'], 'balanced', 'offense'),
    defense: tacticValue(tactics.defense, ['balanced', 'pressure', 'protect-paint'], 'balanced', 'defense'),
  };
}

export function fullCourtPaceMultiplier(tactics: readonly [FullCourtTactics, FullCourtTactics]): number {
  return (PACE_SCALE[tactics[0].pace] + PACE_SCALE[tactics[1].pace]) / 2;
}

export function fullCourtProfiledPace(profile: EraSimulationProfile, multiplier: number): EraSimulationProfile {
  if (multiplier === 1) return profile;
  return { ...profile, parameters: { ...profile.parameters, pace: Math.min(130, Math.max(1e-6, profile.parameters.pace * multiplier)) } };
}

export function fullCourtPressureEnergyScale(tactics: FullCourtTactics): number {
  return tactics.defense === 'pressure' ? PRESSURE_ENERGY_SCALE : 1;
}

export function applyFullCourtTacticsToPrep(
  prep: TeamPrep,
  players: readonly SimulationPlayer[],
  profile: EraSimulationProfile,
  own: FullCourtTactics,
  opponentDefense: FullCourtTactics['defense'],
  hierarchy?: FullCourtOffensiveHierarchy,
): TeamPrep {
  const zoneChanged = own.offense === 'perimeter' || own.offense === 'interior' || opponentDefense === 'protect-paint';
  const pressure = own.defense === 'pressure';
  const protectPaint = own.defense === 'protect-paint';
  if (
    !zoneChanged &&
    own.offense !== 'ball-movement' &&
    own.ballMovement !== true &&
    !pressure &&
    !protectPaint &&
    hierarchy === undefined
  ) {
    return prep;
  }

  let next = prep;
  if (zoneChanged) {
    const scales = tacticalZoneScales(own.offense, opponentDefense);
    next = withTacticalZonePrep(next, players, profile, scales);
  }
  if (own.offense === 'ball-movement' || own.ballMovement === true) {
    next = { ...next, passP: adjustedPassProbabilities(next.passP) };
  }
  if (pressure) {
    next = {
      ...next,
      pressure: next.pressure + PRESSURE_DEFENSE_PRESSURE_DELTA,
      stealAbility: next.stealAbility + PRESSURE_STEAL_ABILITY_DELTA,
      defensiveReboundMean: next.defensiveReboundMean * PRESSURE_DEFENSIVE_REBOUND_SCALE,
    };
  }
  if (protectPaint) {
    next = {
      ...next,
      pressure: Math.max(0, next.pressure - PROTECT_PAINT_DEFENSE_PRESSURE_DELTA),
      stealAbility: Math.max(0, next.stealAbility - PROTECT_PAINT_STEAL_ABILITY_DELTA),
      defensiveReboundMean: next.defensiveReboundMean * PROTECT_PAINT_DEFENSIVE_REBOUND_SCALE,
    };
  }
  if (hierarchy !== undefined) {
    next = applyFullCourtHierarchyToPrep(next, players, hierarchy, opponentDefense);
  }
  // Allocation rewrites above (hierarchy, ball movement) change who is
  // projected to shoot; reprice excess volume on the final allocation.
  return next === prep ? next : withShotVolumePenalties(next, players, profile);
}

export function applyFullCourtHierarchyToPrep(
  prep: TeamPrep,
  players: readonly SimulationPlayer[],
  hierarchy: FullCourtOffensiveHierarchy | undefined,
  opponentDefense: FullCourtTactics['defense'],
): TeamPrep {
  if (hierarchy === undefined) return prep;
  let unit: NonNullable<typeof hierarchy.unitRoles>[number] | undefined;
  if (hierarchy.unitRoles !== undefined) {
    for (let u = 0; u < hierarchy.unitRoles.length; u += 1) {
      const entry = hierarchy.unitRoles[u]!;
      let allActive = true;
      for (let i = 0; i < entry.playerIds.length; i += 1) {
        const id = entry.playerIds[i]!;
        let found = false;
        for (let p = 0; p < players.length; p += 1) {
          if (players[p]!.playerId === id) {
            found = true;
            break;
          }
        }
        if (!found) {
          allActive = false;
          break;
        }
      }
      if (allActive) {
        unit = entry;
        break;
      }
    }
  }
  const primary = unit?.primaryPlayerId ?? hierarchy.primaryPlayerId;
  const handler = unit?.floorGeneralPlayerId ?? hierarchy.floorGeneralPlayerId;
  const secondary = hierarchy.secondaryPlayerId;
  // Replicate the original role precedence without allocating a Map:
  // secondary first, then floor-general (if not already assigned), then
  // primary overriding whatever was set for that same id.
  let rolesSize = 0;
  const roleIds: string[] = [];
  if (secondary !== undefined) roleIds.push(secondary);
  if (handler !== undefined && !roleIds.includes(handler)) roleIds.push(handler);
  if (primary !== undefined && !roleIds.includes(primary)) roleIds.push(primary);
  rolesSize = roleIds.length;
  if (rolesSize === 0 && hierarchy.passingReads === undefined) return prep;

  const roleByIndex = new Array<OffensiveHierarchyRole | undefined>(players.length);
  const readsByIndex = new Array<readonly string[] | undefined>(players.length);
  let hasActiveRole = false;
  let hasActiveRead = false;
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index]!;
    const id = player.playerId;
    const role: OffensiveHierarchyRole | undefined =
      id === primary ? 'primary' : id === secondary ? 'secondary' : id === handler ? 'floor-general' : undefined;
    roleByIndex[index] = role;
    if (role !== undefined) hasActiveRole = true;
    const targets = hierarchy.passingReads?.[id];
    if (targets !== undefined) {
      let hasActiveTarget = false;
      for (let t = 0; t < targets.length; t += 1) {
        const targetId = targets[t]!;
        for (let p = 0; p < players.length; p += 1) {
          if (players[p]!.playerId === targetId) {
            hasActiveTarget = true;
            break;
          }
        }
        if (hasActiveTarget) break;
      }
      if (hasActiveTarget) {
        readsByIndex[index] = targets;
        hasActiveRead = true;
      }
    }
  }
  if (!hasActiveRead && !hasActiveRole) return prep;
  const scales = new Array<OffensiveRoleScale>(players.length);
  let initiatorsChanged = false;
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index]!;
    const role = roleByIndex[index];
    if (role === undefined) {
      scales[index] = IDENTITY_ROLE_SCALE;
      continue;
    }
    const scale = roleScaleFor(role, player, opponentDefense);
    let resolved = scale;
    if (role !== 'floor-general' && player.playerId === handler) {
      const creation = roleScaleFor('floor-general', player, opponentDefense);
      resolved = { ...creation, finish: scale.finish };
    }
    scales[index] = resolved;
    if (resolved.initiate !== 1) initiatorsChanged = true;
  }

  let initiatorWeights = prep.initiatorWeights;
  let initiatorPickTable = prep.initiatorPickTable;
  if (initiatorsChanged) {
    const nextWeights = new Array<number>(prep.initiatorWeights.length);
    for (let index = 0; index < prep.initiatorWeights.length; index += 1) {
      nextWeights[index] = (prep.initiatorWeights[index] ?? 0) * (scales[index]?.initiate ?? 1);
    }
    initiatorWeights = nextWeights;
    initiatorPickTable = buildTrustedWeightedPickTable(nextWeights);
  }
  const teammateShots = new Map<string, TeammateShots>();
  for (const [key, shots] of prep.teammateShots) {
    const handlerIndex = prep.slotByPlayerId.get(key);
    const reads = handlerIndex === undefined ? undefined : readsByIndex[handlerIndex];
    const byAction = new Array<TeammateShotWeights>(shots.byAction.length);
    for (let actionIndex = 0; actionIndex < shots.byAction.length; actionIndex += 1) {
      const action = shots.byAction[actionIndex]!;
      let needsRewrite = reads !== undefined && reads.length > 0;
      if (!needsRewrite) {
        for (let teammateIndex = 0; teammateIndex < action.teammates.length; teammateIndex += 1) {
          const teammate = action.teammates[teammateIndex]!;
          const index = prep.slotByPlayerId.get(prep.keyOf(teammate));
          const finishScale = index === undefined ? 1 : (scales[index]?.finish ?? 1);
          if (finishScale !== 1) {
            needsRewrite = true;
            break;
          }
        }
      }
      if (!needsRewrite) {
        byAction[actionIndex] = action;
        continue;
      }
      const weights = new Array<number>(action.weights.length);
      for (let teammateIndex = 0; teammateIndex < action.weights.length; teammateIndex += 1) {
        const teammate = action.teammates[teammateIndex]!;
        const index = prep.slotByPlayerId.get(prep.keyOf(teammate));
        const finishScale = index === undefined ? 1 : (scales[index]?.finish ?? 1);
        const read = reads?.indexOf(teammate.playerId);
        const readScale = read === 0 ? 2 : read === 1 ? 1.5 : 1;
        weights[teammateIndex] = (action.weights[teammateIndex] ?? 0) * finishScale * readScale;
      }
      byAction[actionIndex] = { teammates: action.teammates, weights, pickTable: buildTrustedWeightedPickTable(weights) };
    }
    teammateShots.set(key, { byAction });
  }
  const passP = new Map<string, number[]>();
  for (const [key, values] of prep.passP) {
    const index = prep.slotByPlayerId.get(key);
    const passScale = index === undefined ? 1 : (scales[index]?.pass ?? 1);
    if (passScale === 1 && rolesSize === 0) {
      passP.set(key, values as number[]);
      continue;
    }
    const adjusted = new Array<number>(values.length);
    for (let valueIndex = 0; valueIndex < values.length; valueIndex += 1) {
      adjusted[valueIndex] = Math.min(0.97, Math.max(0.05, (values[valueIndex] ?? 0) * passScale));
    }
    passP.set(key, adjusted);
  }
  return { ...prep, initiatorWeights, initiatorPickTable, teammateShots, passP };
}

function roleScaleFor(
  role: OffensiveHierarchyRole,
  player: SimulationPlayer,
  opponentDefense: FullCourtTactics['defense'],
): OffensiveRoleScale {
  const base = HIERARCHY_ROLE_MULTIPLIERS[role];
  const readiness =
    HIERARCHY_READINESS_FLOOR +
    (1 - HIERARCHY_READINESS_FLOOR) * Math.min(1, Math.max(0, player.tendencies.usageRate / HIERARCHY_USAGE_REFERENCE));
  const matchup = hierarchyMatchupFactor(player, opponentDefense);
  return {
    finish: boundedHierarchyScale(1 + (base.finish - 1) * readiness * matchup),
    initiate: boundedHierarchyScale(1 + (base.initiate - 1) * readiness),
    pass: boundedHierarchyScale(1 + (base.pass - 1) * readiness),
  };
}

function hierarchyMatchupFactor(player: SimulationPlayer, opponentDefense: FullCourtTactics['defense']): number {
  if (opponentDefense !== 'protect-paint') return 1;
  const tendencies = player.tendencies;
  const total =
    tendencies.rimFrequency +
    tendencies.shortMidFrequency +
    tendencies.longMidFrequency +
    tendencies.cornerThreeFrequency +
    tendencies.aboveBreakThreeFrequency;
  if (total <= 0) return 1;
  const share = (value: number): number => value / total;
  const factor =
    share(tendencies.rimFrequency) * PROTECT_PAINT_ZONE_SCALE.rim +
    share(tendencies.shortMidFrequency) * PROTECT_PAINT_ZONE_SCALE.shortMid +
    share(tendencies.longMidFrequency) * PROTECT_PAINT_ZONE_SCALE.longMid +
    share(tendencies.cornerThreeFrequency) * PROTECT_PAINT_ZONE_SCALE.cornerThree +
    share(tendencies.aboveBreakThreeFrequency) * PROTECT_PAINT_ZONE_SCALE.aboveBreakThree;
  return Math.min(HIERARCHY_MATCHUP_CEILING, Math.max(HIERARCHY_MATCHUP_FLOOR, factor));
}

function boundedHierarchyScale(value: number): number {
  return Math.min(HIERARCHY_SCALE_CEILING, Math.max(HIERARCHY_SCALE_FLOOR, value));
}

export function fullCourtMakeAdjustment(defense: FullCourtTactics['defense'], own?: FullCourtTactics): number {
  const defenseConcession = defense === 'pressure' ? PRESSURE_MAKE_CONCESSION_MILLIONTHS : 0;
  const ballMovementBonus = own !== undefined && (own.offense === 'ball-movement' || own.ballMovement) ? BALL_MOVEMENT_MAKE_MILLIONTHS : 0;
  return defenseConcession + ballMovementBonus;
}

export function fullCourtTurnoverAdjustment({ offense, ballMovement }: FullCourtTactics): number {
  return offense === 'ball-movement' || ballMovement ? BALL_MOVEMENT_TURNOVER_MILLIONTHS : 0;
}

export function fullCourtTacticsEffects(
  base: EffectsHook | undefined,
  tactics: readonly [FullCourtTactics, FullCourtTactics],
): EffectsHook | undefined {
  const make = fullCourtMakeAdjustment;
  const turnover = fullCourtTurnoverAdjustment;
  const assist = ({ offense, ballMovement }: FullCourtTactics): number =>
    offense === 'ball-movement' || ballMovement ? BALL_MOVEMENT_ASSIST_MILLIONTHS : 0;
  const home = tactics[0];
  const away = tactics[1];
  const needed =
    make(home.defense, away) !== 0 ||
    make(away.defense, home) !== 0 ||
    turnover(home) !== 0 ||
    turnover(away) !== 0 ||
    assist(home) !== 0 ||
    assist(away) !== 0;
  if (!needed) return base;

  const side = (index: SideIndex): FullCourtTactics => tactics[index];
  return {
    makeAdjustment(facts) {
      return (base?.makeAdjustment(facts) ?? 0) + make(side(facts.defenseSide).defense, side(facts.offenseSide));
    },
    turnoverAdjustment(facts) {
      return (base?.turnoverAdjustment(facts) ?? 0) + turnover(side(facts.offenseSide));
    },
    assistAdjustment(facts) {
      return (base?.assistAdjustment(facts) ?? 0) + assist(side(facts.offenseSide));
    },
    setActiveUnits(homeUnit, awayUnit) {
      base?.setActiveUnits(homeUnit, awayUnit);
    },
    recordStintSeconds(index, seconds, activeVersions) {
      base?.recordStintSeconds(index, seconds, activeVersions);
    },
    recordTrip(facts) {
      base?.recordTrip(facts);
    },
    halftime() {
      base?.halftime();
    },
  };
}

function tacticValue<T extends string>(value: T | undefined, allowed: readonly T[], fallback: T, field: string): T {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) {
    throw new Error(`full court: unknown ${field} tactic ${value}`);
  }
  return value;
}

const tacticalZoneScaleCache = new Map<string, { readonly own: readonly number[]; readonly faced: readonly number[] }>();

function tacticalZoneScales(
  offense: FullCourtTactics['offense'],
  defense: FullCourtTactics['defense'],
): { readonly own: readonly number[]; readonly faced: readonly number[] } {
  const cacheKey = `${offense}|${defense}`;
  const cached = tacticalZoneScaleCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const own = offense === 'perimeter' || offense === 'interior' ? OFFENSE_ZONE_SCALE[offense] : undefined;
  const faced = defense === 'protect-paint' ? PROTECT_PAINT_ZONE_SCALE : undefined;
  const scales = { own: SHOT_ZONES.map((zone) => own?.[zone] ?? 1), faced: SHOT_ZONES.map((zone) => faced?.[zone] ?? 1) };
  tacticalZoneScaleCache.set(cacheKey, scales);
  return scales;
}

function threeShareOf(values: readonly number[]): number {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) total += values[index] ?? 0;
  return total > 0 ? ((values[3] ?? 0) + (values[4] ?? 0)) / total : 0;
}

const tacticalZonePrepCache = new WeakMap<ZonePrep, WeakMap<object, ZonePrep>>();

function withTacticalZonePrep(
  prep: TeamPrep,
  players: readonly SimulationPlayer[],
  profile: EraSimulationProfile,
  scales: { readonly own: readonly number[]; readonly faced: readonly number[] },
): TeamPrep {
  const zonePrep = new Map(prep.zonePrep);
  const twoPointAnchor = new Map(prep.twoPointAnchor);
  const ownScale = scales.own;
  const facedScale = scales.faced;
  for (let playerIndex = 0; playerIndex < players.length; playerIndex += 1) {
    const player = players[playerIndex]!;
    const key = prep.keyOf(player);
    const zones = prep.zonePrep.get(key);
    if (zones === undefined) continue;
    let byScales = tacticalZonePrepCache.get(zones);
    if (byScales === undefined) {
      byScales = new WeakMap();
      tacticalZonePrepCache.set(zones, byScales);
    }
    let transformed = byScales.get(scales);
    if (transformed === undefined) {
      // Opponent paint protection shifts the diet for real; the offense's own
      // scheme tilt is mean-centered so it redistributes within 2PT/3PT groups
      // without double-counting tendencies that already encode the scheme.
      const afterFaced = new Array<number>(5);
      for (let zoneIndex = 0; zoneIndex < 5; zoneIndex += 1) {
        afterFaced[zoneIndex] = (zones.base[zoneIndex] ?? 0) * (facedScale[zoneIndex] ?? 1);
      }
      const facedThreeShare = threeShareOf(afterFaced);
      const ownScaled = new Array<number>(5);
      for (let zoneIndex = 0; zoneIndex < 5; zoneIndex += 1) {
        ownScaled[zoneIndex] = (afterFaced[zoneIndex] ?? 0) * (ownScale[zoneIndex] ?? 1);
      }
      const base = rescaleZoneWeights(ownScaled, facedThreeShare);
      const blendAfterFaced = new Array<number>(5);
      for (let zoneIndex = 0; zoneIndex < 5; zoneIndex += 1) {
        blendAfterFaced[zoneIndex] = (zones.blend[zoneIndex] ?? 0) * (facedScale[zoneIndex] ?? 1);
      }
      const blendOwnScaled = new Array<number>(5);
      for (let zoneIndex = 0; zoneIndex < 5; zoneIndex += 1) {
        blendOwnScaled[zoneIndex] = (blendAfterFaced[zoneIndex] ?? 0) * (ownScale[zoneIndex] ?? 1);
      }
      const blend = normalized(rescaleZoneWeights(blendOwnScaled, threeShareOf(blendAfterFaced)));
      const baseTotal = totalOf(base);
      const actionPickTables = {} as Record<ActionType, ZonePrep['actionPickTables'][ActionType]>;
      for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) {
        const action = ACTION_TYPES[actionIndex]!;
        const weights = base.slice();
        weights[0] = (weights[0] ?? 0) * (action === 'transition' ? 1.1 : action === 'postUp' ? 1.02 : 1);
        if (action === 'isolation' || action === 'pickAndRoll') {
          weights[0] = weights[0]! * (0.9 + Math.min(40, zones.driveRate) / 100);
        }
        weights[1] = (weights[1] ?? 0) * (action === 'postUp' ? 1.05 : 1);
        const clamped = new Array<number>(weights.length);
        let total = 0;
        for (let zoneIndex = 0; zoneIndex < weights.length; zoneIndex += 1) {
          const value = Math.max(0, weights[zoneIndex] ?? 0);
          clamped[zoneIndex] = value;
          total += value;
        }
        actionPickTables[action] = { weights: clamped, total };
      }
      transformed = {
        blend,
        threePointTarget: baseTotal > 0 ? ((base[3] ?? 0) + (base[4] ?? 0)) / baseTotal : zones.threePointTarget,
        driveRate: zones.driveRate,
        base,
        actionPickTables,
      };
      byScales.set(scales, transformed);
    }
    zonePrep.set(key, transformed);
    twoPointAnchor.set(key, twoPointAnchorFactor(player, profile, transformed.blend));
  }
  return { ...prep, zonePrep, twoPointAnchor };
}

function adjustedPassProbabilities(passP: ReadonlyMap<string, readonly number[]>): Map<string, number[]> {
  const adjusted = new Map<string, number[]>();
  for (const [key, values] of passP) {
    const next = new Array<number>(values.length);
    for (let index = 0; index < values.length; index += 1) {
      next[index] = Math.min(1, Math.max(0.05, (values[index] ?? 0) + BALL_MOVEMENT_PASS_DELTA));
    }
    adjusted.set(key, next);
  }
  return adjusted;
}

function totalOf(values: readonly number[]): number {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) total += values[index] ?? 0;
  return total;
}

function normalized(values: readonly number[]): number[] {
  const total = totalOf(values);
  const result = new Array<number>(values.length);
  if (total > 0) {
    for (let index = 0; index < values.length; index += 1) result[index] = (values[index] ?? 0) / total;
  } else {
    for (let index = 0; index < values.length; index += 1) result[index] = values[index] ?? 0;
  }
  return result;
}
