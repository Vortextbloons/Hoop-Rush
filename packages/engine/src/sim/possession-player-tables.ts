import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { havocAuthoritativeChannelSchema } from '@hoop-rush/data-contracts';
import { creationScore } from '../domain/archetypes.ts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { ENGINE_CONSTANTS as C } from './constants.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import type { TeamPrep } from './prepare.ts';
import type { GameRecorder, SideIndex } from './recorder.ts';
import type { WeightedPickTable } from './rng.ts';
import { blockComponents, contestPenalty, shotComponents } from './shooting.ts';
import { shootingFatigueFractionOf } from './shooting-fatigue.ts';
import { ACTION_TYPES, zoneSkillRating } from './usage.ts';
import { ratingSplit } from '../domain/rating-splits.ts';
import type { ActionType } from './usage.ts';
import type { TripContext } from './possession.ts';
import { POSSESSION_STARTS } from './possession-tables.ts';
import { POSSESSION_INPUT_DOUBLES } from './wasm/possession-layout.gen.ts';

export const _AUTHORITATIVE_CHANNELS = havocAuthoritativeChannelSchema.options;
export const _ALL_AUTHORITATIVE: HavocEvidence = { isAuthoritative: () => true };
export const _POSSESSION_START_INDEX = new Map(POSSESSION_STARTS.map((start, index) => [start, index]));
export const _NO_STRUCK: readonly [null, null] = [null, null];

export interface _PickTableEntry {
  readonly items: readonly unknown[];
  readonly table: WeightedPickTable;
}

export interface _RelativePickTable {
  readonly offset: number;
  readonly entry: _PickTableEntry;
}

export interface _CachedTeamTables {
  readonly profile: EraSimulationProfile;
  readonly players: readonly SimulationPlayer[];
  readonly passingAnchorFactor: number;
  readonly collectTablesMetadata: boolean;
  readonly pickData: Float64Array;
  readonly pickTables: readonly _RelativePickTable[];
  readonly restData: Float64Array;
  readonly restTables: readonly _RelativePickTable[];
  readonly assistData: Float64Array;
}

export const _teamTablesCache = new WeakMap<TeamPrep, _CachedTeamTables>();
export const _TEAM_TABLES_CONTENT_LIMIT = 512;
export const _teamTablesContentCache = new Map<string, _CachedTeamTables>();
export const _contentStablePreps = new WeakMap<TeamPrep, string>();
export interface _TeamTablesContentParts {
  readonly profileId: number;
  /** `${players.length}|${responsibilitySlots}|${playerContentIds}` */
  readonly rosterKey: string;
}
const teamTablesContentParts = new WeakMap<TeamPrep, _TeamTablesContentParts>();
interface _ContentSnapshotEntry {
  readonly id: number;
  readonly snapshot: _ContentSnapshot;
}

interface _ContentSnapshot {
  readonly isArray: boolean;
  /** Own keys in serialization order for objects; null for arrays (indexed). */
  readonly keys: readonly string[] | null;
  /** Snapshot primitives, or the original reference for child objects. */
  readonly values: readonly unknown[];
  readonly children: readonly (_ContentSnapshot | null)[];
}

interface _ContentRegistry {
  readonly primary: WeakMap<object, _ContentSnapshotEntry>;
  readonly bySuffix: WeakMap<object, Map<string, _ContentSnapshotEntry>>;
  readonly interned: Map<string, number>;
}

function createContentRegistry(): _ContentRegistry {
  return { primary: new WeakMap(), bySuffix: new WeakMap(), interned: new Map() };
}

const profileContentIds = createContentRegistry();
const playerContentIds = createContentRegistry();

class _UncacheableContent extends Error {}

/**
 * Serialize a value into the historical content fingerprint while building
 * the reference snapshot in the same pass. Combining the two avoids walking
 * an object graph twice on every uncached identity mint.
 */
