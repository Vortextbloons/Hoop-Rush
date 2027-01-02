import type { EraSimulationProfile, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import {
  ACTION_TYPES,
  actionWeights,
  buildActionStartTables,
  defenderBase,
  isThreePointZone,
  passProbability,
  teamInitiatorWeights,
  zonePrep,
  type ActionStartTables,
  type DefenderBase,
  type TeammateShots,
  type TeammateShotWeights,
  type ZonePrep,
} from './usage.ts';
import { buildWeightedPickTable, type WeightedPickTable } from './rng.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { shotComponents, teamSpacing, twoPointAnchorFactor } from './shooting.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { propagateShootingFatigue } from './shooting-fatigue.ts';
import { eraAdaptationScale, gravityBonuses, receiverActionFit } from './interactions.ts';
import { creationScore, interiorScoringScore, spacingScore } from '../domain/archetypes.ts';
import { clamp } from '../domain/math.ts';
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
  /**
   * Scales defensive adaptation (kernel shooter-heat + team rhythm) and
   * the matching league-mean make offset. 1 (default) is full strength;
   * authored challenge states pass 0 to opt out entirely.
   */
  adaptationScale?: number;
}

/**
 * Fraction of anchor make-% deviation from league mean retained in league
 * prep. Tightened in steps (0.6 → 0.55 → 0.45) against calibrate-league:
 * the 0.55 step left 20+ blowouts at ~32% (real NBA band 19–23%), so a
 * further gain compression pulls average margin and blowout rate down
 * while leaving mean scoring untouched (deviations compress toward the
 * league targets, the targets themselves unchanged).
 */
export const LEAGUE_TALENT_COMPRESSION = 0.45;

/** League-mean make offset before the team-rhythm response (legacy value). */
const LEGACY_LEAGUE_MAKE_OFFSET = 0.03;

interface CompressedPlayerCacheEntry {
  readonly keep: number;
  readonly profile: EraSimulationProfile;
  readonly value: SimulationPlayer;
}

const compressedPlayerCache = new WeakMap<SimulationPlayer, CompressedPlayerCacheEntry>();

function compressedPlayerFor(player: SimulationPlayer, keep: number, profile: EraSimulationProfile): SimulationPlayer {
  const cached = compressedPlayerCache.get(player);
  if (cached !== undefined && cached.keep === keep && cached.profile === profile) return cached.value;
  // Anchor-derived make percentages carry most of the talent spread; pull
  // their deviations from league targets toward zero by the same fraction.
  const leagueFg = profile.targets.fieldGoalPct.value;
  const league3 = profile.targets.threePointPct.value;
  // Below-league deviations keep more of their weakness than above-league
  // deviations keep of their strength, so the 65-75 overall dead zone
  // separates on court: reliable rotation players clearly outplay deep-bench
  // fillers instead of compression flattening both toward league average.
  // Softened from the original 0.55 bonus (0.82 effective retention at the
  // 0.6 league keep) to 0.25 (~0.70 effective): 82% retention triple-punished
  // bad rosters into 2-win extremes and 30%+ blowout rates.
  const toward = (value: number, league: number): number => {
    const keepHere = value < league ? keep + (1 - keep) * 0.25 : keep;
    return league + (value - league) * keepHere;
  };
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
  // Fatigue registration lives on the source object; the compressed copy
  // must carry it so post-anchor penalties survive league prep.
  propagateShootingFatigue(player, compressed);
  compressedPlayerCache.set(player, { keep, profile, value: compressed });
  return compressed;
}
export interface TeamPrep {
  profile: EraSimulationProfile;
  offense: { version: string; demands: FinishingDemand[]; creatorShares: number[]; shotShares: number[] };
  slotByPlayerId: Map<string, number>;
  responsibilitySlots: readonly number[];
  keyOf: (player: SimulationPlayer) => string;
  playerKeys: readonly string[];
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
  /** Defensive-adaptation scale for this prep (1 = full, 0 = opted out). */
  adaptationScale: number;
  /** Effective league-mean make offset (era/challenge-scaled; see prepareTeam). */
  makeOffset: number;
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
  const shotShares = new Array<number>(players.length).fill(0);
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index];
    if (player === undefined) continue;
    const key = keyOf(player);
    const actions = actionWeightsByPlayer.get(key) ?? [];
    let total = 0;
    for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) total += actions[actionIndex] ?? 0;
    const actionTotal = Math.max(1e-9, total);
    const passValues = passPByPlayer.get(key);
    const teammateShots = input.teammateShotsByPlayer.get(key);
    const creatorShare = creatorShares[index] ?? 0;
    for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) {
      const mass = (creatorShare * (actions[actionIndex] ?? 0)) / actionTotal;
      const pass = passValues?.[actionIndex] ?? 0;
      shotShares[index] = (shotShares[index] ?? 0) + mass * (1 - pass);
      if (pass === 0) continue;
      const receivers = teammateShots?.byAction[actionIndex];
      if (receivers === undefined) continue;
      const totalWeight = Math.max(1e-9, receivers.pickTable.total);
      const productBase = mass * pass;
      const receiverTeammates = receivers.teammates;
      const weights = receivers.weights;
      for (let receiverIndex = 0; receiverIndex < receiverTeammates.length; receiverIndex += 1) {
        const slot = input.slotByPlayerId.get(keyOf(receiverTeammates[receiverIndex]!));
        if (slot === undefined) continue;
        shotShares[slot] = (shotShares[slot] ?? 0) + (productBase * (weights[receiverIndex] ?? 0)) / totalWeight;
      }
    }
  }
  return shotShares;
}

