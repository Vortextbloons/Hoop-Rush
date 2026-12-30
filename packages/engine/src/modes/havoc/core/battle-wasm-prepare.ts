import type {
  EraSimulationProfile,
  HavocBattleInput,
  HavocBattleTeamInput,
  HavocParticipant,
  SimulationPlayer,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import { POSITIONS, REQUIRED_RATING_KEYS } from '@hoop-rush/data-contracts';
import { prepareTeam } from '../../../sim/prepare.ts';
import type { TeamPrep } from '../../../sim/prepare.ts';
import type { EngineContext } from '../../../sim/kernel.ts';
import type { HavocEvidence } from '../../../sim/havoc-runtime.ts';
import {
  encodeStruckTables,
  encodeTeamActionAndShotTables,
  encodeTeamPickTables,
} from '../../../sim/possession-tables.ts';
import { createRng } from '../../../sim/rng.ts';
import type { WeightedPickTable } from '../../../sim/rng.ts';
import { contestPenalty } from '../../../sim/shooting.ts';
import { SHOT_ZONES } from '../../../domain/zones.ts';
import {
  buildAssistVariants,
  buildBlockVariants,
  buildShotVariants,
} from '../../../sim/possession-wasm.ts';
import { possessionProfileFields, shootingFoulRatesForPair } from '../../../sim/wasm-host.ts';
import {
  BATTLE_PARTICIPANT_SPEC_FIELDS,
  BATTLE_MAGIC,
  BATTLE_VERSION,
  BATTLE_PARTICIPANT_SPEC_HEIGHT,
  BATTLE_PARTICIPANT_SPEC_WEIGHT,
  BATTLE_PARTICIPANT_SPEC_RATINGS,
  BATTLE_PARTICIPANT_SPEC_TENDENCIES,
  BATTLE_PARTICIPANT_SPEC_EVIDENCE_MASK,
  BATTLE_PARTICIPANT_SPEC_SLOT_INDEX,
  BATTLE_PARTICIPANT_SPEC_REBOUND_SCALE,
  BATTLE_PARTICIPANT_SPEC_REACH_UNITS,
  BATTLE_PARTICIPANT_KINDS,
} from '../../../sim/wasm/possession-layout.gen.ts';
import {
  _ALL_AUTHORITATIVE,
  _CHANNELS,
  _battleParticipants,
  _channelMask,
  _collectPickTables,
  _intern,
  _kernel,
  _mutationBits,
  _pendingPickTables,
  _scratch,
  battleKernel,
} from './battle-wasm.ts';
import type { BattleApronSpec, _ParticipantBinding } from './battle-wasm.ts';
import { _turnoverProbabilityFor } from './battle-wasm-decode.ts';

export interface _BattleInit {
  readonly handle: number;
  readonly bindings: _ParticipantBinding[];
}

export function _initializeBattle(
  input: HavocBattleInput,
  context: EngineContext,
  apronSpecs: readonly BattleApronSpec[],
): _BattleInit {
  const handle = battleKernel().battle_create();
  if (handle === 0) throw new Error('havoc battle: failed to create _kernel state');
  try {
    const bindings = _battleParticipants(input);
    const indexOfInstance = new Map(
      bindings.map((binding) => [binding.participant.instanceId, binding.index]),
    );
    const seed = _intern(handle, input.seed);
    const ids = bindings.map((binding) => ({
      instance: _intern(handle, binding.participant.instanceId),
      player: _intern(handle, binding.participant.source.playerId),
      version:
        binding.participant.source.playerVersionId === null
          ? -1
          : _intern(handle, binding.participant.source.playerVersionId),
    }));
    const externalRng = context.rngFactory !== createRng;
    const values: number[] = [];
    values.push(BATTLE_MAGIC, BATTLE_VERSION);
    values.push(input.gameNumber);
    values.push(seed);
    values.push((externalRng ? 1 : 0) | (apronSpecs.length > 0 ? 16 : 0));
    values.push(...battleConstantFields(input.profile));
    values.push(
      bindings.length,
      input.home.starters.length + input.home.replacements.length + input.home.clones.length,
      input.away.starters.length + input.away.replacements.length + input.away.clones.length,
    );
    values.push(apronSpecs.length);
    for (const spec of apronSpecs) {
      values.push(
        spec.side,
        spec.payroll,
        indexOfInstance.get(spec.targetInstanceId) ?? -1,
        spec.handle,
      );
    }
    bindings.forEach((binding, index) => {
      const participant = binding.participant;
      const physical = participant.effective.physical;
      const mutations = _mutationBits(participant);
      values.push(binding.side, BATTLE_PARTICIPANT_KINDS[participant.kind]);
      values.push(POSITIONS.indexOf(participant.slot));
      values.push(
        participant.ownerInstanceId === null
          ? -1
          : (indexOfInstance.get(participant.ownerInstanceId) ?? -1),
      );
      values.push(participant.source.originalOverall);
      values.push(mutations.mask);
      values.push(...mutations.order);
      values.push(
        physical.heightInches,
        physical.weightLbs ?? 0,
        physical.wingspanDeltaInches,
        physical.reachUnits,
        physical.baselineHeightInches,
      );
      values.push(_channelMask(participant.effective.authoritativeChannels));
      for (const key of REQUIRED_RATING_KEYS) values.push(participant.source.profile.ratings[key]);
      for (const key of Object.keys(participant.source.profile.tendencies) as Array<
        keyof typeof participant.source.profile.tendencies
      >) {
        values.push(participant.source.profile.tendencies[key]);
      }
      for (const key of REQUIRED_RATING_KEYS) values.push(participant.effective.ratings[key]);
      for (const key of Object.keys(participant.effective.tendencies) as Array<
        keyof typeof participant.effective.tendencies
      >) {
        values.push(participant.effective.tendencies[key]);
      }
      values.push(ids[index]?.instance ?? -1, ids[index]?.player ?? -1, ids[index]?.version ?? -1);
    });
    const target = _scratch(values.length);
    target.set(values);
    const status = battleKernel().battle_init(handle, values.length);
    if (status !== 0) throw new Error(`havoc battle: _kernel init failed (${String(status)})`);
    return { handle, bindings };
  } catch (error) {
    battleKernel().battle_destroy(handle);
    throw error;
  }
}

const constantFieldsCache = new WeakMap<EraSimulationProfile, readonly number[]>();

function battleConstantFields(profile: EraSimulationProfile): readonly number[] {
  const cached = constantFieldsCache.get(profile);
  if (cached !== undefined) return cached;
  const fields = possessionProfileFields(
    profile,
    0.5 + (profile.parameters.assistAnchorRating - 50) / 100,
  );
  constantFieldsCache.set(profile, fields);
  return fields;
}

export interface _PreparedSide {
  readonly side: 0 | 1;
  readonly team: SimulationTeam;
  readonly prep: TeamPrep;
  defenseTeam: SimulationTeam;
  defensePrep: TeamPrep;
  readonly profile: EraSimulationProfile;
  readonly evidenceByPlayer: Map<SimulationPlayer, HavocEvidence | undefined>;
  readonly changesEvidence: boolean;
}

export interface _TeamBlockTemplate {
  readonly data: Float64Array;
  readonly turnoverStart: number;
  readonly foulStart: number;
}

export function _preparedSideKey(side: _PreparedSideResult): string {
  let hash = 2166136261;
  const mix = (value: number): void => {
    hash ^= Math.round(value * 1e6);
    hash = Math.imul(hash, 16777619);
  };
  const spec = side.spec;
  for (let index = 0; index < spec.length; index += 1) mix(spec[index] ?? 0);
  for (const demand of side.prepared.prep.offense.demands) mix(demand.attemptsPer36);
  for (const weights of side.prepared.prep.rebounderWeights) {
    for (const weight of weights) mix(weight);
  }
  for (const player of side.players) {
    const anchors = player.anchors;
    if (anchors === undefined) {
      mix(-1);
    } else {
      mix(1);
      mix(anchors.threePointPct ?? 0);
    }
    const reconstructed = player.reconstructedThreePoint;
    if (reconstructed === undefined) {
      mix(-1);
    } else {
      mix(2);
      mix(reconstructed.accuracyConservative);
      mix(reconstructed.zoneFloors.cornerThree);
      mix(reconstructed.zoneFloors.aboveBreakThree);
    }
  }
  return `${String(spec.length)}:${(hash >>> 0).toString(36)}`;
}

const TEAM_BLOCK_TEMPLATE_CACHE_LIMIT = 512;
const teamBlockTemplates = new Map<string, _TeamBlockTemplate>();

export function _readTeamBlockTemplate(key: string): _TeamBlockTemplate | undefined {
  return teamBlockTemplates.get(key);
}

export function _storeTeamBlockTemplate(key: string, template: _TeamBlockTemplate): void {
  if (teamBlockTemplates.size >= TEAM_BLOCK_TEMPLATE_CACHE_LIMIT) {
    teamBlockTemplates.delete(teamBlockTemplates.keys().next().value as string);
  }
  teamBlockTemplates.set(key, template);
}

interface PreparedSideCore {
  readonly spec: Float64Array;
  readonly prepared: _PreparedSide;
  readonly players: SimulationPlayer[];
  readonly evidence: Map<SimulationPlayer, HavocEvidence>;
  readonly scale: Map<SimulationPlayer, number>;
  readonly reach: Map<SimulationPlayer, number>;
  readonly slots: Map<SimulationPlayer, number>;
}

export interface _PreparedSideResult extends PreparedSideCore {
  readonly bindings: _ParticipantBinding[];
}

const preparedSideCaches = new WeakMap<
  readonly HavocParticipant[],
  WeakMap<
    readonly HavocParticipant[],
    WeakMap<
      readonly HavocParticipant[],
      WeakMap<EraSimulationProfile, Map<string, PreparedSideCore>>
    >
  >
>();

function preparedSideCache(
  team: HavocBattleTeamInput,
  profile: EraSimulationProfile,
): Map<string, PreparedSideCore> {
  let byReplacements = preparedSideCaches.get(team.starters);
  if (byReplacements === undefined) {
    byReplacements = new WeakMap();
    preparedSideCaches.set(team.starters, byReplacements);
  }
  let byClones = byReplacements.get(team.replacements);
  if (byClones === undefined) {
    byClones = new WeakMap();
    byReplacements.set(team.replacements, byClones);
  }
  let byProfile = byClones.get(team.clones);
  if (byProfile === undefined) {
    byProfile = new WeakMap();
    byClones.set(team.clones, byProfile);
  }
  let cache = byProfile.get(profile);
  if (cache === undefined) {
    cache = new Map();
    byProfile.set(profile, cache);
  }
  return cache;
}

export function _preparedSideChangesEvidence(input: HavocBattleInput): boolean {
  return input.home.starters
    .concat(input.away.starters)
    .some((participant) =>
      participant.mutationPackage.some((entry) => entry.mutationId === 'basketball-darwinism'),
    );
}

function bindingsFromSpec(
  allBindings: readonly _ParticipantBinding[],
  spec: Float64Array,
  count: number,
): _ParticipantBinding[] {
  const bindings: _ParticipantBinding[] = [];
  let cursor = 1;
  for (let slot = 0; slot < count; slot += 1) {
    const index = spec[cursor] ?? -1;
    const binding = allBindings[index];
    if (binding === undefined) {
      throw new Error('havoc battle: missing participant binding');
    }
    bindings.push(binding);
    cursor += BATTLE_PARTICIPANT_SPEC_FIELDS;
  }
  return bindings;
}

export function _preparedSide(
  input: HavocBattleInput,
  handle: number,
  side: 0 | 1,
  allBindings: readonly _ParticipantBinding[],
  previous: _PreparedSideResult | undefined,
  changesEvidence: boolean,
): _PreparedSideResult {
  const count = battleKernel().battle_active_count(handle, side);
  const length = battleKernel().battle_fill_team_spec(handle, side);
  const spec = _scratch(length);
  if (
    previous?.spec.length === length &&
    spec.every((value, index) => value === previous.spec[index])
  ) {
    return previous;
  }
  const teamInput = side === 0 ? input.home : input.away;
  const cache = preparedSideCache(teamInput, input.profile);
  const cacheKey = `${String(side)}|${changesEvidence ? 'e' : 'p'}|${teamInput.teamId}|${teamInput.displayName}`;
  const cached = cache.get(cacheKey);
  if (
    cached !== undefined &&
    cached.spec.length === length &&
    spec.every((value, index) => value === cached.spec[index])
  ) {
    const bindings = bindingsFromSpec(allBindings, spec, count);
    const prepared: _PreparedSide = {
      ...cached.prepared,
      defenseTeam: cached.prepared.team,
      defensePrep: undefined as unknown as TeamPrep,
    };
    return {
      spec: cached.spec,
      prepared,
      players: cached.players,
      bindings,
      evidence: cached.evidence,
      scale: cached.scale,
      reach: cached.reach,
      slots: cached.slots,
    };
  }
  let cursor = 1;
  const players: SimulationPlayer[] = [];
  const bindings: _ParticipantBinding[] = [];
  const evidence = new Map<SimulationPlayer, HavocEvidence>();
  const scale = new Map<SimulationPlayer, number>();
  const reach = new Map<SimulationPlayer, number>();
  const slots = new Map<SimulationPlayer, number>();
  for (let slot = 0; slot < count; slot += 1) {
    const index = spec[cursor] ?? -1;
    const binding = allBindings[index];
    if (binding === undefined) {
      throw new Error('havoc battle: missing participant binding');
    }
    const base = cursor;
    const source = binding.participant.source;
    const heightInches = spec[base + BATTLE_PARTICIPANT_SPEC_HEIGHT] ?? 78;
    const weightLbs = spec[base + BATTLE_PARTICIPANT_SPEC_WEIGHT] ?? 215;
    const ratings = Object.fromEntries(
      REQUIRED_RATING_KEYS.map((key, field) => [
        key,
        spec[base + BATTLE_PARTICIPANT_SPEC_RATINGS + field] ?? 0,
      ]),
    ) as SimulationPlayer['ratings'];
    const tendencyFields = Object.keys(binding.participant.effective.tendencies) as Array<
      keyof SimulationPlayer['tendencies']
    >;
    const tendencies = Object.fromEntries(
      tendencyFields.map((key, field) => [
        key,
        spec[base + BATTLE_PARTICIPANT_SPEC_TENDENCIES + field] ?? 0,
      ]),
    ) as SimulationPlayer['tendencies'];
    const mask = spec[base + BATTLE_PARTICIPANT_SPEC_EVIDENCE_MASK] ?? 0;
    const slotIndex = spec[base + BATTLE_PARTICIPANT_SPEC_SLOT_INDEX] ?? 0;
    const player: SimulationPlayer = {
      playerId: source.playerId,
      ...(source.playerVersionId === null ? {} : { playerVersionId: source.playerVersionId }),
      displayName: source.displayName,
      positions: source.positions,
      heightInches: Math.round(heightInches),
      weightLbs: weightLbs <= 0 ? null : Math.round(weightLbs),
      ratings,
      tendencies,
      ...(source.profile.anchors === undefined ? {} : { anchors: source.profile.anchors }),
      ...(source.profile.reconstructedThreePoint === undefined
        ? {}
        : { reconstructedThreePoint: source.profile.reconstructedThreePoint }),
      overall: source.originalOverall,
    };
    players.push(player);
    bindings.push(binding);
    evidence.set(player, {
      isAuthoritative: (channel) => (mask & (1 << _CHANNELS.indexOf(channel))) !== 0,
    });
    scale.set(player, spec[base + BATTLE_PARTICIPANT_SPEC_REBOUND_SCALE] ?? 1);
    reach.set(player, spec[base + BATTLE_PARTICIPANT_SPEC_REACH_UNITS] ?? 0);
    slots.set(player, slotIndex);
    cursor = base + BATTLE_PARTICIPANT_SPEC_FIELDS;
  }
  const team: SimulationTeam = {
    teamId: teamInput.teamId,
    displayName: teamInput.displayName,
    players: players,
  };
  const keyByPlayer = new Map<SimulationPlayer, string>();
  players.forEach((player, index) => {
    keyByPlayer.set(player, bindings[index]?.participant.instanceId ?? player.playerId);
  });
  const prepared: _PreparedSide = {
    side,
    team,
    prep: prepareTeam(team, input.profile, {
      keyOf: (player) => keyByPlayer.get(player) ?? player.playerId,
      responsibilitySlotOf: (player) => slots.get(player) ?? 0,
      evidenceOf: (player) => evidence.get(player),
      aggregateDivisor: 5,
      rebounderWeightScale: (player) => scale.get(player) ?? 1,
      reboundMeanReach: (player) => reach.get(player) ?? 0,
    }),
    defenseTeam: team,
    defensePrep: undefined as unknown as TeamPrep,
    profile: input.profile,
    evidenceByPlayer: evidence,
    changesEvidence,
  };
  const savedSpec = spec.slice();
  cache.set(cacheKey, {
    spec: savedSpec,
    prepared,
    players,
    evidence,
    scale,
    reach,
    slots,
  });
  return {
    spec: savedSpec,
    prepared,
    players,
    bindings,
    evidence,
    scale,
    reach,
    slots,
  };
}

export function _buildBattleTeamBlock(
  prepared: _PreparedSide,
  books: [_PreparedSideResult, _PreparedSideResult],
  adjusted?: { readonly prep: TeamPrep; readonly pool: SimulationPlayer[] },
  recordTemplate?: (template: _TeamBlockTemplate) => void,
): number[] {
  const team = prepared.team;
  const prep = prepared.prep;
  const defense = books[(1 - prepared.side) as 0 | 1];
  const defensePrep = defense.prepared.prep;
  const shooters = defense.prepared.team.players.length;
  const profile = prepared.profile;
  const changesEvidence = books[0].prepared.changesEvidence || books[1].prepared.changesEvidence;
  const data: number[] = [];
  const append = (values: readonly number[]): void => {
    for (const value of values) data.push(value);
  };
  const table = (value: WeightedPickTable, items: readonly unknown[] = team.players): void => {
    if (_collectPickTables)
      _pendingPickTables.push({ offset: data.length * 8, entry: { items, table: value } });
    data.push(value.total);
    append(value.weights);
  };
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined =>
    books[prepared.side].evidence.get(player);
  const variants = [evidenceOf, () => _ALL_AUTHORITATIVE] as const;
  const variantCount = changesEvidence ? 2 : 1;
  const keyOf = (player: SimulationPlayer): string =>
    books[prepared.side].bindings[team.players.indexOf(player)]?.participant.instanceId ??
    player.playerId;
  encodeTeamPickTables(data, table, prep, team.players, profile);
  const turnoverVariants: number[][] = [];
  for (let variant = 0; variant < variantCount; variant += 1) {
    const values: number[] = [];
    for (const player of team.players) {
      values.push(
        _turnoverProbabilityFor(player, defensePrep.pressure, profile, variants[variant]?.(player)),
      );
    }
    turnoverVariants.push(values);
  }
  const turnoverStart = data.length;
  append(turnoverVariants[0] ?? []);
  append(turnoverVariants[1] ?? turnoverVariants[0] ?? []);
  encodeTeamActionAndShotTables(data, table, prep, team.players, keyOf, 'havoc battle');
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
    append(shotVariants[0]?.[component] ?? []);
  }
  for (let component = 0; component < 7; component += 1) {
    append(shotVariants[1]?.[component] ?? shotVariants[0]?.[component] ?? []);
  }
  for (const player of team.players) data.push(prep.twoPointAnchor.get(keyOf(player)) ?? -1);
  const blockVariants = buildBlockVariants(team.players, variants, variantCount);
  append(blockVariants[0]?.[0] ?? []);
  append(blockVariants[1]?.[0] ?? blockVariants[0]?.[0] ?? []);
  append(blockVariants[0]?.[1] ?? []);
  append(blockVariants[1]?.[1] ?? blockVariants[0]?.[1] ?? []);
  const foulStart = data.length;
  for (const shooter of team.players) {
    for (const defender of defense.prepared.team.players) {
      data.push(...shootingFoulRatesForPair(shooter, defender, profile));
    }
  }
  const assistVariants = buildAssistVariants(
    team.players,
    profile,
    0.5 + (profile.parameters.assistAnchorRating - 50) / 100,
    variants,
    variantCount,
  );
  append(assistVariants[0] ?? []);
  append(assistVariants[1] ?? assistVariants[0] ?? []);
  for (let index = 0; index < team.players.length * 2; index += 1) data.push(0);
  data.push(0);
  if (adjusted === undefined) {
    data.push(0);
    data.push(0);
  } else {
    data.push(1);
    encodeStruckTables(data, table, adjusted.prep, adjusted.pool, team.players, shooters);
  }
  if (recordTemplate !== undefined && adjusted === undefined) {
    recordTemplate({ data: Float64Array.from(data), turnoverStart, foulStart });
  }
  return data;
}