function _contentFingerprintAndSnapshot(value: object, visiting: Set<object>, parts: string[]): _ContentSnapshot {
  if (visiting.has(value)) {
    throw new TypeError('Converting circular structure to JSON');
  }
  const isArray = Array.isArray(value);
  const proto = Object.getPrototypeOf(value) as unknown;
  if (!isArray && proto !== Object.prototype && proto !== null) {
    throw new _UncacheableContent('non-plain object');
  }
  visiting.add(value);
  try {
    if (isArray) {
      const length = value.length;
      const values = new Array<unknown>(length);
      const children = new Array<_ContentSnapshot | null>(length);
      parts.push('[');
      for (let index = 0; index < length; index += 1) {
        if (index > 0) parts.push(',');
        const childValue = value[index] as unknown;
        if (typeof childValue === 'object' && childValue !== null) {
          values[index] = childValue;
          children[index] = _contentFingerprintAndSnapshot(childValue, visiting, parts);
        } else {
          _pushPrimitiveFingerprint(childValue, parts);
          values[index] = childValue;
          children[index] = null;
        }
      }
      parts.push(']');
      return { isArray: true, keys: null, values, children };
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    const values = new Array<unknown>(keys.length);
    const children = new Array<_ContentSnapshot | null>(keys.length);
    parts.push('{');
    for (let index = 0; index < keys.length; index += 1) {
      if (index > 0) parts.push(',');
      const key = keys[index]!;
      parts.push(_quoteJsonString(key), ':');
      const childValue = record[key];
      if (typeof childValue === 'object' && childValue !== null) {
        values[index] = childValue;
        children[index] = _contentFingerprintAndSnapshot(childValue, visiting, parts);
      } else {
        _pushPrimitiveFingerprint(childValue, parts);
        values[index] = childValue;
        children[index] = null;
      }
    }
    parts.push('}');
    return { isArray: false, keys, values, children };
  } finally {
    visiting.delete(value);
  }
}

const quotedStringCache = new Map<string, string>();
const QUOTED_STRING_CACHE_LIMIT = 8192;

function _quoteJsonString(value: string): string {
  const cached = quotedStringCache.get(value);
  if (cached !== undefined) return cached;
  const quoted = JSON.stringify(value);
  if (quotedStringCache.size >= QUOTED_STRING_CACHE_LIMIT) quotedStringCache.clear();
  quotedStringCache.set(value, quoted);
  return quoted;
}

function _pushPrimitiveFingerprint(value: unknown, parts: string[]): void {
  if (value === null) {
    parts.push('n');
    return;
  }
  switch (typeof value) {
    case 'number':
      parts.push(`#${String(value)}`);
      return;
    case 'string':
      parts.push(`s${_quoteJsonString(value)}`);
      return;
    case 'boolean':
      parts.push(value ? 'b1' : 'b0');
      return;
    case 'undefined':
      parts.push('u');
      return;
    default:
      throw new _UncacheableContent('non-JSON content');
  }
}

/**
 * Validate a snapshot against the current graph. Child entries require the
 * original object reference, so recursion only ever follows snapshot nodes
 * built from an acyclic graph (fingerprint construction already rejected
 * cycles); no per-call path Set is needed. Arrays compare by index and length
 * instead of synthesizing string keys on every check.
 */
function _contentSnapshotMatches(snapshot: _ContentSnapshot, value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const values = snapshot.values;
  const children = snapshot.children;
  const length = values.length;
  if (snapshot.isArray) {
    if (!Array.isArray(value) || value.length !== length) return false;
    for (let index = 0; index < length; index += 1) {
      const expected = values[index];
      const current = value[index] as unknown;
      const child = children[index];
      if (child === null || child === undefined) {
        if (!Object.is(current, expected)) return false;
      } else if (current !== expected || !_contentSnapshotMatches(child, current)) {
        return false;
      }
    }
    return true;
  }
  if (Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = snapshot.keys;
  let index = 0;
  for (const key in record) {
    if (!Object.hasOwn(record, key)) continue;
    if (index >= length || keys?.[index] !== key) return false;
    const expected = values[index];
    const current = record[key];
    const child = children[index];
    if (child === null || child === undefined) {
      if (!Object.is(current, expected)) return false;
    } else if (current !== expected || !_contentSnapshotMatches(child, current)) {
      return false;
    }
    index += 1;
  }
  return index === length;
}
const INTERNED_ID_LIMIT = 4096;
const playerBlockCache = new WeakMap<SimulationPlayer, { readonly value: Float64Array; readonly max: Float64Array }>();
const playerShotBaseCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, { readonly anchor: number | null; readonly penalty: number; readonly data: Float64Array }>
>();
const playerAssistPasserCache = new WeakMap<EraSimulationProfile, WeakMap<SimulationPlayer, Float64Array>>();
const playerFinisherCache = new WeakMap<SimulationPlayer, Float64Array>();
const playerContestCache = new WeakMap<SimulationPlayer, Map<number, Float64Array>>();
export const _staticScratch = new Float64Array(POSSESSION_INPUT_DOUBLES);
const assistZoneFactors = new Float64Array(SHOT_ZONES.map(assistZoneFactor));
const assistActionFactors = new Float64Array(ACTION_TYPES.map(assistActionFactor));
let nextContentId = 1;

function semanticContentId(registry: _ContentRegistry, value: object, suffix = ''): number {
  // Fast path: a per-object snapshot (primitive values + child object
  // references, validated recursively) proves the content is unchanged
  // without re-serializing the whole object on every call — the audit
  // measured ~97% of calls hitting unchanged objects, each paying a
  // full JSON.stringify plus a hashed lookup on a kilobyte string. Any
  // in-place mutation (changed primitive, replaced child, added or
  // removed key, swapped array element) fails validation and remints,
  // so identities stay exact. A suffix change (fatigue registration
  // after an earlier id) remints via its own cache slot instead of
  // serving the stale identity. The common empty suffix uses a direct
  // WeakMap entry; suffixed identities use a per-object map.
  let cached: _ContentSnapshotEntry | undefined;
  let bySuffix: Map<string, _ContentSnapshotEntry> | undefined;
  if (suffix === '') {
    cached = registry.primary.get(value);
  } else {
    bySuffix = registry.bySuffix.get(value);
    cached = bySuffix?.get(suffix);
  }
  if (cached !== undefined && _contentSnapshotMatches(cached.snapshot, value)) {
    return cached.id;
  }
  let internKey: string;
  let snapshot: _ContentSnapshot | null;
  try {
    const parts: string[] = [];
    snapshot = _contentFingerprintAndSnapshot(value, new Set(), parts);
    internKey = `${parts.join('')}\u0000${suffix}`;
  } catch (error) {
    if (error instanceof _UncacheableContent) {
      // Non-plain or non-JSON content keeps the historical JSON identity.
      internKey = `${JSON.stringify(value)}${suffix}`;
      snapshot = null;
    } else {
      throw error;
    }
  }
  let id = registry.interned.get(internKey);
  if (id === undefined) {
    id = nextContentId;
    nextContentId += 1;
    if (registry.interned.size >= INTERNED_ID_LIMIT) registry.interned.clear();
    registry.interned.set(internKey, id);
  }
  if (snapshot !== null) {
    const entry: _ContentSnapshotEntry = { id, snapshot };
    if (suffix === '') {
      registry.primary.set(value, entry);
    } else {
      if (bySuffix === undefined) {
        bySuffix = new Map();
        registry.bySuffix.set(value, bySuffix);
      }
      bySuffix.set(suffix, entry);
    }
  }
  return id;
}

export function simulationPlayerContentId(player: SimulationPlayer): number {
  // Fatigue registration (shooting-fatigue.ts) is invisible to serialized
  // content: a structured clone of a fatigued player has identical JSON
  // but no registration and therefore different shooting behavior. Fold
  // the fraction into the identity so shared prep caches can never serve
  // tables built for a differently-fatigued twin. Fresh players (fraction
  // 0) keep their historical ids.
  const fraction = shootingFatigueFractionOf(player);
  return semanticContentId(playerContentIds, player, fraction > 0 ? `|fatigue=${fraction}` : '');
}

export function eraProfileContentId(profile: EraSimulationProfile): number {
  return semanticContentId(profileContentIds, profile);
}

export function markTeamPrepContentStable(prep: TeamPrep, extraKey = '', parts?: _TeamTablesContentParts): void {
  _contentStablePreps.set(prep, extraKey);
  if (parts !== undefined) teamTablesContentParts.set(prep, parts);
}

export function _teamTablesContentKey(
  team: SimulationTeam,
  prep: TeamPrep,
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
  extraKey: string,
): string {
  const interaction = prep.interactionPass ? `i1:${String(prep.makeOffset ?? C.interaction.leagueMakeOffset)}` : 'i0';
  const parts = teamTablesContentParts.get(prep);
  if (parts !== undefined && prep.profile === profile) {
    return `${String(parts.profileId)}|${String(passingAnchorFactor)}|${String(prep.spacing)}|${interaction}|${extraKey}|${parts.rosterKey}`;
  }
  const players = team.players;
  let key = `${String(eraProfileContentId(profile))}|${String(passingAnchorFactor)}|${String(prep.spacing)}|${interaction}|${extraKey}|${String(players.length)}|`;
  for (let i = 0; i < players.length; i += 1) {
    if (i > 0) key += ',';
    key += String(prep.responsibilitySlots[i] ?? i);
  }
  key += '|';
  for (let i = 0; i < players.length; i += 1) {
    const player = players[i];
    if (i > 0) key += ',';
    key += player === undefined ? '' : String(simulationPlayerContentId(player));
  }
  return key;
}

export function _blockTablesForPlayer(player: SimulationPlayer): { readonly value: Float64Array; readonly max: Float64Array } {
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
 * Base (penalty-free) shot components for a player at a fixed two-point
 * anchor. `volumePenalty` only touches component 5 (calibration), so callers
 * subtract it while writing tables; keeping this cache penalty-free lets a
 * player reuse it across every lineup projection they appear in.
 */
export function _shotBaseDataForPlayer(player: SimulationPlayer, profile: EraSimulationProfile, anchor: number | null): Float64Array {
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
      const values = shotComponents(player, profile, zone, action, 0.5, anchor, undefined, 0);
      for (let component = 0; component < 7; component += 1) {
        data[component * cells + cell] = values[component] ?? 0;
      }
    }
  }
  byPlayer.set(player, { anchor, penalty: 0, data });
  return data;
}

export function _assistPasserFactorsForPlayer(player: SimulationPlayer, profile: EraSimulationProfile): Float64Array {
  let byPlayer = playerAssistPasserCache.get(profile);
  if (byPlayer === undefined) {
    byPlayer = new WeakMap();
    playerAssistPasserCache.set(profile, byPlayer);
  }
  let cached = byPlayer.get(player);
  if (cached === undefined) {
    const base = assistPasserBase(profile, player, undefined);
    const r = player.ratings;
    const effectivePassing =
      r.passing + 0.3 * (ratingSplit(r, 'passAccuracy') - r.passing) + 0.25 * (ratingSplit(r, 'courtVision') - r.passing);
    const passing = assistPassingFactor(effectivePassing);
    const actionCount = ACTION_TYPES.length;
    const zoneCount = SHOT_ZONES.length;
    cached = new Float64Array(actionCount * zoneCount);
    for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
      const actionFactor = base * (assistActionFactors[actionIndex] ?? 1) * passing;
      for (let zoneIndex = 0; zoneIndex < zoneCount; zoneIndex += 1) {
        cached[actionIndex * zoneCount + zoneIndex] = actionFactor * (assistZoneFactors[zoneIndex] ?? 1);
      }
    }
    byPlayer.set(player, cached);
  }
  return cached;
}

