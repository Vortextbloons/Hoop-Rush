import type {
  EraSimulationProfile,
  ShotZone,
  SimulationPlayer,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import { havocAuthoritativeChannelSchema } from '@hoop-rush/data-contracts';
import { creationScore } from '../domain/archetypes.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { meanTripSeconds } from './clock.ts';
import { ENGINE_CONSTANTS as C } from './constants.ts';
import { nonShootingFoulProbability, shootingFoulProbability } from './fouls.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { prepareTeam, type TeamPrep } from './prepare.ts';
import type { GameRecorder, RecorderPlayer, RecorderSide, SideIndex } from './recorder.ts';
import type { WeightedPickTable } from './rng.ts';
import { eraPossEstimatePerTrip, turnoverProbability } from './security.ts';
import { contestPenalty, shotQualityBonus } from './shooting.ts';
import { ACTION_TYPES, isThreePointZone, zoneSkillRating, type ActionType } from './usage.ts';
import { apronPlayerKeyOf } from './apron-runtime.ts';
import type { TripContext } from './possession.ts';
import {
  POSSESSION_STARTS,
  encodeStruckTables,
  encodeTeamActionAndShotTables,
  encodeTeamPickTables,
} from './possession-tables.ts';
import { POSSESSION_WASM_BYTES } from './wasm/possession-wasm.gen.ts';
import {
  POSSESSION_DYNAMIC_DOUBLES,
  POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET,
  POSSESSION_DYNAMIC_FORCED_ACTOR,
  POSSESSION_DYNAMIC_OFFENSE,
  POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE,
  POSSESSION_DYNAMIC_PERIOD_FOULS,
  POSSESSION_DYNAMIC_PERIOD_INDEX,
  POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET,
  POSSESSION_DYNAMIC_POSSESSION_START_INDEX,
  POSSESSION_DYNAMIC_RACE_AWAY,
  POSSESSION_DYNAMIC_RACE_DECIDED,
  POSSESSION_DYNAMIC_RACE_HOME,
  POSSESSION_DYNAMIC_RACE_TARGET,
  POSSESSION_DYNAMIC_RNG_STATE,
  POSSESSION_DYNAMIC_SECONDS_REMAINING,
  POSSESSION_DYNAMIC_SHOT_CLOCK,
  POSSESSION_HOOK_DOUBLES,
  POSSESSION_HOOK_FOUL_BONUS_ATTEMPTS,
  POSSESSION_HOOK_FOUL_DOUBLE_OR_NOTHING_FREE_THROWS,
  POSSESSION_HOOK_FOUL_DOUBLES,
  POSSESSION_HOOK_FOUL_FREE_THROWS_AWARDED,
  POSSESSION_HOOK_FOUL_TECHNICAL_FOR_DEFENSE,
  POSSESSION_HOOK_FOUL_TECHNICAL_FREE_THROWS,
  POSSESSION_HOOK_SHOT_PLAN_BLOCK_POINT_DELTA,
  POSSESSION_HOOK_SHOT_PLAN_CONTEST_POINT_DELTA,
  POSSESSION_HOOK_SHOT_PLAN_CONTEST_SCALE,
  POSSESSION_HOOK_SHOT_PLAN_DEFENDER_SLOT,
  POSSESSION_HOOK_SHOT_PLAN_DOUBLES,
  POSSESSION_HOOK_SHOT_PLAN_MAKE_POINT_DELTA,
  POSSESSION_HOOK_SHOT_PLAN_PUTBACK,
  POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA,
  POSSESSION_HOOK_SHOT_PLAN_REACH_CONTEST_POINT_DELTA,
  POSSESSION_HOOK_SHOT_PLAN_RESERVED,
  POSSESSION_HOOK_SHOT_PLAN_SHOT_KIND,
  POSSESSION_INPUT_DOUBLES,
  POSSESSION_OUTPUT_DOUBLES,
  POSSESSION_OUTPUT_ENDED,
  POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET,
  POSSESSION_OUTPUT_PERIOD_FOULS,
  POSSESSION_OUTPUT_POSSESSION_START_INDEX,
  POSSESSION_OUTPUT_RACE_AWAY,
  POSSESSION_OUTPUT_RACE_DECIDED,
  POSSESSION_OUTPUT_RACE_HOME,
  POSSESSION_OUTPUT_RNG_STATE,
  POSSESSION_OUTPUT_SECONDS_REMAINING,
  POSSESSION_OUTPUT_SHOT_CLOCK,
  POSSESSION_STAT_ASSISTED_FIELD_GOALS,
  POSSESSION_STAT_ASSIST_OPPORTUNITIES,
  POSSESSION_STAT_ASSISTS,
  POSSESSION_STAT_BLOCKS,
  POSSESSION_STAT_CONTESTED_SHOTS,
  POSSESSION_STAT_DEEP_ATTEMPTS,
  POSSESSION_STAT_DEEP_MAKES,
  POSSESSION_STAT_DEFENSIVE_REBOUND_CHANCES,
  POSSESSION_STAT_DEFENSIVE_REBOUNDS,
  POSSESSION_STAT_FIELDS,
  POSSESSION_STAT_FIELD_GOAL_ATTEMPTS,
  POSSESSION_STAT_FIELD_GOAL_MAKES,
  POSSESSION_STAT_FOULS,
  POSSESSION_STAT_FREE_THROW_ATTEMPTS,
  POSSESSION_STAT_FREE_THROW_MAKES,
  POSSESSION_STAT_FREE_THROW_TRIPS,
  POSSESSION_STAT_OFFENSIVE_REBOUND_CHANCES,
  POSSESSION_STAT_OFFENSIVE_REBOUNDS,
  POSSESSION_STAT_POSSESSIONS,
  POSSESSION_STAT_POINTS,
  POSSESSION_STAT_REBOUND_OPPORTUNITIES,
  POSSESSION_STAT_SHOT_CLOCK_VIOLATIONS,
  POSSESSION_STAT_STEALS,
  POSSESSION_STAT_TEAM_REBOUNDS,
  POSSESSION_STAT_THREE_ATTEMPTS,
  POSSESSION_STAT_THREE_MAKES,
  POSSESSION_STAT_TURNOVERS,
  POSSESSION_STAT_UNASSISTED_FIELD_GOALS,
  POSSESSION_STAT_ZONE_ATTEMPTS,
  POSSESSION_STAT_ZONE_MAKES,
  POSSESSION_STATIC_DYNAMIC_OFFSET,
} from './wasm/possession-layout.gen.ts';

interface PossessionWasm {
  memory: WebAssembly.Memory;
  input_ptr(): number;
  output_ptr(): number;
  hook_output_ptr(): number;
  run_trip(): number;
}

const AUTHORITATIVE_CHANNELS = havocAuthoritativeChannelSchema.options;
const ALL_AUTHORITATIVE: HavocEvidence = { isAuthoritative: () => true };
const POSSESSION_START_INDEX = new Map(POSSESSION_STARTS.map((start, index) => [start, index]));
const NO_STRUCK: readonly [null, null] = [null, null];

interface PickTableEntry {
  readonly items: readonly unknown[];
  readonly table: WeightedPickTable;
}

interface RelativePickTable {
  readonly offset: number;
  readonly entry: PickTableEntry;
}

interface CachedTeamTables {
  readonly profile: EraSimulationProfile;
  readonly players: readonly SimulationPlayer[];
  readonly passingAnchorFactor: number;
  readonly pickData: Float64Array;
  readonly pickTables: readonly RelativePickTable[];
  readonly restData: Float64Array;
  readonly restTables: readonly RelativePickTable[];
  readonly assistData: Float64Array;
}

const teamTablesCache = new WeakMap<TeamPrep, CachedTeamTables>();
const TEAM_TABLES_CONTENT_LIMIT = 512;
const teamTablesContentCache = new Map<string, CachedTeamTables>();
const contentStablePreps = new WeakSet<TeamPrep>();
const profileContentIds = new WeakMap<EraSimulationProfile, number>();
const playerContentIds = new WeakMap<SimulationPlayer, number>();
let nextContentId = 1;

function contentIdOf<T extends object>(ids: WeakMap<T, number>, value: T): number {
  const existing = ids.get(value);
  if (existing !== undefined) return existing;
  const id = nextContentId;
  nextContentId += 1;
  ids.set(value, id);
  return id;
}

/**
 * Marks a preparation whose tables depend only on the content key below.
 * Full Court marks the lineups its tactics, hierarchy, and matchup projections
 * left untouched; a rewritten preparation changes tables without changing player
 * identity, so it must build fresh instead of sharing the content cache.
 */
export function markTeamPrepContentStable(prep: TeamPrep): void {
  contentStablePreps.add(prep);
}

function teamTablesContentKey(
  team: SimulationTeam,
  prep: TeamPrep,
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
): string {
  const ids: number[] = [];
  for (const player of team.players) ids.push(contentIdOf(playerContentIds, player));
  return [
    String(contentIdOf(profileContentIds, profile)),
    String(passingAnchorFactor),
    String(prep.spacing),
    prep.responsibilitySlots.join(','),
    String(team.players.length),
    ids.join(','),
  ].join('|');
}

interface StaticLayout {
  readonly prep: readonly [TeamPrep, TeamPrep];
  readonly struck: readonly [string | null, string | null];
  readonly hasHavoc: boolean;
  readonly data: Float64Array;
  readonly dynamicOffset: number;
  readonly count: readonly [number, number];
  readonly internalRng: boolean;
  readonly pickTables: Map<number, PickTableEntry>;
}

interface Runtime {
  readonly ctx: TripContext;
  recorder: GameRecorder;
  current: StaticLayout | null;
  entries: StaticLayout[];
  currentOffense: SideIndex;
}

let compiled: WebAssembly.Module | undefined;

function playerVersion(player: SimulationPlayer): string {
  const version = player.playerVersionId;
  if (version === undefined) {
    throw new Error('possession: effects facts require a playerVersionId');
  }
  return version;
}

export function shotComponents(
  shooter: SimulationPlayer,
  profile: EraSimulationProfile,
  zone: ShotZone,
  action: ActionType,
  spacing: number,
  twoPointAnchor: number | null,
  evidence: HavocEvidence | undefined,
): readonly number[] {
  const three = isThreePointZone(zone);
  const threeAuthoritative = evidence?.isAuthoritative('three-point-accuracy') === true;
  const reconstructed = three && !threeAuthoritative ? shooter.reconstructedThreePoint : undefined;
  const hasReconstructed = reconstructed !== undefined;
  const observed = three && !threeAuthoritative ? shooter.anchors?.threePointPct : null;
  const hasObserved = observed !== null && observed !== undefined;
  const anchor = three ? null : twoPointAnchor;
  const base = three
    ? hasObserved
      ? observed * C.observedThreePointBlend +
        profile.targets.threePointPct.value * (1 - C.observedThreePointBlend)
      : hasReconstructed
        ? reconstructed.accuracyConservative
        : C.zoneBaseMake[zone]
    : C.zoneBaseMake[zone] * (anchor ?? 1);
  const skill = three
    ? hasObserved
      ? ((zoneSkillRating(shooter, zone) - 70) / 100) * C.anchoredThreePointSkillRange
      : hasReconstructed
        ? 0
        : ((zoneSkillRating(shooter, zone) - 70) / 30) * C.skillRange
    : ((zoneSkillRating(shooter, zone) - 70) / 30) *
      C.skillRange *
      (anchor !== null ? C.twoPointAnchorSkillScale : 1);
  const era =
    anchor !== null || hasObserved || hasReconstructed
      ? 0
      : (profile.parameters.leagueTsPct - 0.55) * C.eraEfficiencyWeight;
  const spacingBonus = three ? 0 : (spacing - 0.5) * C.spacingBonusScale;
  const quality = three ? 0 : shotQualityBonus(action, zone);
  const calibration = three ? C.threePointCalibrationOffset : 0;
  const floor =
    three && reconstructed !== undefined
      ? zone === 'cornerThree'
        ? reconstructed.zoneFloors.cornerThree
        : reconstructed.zoneFloors.aboveBreakThree
      : C.zoneMakeFloor[zone];
  return [base, skill, era, spacingBonus, quality, calibration, floor];
}

export function blockComponents(
  defender: SimulationPlayer,
  zone: ShotZone,
  action: ActionType,
  evidence: HavocEvidence | undefined,
): readonly [number, number] {
  const anchors = evidence?.isAuthoritative('block-anchor') ? undefined : defender.anchors;
  const per48 =
    anchors && anchors.minutesPerGame > 0
      ? (anchors.blocksPerGame / anchors.minutesPerGame) * 48
      : 0;
  const anchorBonus =
    per48 > C.blockAnchorFloorPer48
      ? Math.min(C.blockAnchorMax, (per48 - C.blockAnchorFloorPer48) * C.blockAnchorScale)
      : 0;
  const attemptFactor = 0.75 + Math.min(20, defender.tendencies.blockAttemptRate) / 40;
  if (zone === 'rim') {
    const base = Math.min(
      C.blockRimMax,
      Math.max(0, ((defender.ratings.block - 40) / 60) * C.blockRimMax),
    );
    return [
      (base +
        (action === 'isolation' || action === 'pickAndRoll' ? C.blockDriveBonus : 0) +
        anchorBonus) *
        attemptFactor,
      C.blockRimMax + C.blockDriveBonus + C.blockAnchorMax,
    ];
  }
  if (zone === 'shortMid') {
    return [
      (Math.max(0, ((defender.ratings.block - 50) / 50) * C.blockMidMax) + anchorBonus * 0.5) *
        attemptFactor,
      C.blockMidMax,
    ];
  }
  return [
    Math.max(0, ((defender.ratings.perimeterDefense - 60) / 40) * C.blockThreeMax) * attemptFactor,
    C.blockThreeMax,
  ];
}

function assistActionFactor(action: ActionType): number {
  return action === 'transition'
    ? 1.25
    : action === 'cut'
      ? 1.2
      : action === 'pickAndRollRoll'
        ? 1.25
        : action === 'spotUp'
          ? 1.15
          : action === 'pickAndRoll'
            ? 1.1
            : action === 'postUp'
              ? 0.85
              : 0.5;
}

function assistZoneFactor(zone: ShotZone): number {
  return zone === 'rim'
    ? 1.15
    : zone === 'shortMid'
      ? 1.05
      : zone === 'longMid'
        ? 0.95
        : zone === 'cornerThree'
          ? 1.1
          : 1;
}

function assistPasserBase(
  profile: EraSimulationProfile,
  passer: SimulationPlayer,
  evidence: HavocEvidence | undefined,
): number {
  const anchorAuthoritative = evidence?.isAuthoritative('assist-anchor') ?? false;
  const roleFactor =
    anchorAuthoritative || !passer.anchors
      ? 1
      : 0.75 + Math.min(1, passer.anchors.assistsPerGame / 8) * 0.25;
  const creation = 0.6 + 0.7 * creationScore(passer);
  return profile.parameters.assistRate * C.assistCreditScale * roleFactor * creation;
}

export function assistBase(
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
  passer: SimulationPlayer,
  action: ActionType,
  zone: ShotZone,
  shooter: SimulationPlayer,
  evidence: HavocEvidence | undefined,
): number {
  const factor = 0.5 + (passer.ratings.passing - 50) / 100;
  const finishing = 0.9 + 0.2 * (zoneSkillRating(shooter, zone) / 100);
  return (
    assistPasserBase(profile, passer, evidence) *
    assistActionFactor(action) *
    assistZoneFactor(zone) *
    finishing *
    (factor / Math.max(1e-9, passingAnchorFactor))
  );
}

function buildCachedTeamTables(
  team: SimulationTeam,
  prep: TeamPrep,
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
): CachedTeamTables {
  const existing = teamTablesCache.get(prep);
  if (
    existing !== undefined &&
    existing.profile === profile &&
    existing.players === team.players &&
    existing.passingAnchorFactor === passingAnchorFactor
  ) {
    return existing;
  }
  const contentKey = contentStablePreps.has(prep)
    ? teamTablesContentKey(team, prep, profile, passingAnchorFactor)
    : null;
  if (contentKey !== null) {
    const shared = teamTablesContentCache.get(contentKey);
    if (shared !== undefined) {
      // Refresh recency, then bind the shared tables to this preparation so the
      // ordinary per-preparation lookup keeps hitting.
      teamTablesContentCache.delete(contentKey);
      teamTablesContentCache.set(contentKey, shared);
      const promoted: CachedTeamTables = { ...shared, players: team.players };
      teamTablesCache.set(prep, promoted);
      return promoted;
    }
  }
  const keyOf = (player: SimulationPlayer): string => prep.keyOf(player);
  const count = team.players.length;
  const pickData: number[] = [];
  const pickTables: RelativePickTable[] = [];
  const pushPick = (value: WeightedPickTable, items: readonly unknown[]): void => {
    pickTables.push({ offset: pickData.length, entry: { items, table: value } });
    pickData.push(value.total, ...value.weights);
  };
  encodeTeamPickTables(pickData, pushPick, prep, team.players, profile);

  const restData: number[] = [];
  const restTables: RelativePickTable[] = [];
  const pushRest = (value: WeightedPickTable, items: readonly unknown[]): void => {
    restTables.push({ offset: restData.length, entry: { items, table: value } });
    restData.push(value.total, ...value.weights);
  };
  encodeTeamActionAndShotTables(restData, pushRest, prep, team.players, keyOf, 'possession');
  for (const [slot, defender] of team.players.entries()) {
    for (const zone of SHOT_ZONES) {
      restData.push(contestPenalty(defender, zone, prep.responsibilitySlots[slot]));
    }
  }
  const shotArrays = Array.from({ length: 7 }, () => new Array<number>(count * 7 * 5));
  for (const [playerIndex, player] of team.players.entries()) {
    const anchor = prep.twoPointAnchor.get(keyOf(player)) ?? null;
    for (const [actionIndex, action] of ACTION_TYPES.entries()) {
      for (const [zoneIndex, zone] of SHOT_ZONES.entries()) {
        const index = (playerIndex * 7 + actionIndex) * 5 + zoneIndex;
        const values = shotComponents(
          player,
          profile,
          zone,
          action,
          prep.spacing,
          anchor,
          undefined,
        );
        for (let component = 0; component < 7; component += 1) {
          const array = shotArrays[component];
          if (array !== undefined) array[index] = values[component] ?? 0;
        }
      }
    }
  }
  for (let component = 0; component < 7; component += 1) {
    restData.push(...(shotArrays[component] ?? []));
  }
  for (let component = 0; component < 7; component += 1) {
    restData.push(...(shotArrays[component] ?? []));
  }
  for (const player of team.players) {
    restData.push(prep.twoPointAnchor.get(keyOf(player)) ?? -1);
  }
  const blockCount = count * 7 * 5;
  const blockValue = new Array<number>(blockCount);
  const blockMax = new Array<number>(blockCount);
  for (const [playerIndex, player] of team.players.entries()) {
    for (const [actionIndex, action] of ACTION_TYPES.entries()) {
      for (const [zoneIndex, zone] of SHOT_ZONES.entries()) {
        const index = (playerIndex * 7 + actionIndex) * 5 + zoneIndex;
        const components = blockComponents(player, zone, action, undefined);
        blockValue[index] = components[0];
        blockMax[index] = components[1];
      }
    }
  }
  restData.push(...blockValue, ...blockValue, ...blockMax, ...blockMax);

  const assistData = new Float64Array(count * count * ACTION_TYPES.length * SHOT_ZONES.length);
  const finishers = team.players.map((shooter) =>
    SHOT_ZONES.map((zone) => 0.9 + 0.2 * (zoneSkillRating(shooter, zone) / 100)),
  );
  const zoneFactors = SHOT_ZONES.map(assistZoneFactor);
  const anchorDivisor = Math.max(1e-9, passingAnchorFactor);
  let assistIndex = 0;
  for (const passer of team.players) {
    const base = assistPasserBase(profile, passer, undefined);
    const passing = (0.5 + (passer.ratings.passing - 50) / 100) / anchorDivisor;
    const actions = ACTION_TYPES.map((action) => base * assistActionFactor(action));
    for (const finishing of finishers) {
      for (const action of actions) {
        for (let zone = 0; zone < SHOT_ZONES.length; zone += 1) {
          assistData[assistIndex] =
            action * (zoneFactors[zone] ?? 1) * (finishing[zone] ?? 1) * passing;
          assistIndex += 1;
        }
      }
    }
  }

  const cached: CachedTeamTables = {
    profile,
    players: team.players,
    passingAnchorFactor,
    pickData: new Float64Array(pickData),
    pickTables,
    restData: new Float64Array(restData),
    restTables,
    assistData,
  };
  teamTablesCache.set(prep, cached);
  if (contentKey !== null) {
    teamTablesContentCache.set(contentKey, cached);
    if (teamTablesContentCache.size > TEAM_TABLES_CONTENT_LIMIT) {
      const oldest = teamTablesContentCache.keys().next().value;
      if (oldest !== undefined) teamTablesContentCache.delete(oldest);
    }
  }
  return cached;
}

function struckKeyOf(ctx: TripContext, side: SideIndex): string | null {
  const apron = ctx.apron;
  if (apron === undefined) return null;
  const team = ctx.teams[side];
  const struck = apron.struckDefender(team);
  if (struck === null) return null;
  const key = apronPlayerKeyOf(struck);
  const remaining = team.players.filter((player) => apronPlayerKeyOf(player) !== key);
  return remaining.length === team.players.length - 1 ? key : null;
}

function canUseInternalRng(ctx: TripContext): boolean {
  return (
    ctx.externalRng !== true &&
    typeof ctx.rng.getState === 'function' &&
    typeof ctx.rng.setState === 'function'
  );
}

function buildStatic(ctx: TripContext): StaticLayout {
  const profile = ctx.profile;
  const teams: readonly [SimulationTeam, SimulationTeam] = ctx.teams;
  const preps: [TeamPrep, TeamPrep] = [ctx.preps[0], ctx.preps[1]];
  const counts: [number, number] = [teams[0].players.length, teams[1].players.length];
  const struckKeys: [string | null, string | null] = [struckKeyOf(ctx, 0), struckKeyOf(ctx, 1)];
  const internalRng = canUseInternalRng(ctx);
  const adjustedPreps: [TeamPrep | null, TeamPrep | null] = [null, null];
  for (const side of [0, 1] as const) {
    const key = struckKeys[side];
    if (key === null) continue;
    const pool: SimulationTeam = {
      teamId: teams[side].teamId,
      displayName: teams[side].displayName,
      players: teams[side].players.filter((player) => apronPlayerKeyOf(player) !== key),
    };
    if (pool.players.length !== teams[side].players.length - 1) continue;
    adjustedPreps[side] = prepareTeam(pool, profile, { aggregateDivisor: 5 });
  }
  const eraPoss = eraPossEstimatePerTrip(profile) ?? 1;
  let buffer = new Float64Array(4096);
  let length = 0;
  const append = (values: readonly number[] | Float64Array): number => {
    const end = length + values.length;
    if (end > buffer.length) {
      const grown = new Float64Array(Math.max(end, buffer.length * 2));
      grown.set(buffer);
      buffer = grown;
    }
    buffer.set(values, length);
    length = end;
    return length;
  };
  const data = {
    push: (...values: number[]) => {
      if (values.length === 1 && length < buffer.length) {
        buffer[length] = values[0] ?? 0;
        length += 1;
        return length;
      }
      return append(values);
    },
  };
  append([
    1,
    0,
    meanTripSeconds(profile),
    eraPoss,
    ctx.passingAnchorFactor,
    C.minimumStartSeconds,
    C.minimumTripSeconds,
    C.shotClockSeconds,
    C.inboundConsumption,
    C.continuationConsumption,
    nonShootingFoulProbability(profile),
    C.offensiveFoulShare,
    C.foulTroubleStart,
    C.foulAvoidancePerFoulSquared,
    C.foulAvoidanceFloor,
    C.bonusFoulsRegulation,
    C.bonusFoulsOvertime,
    C.fouledShotMakeScale,
    ctx.homeCourt?.homeDefenseShotAdjustment ?? 0,
    ctx.homeCourt?.awayTurnoverPressureAdjustment ?? 0,
    ctx.havoc !== undefined ? 1 : 0,
    ctx.gameRule === 'twenty-second-clock' ? 1 : 0,
    ctx.gameRule === 'deep-four' ? 1 : 0,
    ctx.race !== undefined ? 1 : 0,
    ctx.effects !== undefined ? 1 : 0,
    ctx.apron !== undefined ? 1 : 0,
    profile.parameters.offensiveReboundRate,
    C.offensiveReboundScale,
    C.offensiveReboundRange,
    C.offensiveReboundRimBonus,
    C.offensiveReboundPerimeterPenalty,
    0.2,
    0.75,
    4,
    ctx.disqualificationLimit ?? 0,
    counts[0],
    counts[1],
    struckKeys[0] === null ? 0 : 1,
    struckKeys[1] === null ? 0 : 1,
    internalRng ? 1 : 0,
  ]);
  const pickTables = new Map<number, PickTableEntry>();
  const table = (value: WeightedPickTable, items: readonly unknown[]): void => {
    if (!internalRng) pickTables.set(length, { items, table: value });
    data.push(value.total, ...value.weights);
  };
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined =>
    ctx.havoc?.evidenceOf(player);
  const variants: ReadonlyArray<(player: SimulationPlayer) => HavocEvidence | undefined> = [
    (player) => evidenceOf(player),
    () => ALL_AUTHORITATIVE,
  ];
  const variantCount = ctx.havoc?.changesEvidence?.() === true ? 2 : 1;
  for (const side of [0, 1] as const) {
    const other = side === 0 ? 1 : 0;
    const team = teams[side];
    const prep = preps[side];
    const defensePrep = preps[other];
    const count = counts[side];
    const shooters = counts[other];
    const keyOf = (player: SimulationPlayer): string => prep.keyOf(player);
    const awayPressure = side === 1 ? (ctx.homeCourt?.awayTurnoverPressureAdjustment ?? 0) : 0;

    if (ctx.havoc === undefined) {
      const cached = buildCachedTeamTables(team, prep, profile, ctx.passingAnchorFactor);
      if (!internalRng) {
        for (const rel of cached.pickTables) {
          pickTables.set(length + rel.offset, rel.entry);
        }
      }
      append(cached.pickData);
      const turnoverValues: number[] = [];
      for (const player of team.players) {
        const effectsAdjustment =
          ctx.effects !== undefined
            ? ctx.effects.turnoverAdjustment({
                handlerVersion: playerVersion(player),
                offenseSide: side,
              }) / 1000000
            : 0;
        turnoverValues.push(
          turnoverProbability(
            player,
            defensePrep.pressure,
            eraPoss,
            profile,
            awayPressure,
            effectsAdjustment,
          ),
        );
      }
      data.push(...turnoverValues, ...turnoverValues);
      if (!internalRng) {
        for (const rel of cached.restTables) {
          pickTables.set(length + rel.offset, rel.entry);
        }
      }
      append(cached.restData);
      for (const shooter of team.players) {
        for (const defender of teams[other].players) {
          for (const zone of SHOT_ZONES) {
            data.push(shootingFoulProbability(shooter, defender, zone, profile));
          }
        }
      }
      append(cached.assistData);
      append(cached.assistData);
    } else {
      encodeTeamPickTables(data, table, prep, team.players, profile);
      const turnoverVariants: number[][] = [];
      for (let variant = 0; variant < variantCount; variant += 1) {
        const values: number[] = [];
        for (const player of team.players) {
          const effectsAdjustment =
            ctx.effects !== undefined
              ? ctx.effects.turnoverAdjustment({
                  handlerVersion: playerVersion(player),
                  offenseSide: side,
                }) / 1000000
              : 0;
          values.push(
            turnoverProbability(
              player,
              defensePrep.pressure,
              eraPoss,
              profile,
              awayPressure,
              effectsAdjustment,
              variants[variant]?.(player),
            ),
          );
        }
        turnoverVariants.push(values);
      }
      data.push(...(turnoverVariants[0] ?? []));
      data.push(...(turnoverVariants[1] ?? turnoverVariants[0] ?? []));
      encodeTeamActionAndShotTables(data, table, prep, team.players, keyOf, 'possession');
      for (const [slot, defender] of team.players.entries()) {
        for (const zone of SHOT_ZONES)
          data.push(contestPenalty(defender, zone, prep.responsibilitySlots[slot]));
      }
      const shotVariants: number[][][] = [];
      for (let variant = 0; variant < variantCount; variant += 1) {
        const arrays = Array.from({ length: 7 }, () => new Array<number>(count * 7 * 5));
        team.players.forEach((player, playerIndex) => {
          const anchor = prep.twoPointAnchor.get(keyOf(player)) ?? null;
          for (const action of ACTION_TYPES) {
            for (const zone of SHOT_ZONES) {
              const index =
                (playerIndex * 7 + ACTION_TYPES.indexOf(action)) * 5 + SHOT_ZONES.indexOf(zone);
              const values = shotComponents(
                player,
                profile,
                zone,
                action,
                prep.spacing,
                anchor,
                variants[variant]?.(player),
              );
              for (let component = 0; component < 7; component += 1) {
                const array = arrays[component];
                if (array !== undefined) array[index] = values[component] ?? 0;
              }
            }
          }
        });
        shotVariants.push(arrays);
      }
      for (let component = 0; component < 7; component += 1) {
        data.push(...(shotVariants[0]?.[component] ?? []));
      }
      for (let component = 0; component < 7; component += 1) {
        data.push(...(shotVariants[1]?.[component] ?? shotVariants[0]?.[component] ?? []));
      }
      for (const player of team.players) {
        data.push(prep.twoPointAnchor.get(keyOf(player)) ?? -1);
      }
      const blockVariants: Array<[number[], number[]]> = [];
      for (let variant = 0; variant < variantCount; variant += 1) {
        const counts = count * 7 * 5;
        const value = new Array<number>(counts);
        const maximum = new Array<number>(counts);
        team.players.forEach((player, playerIndex) => {
          for (const action of ACTION_TYPES) {
            for (const zone of SHOT_ZONES) {
              const index =
                (playerIndex * 7 + ACTION_TYPES.indexOf(action)) * 5 + SHOT_ZONES.indexOf(zone);
              const components = blockComponents(player, zone, action, variants[variant]?.(player));
              value[index] = components[0];
              maximum[index] = components[1];
            }
          }
        });
        blockVariants.push([value, maximum]);
      }
      data.push(...(blockVariants[0]?.[0] ?? []));
      data.push(...(blockVariants[1]?.[0] ?? blockVariants[0]?.[0] ?? []));
      data.push(...(blockVariants[0]?.[1] ?? []));
      data.push(...(blockVariants[1]?.[1] ?? blockVariants[0]?.[1] ?? []));
      for (const shooter of team.players) {
        for (const defender of teams[other].players) {
          for (const zone of SHOT_ZONES) {
            data.push(shootingFoulProbability(shooter, defender, zone, profile));
          }
        }
      }
      const assistVariants: number[][] = [];
      for (let variant = 0; variant < variantCount; variant += 1) {
        const values: number[] = [];
        for (const initiator of team.players) {
          for (const shooter of team.players) {
            for (const action of ACTION_TYPES) {
              for (const zone of SHOT_ZONES) {
                values.push(
                  assistBase(
                    profile,
                    ctx.passingAnchorFactor,
                    initiator,
                    action,
                    zone,
                    shooter,
                    variants[variant]?.(initiator),
                  ),
                );
              }
            }
          }
        }
        assistVariants.push(values);
      }
      data.push(...(assistVariants[0] ?? []));
      data.push(...(assistVariants[1] ?? assistVariants[0] ?? []));
    }
    for (const shooter of team.players) {
      for (const defenseSide of [0, 1] as const) {
        data.push(
          ctx.effects !== undefined
            ? ctx.effects.makeAdjustment({
                shooterVersion: playerVersion(shooter),
                offenseSide: side,
                defenseSide,
              }) / 1000000
            : 0,
        );
      }
    }
    data.push(
      ctx.effects !== undefined ? ctx.effects.assistAdjustment({ offenseSide: side }) / 1000000 : 0,
    );
    data.push(struckKeys[side] === null ? 0 : 1);
    const adjusted = adjustedPreps[side];
    if (adjusted === null) {
      data.push(0);
    } else {
      const key = struckKeys[side];
      const pool = team.players.filter((player) => apronPlayerKeyOf(player) !== key);
      encodeStruckTables(data, table, adjusted, pool, team.players, shooters);
    }
  }
  buffer[POSSESSION_STATIC_DYNAMIC_OFFSET] = length;
  const dynamicOffset = length;
  if (dynamicOffset + POSSESSION_DYNAMIC_DOUBLES > POSSESSION_INPUT_DOUBLES)
    throw new Error('possession: preparation overflow');
  return {
    prep: preps,
    struck: struckKeys,
    hasHavoc: ctx.havoc !== undefined,
    data: buffer.slice(0, length),
    dynamicOffset,
    count: counts,
    internalRng,
    pickTables,
  };
}

const runtimes = new WeakMap<TripContext, Runtime>();

function evidenceState(ctx: TripContext, player: SimulationPlayer): number {
  const evidence = ctx.havoc?.evidenceOf(player);
  if (evidence === undefined) return 0;
  for (const channel of AUTHORITATIVE_CHANNELS) {
    if (!evidence.isAuthoritative(channel)) return 0;
  }
  return 2;
}

function playerAt(ctx: TripContext, side: SideIndex, index: number): SimulationPlayer {
  const player = ctx.teams[side].players[index];
  if (player === undefined) {
    throw new Error(`possession: no player at side ${String(side)} index ${String(index)}`);
  }
  return player;
}

function teamIndex(ctx: TripContext, side: SideIndex, player: SimulationPlayer): number {
  const index = ctx.teams[side].players.indexOf(player);
  if (index < 0) throw new Error('possession: hook returned a player outside the active unit');
  return index;
}

let sharedWasm: PossessionWasm | null = null;
let loadedLayout: StaticLayout | null = null;
let activeRuntime: Runtime | null = null;
let sharedInputView: Float64Array | null = null;
let sharedOutputView: Float64Array | null = null;
let sharedDynamicView: Float64Array | null = null;

function cachedMemoryView(
  cached: Float64Array | null,
  pointer: number,
  length: number,
): Float64Array {
  const buffer = wasmRuntime().memory.buffer;
  if (
    cached !== null &&
    cached.buffer === buffer &&
    cached.byteOffset === pointer &&
    cached.length === length
  ) {
    return cached;
  }
  return new Float64Array(buffer, pointer, length);
}

function inputView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedInputView, pointer, length);
  sharedInputView = view;
  return view;
}