export function _applyTeamBlockTemplateToWasm(
  template: _TeamBlockTemplate,
  prepared: _PreparedSide,
  books: [_PreparedSideResult, _PreparedSideResult],
): Float64Array {
  const team = prepared.team;
  const defense = books[(1 - prepared.side) as 0 | 1];
  const defensePrep = defense.prepared.prep;
  const profile = prepared.profile;
  const changesEvidence = books[0].prepared.changesEvidence || books[1].prepared.changesEvidence;
  const variantCount = changesEvidence ? 2 : 1;
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined =>
    books[prepared.side].evidence.get(player);
  const variants = [evidenceOf, () => _ALL_AUTHORITATIVE] as const;

  const data = _scratch(template.data.length);
  data.set(template.data);
  const players = team.players;
  for (let variant = 0; variant < variantCount; variant += 1) {
    const base = template.turnoverStart + variant * players.length;
    const ev = variants[variant];
    for (let index = 0; index < players.length; index += 1) {
      const player = players[index];
      if (player === undefined) continue;
      data[base + index] = _turnoverProbabilityFor(
        player,
        defensePrep.pressure,
        profile,
        ev?.(player),
      );
    }
  }
  const defenders = defense.prepared.team.players;
  const shooters = defenders.length;
  for (let shooterIndex = 0; shooterIndex < players.length; shooterIndex += 1) {
    const shooter = players[shooterIndex];
    if (shooter === undefined) continue;
    for (let defenderSlot = 0; defenderSlot < shooters; defenderSlot += 1) {
      const defender = defenders[defenderSlot];
      if (defender === undefined) continue;
      const rates = shootingFoulRatesForPair(shooter, defender, profile);
      data.set(rates, template.foulStart + (shooterIndex * shooters + defenderSlot) * 5);
    }
  }
  return data;
}
