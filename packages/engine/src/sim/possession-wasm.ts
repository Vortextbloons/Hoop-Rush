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
import { blockComponents, contestPenalty, shotComponents } from './shooting.ts';
import { ACTION_TYPES, zoneSkillRating, type ActionType } from './usage.ts';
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
const TEAM_TABLES_CONTENT_LIMIT = 4096;
const teamTablesContentCache = new Map<string, CachedTeamTables>();
const contentStablePreps = new WeakMap<TeamPrep, string>();
const profileContentIds = new WeakMap<EraSimulationProfile, number>();
const playerContentIds = new WeakMap<SimulationPlayer, number>();
const playerBlockCache = new WeakMap<
  SimulationPlayer,
  { readonly value: Float64Array; readonly max: Float64Array }
>();
const playerShotBaseCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, { readonly anchor: number | null; readonly data: Float64Array }>
>();
const playerAssistPasserCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, Float64Array>
>();
const playerFinisherCache = new WeakMap<SimulationPlayer, Float64Array>();
const playerContestCache = new WeakMap<SimulationPlayer, Map<number, Float64Array>>();
const shootingFoulCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, WeakMap<SimulationPlayer, Float64Array>>
>();
const staticScratch = new Float64Array(POSSESSION_INPUT_DOUBLES);
const assistZoneFactors = new Float64Array(SHOT_ZONES.map(assistZoneFactor));
const assistActionFactors = new Float64Array(ACTION_TYPES.map(assistActionFactor));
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
 * Returns a stable numeric identity for a player object within this process.
 * Used by cross-game caches that must distinguish fatigued player projections.
 */
export function simulationPlayerContentId(player: SimulationPlayer): number {
  return contentIdOf(playerContentIds, player);
}

/**
 * Returns a stable numeric identity for a profile object within this process.
 */
export function eraProfileContentId(profile: EraSimulationProfile): number {
  return contentIdOf(profileContentIds, profile);
}

/**
 * Marks a preparation whose tables depend only on the content key below.
 * Full Court marks the lineups its tactics, hierarchy, and matchup projections
 * left untouched (or passes `extraKey` encoding the deterministic modifiers).
 */
export function markTeamPrepContentStable(prep: TeamPrep, extraKey = ''): void {
  contentStablePreps.set(prep, extraKey);
}

function teamTablesContentKey(
  team: SimulationTeam,
  prep: TeamPrep,
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
  extraKey: string,
): string {
  const players = team.players;
  let key = `${String(contentIdOf(profileContentIds, profile))}|${String(passingAnchorFactor)}|${String(prep.spacing)}|${extraKey}|${String(players.length)}|`;
  for (let i = 0; i < players.length; i += 1) {
    if (i > 0) key += ',';
    key += String(prep.responsibilitySlots[i] ?? i);
  }
  key += '|';
  for (let i = 0; i < players.length; i += 1) {
    const player = players[i];
    if (i > 0) key += ',';
    key += player === undefined ? '' : String(contentIdOf(playerContentIds, player));
  }
  return key;
}

function blockTablesForPlayer(player: SimulationPlayer): {
  readonly value: Float64Array;
  readonly max: Float64Array;
} {
  const cached = playerBlockCache.get(player);
  if (cached !== undefined) return cached;
  const cells = ACTION_TYPES.length * SHOT_ZONES.length;
  const value = new Float64Array(cells);
  const max = new Float64Array(cells);
  for (let actionIndex = 0; actionIndex < ACTION_TYPES.length; actionIndex += 1) {
    const action = ACTION_TYPES[actionIndex];
    if (action === undefined) continue;
    for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      const components = blockComponents(player, zone, action, undefined);
      const cell = actionIndex * SHOT_ZONES.length + zoneIndex;
      value[cell] = components[0];
      max[cell] = components[1];
    }
  }
  const entry = { value, max };
  playerBlockCache.set(player, entry);
  return entry;
}

/**
 * Caches the 6 spacing-independent shot components (base, skill, era, quality,
 * calibration, floor) for one `(profile, player, twoPointAnchor)` tuple.
 * Spacing only enters component 3 for two-point zones and is applied on copy.
 */