function outputView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedOutputView, pointer, length);
  sharedOutputView = view;
  return view;
}

function dynamicView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedDynamicView, pointer, length);
  sharedDynamicView = view;
  return view;
}

function wasmRuntime(): PossessionWasm {
  if (sharedWasm !== null) return sharedWasm;
  compiled ??= new WebAssembly.Module(POSSESSION_WASM_BYTES);
  const kernel = (): PossessionWasm => {
    if (sharedWasm === null) throw new Error('possession: kernel is not initialized');
    return sharedWasm;
  };
  const memoryView = (pointer: number, length: number): Float64Array =>
    new Float64Array(kernel().memory.buffer, pointer, length);
  const current = (): Runtime => {
    if (activeRuntime === null) throw new Error('possession: no active trip runtime');
    return activeRuntime;
  };
  const instance = new WebAssembly.Instance(compiled, {
    env: {
      derived_create: () => {
        throw new Error('possession: derived RNG requires battle context');
      },
      derived_next_host: () => {
        throw new Error('possession: derived RNG requires battle context');
      },
      derived_pick_host: () => {
        throw new Error('possession: derived RNG requires battle context');
      },
      derived_int_host: () => {
        throw new Error('possession: derived RNG requires battle context');
      },
      rng_next: () => current().ctx.rng.next(),
      rng_chance: (probability: number) => (current().ctx.rng.chance(probability) ? 1 : 0),
      rng_pick: (pointer: number, length: number) => {
        const runtime = current();
        const offset = (pointer - kernel().input_ptr()) / 8;
        const entry = runtime.current?.pickTables.get(offset);
        if (entry === undefined) {
          throw new Error(
            `possession: missing pick table offset=${String(offset)} length=${String(length)}`,
          );
        }
        if (entry.items.length + 1 !== length) {
          throw new Error('possession: pick table length mismatch');
        }
        const selected = runtime.ctx.rng.weightedPickTable(entry.items, entry.table);
        const index = entry.items.indexOf(selected);
        if (index < 0) throw new Error('possession: RNG returned an unknown item');
        return index;
      },
      hook_sync: (remaining: number, clock: number, hasClock: number) => {
        const ctx = current().ctx;
        ctx.state.secondsRemaining = remaining;
        if (hasClock !== 0) {
          const target = ctx.shotClock ?? { remaining: clock };
          target.remaining = clock;
          ctx.shotClock = target;
        }
      },
      hook_full_clock: (side: number) => {
        const ctx = current().ctx;
        if (ctx.havoc === undefined) throw new Error('possession: missing havoc runtime');
        return ctx.havoc.fullShotClock(side as SideIndex);
      },
      hook_rebound_clock: (side: number) => {
        const ctx = current().ctx;
        if (ctx.havoc === undefined) throw new Error('possession: missing havoc runtime');
        return ctx.havoc.reboundShotClock(side as SideIndex);
      },
      hook_shot_clock_violation: (side: number, limit: number) => {
        current().ctx.havoc?.onShotClockViolation(side as SideIndex, limit);
      },
      hook_cancel_turnover: (offense: number, handler: number) => {
        const ctx = current().ctx;
        return ctx.havoc?.cancelTurnover(
          offense as SideIndex,
          playerAt(ctx, offense as SideIndex, handler),
        )
          ? 1
          : 0;
      },
      hook_turnover: (offense: number, handler: number, cancelled: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onTurnover(
          offense as SideIndex,
          playerAt(ctx, offense as SideIndex, handler),
          cancelled !== 0,
        );
      },
      hook_steal: (defense: number, stealer: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onSteal(defense as SideIndex, playerAt(ctx, defense as SideIndex, stealer));
      },
      hook_shot_plan: (
        out: number,
        offense: number,
        defense: number,
        shooter: number,
        zone: number,
        action: number,
        passed: number,
      ) => {
        const ctx = current().ctx;
        if (ctx.havoc === undefined) return 0;
        const offenseSide = offense as SideIndex;
        const defenseSide = defense as SideIndex;
        const plan = ctx.havoc.planShot({
          offense: offenseSide,
          defense: defenseSide,
          shooter: playerAt(ctx, offenseSide, shooter),
          zone: SHOT_ZONES[zone] ?? 'rim',
          action: ACTION_TYPES[action] ?? 'isolation',
          passed: passed !== 0,
        });
        const prep = ctx.preps[defenseSide];
        const slot =
          plan.defender === null
            ? -1
            : (prep.slotByPlayerId.get(prep.keyOf(plan.defender)) ??
              teamIndex(ctx, defenseSide, plan.defender));
        const target = memoryView(out, POSSESSION_HOOK_SHOT_PLAN_DOUBLES);
        target[POSSESSION_HOOK_SHOT_PLAN_DEFENDER_SLOT] = slot;
        target[POSSESSION_HOOK_SHOT_PLAN_CONTEST_SCALE] = plan.coverage.contestScale;
        target[POSSESSION_HOOK_SHOT_PLAN_CONTEST_POINT_DELTA] = plan.coverage.contestPointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_MAKE_POINT_DELTA] = plan.coverage.makePointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_BLOCK_POINT_DELTA] = plan.coverage.blockPointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_SHOT_KIND] =
          plan.shotKind === 'dunk' ? 2 : plan.shotKind === 'layup' ? 1 : 0;
        target[POSSESSION_HOOK_SHOT_PLAN_PUTBACK] = plan.putback ? 1 : 0;
        target[POSSESSION_HOOK_SHOT_PLAN_RESERVED] = 0;
        if (plan.defender === null && ctx.havoc.shotReach !== undefined) {
          const defenders = ctx.teams[defenseSide].players;
          for (let index = 0; index < defenders.length; index += 1) {
            const defender = defenders[index];
            if (defender === undefined) continue;
            const reach = ctx.havoc.shotReach(defender, SHOT_ZONES[zone] ?? 'rim');
            target[POSSESSION_HOOK_SHOT_PLAN_REACH_CONTEST_POINT_DELTA + index] =
              reach.contestPointDelta;
            target[POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA + index] =
              reach.blockPointDelta;
          }
        }
        return 1;
      },
      hook_foul: (
        out: number,
        foulerSide: number,
        fouler: number,
        offenseSide: number,
        shooter: number,
        shooting: number,
        made: number,
        inBonus: number,
        zone: number,
      ) => {
        const ctx = current().ctx;
        if (ctx.havoc === undefined) return 0;
        const foulerSideIndex = foulerSide as SideIndex;
        const offenseSideIndex = offenseSide as SideIndex;
        const awards = ctx.havoc.onFoul({
          fouler: playerAt(ctx, foulerSideIndex, fouler),
          foulerSide: foulerSideIndex,
          offenseSide: offenseSideIndex,
          shooter: shooter >= 0 ? playerAt(ctx, offenseSideIndex, shooter) : null,
          shooting: shooting !== 0,
          madeShot: made !== 0,
          inBonus: inBonus !== 0,
          zone: zone >= 0 ? (SHOT_ZONES[zone] ?? null) : null,
        });
        const target = memoryView(out, POSSESSION_HOOK_FOUL_DOUBLES);
        target[POSSESSION_HOOK_FOUL_FREE_THROWS_AWARDED] = awards.freeThrowsAwarded;
        target[POSSESSION_HOOK_FOUL_BONUS_ATTEMPTS] = awards.bonusAttempts;
        target[POSSESSION_HOOK_FOUL_TECHNICAL_FREE_THROWS] = awards.technicalFreeThrows;
        target[POSSESSION_HOOK_FOUL_TECHNICAL_FOR_DEFENSE] = awards.technicalForDefense ? 1 : 0;
        target[POSSESSION_HOOK_FOUL_DOUBLE_OR_NOTHING_FREE_THROWS] =
          awards.doubleOrNothingFreeThrows;
        return 1;
      },
      hook_field_goal: (
        offense: number,
        shooter: number,
        made: number,
        three: number,
        passed: number,
        shotKind: number,
        putback: number,
        zone: number,
      ) => {
        const runtime = current();
        const ctx = runtime.ctx;
        const offenseSide = offense as SideIndex;
        ctx.havoc?.onFieldGoal({
          offense: offenseSide,
          shooter: playerAt(ctx, offenseSide, shooter),
          made: made !== 0,
          three: three !== 0,
          passed: passed !== 0,
          shotKind: shotKind === 2 ? 'dunk' : shotKind === 1 ? 'layup' : 'jumper',
          putback: putback !== 0,
          zone: SHOT_ZONES[zone] ?? 'rim',
        });
        const layout = runtime.current;
        if (layout !== null && layout.hasHavoc && ctx.havoc !== undefined) {
          const evidenceOffset =
            POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET + layout.count[0] + layout.count[1];
          const index = evidenceOffset + (offenseSide === 0 ? 0 : layout.count[0]) + shooter;
          const target = memoryView(
            wasmRuntime().input_ptr() + (layout.dynamicOffset + index) * 8,
            1,
          );
          target[0] = evidenceState(ctx, playerAt(ctx, offenseSide, shooter));
        }
      },
      hook_free_throw: (side: number, shooter: number, made: number, bonus: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onFreeThrow({
          side: side as SideIndex,
          shooter: playerAt(ctx, side as SideIndex, shooter),
          made: made !== 0,
          bonus: bonus !== 0,
        });
      },
      hook_assist: (offense: number, assister: number, scorer: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onAssist(
          offense as SideIndex,
          playerAt(ctx, offense as SideIndex, assister),
          playerAt(ctx, offense as SideIndex, scorer),
        );
      },
      hook_rebound: (side: number, rebounder: number, offensive: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onRebound(
          side as SideIndex,
          playerAt(ctx, side as SideIndex, rebounder),
          offensive !== 0,
        );
      },
      hook_block: (defense: number, blocker: number, shooter: number) => {
        const ctx = current().ctx;
        const defenseSide = defense as SideIndex;
        ctx.havoc?.onBlock(
          defenseSide,
          playerAt(ctx, defenseSide, blocker),
          playerAt(ctx, (1 - defenseSide) as SideIndex, shooter),
        );
      },
      hook_pass_intercepted: (passer: number, defender: number) => {
        const runtime = current();
        const ctx = runtime.ctx;
        const offenseSide = runtime.currentOffense;
        const defenseSide = (1 - offenseSide) as SideIndex;
        ctx.apron?.onPassIntercepted?.(
          playerAt(ctx, offenseSide, passer),
          playerAt(ctx, defenseSide, defender),
        );
      },
      hook_effects_trip: (
        _handlerValid: number,
        handler: number,
        shooterValid: number,
        shooter: number,
        defenderValid: number,
        defender: number,
        rebound0: number,
        rebound1: number,
      ) => {
        const runtime = current();
        const ctx = runtime.ctx;
        if (ctx.effects === undefined) return;
        const offense = runtime.currentOffense;
        const defense = (1 - offense) as SideIndex;
        ctx.effects.recordTrip({
          homeUnit: ctx.teamUnits[0],
          awayUnit: ctx.teamUnits[1],
          handler: playerVersion(playerAt(ctx, offense, handler)),
          ...(shooterValid !== 0
            ? { shooter: playerVersion(playerAt(ctx, offense, shooter)) }
            : {}),
          ...(defenderValid !== 0
            ? { defender: playerVersion(playerAt(ctx, defense, defender)) }
            : {}),
          reboundContestCounts: [rebound0, rebound1],
        });
      },
    },
  });
  const exported: unknown = instance.exports;
  sharedWasm = exported as PossessionWasm;
  return sharedWasm;
}