function volumePenaltiesFor(input: {
  readonly players: readonly SimulationPlayer[];
  readonly keyOf: (player: SimulationPlayer) => string;
  readonly demands: readonly FinishingDemand[];
  readonly shotShares: readonly number[];
  readonly teamFgaPer36: number;
  /** League interaction pass: enables the absolute extreme-usage tier. */
  readonly extremeUsage?: boolean;
}): Map<string, number> {
  // Tendency-fallback demands are relative weights, not absolute attempts:
  // rescale them so the unit's baselines sum to the era team total. Anchored
  // demands are already absolute historical attempts/36 and stay as-is.
  let demandTotal = 0;
  for (let index = 0; index < input.demands.length; index += 1) demandTotal += input.demands[index]?.attemptsPer36 ?? 0;
  const fallbackScale = demandTotal > 0 ? input.teamFgaPer36 / demandTotal : 1;
  const penalties = new Map<string, number>();
  for (let index = 0; index < input.players.length; index += 1) {
    const player = input.players[index];
    const demand = input.demands[index];
    if (player === undefined || demand === undefined) continue;
    const baselineAtt36 = demand.source === 'tendency' ? demand.attemptsPer36 * fallbackScale : baselineAttemptsPer36(demand);
    penalties.set(
      input.keyOf(player),
      shotVolumePenalty({
        baselineAtt36,
        projectedAtt36: (input.shotShares[index] ?? 0) * input.teamFgaPer36,
        teamFgaPer36: input.teamFgaPer36,
        creatorScore: creationScore(player),
        extremeUsage: input.extremeUsage === true,
      }),
    );
  }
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
  const volumePenalty = volumePenaltiesFor({
    players,
    keyOf: prep.keyOf,
    demands: prep.offense.demands,
    shotShares,
    teamFgaPer36,
    extremeUsage: prep.interactionPass,
  });
  const assistedShare = prep.interactionPass ? ENGINE_CONSTANTS.interaction.assistedVolumePenaltyShare : 1;
  const assistedVolumePenalty = new Map<string, number>();
  for (const [key, penalty] of volumePenalty) assistedVolumePenalty.set(key, penalty * assistedShare);
  return {
    ...prep,
    offense: { ...prep.offense, creatorShares, shotShares },
    volumePenalty,
    selfVolumePenalty: volumePenalty,
    assistedVolumePenalty,
  };
}

interface PlayerPrepBase {
  readonly demand: FinishingDemand;
  readonly finishingWeight: number;
  readonly interior: number;
  actionFit: number[] | null;
}