function shotBaseDataForPlayer(
  player: SimulationPlayer,
  profile: EraSimulationProfile,
  anchor: number | null,
): Float64Array {
  let byPlayer = playerShotBaseCache.get(profile);
  if (byPlayer === undefined) {
    byPlayer = new WeakMap();
    playerShotBaseCache.set(profile, byPlayer);
  }
  const existing = byPlayer.get(player);
  if (existing !== undefined && existing.anchor === anchor) return existing.data;
  const actionCount = ACTION_TYPES.length;
  const zoneCount = SHOT_ZONES.length;
  const cells = actionCount * zoneCount;
  const data = new Float64Array(cells * 7);
  for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
    const action = ACTION_TYPES[actionIndex];
    if (action === undefined) continue;
    for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      const cell = actionIndex * zoneCount + zoneIndex;
      const values = shotComponents(player, profile, zone, action, 0.5, anchor, undefined);
      for (let component = 0; component < 7; component += 1) {
        data[component * cells + cell] = values[component] ?? 0;
      }
    }
  }
  byPlayer.set(player, { anchor, data });
  return data;
}

function assistPasserFactorsForPlayer(
  player: SimulationPlayer,
  profile: EraSimulationProfile,
): Float64Array {
  let byPlayer = playerAssistPasserCache.get(profile);
  if (byPlayer === undefined) {
    byPlayer = new WeakMap();
    playerAssistPasserCache.set(profile, byPlayer);
  }
  let cached = byPlayer.get(player);
  if (cached === undefined) {
    const base = assistPasserBase(profile, player, undefined);
    const passing = 0.5 + (player.ratings.passing - 50) / 100;
    const actionCount = ACTION_TYPES.length;
    const zoneCount = SHOT_ZONES.length;
    cached = new Float64Array(actionCount * zoneCount);
    for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
      const actionFactor = base * (assistActionFactors[actionIndex] ?? 1) * passing;
      for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
        cached[actionIndex * zoneCount + zoneIndex] =
          actionFactor * (assistZoneFactors[zoneIndex] ?? 1);
      }
    }
    byPlayer.set(player, cached);
  }
  return cached;
}

function finisherFactorsForPlayer(player: SimulationPlayer): Float64Array {
  let cached = playerFinisherCache.get(player);
  if (cached === undefined) {
    cached = new Float64Array(SHOT_ZONES.length);
    for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      cached[zoneIndex] = 0.9 + 0.2 * (zoneSkillRating(player, zone) / 100);
    }
    playerFinisherCache.set(player, cached);
  }
  return cached;
}

function contestPenaltiesForPlayer(
  defender: SimulationPlayer,
  responsibilitySlot: number,
): Float64Array {
  let bySlot = playerContestCache.get(defender);
  if (bySlot === undefined) {
    bySlot = new Map();
    playerContestCache.set(defender, bySlot);
  }
  let cached = bySlot.get(responsibilitySlot);
  if (cached === undefined) {
    cached = new Float64Array(SHOT_ZONES.length);
    for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      cached[zoneIndex] = contestPenalty(defender, zone, responsibilitySlot);
    }
    bySlot.set(responsibilitySlot, cached);
  }
  return cached;
}

function shootingFoulRatesForPair(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
): Float64Array {
  let byShooter = shootingFoulCache.get(profile);
  if (byShooter === undefined) {
    byShooter = new WeakMap();
    shootingFoulCache.set(profile, byShooter);
  }
  let byDefender = byShooter.get(shooter);
  if (byDefender === undefined) {
    byDefender = new WeakMap();
    byShooter.set(shooter, byDefender);
  }
  let rates = byDefender.get(defender);
  if (rates === undefined) {
    rates = new Float64Array(SHOT_ZONES.length);
    for (let zoneIndex = 0; zoneIndex < SHOT_ZONES.length; zoneIndex += 1) {
      const zone = SHOT_ZONES[zoneIndex];
      if (zone === undefined) continue;
      rates[zoneIndex] = shootingFoulProbability(shooter, defender, zone, profile);
    }
    byDefender.set(defender, rates);
  }
  return rates;
}