function createRuntime(ctx: TripContext, recorder: GameRecorder): Runtime {
  return {
    ctx,
    recorder,
    current: null,
    entries: [],
    currentOffense: 0,
  };
}
function loadStatic(runtime: Runtime, layout: StaticLayout): void {
  const target = inputView(wasmRuntime().input_ptr(), layout.data.length);
  target.set(layout.data);
  runtime.current = layout;
  loadedLayout = layout;
}

function cacheEntry(runtime: Runtime): StaticLayout {
  const ctx = runtime.ctx;
  const struck: readonly [string | null, string | null] =
    ctx.apron === undefined ? NO_STRUCK : [struckKeyOf(ctx, 0), struckKeyOf(ctx, 1)];
  for (const entry of runtime.entries) {
    if (
      entry.prep[0] === ctx.preps[0] &&
      entry.prep[1] === ctx.preps[1] &&
      entry.struck[0] === struck[0] &&
      entry.struck[1] === struck[1] &&
      entry.hasHavoc === (ctx.havoc !== undefined) &&
      entry.internalRng === canUseInternalRng(ctx)
    ) {
      return entry;
    }
  }
  const layout = buildStatic(ctx);
  runtime.entries.push(layout);
  if (runtime.entries.length > 64) runtime.entries.shift();
  return layout;
}