export function _finisherFactorsForPlayer(player: SimulationPlayer): Float64Array {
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

export function _contestPenaltiesForPlayer(defender: SimulationPlayer, responsibilitySlot: number): Float64Array {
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

export class Float64Writer {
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
    const weightCount = weights.length;
    const length = this.length;
    const end = length + 1 + weightCount;
    let target = this.buffer;
    if (end > target.length) {
      this.ensure(1 + weightCount);
      target = this.buffer;
    }
    target[length] = value.total;
    for (let i = 0; i < weightCount; i += 1) {
      target[length + 1 + i] = weights[i]!;
    }
    this.length = end;
  }

  reserve(extra: number): void {
    this.ensure(extra);
  }

  finish(): Float64Array {
    return this.buffer.slice(0, this.length);
  }
}

export interface _StaticLayout {
  readonly prep: readonly [TeamPrep, TeamPrep];
  readonly struck: readonly [string | null, string | null];
  readonly hasHavoc: boolean;
  readonly data: Float64Array | null;
  readonly dynamicOffset: number;
  readonly count: readonly [number, number];
  readonly internalRng: boolean;
  readonly pickTables: Map<number, _PickTableEntry>;
}

export interface _Runtime {
  readonly ctx: TripContext;
  recorder: GameRecorder;
  current: _StaticLayout | null;
  entries: _StaticLayout[];
  currentOffense: SideIndex;
}

export function _playerVersion(player: SimulationPlayer): string {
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
  return zone === 'rim' ? 1.15 : zone === 'shortMid' ? 1.05 : zone === 'longMid' ? 0.95 : zone === 'cornerThree' ? 1.1 : 1;
}

/** Passing-skill assist factor with a tapered ceiling: elite passers keep
 * separating from average ones, without extreme profiles compounding into
 * unbounded assist volume. */
function assistPassingFactor(effectivePassing: number): number {
  const x = Math.max(0, Math.min(100, effectivePassing));
  return x <= 82 ? 0.5 + (x - 50) / 100 : 0.82 + ((x - 82) / 100) * 0.45;
}

function assistPasserBase(profile: EraSimulationProfile, passer: SimulationPlayer, evidence: HavocEvidence | undefined): number {
  const anchorAuthoritative = evidence?.isAuthoritative('assist-anchor') ?? false;
  const roleFactor = anchorAuthoritative || !passer.anchors ? 1 : 0.75 + Math.min(1, passer.anchors.assistsPerGame / 8) * 0.25;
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
      const penalty = prep.volumePenalty.get(keyOf(player)) ?? 0;
      for (const action of ACTION_TYPES) {
        for (const zone of SHOT_ZONES) {
          const index = (playerIndex * 7 + ACTION_TYPES.indexOf(action)) * 5 + SHOT_ZONES.indexOf(zone);
          const effectivePenalty = prep.interactionPass ? 0 : penalty;
          const values = shotComponents(player, profile, zone, action, prep.spacing, anchor, variants[variant]?.(player), effectivePenalty);
          for (let component = 0; component < 7; component += 1) {
            const array = arrays[component];
            if (array === undefined) continue;
            array[index] =
              component === 3 && prep.interactionPass
                ? (prep.spacingBonusByShooter?.[playerIndex]?.[SHOT_ZONES.indexOf(zone)] ?? values[component] ?? 0)
                : (values[component] ?? 0) -
                  (component === 5 && prep.interactionPass
                    ? (prep.makeOffset ?? C.interaction.leagueMakeOffset) + (zone === 'rim' ? C.interaction.leagueRimMakeOffsetExtra : 0)
                    : 0);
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
          const index = (playerIndex * 7 + ACTION_TYPES.indexOf(action)) * 5 + SHOT_ZONES.indexOf(zone);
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
            values.push(assistBase(profile, passingAnchorFactor, initiator, action, zone, shooter, variants[variant]?.(initiator)));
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
  const pr = passer.ratings;
  const effectivePassing =
    pr.passing + 0.3 * (ratingSplit(pr, 'passAccuracy') - pr.passing) + 0.25 * (ratingSplit(pr, 'courtVision') - pr.passing);
  const factor = assistPassingFactor(effectivePassing);
  const finishing = 0.9 + 0.2 * (zoneSkillRating(shooter, zone, action) / 100);
  return (
    assistPasserBase(profile, passer, evidence) *
    assistActionFactor(action) *
    assistZoneFactor(zone) *
    finishing *
    (factor / Math.max(1e-9, passingAnchorFactor))
  );
}