class Float64Writer {
  buffer: Float64Array;
  length = 0;

  constructor(initialCapacity: number) {
    this.buffer = new Float64Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const required = this.length + extra;
    if (required <= this.buffer.length) return;
    const grown = new Float64Array(Math.max(required, this.buffer.length * 2));
    grown.set(this.buffer.subarray(0, this.length));
    this.buffer = grown;
  }

  push(...values: number[]): number {
    this.ensure(values.length);
    for (let i = 0; i < values.length; i += 1) {
      this.buffer[this.length + i] = values[i] ?? 0;
    }
    this.length += values.length;
    return this.length;
  }

  pushTable(value: WeightedPickTable): void {
    const weights = value.weights;
    this.ensure(1 + weights.length);
    this.buffer[this.length] = value.total;
    for (let i = 0; i < weights.length; i += 1) {
      this.buffer[this.length + 1 + i] = weights[i] ?? 0;
    }
    this.length += 1 + weights.length;
  }

  reserve(extra: number): void {
    this.ensure(extra);
  }

  finish(): Float64Array {
    return this.buffer.slice(0, this.length);
  }
}

const pickScratchWriter = new Float64Writer(256);
const restScratchWriter = new Float64Writer(8192);

interface StaticLayout {
  readonly prep: readonly [TeamPrep, TeamPrep];
  readonly struck: readonly [string | null, string | null];
  readonly hasHavoc: boolean;
  readonly data: Float64Array | null;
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

export { blockComponents, shotComponents };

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

export function buildShotVariants(
  players: readonly SimulationPlayer[],
  profile: EraSimulationProfile,
  prep: TeamPrep,
  keyOf: (player: SimulationPlayer) => string,
  variants: readonly ((player: SimulationPlayer) => HavocEvidence | undefined)[],
  variantCount: number,
): number[][][] {
  const shotVariants: number[][][] = [];
  for (let variant = 0; variant < variantCount; variant += 1) {
    const arrays = Array.from({ length: 7 }, () => new Array<number>(players.length * 7 * 5));
    players.forEach((player, playerIndex) => {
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
  return shotVariants;
}

export function buildBlockVariants(
  players: readonly SimulationPlayer[],
  variants: readonly ((player: SimulationPlayer) => HavocEvidence | undefined)[],
  variantCount: number,
): Array<[number[], number[]]> {
  const blockVariants: Array<[number[], number[]]> = [];
  for (let variant = 0; variant < variantCount; variant += 1) {
    const cells = players.length * 7 * 5;
    const value = new Array<number>(cells);
    const maximum = new Array<number>(cells);
    players.forEach((player, playerIndex) => {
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
  return blockVariants;
}

export function buildAssistVariants(
  players: readonly SimulationPlayer[],
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
  variants: readonly ((player: SimulationPlayer) => HavocEvidence | undefined)[],
  variantCount: number,
): number[][] {
  const assistVariants: number[][] = [];
  for (let variant = 0; variant < variantCount; variant += 1) {
    const values: number[] = [];
    for (const initiator of players) {
      for (const shooter of players) {
        for (const action of ACTION_TYPES) {
          for (const zone of SHOT_ZONES) {
            values.push(
              assistBase(
                profile,
                passingAnchorFactor,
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
  return assistVariants;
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
  const extraKey = contentStablePreps.get(prep);
  const contentKey =
    extraKey !== undefined
      ? teamTablesContentKey(team, prep, profile, passingAnchorFactor, extraKey)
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
  pickScratchWriter.length = 0;
  const pickTables: RelativePickTable[] = [];
  const pushPick = (value: WeightedPickTable, items: readonly unknown[]): void => {
    pickTables.push({ offset: pickScratchWriter.length, entry: { items, table: value } });
    pickScratchWriter.pushTable(value);
  };
  encodeTeamPickTables(pickScratchWriter, pushPick, prep, team.players, profile);

  const actionCount = ACTION_TYPES.length;
  const zoneCount = SHOT_ZONES.length;
  const perPlayerCells = actionCount * zoneCount;
  const cellCount = count * perPlayerCells;
  restScratchWriter.length = 0;
  const restTables: RelativePickTable[] = [];
  const pushRest = (value: WeightedPickTable, items: readonly unknown[]): void => {
    restTables.push({ offset: restScratchWriter.length, entry: { items, table: value } });
    restScratchWriter.pushTable(value);
  };
  encodeTeamActionAndShotTables(
    restScratchWriter,
    pushRest,
    prep,
    team.players,
    keyOf,
    'possession',
  );
  restScratchWriter.reserve(count * zoneCount + 18 * cellCount + count);
  const contestBuf = restScratchWriter.buffer;
  for (let slot = 0; slot < count; slot += 1) {
    const defender = team.players[slot];
    if (defender === undefined) continue;
    const responsibilitySlot = prep.responsibilitySlots[slot] ?? slot;
    contestBuf.set(
      contestPenaltiesForPlayer(defender, responsibilitySlot),
      restScratchWriter.length,
    );
    restScratchWriter.length += zoneCount;
  }
  const shotStart = restScratchWriter.length;
  const shotBuf = restScratchWriter.buffer;
  const spacingBonus = (prep.spacing - 0.5) * C.spacingBonusScale;
  const twoPointStart = 0;
  const threePointStart = 3;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    if (player === undefined) continue;
    const anchor = prep.twoPointAnchor.get(keyOf(player)) ?? null;
    const baseData = shotBaseDataForPlayer(player, profile, anchor);
    const offset = playerIndex * perPlayerCells;
    for (let component = 0; component < 7; component += 1) {
      const dst0 = shotStart + component * cellCount + offset;
      const dst1 = dst0 + 7 * cellCount;
      const srcBase = component * perPlayerCells;
      if (component === 3) {
        for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
          const aOff = actionIndex * zoneCount;
          for (let zoneIndex = twoPointStart; zoneIndex < threePointStart; zoneIndex += 1) {
            shotBuf[dst0 + aOff + zoneIndex] = spacingBonus;
            shotBuf[dst1 + aOff + zoneIndex] = spacingBonus;
          }
          for (let zoneIndex = threePointStart; zoneIndex < zoneCount; zoneIndex += 1) {
            shotBuf[dst0 + aOff + zoneIndex] = 0;
            shotBuf[dst1 + aOff + zoneIndex] = 0;
          }
        }
      } else {
        const slice = baseData.subarray(srcBase, srcBase + perPlayerCells);
        shotBuf.set(slice, dst0);
        shotBuf.set(slice, dst1);
      }
    }
  }
  restScratchWriter.length = shotStart + 14 * cellCount;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    restScratchWriter.buffer[restScratchWriter.length] =
      player === undefined ? -1 : (prep.twoPointAnchor.get(keyOf(player)) ?? -1);
    restScratchWriter.length += 1;
  }
  const blockStart = restScratchWriter.length;
  const blockBuf = restScratchWriter.buffer;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    if (player === undefined) continue;
    const block = blockTablesForPlayer(player);
    const offset = playerIndex * perPlayerCells;
    blockBuf.set(block.value, blockStart + offset);
    blockBuf.set(block.value, blockStart + cellCount + offset);
    blockBuf.set(block.max, blockStart + 2 * cellCount + offset);
    blockBuf.set(block.max, blockStart + 3 * cellCount + offset);
  }
  restScratchWriter.length = blockStart + 4 * cellCount;

  const assistData = new Float64Array(count * count * perPlayerCells);
  const anchorDivisor = 1 / Math.max(1e-9, passingAnchorFactor);
  let assistIndex = 0;
  const finishers: (Float64Array | undefined)[] = new Array<Float64Array | undefined>(count);
  for (let s = 0; s < count; s += 1) {
    const shooter = team.players[s];
    if (shooter !== undefined) finishers[s] = finisherFactorsForPlayer(shooter);
  }
  for (let p = 0; p < count; p += 1) {
    const passer = team.players[p];
    if (passer === undefined) continue;
    const passerFactors = assistPasserFactorsForPlayer(passer, profile);
    for (let s = 0; s < count; s += 1) {
      const finishing = finishers[s];
      if (finishing === undefined) continue;
      const f0 = (finishing[0] ?? 1) * anchorDivisor;
      const f1 = (finishing[1] ?? 1) * anchorDivisor;
      const f2 = (finishing[2] ?? 1) * anchorDivisor;
      const f3 = (finishing[3] ?? 1) * anchorDivisor;
      const f4 = (finishing[4] ?? 1) * anchorDivisor;
      for (let cell = 0; cell < perPlayerCells; cell += 5) {
        assistData[assistIndex] = (passerFactors[cell] ?? 0) * f0;
        assistData[assistIndex + 1] = (passerFactors[cell + 1] ?? 0) * f1;
        assistData[assistIndex + 2] = (passerFactors[cell + 2] ?? 0) * f2;
        assistData[assistIndex + 3] = (passerFactors[cell + 3] ?? 0) * f3;
        assistData[assistIndex + 4] = (passerFactors[cell + 4] ?? 0) * f4;
        assistIndex += 5;
      }
    }
  }

  const cached: CachedTeamTables = {
    profile,
    players: team.players,
    passingAnchorFactor,
    pickData: pickScratchWriter.finish(),
    pickTables,
    restData: restScratchWriter.finish(),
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

function buildStatic(ctx: TripContext, directToWasm: boolean): StaticLayout {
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
  const buffer = directToWasm
    ? inputView(wasmRuntime().input_ptr(), POSSESSION_INPUT_DOUBLES)
    : staticScratch;
  let length = 0;
  const append = (values: readonly number[] | Float64Array): number => {
    const end = length + values.length;
    if (end > buffer.length) {
      throw new Error('possession: preparation overflow');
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
  buffer[0] = 1;
  buffer[1] = 0;
  buffer[2] = meanTripSeconds(profile);
  buffer[3] = eraPoss;
  buffer[4] = ctx.passingAnchorFactor;
  buffer[5] = C.minimumStartSeconds;
  buffer[6] = C.minimumTripSeconds;
  buffer[7] = C.shotClockSeconds;
  buffer[8] = C.inboundConsumption;
  buffer[9] = C.continuationConsumption;
  buffer[10] = nonShootingFoulProbability(profile);
  buffer[11] = C.offensiveFoulShare;
  buffer[12] = C.foulTroubleStart;
  buffer[13] = C.foulAvoidancePerFoulSquared;
  buffer[14] = C.foulAvoidanceFloor;
  buffer[15] = C.bonusFoulsRegulation;
  buffer[16] = C.bonusFoulsOvertime;
  buffer[17] = C.fouledShotMakeScale;
  buffer[18] = ctx.homeCourt?.homeDefenseShotAdjustment ?? 0;
  buffer[19] = ctx.homeCourt?.awayTurnoverPressureAdjustment ?? 0;
  buffer[20] = ctx.havoc !== undefined ? 1 : 0;
  buffer[21] = ctx.gameRule === 'twenty-second-clock' ? 1 : 0;
  buffer[22] = ctx.gameRule === 'deep-four' ? 1 : 0;
  buffer[23] = ctx.race !== undefined ? 1 : 0;
  buffer[24] = ctx.effects !== undefined ? 1 : 0;
  buffer[25] = ctx.apron !== undefined ? 1 : 0;
  buffer[26] = profile.parameters.offensiveReboundRate;
  buffer[27] = C.offensiveReboundScale;
  buffer[28] = C.offensiveReboundRange;
  buffer[29] = C.offensiveReboundRimBonus;
  buffer[30] = C.offensiveReboundPerimeterPenalty;
  buffer[31] = 0.2;
  buffer[32] = 0.75;
  buffer[33] = 4;
  buffer[34] = ctx.disqualificationLimit ?? 0;
  buffer[35] = counts[0];
  buffer[36] = counts[1];
  buffer[37] = struckKeys[0] === null ? 0 : 1;
  buffer[38] = struckKeys[1] === null ? 0 : 1;
  buffer[39] = internalRng ? 1 : 0;
  length = 40;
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
      const teamPlayers = team.players;
      const teamCount = teamPlayers.length;
      const turnoverStart = length;
      for (let i = 0; i < teamCount; i += 1) {
        const player = teamPlayers[i];
        if (player === undefined) continue;
        const effectsAdjustment =
          ctx.effects !== undefined
            ? ctx.effects.turnoverAdjustment({
                handlerVersion: playerVersion(player),
                offenseSide: side,
              }) / 1000000
            : 0;
        const prob = turnoverProbability(
          player,
          defensePrep.pressure,
          eraPoss,
          profile,
          awayPressure,
          effectsAdjustment,
        );
        buffer[turnoverStart + i] = prob;
        buffer[turnoverStart + teamCount + i] = prob;
      }
      length = turnoverStart + teamCount * 2;
      if (!internalRng) {
        for (const rel of cached.restTables) {
          pickTables.set(length + rel.offset, rel.entry);
        }
      }
      append(cached.restData);
      const defenders = teams[other].players;
      for (let shooterIdx = 0; shooterIdx < teamCount; shooterIdx += 1) {
        const shooter = teamPlayers[shooterIdx];
        if (shooter === undefined) continue;
        for (let defIdx = 0; defIdx < defenders.length; defIdx += 1) {
          const defender = defenders[defIdx];
          if (defender === undefined) continue;
          const rates = shootingFoulRatesForPair(shooter, defender, profile);
          buffer.set(rates, length);
          length += SHOT_ZONES.length;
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
      const shotVariants = buildShotVariants(
        team.players,
        profile,
        prep,
        keyOf,
        variants,
        variantCount,
      );
      for (let component = 0; component < 7; component += 1) {
        data.push(...(shotVariants[0]?.[component] ?? []));
      }
      for (let component = 0; component < 7; component += 1) {
        data.push(...(shotVariants[1]?.[component] ?? shotVariants[0]?.[component] ?? []));
      }
      for (const player of team.players) {
        data.push(prep.twoPointAnchor.get(keyOf(player)) ?? -1);
      }
      const blockVariants = buildBlockVariants(team.players, variants, variantCount);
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
      const assistVariants = buildAssistVariants(
        team.players,
        profile,
        ctx.passingAnchorFactor,
        variants,
        variantCount,
      );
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
    data: directToWasm ? null : buffer.slice(0, length),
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
  if (layout.data !== null) {
    const target = inputView(wasmRuntime().input_ptr(), layout.data.length);
    target.set(layout.data);
  }
  runtime.current = layout;
  loadedLayout = layout;
}

function cacheEntry(runtime: Runtime): StaticLayout {
  const ctx = runtime.ctx;
  const struck: readonly [string | null, string | null] =
    ctx.apron === undefined ? NO_STRUCK : [struckKeyOf(ctx, 0), struckKeyOf(ctx, 1)];
  const hasHavoc = ctx.havoc !== undefined;
  const internalRng = canUseInternalRng(ctx);
  if (
    !hasHavoc &&
    ctx.apron === undefined &&
    runtime.current !== null &&
    loadedLayout === runtime.current &&
    runtime.current.prep[0] === ctx.preps[0] &&
    runtime.current.prep[1] === ctx.preps[1] &&
    runtime.current.struck[0] === struck[0] &&
    runtime.current.struck[1] === struck[1] &&
    !runtime.current.hasHavoc &&
    runtime.current.internalRng === internalRng
  ) {
    return runtime.current;
  }
  if (!hasHavoc && ctx.apron === undefined) {
    const layout = buildStatic(ctx, true);
    runtime.current = layout;
    loadedLayout = layout;
    return layout;
  }
  for (const entry of runtime.entries) {
    if (
      entry.prep[0] === ctx.preps[0] &&
      entry.prep[1] === ctx.preps[1] &&
      entry.struck[0] === struck[0] &&
      entry.struck[1] === struck[1] &&
      entry.hasHavoc === hasHavoc &&
      entry.internalRng === internalRng
    ) {
      return entry;
    }
  }
  const layout = buildStatic(ctx, false);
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