function writeDynamic(runtime: Runtime, offense: SideIndex): void {
  const ctx = runtime.ctx;
  const layout = runtime.current;
  if (layout === null) throw new Error('possession: static preparation missing');
  const values = dynamicView(
    wasmRuntime().input_ptr() + layout.dynamicOffset * 8,
    POSSESSION_DYNAMIC_DOUBLES,
  );
  let clock = -1;
  if (ctx.havoc !== undefined) clock = ctx.havoc.fullShotClock(offense);
  else if (ctx.gameRule === 'twenty-second-clock') clock = 20;
  const race = ctx.race;
  const decided =
    race === undefined ? 0 : race.decided === 'home' ? 1 : race.decided === 'away' ? 2 : 0;
  values[POSSESSION_DYNAMIC_OFFENSE] = offense;
  values[POSSESSION_DYNAMIC_SECONDS_REMAINING] = ctx.state.secondsRemaining;
  values[POSSESSION_DYNAMIC_PERIOD_INDEX] = ctx.state.periodIndex;
  values[POSSESSION_DYNAMIC_PERIOD_FOULS] = ctx.state.periodFouls[0];
  values[POSSESSION_DYNAMIC_PERIOD_FOULS + 1] = ctx.state.periodFouls[1];
  values[POSSESSION_DYNAMIC_POSSESSION_START_INDEX] =
    POSSESSION_START_INDEX.get(ctx.possessionStart) ?? -1;
  values[POSSESSION_DYNAMIC_SHOT_CLOCK] = clock;
  values[POSSESSION_DYNAMIC_RACE_DECIDED] = decided;
  values[POSSESSION_DYNAMIC_RACE_HOME] = race?.home ?? 0;
  values[POSSESSION_DYNAMIC_RACE_AWAY] = race?.away ?? 0;
  values[POSSESSION_DYNAMIC_RACE_TARGET] = race?.target ?? 0;
  values[POSSESSION_DYNAMIC_RNG_STATE] = layout.internalRng ? (ctx.rng.getState?.() ?? 0) >>> 0 : 0;
  for (const side of [0, 1] as const) {
    const forced = ctx.apron?.forcedActor(ctx.teams[side]) ?? null;
    values[POSSESSION_DYNAMIC_FORCED_ACTOR + side] =
      forced === null ? -1 : teamIndex(ctx, side, forced);
    values[POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE + side] =
      ctx.apron?.passInterceptionChance?.(side) ?? 0;
  }
  let cursor = POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET;
  for (const side of [0, 1] as const) {
    const prep = ctx.preps[side];
    const personalFouls = ctx.personalFouls[side];
    for (const player of ctx.teams[side].players) {
      values[cursor] = personalFouls.get(prep.keyOf(player)) ?? 0;
      cursor += 1;
    }
  }
  for (const side of [0, 1] as const) {
    for (const player of ctx.teams[side].players) {
      values[cursor] = ctx.havoc === undefined ? 0 : evidenceState(ctx, player);
      cursor += 1;
    }
  }
}