const playerPrepBaseCache = new WeakMap<SimulationPlayer, PlayerPrepBase>();

/**
 * Lineup creation capacity for role discipline: 0 until the average of the
 * two best creators clears the pivot (genuinely creator-less rosters are
 * fully exempt), ramping to 1 for lineups with two credible engines.
 */
export function roleDisciplineLineupRamp(creationScores: readonly number[]): number {
  const tuner = ENGINE_CONSTANTS.roleDiscipline;
  let top = 0;
  let second = 0;
  for (const score of creationScores) {
    if (score > top) {
      second = top;
      top = score;
    } else if (score > second) {
      second = score;
    }
  }
  return clamp(((top + second) / 2 - tuner.lineupPivot) / tuner.lineupRange, 0, 1);
}

/**
 * Role-relative inefficiency (0 = efficient for his shot diet, 1 = badly
 * inefficient) for role discipline. The diet term prices expected points
 * per attempt over the player's own zone distribution at league-average
 * context, so a three-point specialist (high three-point accuracy, low
 * inside game) or a rim-running lob threat (elite finishing, no jumper)
 * reads efficient, while a player who is poor at the shots he actually
 * takes reads inefficient. Historical evidence uses eFG% — a 40% shooter
 * on exclusively threes is a 60% eFG scorer, not an inefficient one.
 * Established ratings/anchors only; never current-season results.
 */
function dietInefficiencyOf(
  player: SimulationPlayer,
  profile: EraSimulationProfile,
  zoneBase: readonly number[],
  twoPointAnchor: number | null,
  evidence: HavocEvidence | undefined,
): number {
  const tuner = ENGINE_CONSTANTS.roleDiscipline;
  let pointsPerAttempt = 0;
  for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
    const zone = SHOT_ZONES[zoneIndex];
    if (zone === undefined) continue;
    const c = shotComponents(player, profile, zone, 'spotUp', 0.5, twoPointAnchor, evidence, 0);
    const makeP = Math.min(
      0.97,
      Math.max(0.03, c[6] ?? 0.03, (c[0] ?? 0) + (c[1] ?? 0) + (c[2] ?? 0) + (c[3] ?? 0) + (c[4] ?? 0) + (c[5] ?? 0)),
    );
    pointsPerAttempt += (zoneBase[zoneIndex] ?? 0) * makeP * (isThreePointZone(zone) ? 3 : 2);
  }
  const targets = profile.targets;
  const leaguePps = 2 * targets.fieldGoalPct.value + targets.threePointRate.value * targets.threePointPct.value;
  let inefficiency = clamp((leaguePps - pointsPerAttempt) / tuner.dietPpsRange, 0, 1);
  const anchors = player.anchors;
  if (anchors !== undefined && anchors.gamesPlayed >= 30) {
    const threeRate = anchors.threePointAttemptRate ?? player.reconstructedThreePoint?.attemptRateConservative ?? 0;
    const threePct = anchors.threePointPct ?? player.reconstructedThreePoint?.accuracyConservative ?? anchors.fieldGoalPct;
    const playerEfg = anchors.fieldGoalPct + 0.5 * threeRate * threePct;
    const leagueEfg = targets.fieldGoalPct.value + 0.5 * targets.threePointRate.value * targets.threePointPct.value;
    const anchorIneff = clamp(-(playerEfg - leagueEfg) / tuner.anchorEfgRange, 0, 1) * clamp(anchors.gamesPlayed / 60, 0.35, 1);
    inefficiency = Math.max(inefficiency, anchorIneff);
  } else if (anchors === undefined) {
    inefficiency *= tuner.ratingsOnlyEvidence;
  }
  return inefficiency;
}

