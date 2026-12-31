import type { EraSimulationProfile, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import {
  ACTION_TYPES,
  actionWeights,
  buildActionStartTables,
  defenderBase,
  passProbability,
  teamInitiatorWeights,
  teammateShotWeightsFor,
  zonePrep,
  type ActionStartTables,
  type DefenderBase,
  type TeammateShots,
  type ZonePrep,
} from './usage.ts';
import { buildWeightedPickTable, type WeightedPickTable } from './rng.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { teamSpacing, twoPointAnchorFactor } from './shooting.ts';
import { gravityBonuses, receiverActionFit } from './interactions.ts';
import { interiorScoringScore } from '../domain/archetypes.ts';
import { defenderPressure, stealerWeights } from './security.ts';
import { rebounderWeights, teamMean } from './rebounding.ts';
import { foulerWeights, freeThrowProbability, freeThrowShooterWeights } from './fouls.ts';
import { responsibilityModifiersForSlot } from './position-responsibilities.ts';
import { ENGINE_CONSTANTS, type PositionResponsibilityModifiers } from './constants.ts';
import {
  baselineAttemptsPer36,
  finishingDemand,
  OFFENSIVE_ALLOCATION_VERSION,
  shotVolumePenalty,
  teamFieldGoalAttemptsPer36,
  type FinishingDemand,
} from './offense.ts';
export function enginePlayerKey(player: SimulationPlayer): string {
  return player.playerVersionId ?? player.playerId;
}
export interface TeamPrepOptions {
  keyOf?: (player: SimulationPlayer) => string;
  responsibilitySlotOf?: (player: SimulationPlayer, index: number) => number;
  evidenceOf?: (player: SimulationPlayer) => HavocEvidence | undefined;
  aggregateDivisor?: number;
  rebounderWeightScale?: (player: SimulationPlayer) => number;
  reboundMeanReach?: (player: SimulationPlayer) => number;
  /**
   * Basketball interaction pass (creation/gravity/action-risk/deterrence/
   * rebound/pace/adaptation tables). League callers opt in; battle modes
   * omit it and receive neutral tables so seeded behavior is untouched.
   */
  interactionPass?: boolean;
  /**
   * League-scoped talent gain compression: fraction of each player's
   * anchor-derived make-percentage deviation from league targets retained
   * when building tables. Ratings themselves are untouched (compressing
   * them breaks the pinned fatigue-fade behavior). 1 (default) is identity;
   * battle modes omit it so their pinned seeded behavior is untouched.
   */
  talentCompression?: number;
}

/** Fraction of anchor make-% deviation from league mean retained in league prep. */
export const LEAGUE_TALENT_COMPRESSION = 0.6;

const compressedPlayerCache = new WeakMap<SimulationPlayer, Map<string, SimulationPlayer>>();

function compressedPlayerFor(player: SimulationPlayer, keep: number, profile: EraSimulationProfile): SimulationPlayer {
  const cacheKey = `${String(keep)}|${profile.profileVersion}`;
  let byKeep = compressedPlayerCache.get(player);
  if (byKeep === undefined) {
    byKeep = new Map();
    compressedPlayerCache.set(player, byKeep);
  }
  const cached = byKeep.get(cacheKey);
  if (cached !== undefined) return cached;
  // Anchor-derived make percentages carry most of the talent spread; pull
  // their deviations from league targets toward zero by the same fraction.
  const leagueFg = profile.targets.fieldGoalPct.value;
  const league3 = profile.targets.threePointPct.value;
  const toward = (value: number, league: number): number => league + (value - league) * keep;
  const anchors =
    player.anchors === undefined
      ? undefined
      : {
          ...player.anchors,
          fieldGoalPct: toward(player.anchors.fieldGoalPct, leagueFg),
          threePointPct:
            player.anchors.threePointPct === null || player.anchors.threePointPct === undefined
              ? player.anchors.threePointPct
              : toward(player.anchors.threePointPct, league3),
        };
  const reconstructed =
    player.reconstructedThreePoint === undefined
      ? undefined
      : {
          ...player.reconstructedThreePoint,
          accuracyConservative: toward(player.reconstructedThreePoint.accuracyConservative, league3),
          accuracyMean: toward(player.reconstructedThreePoint.accuracyMean, league3),
        };
  const compressed = {
    ...player,
    ...(anchors !== undefined ? { anchors } : {}),
    ...(reconstructed !== undefined ? { reconstructedThreePoint: reconstructed } : {}),
  };
  byKeep.set(cacheKey, compressed);
  return compressed;
}
export interface TeamPrep {
  offense: { version: string; demands: FinishingDemand[]; creatorShares: number[]; shotShares: number[] };
  slotByPlayerId: Map<string, number>;
  responsibilitySlots: readonly number[];
  keyOf: (player: SimulationPlayer) => string;
  initiatorWeights: number[];
  initiatorPickTable: WeightedPickTable;
  actionWeights: Map<string, number[]>;
  actionPickTables: Map<string, ActionStartTables>;
  teammateShots: Map<string, TeammateShots>;
  rebounderWeights: [number[], number[]];
  rebounderPickTables: [WeightedPickTable, WeightedPickTable];
  foulerWeights: number[];
  foulerPickTable: WeightedPickTable;
  freeThrowShooterWeights: number[];
  freeThrowShooterPickTable: WeightedPickTable;
  stealerWeights: number[];
  stealerPickTable: WeightedPickTable;
  offensiveReboundMean: number;
  defensiveReboundMean: number;
  pressure: number;
  stealAbility: number;
  spacing: number;
  zonePrep: Map<string, ZonePrep>;
  twoPointAnchor: Map<string, number | null>;
  /** Make-probability points subtracted per shot for excess projected volume. */
  volumePenalty: ReadonlyMap<string, number>;
  /** Interaction pass is enabled for this prep (league-seeded). */
  interactionPass: boolean;
  /** Per-shooter zone gravity bonuses replacing scalar spacing (null = legacy). */
  spacingBonusByShooter: readonly (readonly number[])[] | null;
  /** Excess-volume penalty for self-created shots (full volume penalty). */
  selfVolumePenalty: ReadonlyMap<string, number>;
  /** Excess-volume penalty for assisted shots (discounted: role is less scarce). */
  assistedVolumePenalty: ReadonlyMap<string, number>;
  positionModifiers: ReadonlyMap<string, PositionResponsibilityModifiers>;
  defenderBase: DefenderBase;
  freeThrowP: number[];
  passP: Map<string, number[]>;
}
interface PlayerStaticPrep {
  readonly freeThrowP: number;
  readonly zonePrep: ZonePrep;
  readonly twoPointAnchor: number | null;
  readonly pressure: number;
  readonly actionWeightsBySlot: Map<number, number[]>;
  readonly actionPickTablesBySlot: Map<number, ActionStartTables>;
}

const playerStaticPrepCache = new WeakMap<EraSimulationProfile, WeakMap<SimulationPlayer, PlayerStaticPrep>>();

function playerStaticPrepFor(
  player: SimulationPlayer,
  profile: EraSimulationProfile,
  responsibilitySlot: number,
  evidence: HavocEvidence | undefined,
): {
  readonly freeThrowP: number;
  readonly zonePrep: ZonePrep;
  readonly twoPointAnchor: number | null;
  readonly pressure: number;
  readonly actionWeights: number[];
  readonly actionPickTables: ActionStartTables;
} {
  const positionModifiers = responsibilityModifiersForSlot(responsibilitySlot);
  if (evidence !== undefined) {
    const weights = actionWeights(player, positionModifiers);
    const prep = zonePrep(player, profile, evidence);
    return {
      freeThrowP: freeThrowProbability(player, profile, evidence),
      zonePrep: prep,
      twoPointAnchor: twoPointAnchorFactor(player, profile, prep.blend, evidence),
      pressure: defenderPressure(player),
      actionWeights: weights,
      actionPickTables: buildActionStartTables(weights),
    };
  }
  let byPlayer = playerStaticPrepCache.get(profile);
  if (byPlayer === undefined) {
    byPlayer = new WeakMap();
    playerStaticPrepCache.set(profile, byPlayer);
  }
  let cached = byPlayer.get(player);
  if (cached === undefined) {
    const prep = zonePrep(player, profile, undefined);
    cached = {
      freeThrowP: freeThrowProbability(player, profile, undefined),
      zonePrep: prep,
      twoPointAnchor: twoPointAnchorFactor(player, profile, prep.blend, undefined),
      pressure: defenderPressure(player),
      actionWeightsBySlot: new Map(),
      actionPickTablesBySlot: new Map(),
    };
    byPlayer.set(player, cached);
  }
  let weights = cached.actionWeightsBySlot.get(responsibilitySlot);
  let tables = cached.actionPickTablesBySlot.get(responsibilitySlot);
  if (weights === undefined || tables === undefined) {
    weights = actionWeights(player, positionModifiers);
    tables = buildActionStartTables(weights);
    cached.actionWeightsBySlot.set(responsibilitySlot, weights);
    cached.actionPickTablesBySlot.set(responsibilitySlot, tables);
  }
  return {
    freeThrowP: cached.freeThrowP,
    zonePrep: cached.zonePrep,
    twoPointAnchor: cached.twoPointAnchor,
    pressure: cached.pressure,
    actionWeights: weights,
    actionPickTables: tables,
  };
}

function computeShotShares(input: {
  readonly players: readonly SimulationPlayer[];
  readonly keyOf: (player: SimulationPlayer) => string;
  readonly creatorShares: readonly number[];
  readonly actionWeightsByPlayer: ReadonlyMap<string, number[]>;
  readonly passPByPlayer: ReadonlyMap<string, number[]>;
  readonly teammateShotsByPlayer: ReadonlyMap<string, TeammateShots>;
  readonly slotByPlayerId: ReadonlyMap<string, number>;
}): number[] {
  const { players, keyOf, creatorShares, actionWeightsByPlayer, passPByPlayer } = input;
  const shotShares = players.map(() => 0);
  players.forEach((player, index) => {
    const key = keyOf(player);
    const actions = actionWeightsByPlayer.get(key) ?? [];
    const total = actions.reduce((sum, weight) => sum + weight, 0);
    ACTION_TYPES.forEach((_, actionIndex) => {
      const mass = ((creatorShares[index] ?? 0) * (actions[actionIndex] ?? 0)) / Math.max(1e-9, total);
      const pass = passPByPlayer.get(key)?.[actionIndex] ?? 0;
      shotShares[index] = (shotShares[index] ?? 0) + mass * (1 - pass);
      const receivers = input.teammateShotsByPlayer.get(key)?.byAction[actionIndex];
      const receiverTotal = receivers?.pickTable.total ?? 0;
      receivers?.teammates.forEach((receiver, receiverIndex) => {
        const slot = input.slotByPlayerId.get(keyOf(receiver));
        if (slot === undefined) return;
        shotShares[slot] =
          (shotShares[slot] ?? 0) + (mass * pass * (receivers.weights[receiverIndex] ?? 0)) / Math.max(1e-9, receiverTotal);
      });
    });
  });
  return shotShares;
}

function volumePenaltiesFor(input: {
  readonly players: readonly SimulationPlayer[];
  readonly keyOf: (player: SimulationPlayer) => string;
  readonly demands: readonly FinishingDemand[];
  readonly shotShares: readonly number[];
  readonly teamFgaPer36: number;
}): Map<string, number> {
  // Tendency-fallback demands are relative weights, not absolute attempts:
  // rescale them so the unit's baselines sum to the era team total. Anchored
  // demands are already absolute historical attempts/36 and stay as-is.
  const demandTotal = input.demands.reduce((sum, demand) => sum + demand.attemptsPer36, 0);
  const fallbackScale = demandTotal > 0 ? input.teamFgaPer36 / demandTotal : 1;
  const penalties = new Map<string, number>();
  input.players.forEach((player, index) => {
    const demand = input.demands[index];
    if (demand === undefined) return;
    const baselineAtt36 = demand.source === 'tendency' ? demand.attemptsPer36 * fallbackScale : baselineAttemptsPer36(demand);
    penalties.set(
      input.keyOf(player),
      shotVolumePenalty({
        baselineAtt36,
        projectedAtt36: (input.shotShares[index] ?? 0) * input.teamFgaPer36,
        teamFgaPer36: input.teamFgaPer36,
      }),
    );
  });
  return penalties;
}

/**
 * Recompute projected shot shares and volume penalties from a prep's current
 * allocation fields. Tactics/hierarchy rewrites call this so forced volume
 * is priced the same way prepareTeam prices lineup-driven volume.
 */
export function withShotVolumePenalties(prep: TeamPrep, players: readonly SimulationPlayer[], profile: EraSimulationProfile): TeamPrep {
  const creatorTotal = prep.initiatorWeights.reduce((sum, weight) => sum + weight, 0);
  const creatorShares = prep.initiatorWeights.map((weight) => weight / Math.max(1e-9, creatorTotal));
  const shotShares = computeShotShares({
    players,
    keyOf: prep.keyOf,
    creatorShares,
    actionWeightsByPlayer: prep.actionWeights,
    passPByPlayer: prep.passP,
    teammateShotsByPlayer: prep.teammateShots,
    slotByPlayerId: prep.slotByPlayerId,
  });
  const teamFgaPer36 = teamFieldGoalAttemptsPer36(profile);
  const volumePenalty = volumePenaltiesFor({ players, keyOf: prep.keyOf, demands: prep.offense.demands, shotShares, teamFgaPer36 });
  const assistedShare = prep.interactionPass ? ENGINE_CONSTANTS.interaction.assistedVolumePenaltyShare : 1;
  return {
    ...prep,
    offense: { ...prep.offense, creatorShares, shotShares },
    volumePenalty,
    selfVolumePenalty: volumePenalty,
    assistedVolumePenalty: new Map([...volumePenalty.entries()].map(([key, penalty]) => [key, penalty * assistedShare])),
  };
}

export function prepareTeam(team: SimulationTeam, profile: EraSimulationProfile, options: TeamPrepOptions = {}): TeamPrep {
  const compression = options.talentCompression;
  const effectiveTeam =
    compression !== undefined && compression < 1
      ? { ...team, players: team.players.map((player) => compressedPlayerFor(player, compression, profile)) }
      : team;
  const players = effectiveTeam.players;
  const responsibilitySlots = players.map((player, index) => options.responsibilitySlotOf?.(player, index) ?? index);
  const keyOf = options.keyOf ?? enginePlayerKey;
  const evidenceOf = options.evidenceOf;
  const slotByPlayerId = new Map<string, number>();
  const actionWeightsByPlayer = new Map<string, number[]>();
  const actionPickTablesByPlayer = new Map<string, ActionStartTables>();
  const teammateShotsByPlayer = new Map<string, TeammateShots>();
  const zonePrepByPlayer = new Map<string, ZonePrep>();
  const twoPointAnchorByPlayer = new Map<string, number | null>();
  const passPByPlayer = new Map<string, number[]>();
  const positionModifiersByPlayer = new Map<string, PositionResponsibilityModifiers>();
  const freeThrowP: number[] = [];
  const allocation = ENGINE_CONSTANTS.offensiveAllocation;
  const demands: FinishingDemand[] = [];
  const finishingWeights: number[] = [];
  let pressureTotal = 0;
  let stealTotal = 0;
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index];
    if (player === undefined) continue;
    const key = keyOf(player);
    const evidence = evidenceOf?.(player);
    slotByPlayerId.set(key, index);
    const responsibilitySlot = responsibilitySlots[index] ?? index;
    const positionModifiers = responsibilityModifiersForSlot(responsibilitySlot);
    positionModifiersByPlayer.set(key, positionModifiers);
    positionModifiersByPlayer.set(player.playerId, positionModifiers);
    const p = playerStaticPrepFor(player, profile, responsibilitySlot, evidence);
    actionWeightsByPlayer.set(key, p.actionWeights);
    actionPickTablesByPlayer.set(key, p.actionPickTables);
    freeThrowP.push(p.freeThrowP);
    zonePrepByPlayer.set(key, p.zonePrep);
    twoPointAnchorByPlayer.set(key, p.twoPointAnchor);
    const demand = finishingDemand(player, evidence);
    demands.push(demand);
    finishingWeights.push((demand.attemptsPer36 / allocation.neutralAttemptsPer36) ** allocation.finishingDemandExponent);
    pressureTotal += p.pressure;
    stealTotal += player.ratings.steal;
  }
  const demandByKey = new Map(players.map((player, index) => [keyOf(player), finishingWeights[index] ?? 0]));
  const teammateListsByKey = new Map<string, SimulationPlayer[]>();
  for (const player of players) {
    const key = keyOf(player);
    teammateListsByKey.set(
      key,
      players.filter((other) => keyOf(other) !== key),
    );
  }
  // Receiver fit and softened demand depend only on the receiver (and
  // action), but teammateShotWeightsFor asks once per passer — precompute
  // per player so each value is derived once per prep instead of once per
  // passer. Values are the identical computations the closures performed.
  const playerIndexByPlayer = new Map(players.map((player, index) => [player, index] as const));
  const softenedDemandByIndex =
    options.interactionPass === true ? players.map((player) => Math.pow(demandByKey.get(keyOf(player)) ?? 0, 0.55)) : [];
  const actionFitByPlayerAction =
    options.interactionPass === true
      ? players.map((receiver) =>
          ACTION_TYPES.map(
            (action) =>
              receiverActionFit(receiver, action) * (action === 'pickAndRollRoll' ? 0.6 + 0.4 * interiorScoringScore(receiver) : 1),
          ),
        )
      : [];
  players.forEach((player, index) => {
    const key = keyOf(player);
    const teammates = teammateListsByKey.get(key) ?? [];
    const interactionActionFit =
      options.interactionPass === true
        ? (receiver: SimulationPlayer, action: (typeof ACTION_TYPES)[number]) => {
            const receiverIndex = playerIndexByPlayer.get(receiver);
            const fitted = receiverIndex === undefined ? undefined : actionFitByPlayerAction[receiverIndex]?.[ACTION_TYPES.indexOf(action)];
            return (
              fitted ??
              receiverActionFit(receiver, action) * (action === 'pickAndRollRoll' ? 0.6 + 0.4 * interiorScoringScore(receiver) : 1)
            );
          }
        : undefined;
    const byAction = ACTION_TYPES.map((action) =>
      teammateShotWeightsFor(
        teammates,
        action,
        positionModifiersByPlayer,
        keyOf,
        (receiver) => {
          const receiverIndex = playerIndexByPlayer.get(receiver);
          const demand = receiverIndex === undefined ? (demandByKey.get(keyOf(receiver)) ?? 0) : (finishingWeights[receiverIndex] ?? 0);
          // Assisted finishing (spot-up/cut/transition) is role-driven, not
          // starvation-driven: soften the demand exponent so a superior
          // creator joining the lineup does not erase proven off-ball
          // specialists' catch-and-shoot volume.
          if (options.interactionPass === true && (action === 'spotUp' || action === 'cut' || action === 'transition')) {
            return receiverIndex === undefined ? Math.pow(demand, 0.55) : (softenedDemandByIndex[receiverIndex] ?? Math.pow(demand, 0.55));
          }
          return demand;
        },
        interactionActionFit,
      ),
    );
    teammateShotsByPlayer.set(key, { byAction });
    passPByPlayer.set(
      key,
      ACTION_TYPES.map((action, actionIndex) => {
        const stylePass = passProbability(player, action);
        const self = ((finishingWeights[index] ?? 0) * Math.max(1, players.length - 1) * (1 - stylePass)) / stylePass;
        const peers = byAction[actionIndex]?.pickTable.total ?? 0;
        return peers / Math.max(1e-9, self + peers);
      }),
    );
  });
  const divisor = options.aggregateDivisor ?? players.length;
  const initiatorWeights = teamInitiatorWeights(effectiveTeam, positionModifiersByPlayer, keyOf);
  const creatorTotal = initiatorWeights.reduce((sum, weight) => sum + weight, 0);
  const creatorShares = initiatorWeights.map((weight) => weight / Math.max(1e-9, creatorTotal));
  const shotShares = computeShotShares({
    players,
    keyOf,
    creatorShares,
    actionWeightsByPlayer,
    passPByPlayer,
    teammateShotsByPlayer,
    slotByPlayerId,
  });
  const teamFgaPer36 = teamFieldGoalAttemptsPer36(profile);
  const volumePenalty = volumePenaltiesFor({ players, keyOf, demands, shotShares, teamFgaPer36 });
  const offensiveRebounderWeights = rebounderWeights(
    effectiveTeam,
    true,
    positionModifiersByPlayer,
    keyOf,
    evidenceOf,
    options.rebounderWeightScale,
  );
  const defensiveRebounderWeights = rebounderWeights(
    effectiveTeam,
    false,
    positionModifiersByPlayer,
    keyOf,
    evidenceOf,
    options.rebounderWeightScale,
  );
  const teamFoulerWeights = foulerWeights(effectiveTeam);
  const teamFreeThrowShooterWeights = freeThrowShooterWeights(effectiveTeam);
  const teamStealerWeights = stealerWeights(effectiveTeam);
  return {
    offense: { version: OFFENSIVE_ALLOCATION_VERSION, demands, creatorShares, shotShares },
    slotByPlayerId,
    responsibilitySlots,
    keyOf,
    initiatorWeights,
    initiatorPickTable: buildWeightedPickTable(initiatorWeights),
    actionWeights: actionWeightsByPlayer,
    actionPickTables: actionPickTablesByPlayer,
    teammateShots: teammateShotsByPlayer,
    rebounderWeights: [offensiveRebounderWeights, defensiveRebounderWeights],
    rebounderPickTables: [buildWeightedPickTable(offensiveRebounderWeights), buildWeightedPickTable(defensiveRebounderWeights)],
    foulerWeights: teamFoulerWeights,
    foulerPickTable: buildWeightedPickTable(teamFoulerWeights),
    freeThrowShooterWeights: teamFreeThrowShooterWeights,
    freeThrowShooterPickTable: buildWeightedPickTable(teamFreeThrowShooterWeights),
    stealerWeights: teamStealerWeights,
    stealerPickTable: buildWeightedPickTable(teamStealerWeights),
    offensiveReboundMean: teamMean(effectiveTeam, 'offensiveRebound', { reachOf: options.reboundMeanReach, divisor }),
    defensiveReboundMean: teamMean(effectiveTeam, 'defensiveRebound', { reachOf: options.reboundMeanReach, divisor }),
    pressure: pressureTotal / Math.max(1e-9, divisor),
    stealAbility: stealTotal / Math.max(1e-9, divisor),
    spacing: teamSpacing(effectiveTeam),
    zonePrep: zonePrepByPlayer,
    twoPointAnchor: twoPointAnchorByPlayer,
    volumePenalty,
    interactionPass: options.interactionPass === true,
    spacingBonusByShooter: options.interactionPass === true ? gravityBonuses(players) : null,
    selfVolumePenalty: volumePenalty,
    assistedVolumePenalty: new Map(
      [...volumePenalty.entries()].map(([key, penalty]) => [
        key,
        penalty * (options.interactionPass === true ? ENGINE_CONSTANTS.interaction.assistedVolumePenaltyShare : 1),
      ]),
    ),
    positionModifiers: positionModifiersByPlayer,
    defenderBase: defenderBase(effectiveTeam, positionModifiersByPlayer, keyOf, (index) => responsibilitySlots[index] ?? index),
    freeThrowP,
    passP: passPByPlayer,
  };
}