function applyTeam(team: RecorderSide, data: Float64Array, offset: number): void {
  const points = data[offset + POSSESSION_STAT_POINTS] ?? 0;
  team.points += points;
  team.fieldGoalMakes += data[offset + POSSESSION_STAT_FIELD_GOAL_MAKES] ?? 0;
  team.fieldGoalAttempts += data[offset + POSSESSION_STAT_FIELD_GOAL_ATTEMPTS] ?? 0;
  team.threeMakes += data[offset + POSSESSION_STAT_THREE_MAKES] ?? 0;
  team.threeAttempts += data[offset + POSSESSION_STAT_THREE_ATTEMPTS] ?? 0;
  team.freeThrowMakes += data[offset + POSSESSION_STAT_FREE_THROW_MAKES] ?? 0;
  team.freeThrowAttempts += data[offset + POSSESSION_STAT_FREE_THROW_ATTEMPTS] ?? 0;
  team.offensiveRebounds += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUNDS] ?? 0;
  team.defensiveRebounds += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUNDS] ?? 0;
  team.assists += data[offset + POSSESSION_STAT_ASSISTS] ?? 0;
  team.steals += data[offset + POSSESSION_STAT_STEALS] ?? 0;
  team.blocks += data[offset + POSSESSION_STAT_BLOCKS] ?? 0;
  team.turnovers += data[offset + POSSESSION_STAT_TURNOVERS] ?? 0;
  team.fouls += data[offset + POSSESSION_STAT_FOULS] ?? 0;
  team.teamRebounds += data[offset + POSSESSION_STAT_TEAM_REBOUNDS] ?? 0;
  team.possessions += data[offset + POSSESSION_STAT_POSSESSIONS] ?? 0;
  team.freeThrowTrips += data[offset + POSSESSION_STAT_FREE_THROW_TRIPS] ?? 0;
  team.reboundOpportunities += data[offset + POSSESSION_STAT_REBOUND_OPPORTUNITIES] ?? 0;
  team.assistedFieldGoals += data[offset + POSSESSION_STAT_ASSISTED_FIELD_GOALS] ?? 0;
  team.unassistedFieldGoals += data[offset + POSSESSION_STAT_UNASSISTED_FIELD_GOALS] ?? 0;
  team.shotClockViolations += data[offset + POSSESSION_STAT_SHOT_CLOCK_VIOLATIONS] ?? 0;
  if (points !== 0) {
    const last = team.periodPoints.length - 1;
    team.periodPoints[last] = (team.periodPoints[last] ?? 0) + points;
  }
  for (let index = 0; index < SHOT_ZONES.length; index += 1) {
    const zone = SHOT_ZONES[index];
    if (zone === undefined) continue;
    team.zoneAttempts[zone] += data[offset + POSSESSION_STAT_ZONE_ATTEMPTS + index] ?? 0;
    team.zoneMakes[zone] += data[offset + POSSESSION_STAT_ZONE_MAKES + index] ?? 0;
  }
  team.deepAttempts += data[offset + POSSESSION_STAT_DEEP_ATTEMPTS] ?? 0;
  team.deepMakes += data[offset + POSSESSION_STAT_DEEP_MAKES] ?? 0;
}