export function prepareTeam(team: SimulationTeam, profile: EraSimulationProfile, options: TeamPrepOptions = {}): TeamPrep {
  const compression = options.talentCompression;
  let effectiveTeam: SimulationTeam = team;
  if (compression !== undefined && compression < 1) {
    const compressedPlayers = new Array<SimulationPlayer>(team.players.length);
    for (let index = 0; index < team.players.length; index += 1) {
      compressedPlayers[index] = compressedPlayerFor(team.players[index]!, compression, profile);
    }
    effectiveTeam = { teamId: team.teamId, displayName: team.displayName, players: compressedPlayers };
  }
  const players = effectiveTeam.players;
  const responsibilitySlotOf = options.responsibilitySlotOf;
  const responsibilitySlots = new Array<number>(players.length);
  for (let index = 0; index < players.length; index += 1) {
    responsibilitySlots[index] = responsibilitySlotOf?.(players[index]!, index) ?? index;
  }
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
  const interactionPass = options.interactionPass === true;
  const prepBaseByIndex: (PlayerPrepBase | undefined)[] = new Array<PlayerPrepBase | undefined>(players.length);
  const useBaseCache = evidenceOf === undefined;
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
    let baseEntry = useBaseCache ? playerPrepBaseCache.get(player) : undefined;
    if (baseEntry === undefined) {
      const demand = finishingDemand(player, evidence);
      baseEntry = {
        demand,
        finishingWeight: (demand.attemptsPer36 / allocation.neutralAttemptsPer36) ** allocation.finishingDemandExponent,
        interior: interiorScoringScore(player),
        actionFit: null,
      };
      if (useBaseCache) playerPrepBaseCache.set(player, baseEntry);
    }
    prepBaseByIndex[index] = baseEntry;
    demands.push(baseEntry.demand);
    finishingWeights.push(baseEntry.finishingWeight);
    pressureTotal += p.pressure;
    stealTotal += player.ratings.steal;
  }
  // Role-discipline self-shot weights: identical to finishingWeights
  // unless the discipline block below cuts independent attempts harder.
  let selfFinishingWeights = finishingWeights;
  if (interactionPass) {
    // Offensive role awareness (static, pre-game; league pass only): an
    // established poor shooter *for his own shot diet* who cannot create
    // his own shot defers difficult independent attempts to teammates when
    // this lineup has credible creators to absorb them. Evidence is
    // established ratings/anchors only — never current-season makes — so a
    // legitimate shooter in a slump keeps his role and young players are
    // never starved by a cold-hand feedback loop, and the lineup ramp is
    // fully inactive below its pivot so talent-poor rosters keep taking
    // the difficult shots they must take. Cuts land mostly on self-created
    // attempts (through pass probabilities); assisted receiver weight is
    // only lightly trimmed (assistedCutShare), preserving the efficient
    // off-ball looks specialists and cutters exist to receive.
    const tuner = ENGINE_CONSTANTS.roleDiscipline;
    const creationScores = players.map((player) => creationScore(player));
    const lineupRamp = roleDisciplineLineupRamp(creationScores);
    if (lineupRamp > 0) {
      const cuts = new Array<number>(players.length).fill(0);
      for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        if (player === undefined) continue;
        const key = keyOf(player);
        const inefficiency = dietInefficiencyOf(
          player,
          profile,
          zonePrepByPlayer.get(key)?.base ?? [],
          twoPointAnchorByPlayer.get(key) ?? null,
          evidenceOf?.(player),
        );
        if (inefficiency <= 0) continue;
        const creatorRamp = clamp((tuner.creatorPivot - (creationScores[index] ?? 0.65)) / tuner.creatorRange, 0, 1);
        if (creatorRamp <= 0) continue;
        cuts[index] = tuner.maxDemandCut * inefficiency * creatorRamp * lineupRamp;
      }
      selfFinishingWeights = finishingWeights.map((weight, index) => weight * (1 - (cuts[index] ?? 0)));
      for (let index = 0; index < players.length; index += 1) {
        finishingWeights[index] = (finishingWeights[index] ?? 0) * (1 - tuner.assistedCutShare * (cuts[index] ?? 0));
      }
    }
  }
  const softenedDemandWeight = (weight: number): number => (weight >= 1 ? Math.pow(weight, 0.55) : weight);
  // Softening compresses weights toward 1: above 1 it protects proven
  // off-ball specialists from a superior creator; below 1 it would *boost*
  // low-demand receivers (dogs gaining ~50% received-shot weight), which
  // flattened heliocentric alphas surrounded by non-shooters. Only soften
  // weights at or above the neutral demand.
  const playerCount = players.length;
  const softenedDemandByIndex: number[] = [];
  const actionFitByPlayerAction: number[][] = [];
  const rollModifierByIndex: number[] = [];
  const interiorByIndex: number[] = [];
  const spacingByIndex: number[] = [];
  const keyByIndex: string[] = [];
  for (let index = 0; index < playerCount; index += 1) {
    const player = players[index];
    if (player === undefined) continue;
    keyByIndex[index] = keyOf(player);
    const modifiers = positionModifiersByPlayer.get(keyByIndex[index]!) ?? positionModifiersByPlayer.get(player.playerId);
    rollModifierByIndex[index] = modifiers?.rollMan ?? 1;
    const baseEntry = prepBaseByIndex[index];
    const interior = baseEntry?.interior ?? interiorScoringScore(player);
    if (interactionPass) {
      const demand = finishingWeights[index] ?? 0;
      softenedDemandByIndex[index] = softenedDemandWeight(demand);
      let actionFit = baseEntry?.actionFit ?? null;
      if (actionFit === null) {
        actionFit = new Array<number>(ACTION_TYPES.length);
        for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) {
          const action = ACTION_TYPES[actionIndex]!;
          actionFit[actionIndex] = receiverActionFit(player, action) * (action === 'pickAndRollRoll' ? 0.6 + 0.4 * interior : 1);
        }
        if (baseEntry !== undefined) baseEntry.actionFit = actionFit;
      }
      actionFitByPlayerAction[index] = actionFit;
      interiorByIndex[index] = interior;
    } else {
      interiorByIndex[index] = interior;
      spacingByIndex[index] = 0.55 + 0.9 * spacingScore(player);
    }
  }
  const actionCount = ACTION_TYPES.length;
  const receiverWeightsByAction: number[][] = new Array<number[]>(actionCount);
  for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
    const action = ACTION_TYPES[actionIndex]!;
    const receiverWeights = new Array<number>(playerCount);
    const softenedAssisted = interactionPass && (actionIndex === 4 || actionIndex === 5 || actionIndex === 6);
    const isRoll = actionIndex === 2;
    const isPost = actionIndex === 3;
    for (let receiverIndex = 0; receiverIndex < playerCount; receiverIndex += 1) {
      const receiver = players[receiverIndex];
      if (receiver === undefined) {
        receiverWeights[receiverIndex] = 0;
        continue;
      }
      let demand = finishingWeights[receiverIndex] ?? 0;
      if (softenedAssisted) demand = softenedDemandByIndex[receiverIndex] ?? softenedDemandWeight(demand);
      let rawWeight: number;
      if (interactionPass) {
        const fitted = actionFitByPlayerAction[receiverIndex]?.[actionIndex];
        const actionFit =
          fitted ??
          receiverActionFit(receiver, action) *
            (isRoll ? 0.6 + 0.4 * (interiorByIndex[receiverIndex] ?? interiorScoringScore(receiver)) : 1);
        rawWeight = demand * (actionFit * (isRoll ? (rollModifierByIndex[receiverIndex] ?? 1) : 1));
      } else if (isRoll) {
        rawWeight =
          demand *
          ((0.5 + receiver.tendencies.pickAndRollRollManRate / 50) *
            (0.6 + 0.4 * (interiorByIndex[receiverIndex] ?? interiorScoringScore(receiver))) *
            (rollModifierByIndex[receiverIndex] ?? 1));
      } else if (isPost) {
        rawWeight = demand * (0.6 + 0.4 * (interiorByIndex[receiverIndex] ?? interiorScoringScore(receiver)));
      } else {
        rawWeight = demand * (spacingByIndex[receiverIndex] ?? 0.55 + 0.9 * spacingScore(receiver));
      }
      receiverWeights[receiverIndex] = Math.max(0, rawWeight);
    }
    receiverWeightsByAction[actionIndex] = receiverWeights;
  }
  for (let passerIndex = 0; passerIndex < playerCount; passerIndex += 1) {
    const player = players[passerIndex];
    if (player === undefined) continue;
    const key = keyByIndex[passerIndex]!;
    const teammateCount = playerCount - 1;
    const teammates: SimulationPlayer[] = [];
    const teammateIndices: number[] = [];
    for (let index = 0; index < playerCount; index += 1) {
      if (index === passerIndex) continue;
      const teammate = players[index];
      if (teammate === undefined) continue;
      teammates.push(teammate);
      teammateIndices.push(index);
    }
    const byAction: TeammateShotWeights[] = new Array<TeammateShotWeights>(actionCount);
    for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
      const receiverWeights = receiverWeightsByAction[actionIndex]!;
      const weights = new Array<number>(teammates.length);
      let total = 0;
      for (let r = 0; r < teammates.length; r += 1) {
        const value = receiverWeights[teammateIndices[r]!] ?? 0;
        weights[r] = value;
        total += value;
      }
      byAction[actionIndex] = { teammates, weights, pickTable: { weights, total } };
    }
    teammateShotsByPlayer.set(key, { byAction });
    const passP = new Array<number>(actionCount);
    const passerWeights = selfFinishingWeights[passerIndex] ?? finishingWeights[passerIndex] ?? 0;
    const teammateFactor = Math.max(1, teammateCount);
    for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
      const stylePass = passProbability(player, ACTION_TYPES[actionIndex]!);
      const self = (passerWeights * teammateFactor * (1 - stylePass)) / stylePass;
      const peers = byAction[actionIndex]?.pickTable.total ?? 0;
      passP[actionIndex] = peers / Math.max(1e-9, self + peers);
    }
    passPByPlayer.set(key, passP);
  }
  const divisor = options.aggregateDivisor ?? players.length;
  const initiatorWeights = teamInitiatorWeights(effectiveTeam, positionModifiersByPlayer, keyOf);
  let creatorTotal = 0;
  for (let index = 0; index < initiatorWeights.length; index += 1) creatorTotal += initiatorWeights[index] ?? 0;
  const creatorDenominator = Math.max(1e-9, creatorTotal);
  const creatorShares = new Array<number>(initiatorWeights.length);
  for (let index = 0; index < initiatorWeights.length; index += 1) {
    creatorShares[index] = (initiatorWeights[index] ?? 0) / creatorDenominator;
  }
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
  const volumePenalty = volumePenaltiesFor({ players, keyOf, demands, shotShares, teamFgaPer36, extremeUsage: interactionPass });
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
    playerKeys: keyByIndex,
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
    profile,
    interactionPass: options.interactionPass === true,
    adaptationScale: Math.min(1, Math.max(0, options.adaptationScale ?? 1)),
    // The league-mean offset compensates the mean adaptation tax; scale
    // the rhythm component (vs the legacy +0.03 offset) by the same
    // era/challenge factor that scales adaptation strength, so opted-out
    // or low-3PAr-era games keep their legacy scoring mean.
    makeOffset:
      LEGACY_LEAGUE_MAKE_OFFSET +
      (ENGINE_CONSTANTS.interaction.leagueMakeOffset - LEGACY_LEAGUE_MAKE_OFFSET) *
        eraAdaptationScale(profile.targets.threePointRate.value) *
        Math.min(1, Math.max(0, options.adaptationScale ?? 1)),
    spacingBonusByShooter: options.interactionPass === true ? gravityBonuses(players, (options.adaptationScale ?? 1) > 0) : null,
    selfVolumePenalty: volumePenalty,
    assistedVolumePenalty: new Map(
      [...volumePenalty.entries()].map(([key, penalty]) => [
        key,
        penalty * (options.interactionPass === true ? ENGINE_CONSTANTS.interaction.assistedVolumePenaltyShare : 1),
      ]),
    ),
    positionModifiers: positionModifiersByPlayer,
    defenderBase: defenderBase(
      effectiveTeam,
      positionModifiersByPlayer,
      keyOf,
      (index) => responsibilitySlots[index] ?? index,
      options.interactionPass === true && (options.adaptationScale ?? 1) > 0,
    ),
    freeThrowP,
    passP: passPByPlayer,
  };
}