function applyPlayer(player: RecorderPlayer, data: Float64Array, offset: number): void {
  player.points += data[offset + POSSESSION_STAT_POINTS] ?? 0;
  player.fieldGoalMakes += data[offset + POSSESSION_STAT_FIELD_GOAL_MAKES] ?? 0;
  player.fieldGoalAttempts += data[offset + POSSESSION_STAT_FIELD_GOAL_ATTEMPTS] ?? 0;
  player.threeMakes += data[offset + POSSESSION_STAT_THREE_MAKES] ?? 0;
  player.threeAttempts += data[offset + POSSESSION_STAT_THREE_ATTEMPTS] ?? 0;
  player.freeThrowMakes += data[offset + POSSESSION_STAT_FREE_THROW_MAKES] ?? 0;
  player.freeThrowAttempts += data[offset + POSSESSION_STAT_FREE_THROW_ATTEMPTS] ?? 0;
  player.offensiveRebounds += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUNDS] ?? 0;
  player.defensiveRebounds += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUNDS] ?? 0;
  player.assists += data[offset + POSSESSION_STAT_ASSISTS] ?? 0;
  player.steals += data[offset + POSSESSION_STAT_STEALS] ?? 0;
  player.blocks += data[offset + POSSESSION_STAT_BLOCKS] ?? 0;
  player.turnovers += data[offset + POSSESSION_STAT_TURNOVERS] ?? 0;
  player.fouls += data[offset + POSSESSION_STAT_FOULS] ?? 0;
  player.assistOpportunities += data[offset + POSSESSION_STAT_ASSIST_OPPORTUNITIES] ?? 0;
  player.offensiveReboundChances += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUND_CHANCES] ?? 0;
  player.defensiveReboundChances += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUND_CHANCES] ?? 0;
  player.contestedShots += data[offset + POSSESSION_STAT_CONTESTED_SHOTS] ?? 0;
  for (let index = 0; index < SHOT_ZONES.length; index += 1) {
    const zone = SHOT_ZONES[index];
    if (zone === undefined) continue;
    player.zoneAttempts[zone] += data[offset + POSSESSION_STAT_ZONE_ATTEMPTS + index] ?? 0;
    player.zoneMakes[zone] += data[offset + POSSESSION_STAT_ZONE_MAKES + index] ?? 0;
  }
  player.deepAttempts += data[offset + POSSESSION_STAT_DEEP_ATTEMPTS] ?? 0;
  player.deepMakes += data[offset + POSSESSION_STAT_DEEP_MAKES] ?? 0;
}

function applyOutput(runtime: Runtime, output: Float64Array): void {
  const ctx = runtime.ctx;
  const layout = runtime.current;
  if (layout === null) throw new Error('possession: static preparation missing');
  ctx.state.secondsRemaining = output[POSSESSION_OUTPUT_SECONDS_REMAINING] ?? 0;
  const periodFouls = ctx.state.periodFouls;
  periodFouls[0] = output[POSSESSION_OUTPUT_PERIOD_FOULS] ?? 0;
  periodFouls[1] = output[POSSESSION_OUTPUT_PERIOD_FOULS + 1] ?? 0;
  const start = POSSESSION_STARTS[output[POSSESSION_OUTPUT_POSSESSION_START_INDEX] ?? 0];
  if (start !== undefined) ctx.possessionStart = start;
  const clock = output[POSSESSION_OUTPUT_SHOT_CLOCK] ?? -1;
  if (clock >= 0) {
    const target = ctx.shotClock ?? { remaining: clock };
    target.remaining = clock;
    ctx.shotClock = target;
  } else {
    delete ctx.shotClock;
  }
  const race = ctx.race;
  if (race !== undefined) {
    race.home = output[POSSESSION_OUTPUT_RACE_HOME] ?? race.home;
    race.away = output[POSSESSION_OUTPUT_RACE_AWAY] ?? race.away;
    const decided = output[POSSESSION_OUTPUT_RACE_DECIDED] ?? 0;
    race.decided = decided === 1 ? 'home' : decided === 2 ? 'away' : null;
  }
  let cursor = POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET;
  for (const side of [0, 1] as const) {
    const prep = ctx.preps[side];
    for (const player of ctx.teams[side].players) {
      ctx.personalFouls[side].set(prep.keyOf(player), output[cursor] ?? 0);
      cursor += 1;
    }
  }
  for (const side of [0, 1] as const) {
    const count = layout.count[side];
    const recorder = runtime.recorder;
    applyTeam(recorder.sides[side], output, cursor);
    cursor += POSSESSION_STAT_FIELDS;
    const active = recorder.activeRosterIndices(side);
    for (let slot = 0; slot < count; slot += 1) {
      const rosterIndex = active[slot];
      const player = rosterIndex === undefined ? undefined : recorder.players[side][rosterIndex];
      if (player === undefined) {
        throw new Error(
          `possession: missing recorder player side=${String(side)} slot=${String(slot)} count=${String(count)} active=${String(active.length)} roster=${String(rosterIndex)}`,
        );
      }
      applyPlayer(player, output, cursor);
      cursor += POSSESSION_STAT_FIELDS;
    }
  }
}

export function resolvePossessionTripWithWasm(
  ctx: TripContext,
  offenseSide: SideIndex,
  recorder: GameRecorder,
): boolean {
  let runtime = runtimes.get(ctx);
  if (runtime === undefined) {
    runtime = createRuntime(ctx, recorder);
    runtimes.set(ctx, runtime);
  }
  runtime.recorder = recorder;
  runtime.currentOffense = offenseSide;
  const previous = activeRuntime;
  const nested = previous !== null;
  const snapshot = nested ? snapshotSharedKernel() : null;
  activeRuntime = runtime;
  try {
    return runTrip(runtime, offenseSide);
  } finally {
    activeRuntime = previous;
    if (snapshot !== null) restoreSharedKernel(snapshot);
  }
}

interface KernelSnapshot {
  readonly input: Float64Array;
  readonly output: Float64Array;
  readonly hook: Float64Array;
  readonly layout: StaticLayout | null;
}

function snapshotSharedKernel(): KernelSnapshot {
  const wasm = wasmRuntime();
  return {
    input: new Float64Array(wasm.memory.buffer, wasm.input_ptr(), POSSESSION_INPUT_DOUBLES).slice(),
    output: new Float64Array(
      wasm.memory.buffer,
      wasm.output_ptr(),
      POSSESSION_OUTPUT_DOUBLES,
    ).slice(),
    hook: new Float64Array(
      wasm.memory.buffer,
      wasm.hook_output_ptr(),
      POSSESSION_HOOK_DOUBLES,
    ).slice(),
    layout: loadedLayout,
  };
}

function restoreSharedKernel(snapshot: KernelSnapshot): void {
  const wasm = wasmRuntime();
  new Float64Array(wasm.memory.buffer, wasm.input_ptr(), POSSESSION_INPUT_DOUBLES).set(
    snapshot.input,
  );
  new Float64Array(wasm.memory.buffer, wasm.output_ptr(), POSSESSION_OUTPUT_DOUBLES).set(
    snapshot.output,
  );
  new Float64Array(wasm.memory.buffer, wasm.hook_output_ptr(), POSSESSION_HOOK_DOUBLES).set(
    snapshot.hook,
  );
  loadedLayout = snapshot.layout;
}

function runTrip(runtime: Runtime, offenseSide: SideIndex): boolean {
  const ctx = runtime.ctx;
  const layout = cacheEntry(runtime);
  if (loadedLayout !== layout) loadStatic(runtime, layout);
  writeDynamic(runtime, offenseSide);
  const status = wasmRuntime().run_trip();
  if (status !== 0) throw new Error(`possession kernel failed: ${String(status)}`);
  const output = outputView(wasmRuntime().output_ptr(), POSSESSION_OUTPUT_DOUBLES);
  applyOutput(runtime, output);
  if (layout.internalRng) ctx.rng.setState?.(output[POSSESSION_OUTPUT_RNG_STATE] ?? 0);
  return (output[POSSESSION_OUTPUT_ENDED] ?? 0) !== 0;
}
