import type {
  EraSimulationProfile,
  HavocBattleEvent,
  HavocBattleInput,
  HavocBattleMutationRollup,
  HavocBattleScoringEntry,
  HavocBattleTeamInput,
  HavocHighlight,
  HavocMutationId,
  HavocTeamResult,
  HavocParticipant,
  HavocScoringSource,
  SimulationPlayer,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import {
  HAVOC_MUTATION_IDS,
  POSITIONS,
  REQUIRED_RATING_KEYS,
  havocAuthoritativeChannelSchema,
} from '@hoop-rush/data-contracts';
import { ENGINE_CONSTANTS as C } from '../../../sim/constants.ts';
import { meanTripSeconds, MAX_PERIODS_HARD_CAP } from '../../../sim/clock.ts';
import { HavocSimulationExhaustedError } from './battle-error.ts';
import { nonShootingFoulProbability } from '../../../sim/fouls.ts';
import { prepareTeam, type TeamPrep } from '../../../sim/prepare.ts';
import type { EngineContext } from '../../../sim/kernel.ts';
import type { HavocEvidence } from '../../../sim/havoc-runtime.ts';
import {
  encodeStruckTables,
  encodeTeamActionAndShotTables,
  encodeTeamPickTables,
} from '../../../sim/possession-tables.ts';
import { eraPossEstimatePerTrip, turnoverProbability } from '../../../sim/security.ts';
import {
  DEEP_FOUR_FT_MISS,
  DEEP_FOUR_MAKE_SCALE,
  DEEP_FOUR_SPLIT,
} from '../../../sim/evolution-rules.ts';
import { createRng, type Rng, type WeightedPickTable } from '../../../sim/rng.ts';
import { contestPenalty } from '../../../sim/shooting.ts';
import {
  BATTLE_LEDGER_EVENT,
  BATTLE_LEDGER_EVENT_FIELDS,
  BATTLE_LEDGER_SCORING_FIELDS,
  BATTLE_LEDGER_SCORING_SOURCES,
  type HavocBattleLedger,
  type HavocBattleLedgerParticipant,
} from './battle-ledger.ts';
import { SHOT_ZONES } from '../../../domain/zones.ts';
import { shootingFoulProbability } from '../../../sim/fouls.ts';
import {
  buildAssistVariants,
  buildBlockVariants,
  buildShotVariants,
} from '../../../sim/possession-wasm.ts';
import { POSSESSION_WASM_BYTES } from '../../../sim/wasm/possession-wasm.gen.ts';
import {
  BATTLE_EVENT_FIELDS,
  BATTLE_SCORING_FIELDS,
  BATTLE_PARTICIPANT_RECORD_FIELDS,
  BATTLE_TEAM_RECORD_FIELDS,
  BATTLE_ROLLUP_FIELDS,
  BATTLE_HIGHLIGHT_FIELDS,
  BATTLE_PARTICIPANT_SPEC_FIELDS,
  BATTLE_OUTPUT_HEADER_DOUBLES,
  BATTLE_SCRATCH_DOUBLES,
  BATTLE_MAGIC,
  BATTLE_VERSION,
  POSSESSION_STAT_FIELD_GOAL_MAKES,
  POSSESSION_STAT_FIELD_GOAL_ATTEMPTS,
  POSSESSION_STAT_THREE_MAKES,
  POSSESSION_STAT_THREE_ATTEMPTS,
  POSSESSION_STAT_FREE_THROW_MAKES,
  POSSESSION_STAT_FREE_THROW_ATTEMPTS,
  POSSESSION_STAT_OFFENSIVE_REBOUNDS,
  POSSESSION_STAT_DEFENSIVE_REBOUNDS,
  POSSESSION_STAT_ASSISTS,
  POSSESSION_STAT_STEALS,
  POSSESSION_STAT_BLOCKS,
  POSSESSION_STAT_TURNOVERS,
  POSSESSION_STAT_FOULS,
  POSSESSION_STAT_TEAM_REBOUNDS,
  BATTLE_OUTPUT_TEAM_COUNT,
  BATTLE_OUTPUT_PARTICIPANT_COUNT,
  BATTLE_OUTPUT_ROLLUP_COUNT,
  BATTLE_OUTPUT_HIGHLIGHT_COUNT,
  BATTLE_EVENT_KIND,
  BATTLE_EVENT_SEQUENCE,
  BATTLE_EVENT_GAME_NUMBER,
  BATTLE_EVENT_PERIOD,
  BATTLE_EVENT_CLOCK_SECONDS,
  BATTLE_EVENT_PAYLOAD0,
  BATTLE_EVENT_PAYLOAD1,
  BATTLE_EVENT_PAYLOAD2,
  BATTLE_EVENT_PAYLOAD3,
  BATTLE_EVENT_PAYLOAD4,
  BATTLE_EVENT_PAYLOAD5,
  BATTLE_EVENT_POSSESSION_ID,
  BATTLE_SCORING_SEQUENCE,
  BATTLE_SCORING_GAME_NUMBER,
  BATTLE_SCORING_PERIOD,
  BATTLE_SCORING_CLOCK_SECONDS,
  BATTLE_SCORING_POSSESSION_ID,
  BATTLE_SCORING_SIDE,
  BATTLE_SCORING_KIND,
  BATTLE_SCORING_ACTOR_INDEX,
  BATTLE_SCORING_BENEFICIARY_INDEX,
  BATTLE_SCORING_NOMINAL_POINTS,
  BATTLE_SCORING_POINTS,
  BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE,
  BATTLE_SCORING_ADDEND_COUNT,
  BATTLE_SCORING_MULTIPLIER_COUNT,
  BATTLE_SCORING_OWNER_COUNT,
  BATTLE_SCORING_OWNERS,
  BATTLE_SCORING_ADDENDS,
  BATTLE_SCORING_MULTIPLIERS,
  BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS,
  BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS,
  BATTLE_PARTICIPANT_RECORD_STARTED,
  BATTLE_PARTICIPANT_RECORD_POINTS,
  BATTLE_PARTICIPANT_RECORD_STATS,
  BATTLE_TEAM_RECORD_POINTS,
  BATTLE_TEAM_RECORD_STATS,
  BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS,
  BATTLE_TEAM_RECORD_COURT_SECONDS,
  BATTLE_ROLLUP_RECORD_OWNER_INDEX,
  BATTLE_ROLLUP_RECORD_MUTATION_INDEX,
  BATTLE_ROLLUP_RECORD_SIDE,
  BATTLE_ROLLUP_RECORD_COUNTERS,
  BATTLE_ROLLUP_RECORD_SWAP_SECONDS,
  BATTLE_ROLLUP_RECORD_CAP_SECONDS,
  BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS,
  BATTLE_ROLLUP_COUNTER_TRIGGERS,
  BATTLE_ROLLUP_COUNTER_POINTS_DELTA,
  BATTLE_ROLLUP_COUNTER_FREE_THROWS,
  BATTLE_ROLLUP_COUNTER_TURNOVERS_CANCELLED,
  BATTLE_ROLLUP_COUNTER_EXTRA_EARNED,
  BATTLE_ROLLUP_COUNTER_EXTRA_USED,
  BATTLE_ROLLUP_COUNTER_EXTRA_EXPIRED,
  BATTLE_ROLLUP_COUNTER_SWAP_POINTS,
  BATTLE_ROLLUP_COUNTER_RATING_CHANGES,
  BATTLE_HIGHLIGHT_RECORD_KIND,
  BATTLE_HIGHLIGHT_RECORD_PERIOD,
  BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS,
  BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX,
  BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX,
  BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA,
  BATTLE_PARTICIPANT_SPEC_HEIGHT,
  BATTLE_PARTICIPANT_SPEC_WEIGHT,
  BATTLE_PARTICIPANT_SPEC_RATINGS,
  BATTLE_PARTICIPANT_SPEC_TENDENCIES,
  BATTLE_PARTICIPANT_SPEC_EVIDENCE_MASK,
  BATTLE_PARTICIPANT_SPEC_SLOT_INDEX,
  BATTLE_PARTICIPANT_SPEC_REBOUND_SCALE,
  BATTLE_PARTICIPANT_SPEC_REACH_UNITS,
  BATTLE_SCORING_KIND_NAMES,
  BATTLE_HIGHLIGHT_KIND_NAMES,
  BATTLE_PARTICIPANT_KINDS,
} from '../../../sim/wasm/possession-layout.gen.ts';

const CHANNELS = havocAuthoritativeChannelSchema.options;
const MUTATION_INDEX = new Map<HavocMutationId, number>(
  HAVOC_MUTATION_IDS.map((mutation, index) => [mutation, index]),
);
const ALL_AUTHORITATIVE = { isAuthoritative: () => true } as const;

export interface BattleApronSpec {
  readonly side: 0 | 1;
  readonly payroll: 1 | 2;
  readonly targetInstanceId: string;
  readonly handle: number;
}

export interface BattleKernel {
  memory: WebAssembly.Memory;
  battle_scratch_ptr(): number;
  battle_scratch_capacity(): number;
  battle_string_scratch_ptr(): number;
  battle_string_scratch_capacity(): number;
  battle_create(): number;
  battle_destroy(handle: number): void;
  battle_intern(handle: number, length: number): number;
  battle_init(handle: number, length: number): number;
  battle_participant_count(handle: number): number;
  battle_active_count(handle: number, side: number): number;
  battle_active_index(handle: number, side: number, slot: number): number;
  battle_struck_index(handle: number, side: number): number;
  battle_required_layout(handle: number, side: number): number;
  battle_fill_team_spec(handle: number, side: number): number;
  battle_layout_ptr(handle: number, side: number, struck: number): number;
  battle_install_layout(handle: number, side: number, struck: number, length: number): number;
  battle_tipoff(handle: number): number;
  battle_open(handle: number): number;
  battle_begin_period(handle: number, period: number, seconds: number): number;
  battle_end_period(handle: number): number;
  battle_begin_possession(handle: number, possessionId: number, offense: number): number;
  battle_end_possession(handle: number, offense: number): void;
  battle_boundary(handle: number): number;
  battle_expire_extra(handle: number): void;
  battle_consume_extra(handle: number, side: number): number;
  battle_trip(handle: number, offense: number, seconds: number): number;
  battle_run_segment(
    handle: number,
    offense: number,
    seconds: number,
    first: number,
    possessionId: number,
    resume: number,
  ): number;
  battle_finalize(handle: number, gameSeconds: number): number;
  battle_side_points_scalar(handle: number, side: number): number;
  battle_seconds(handle: number): number;
  battle_output_ptr(): number;
  battle_event_ptr(handle: number): number;
  battle_event_count(handle: number): number;
  battle_scoring_ptr(handle: number): number;
  battle_scoring_count(handle: number): number;
  apron_fact_player_ptr(handle: number, index: number, defender: number): number;
  apron_fact_player_len(handle: number, index: number, defender: number): number;
  apron_create(side: number, payroll: number): number;
  apron_destroy(handle: number): void;
  apron_reset(handle: number, side: number, payroll: number): number;
  apron_begin(handle: number, offense: number): number;
  apron_end(handle: number): void;
  apron_offense_ordinal(handle: number): number;
  apron_defense_ordinal(handle: number): number;
  apron_isolation(handle: number): number;
  apron_strike(handle: number): number;
  apron_interception_chance(handle: number, offense: number): number;
  apron_record_interception(handle: number): number;
  apron_fact_count(handle: number): number;
  apron_fact_kind(handle: number, index: number): number;
  apron_fact_ordinal(handle: number, index: number): number;
}

let compiled: WebAssembly.Module | undefined;
let kernel: BattleKernel | null = null;
let activeExternalRng: Rng | null = null;
let derivedFactory: EngineContext['rngFactory'] | null = null;
let derivedStreams: Rng[] = [];
type PickEntry = { items: readonly unknown[]; table: WeightedPickTable };
let activePickTables = new Map<number, PickEntry>();
let pendingPickTables: Array<{ offset: number; entry: PickEntry }> = [];
let collectPickTables = false;

function memoryView(
  start: number,
  length: number,
  Constructor: Float64ArrayConstructor,
): Float64Array {
  return new Constructor(currentKernel().memory.buffer, start, length);
}

function requiredStream(handle: number): Rng {
  const stream = derivedStreams[handle];
  if (stream === undefined) throw new Error('battle: missing derived RNG stream');
  return stream;
}
function currentKernel(): BattleKernel {
  if (kernel === null) throw new Error('havoc battle: kernel is not initialized');
  return kernel;
}

export function battleKernel(): BattleKernel {
  if (kernel !== null) return kernel;
  compiled ??= new WebAssembly.Module(POSSESSION_WASM_BYTES);
  const instance = new WebAssembly.Instance(compiled, {
    env: {
      derived_create: (pointer: number, length: number) => {
        if (derivedFactory === null) throw new Error('battle: missing derived RNG factory');
        const seed = new TextDecoder().decode(
          new Uint8Array(currentKernel().memory.buffer, pointer, length),
        );
        derivedStreams.push(derivedFactory(seed));
        return derivedStreams.length - 1;
      },
      derived_next_host: (handle: number) => requiredStream(handle).next(),
      derived_int_host: (handle: number, min: number, max: number) =>
        requiredStream(handle).nextInt(min, max),
      derived_pick_host: (handle: number, pointer: number, length: number, total: number) => {
        const weights = Array.from(
          new Float64Array(currentKernel().memory.buffer, pointer, length),
        );
        return requiredStream(handle).weightedPick(
          Array.from({ length }, (_, i) => i),
          { weights, total },
        );
      },
      rng_next: () => {
        if (activeExternalRng === null) throw new Error('havoc battle: missing external RNG');
        return activeExternalRng.next();
      },
      rng_chance: (probability: number) => {
        if (activeExternalRng === null) throw new Error('havoc battle: missing external RNG');
        return activeExternalRng.chance(probability) ? 1 : 0;
      },
      rng_pick: (pointer: number, length: number) => {
        if (activeExternalRng === null) throw new Error('havoc battle: missing external RNG');
        const entry = activePickTables.get(pointer);
        if (entry === undefined || entry.items.length + 1 !== length)
          throw new Error('battle: missing custom RNG pick table');
        const selected = activeExternalRng.weightedPickTable(entry.items, entry.table);
        const index = entry.items.indexOf(selected);
        if (index < 0) throw new Error('battle: custom RNG returned an unknown item');
        return index;
      },
      hook_sync: () => {
        throw new Error('havoc battle: trip hook_sync is not available in the battle kernel');
      },
      hook_full_clock: () => {
        throw new Error('havoc battle: trip hook_full_clock is not available in the battle kernel');
      },
      hook_rebound_clock: () => {
        throw new Error(
          'havoc battle: trip hook_rebound_clock is not available in the battle kernel',
        );
      },
      hook_shot_clock_violation: () => {
        throw new Error(
          'havoc battle: trip hook_shot_clock_violation is not available in the battle kernel',
        );
      },
      hook_cancel_turnover: () => {
        throw new Error(
          'havoc battle: trip hook_cancel_turnover is not available in the battle kernel',
        );
      },
      hook_turnover: () => {
        throw new Error('havoc battle: trip hook_turnover is not available in the battle kernel');
      },
      hook_steal: () => {
        throw new Error('havoc battle: trip hook_steal is not available in the battle kernel');
      },
      hook_shot_plan: () => {
        throw new Error('havoc battle: trip hook_shot_plan is not available in the battle kernel');
      },
      hook_foul: () => {
        throw new Error('havoc battle: trip hook_foul is not available in the battle kernel');
      },
      hook_field_goal: () => {
        throw new Error('havoc battle: trip hook_field_goal is not available in the battle kernel');
      },
      hook_free_throw: () => {
        throw new Error('havoc battle: trip hook_free_throw is not available in the battle kernel');
      },
      hook_assist: () => {
        throw new Error('havoc battle: trip hook_assist is not available in the battle kernel');
      },
      hook_rebound: () => {
        throw new Error('havoc battle: trip hook_rebound is not available in the battle kernel');
      },
      hook_block: () => {
        throw new Error('havoc battle: trip hook_block is not available in the battle kernel');
      },
      hook_pass_intercepted: () => {
        throw new Error(
          'havoc battle: trip hook_pass_intercepted is not available in the battle kernel',
        );
      },
      hook_effects_trip: () => {
        throw new Error(
          'havoc battle: trip hook_effects_trip is not available in the battle kernel',
        );
      },
    },
  });
  kernel = instance.exports as unknown as BattleKernel;
  return kernel;
}

function scratch(length: number): Float64Array {
  return new Float64Array(
    battleKernel().memory.buffer,
    battleKernel().battle_scratch_ptr(),
    length,
  );
}

const encoder = new TextEncoder();
const encodedInternCache = new Map<string, Uint8Array>();
function intern(handle: number, value: string): number {
  let bytes = encodedInternCache.get(value);
  if (bytes === undefined) {
    bytes = encoder.encode(value);
    if (encodedInternCache.size < 4096) encodedInternCache.set(value, bytes);
  }
  const capacity = battleKernel().battle_string_scratch_capacity();
  if (bytes.length > capacity) throw new Error('havoc battle: string table overflow');
  new Uint8Array(
    battleKernel().memory.buffer,
    battleKernel().battle_string_scratch_ptr(),
    bytes.length,
  ).set(bytes);
  const index = battleKernel().battle_intern(handle, bytes.length);
  if (index < 0) throw new Error('havoc battle: failed to intern a string');
  return index;
}

function channelMask(channels: readonly string[]): number {
  let mask = 0;
  for (const [index, channel] of CHANNELS.entries()) {
    if (channels.includes(channel)) mask |= 1 << index;
  }
  return mask;
}

function mutationBits(participant: HavocParticipant): {
  mask: number;
  order: [number, number, number];
} {
  let mask = 0;
  const order: [number, number, number] = [0, 0, 0];
  participant.mutationPackage.forEach((entry, index) => {
    const mutation = MUTATION_INDEX.get(entry.mutationId);
    if (mutation === undefined) return;
    mask += 2 ** mutation;
    if (index < 3) order[index] = mutation + 1;
  });
  return { mask, order };
}

interface ParticipantBinding {
  readonly participant: HavocParticipant;
  readonly team: HavocBattleTeamInput;
  readonly side: 0 | 1;
  readonly index: number;
}

function battleParticipants(input: HavocBattleInput): ParticipantBinding[] {
  const bindings: ParticipantBinding[] = [];
  for (const side of [0, 1] as const) {
    const team = side === 0 ? input.home : input.away;
    for (const participant of [...team.starters, ...team.replacements, ...team.clones]) {
      bindings.push({ participant, team, side, index: bindings.length });
    }
  }
  return bindings;
}

interface BattleInit {
  readonly handle: number;
  readonly bindings: ParticipantBinding[];
}

function initializeBattle(
  input: HavocBattleInput,
  context: EngineContext,
  apronSpecs: readonly BattleApronSpec[],
): BattleInit {
  const handle = battleKernel().battle_create();
  if (handle === 0) throw new Error('havoc battle: failed to create kernel state');
  try {
    const bindings = battleParticipants(input);
    const indexOfInstance = new Map(
      bindings.map((binding) => [binding.participant.instanceId, binding.index]),
    );
    const seed = intern(handle, input.seed);
    const ids = bindings.map((binding) => ({
      instance: intern(handle, binding.participant.instanceId),
      player: intern(handle, binding.participant.source.playerId),
      version:
        binding.participant.source.playerVersionId === null
          ? -1
          : intern(handle, binding.participant.source.playerVersionId),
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
      const mutations = mutationBits(participant);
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
      values.push(channelMask(participant.effective.authoritativeChannels));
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
    const target = scratch(values.length);
    target.set(values);
    const status = battleKernel().battle_init(handle, values.length);
    if (status !== 0) throw new Error(`havoc battle: kernel init failed (${String(status)})`);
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
  const eraPoss = eraPossEstimatePerTrip(profile) ?? 1;
  const fields = [
    meanTripSeconds(profile),
    eraPoss,
    0.5 + (profile.parameters.assistAnchorRating - 50) / 100,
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
    0,
    0,
    profile.parameters.offensiveReboundRate,
    C.offensiveReboundScale,
    C.offensiveReboundRange,
    C.offensiveReboundRimBonus,
    C.offensiveReboundPerimeterPenalty,
    DEEP_FOUR_SPLIT,
    DEEP_FOUR_MAKE_SCALE,
    DEEP_FOUR_FT_MISS,
  ];
  constantFieldsCache.set(profile, fields);
  return fields;
}

interface PreparedSide {
  readonly side: 0 | 1;
  readonly team: SimulationTeam;
  readonly prep: TeamPrep;
  defenseTeam: SimulationTeam;
  defensePrep: TeamPrep;
  readonly profile: EraSimulationProfile;
  readonly evidenceByPlayer: Map<SimulationPlayer, HavocEvidence | undefined>;
  readonly changesEvidence: boolean;
}

/**
 * A team's battle layout block. Every number outside the turnover and
 * shooting-foul regions is derived from the team alone, so one template serves
 * every opponent: the fast path copies it and rewrites those two regions.
 *
 * Verified against the live layout: varying the opponent's ratings changes
 * exactly those two cell ranges and nothing else.
 */
interface TeamBlockTemplate {
  readonly data: Float64Array;
  readonly turnoverStart: number;
  readonly foulStart: number;
}

const battleFoulCache = new WeakMap<
  EraSimulationProfile,
  WeakMap<SimulationPlayer, WeakMap<SimulationPlayer, Float64Array>>
>();

function battleShootingFoulRates(
  shooter: SimulationPlayer,
  defender: SimulationPlayer,
  profile: EraSimulationProfile,
): Float64Array {
  let byShooter = battleFoulCache.get(profile);
  if (byShooter === undefined) {
    byShooter = new WeakMap();
    battleFoulCache.set(profile, byShooter);
  }
  let byDefender = byShooter.get(shooter);
  if (byDefender === undefined) {
    byDefender = new WeakMap();
    byShooter.set(shooter, byDefender);
  }
  let rates = byDefender.get(defender);
  if (rates === undefined) {
    rates = new Float64Array(SHOT_ZONES.length);
    for (let z = 0; z < SHOT_ZONES.length; z += 1) {
      const zone = SHOT_ZONES[z];
      if (zone !== undefined) rates[z] = shootingFoulProbability(shooter, defender, zone, profile);
    }
    byDefender.set(defender, rates);
  }
  return rates;
}

/**
 * Content key for a prepared side. It hashes the values that actually feed the
 * layout block: the kernel spec (height, weight, ratings, tendencies, evidence
 * mask, slot, scale, reach) plus allocation inputs, shooting anchors, and reconstructed
 * three-point data, which live only on the simulation players. Teams whose
 * playoff performance adjustments change anchors therefore key differently.
 */
function preparedSideKey(side: PreparedSideResult): string {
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

/**
 * Block templates keyed by the owning side's content plus the layout shape.
 * The two opponent-dependent regions are rewritten on every use, so the stored
 * copy of those regions is never read; that is why the opponent is not part of
 * the key. `changesEvidence` and the opposing roster size do change team-local
 * values and the region offsets, so they are.
 */
const TEAM_BLOCK_TEMPLATE_CACHE_LIMIT = 512;
const teamBlockTemplates = new Map<string, TeamBlockTemplate>();

function readTeamBlockTemplate(key: string): TeamBlockTemplate | undefined {
  return teamBlockTemplates.get(key);
}

function storeTeamBlockTemplate(key: string, template: TeamBlockTemplate): void {
  if (teamBlockTemplates.size >= TEAM_BLOCK_TEMPLATE_CACHE_LIMIT) {
    teamBlockTemplates.delete(teamBlockTemplates.keys().next().value as string);
  }
  teamBlockTemplates.set(key, template);
}

interface PreparedSideCore {
  readonly spec: Float64Array;
  readonly prepared: PreparedSide;
  readonly players: SimulationPlayer[];
  readonly evidence: Map<SimulationPlayer, HavocEvidence>;
  readonly scale: Map<SimulationPlayer, number>;
  readonly reach: Map<SimulationPlayer, number>;
  readonly slots: Map<SimulationPlayer, number>;
}

interface PreparedSideResult extends PreparedSideCore {
  readonly bindings: ParticipantBinding[];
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

function preparedSideChangesEvidence(input: HavocBattleInput): boolean {
  return input.home.starters
    .concat(input.away.starters)
    .some((participant) =>
      participant.mutationPackage.some((entry) => entry.mutationId === 'basketball-darwinism'),
    );
}

function bindingsFromSpec(
  allBindings: readonly ParticipantBinding[],
  spec: Float64Array,
  count: number,
): ParticipantBinding[] {
  const bindings: ParticipantBinding[] = [];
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

function preparedSide(
  input: HavocBattleInput,
  handle: number,
  side: 0 | 1,
  allBindings: readonly ParticipantBinding[],
  previous: PreparedSideResult | undefined,
  changesEvidence: boolean,
): PreparedSideResult {
  const count = battleKernel().battle_active_count(handle, side);
  const length = battleKernel().battle_fill_team_spec(handle, side);
  const spec = scratch(length);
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
    const prepared: PreparedSide = {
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
  const bindings: ParticipantBinding[] = [];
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
      isAuthoritative: (channel) => (mask & (1 << CHANNELS.indexOf(channel))) !== 0,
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
  const prepared: PreparedSide = {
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

function buildBattleTeamBlock(
  prepared: PreparedSide,
  books: [PreparedSideResult, PreparedSideResult],
  adjusted?: { readonly prep: TeamPrep; readonly pool: SimulationPlayer[] },
  recordTemplate?: (template: TeamBlockTemplate) => void,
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
    if (collectPickTables)
      pendingPickTables.push({ offset: data.length * 8, entry: { items, table: value } });
    data.push(value.total);
    append(value.weights);
  };
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined =>
    books[prepared.side].evidence.get(player);
  const variants = [evidenceOf, () => ALL_AUTHORITATIVE] as const;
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
        turnoverProbabilityFor(player, defensePrep.pressure, profile, variants[variant]?.(player)),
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
      for (const zone of SHOT_ZONES) {
        data.push(shootingFoulProbability(shooter, defender, zone, profile));
      }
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

/**
 * Fast path for a cached template: copy the team's numbers into Wasm scratch
 * and rewrite the two regions that depend on the opponent. Produces exactly
 * what `buildBattleTeamBlock` would have built, with zero heap allocation.
 */
function applyTeamBlockTemplateToWasm(
  template: TeamBlockTemplate,
  prepared: PreparedSide,
  books: [PreparedSideResult, PreparedSideResult],
): Float64Array {
  const team = prepared.team;
  const defense = books[(1 - prepared.side) as 0 | 1];
  const defensePrep = defense.prepared.prep;
  const profile = prepared.profile;
  const changesEvidence = books[0].prepared.changesEvidence || books[1].prepared.changesEvidence;
  const variantCount = changesEvidence ? 2 : 1;
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined =>
    books[prepared.side].evidence.get(player);
  const variants = [evidenceOf, () => ALL_AUTHORITATIVE] as const;

  const data = scratch(template.data.length);
  data.set(template.data);
  const players = team.players;
  for (let variant = 0; variant < variantCount; variant += 1) {
    const base = template.turnoverStart + variant * players.length;
    const ev = variants[variant];
    for (let index = 0; index < players.length; index += 1) {
      const player = players[index];
      if (player === undefined) continue;
      data[base + index] = turnoverProbabilityFor(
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
      const rates = battleShootingFoulRates(shooter, defender, profile);
      data.set(rates, template.foulStart + (shooterIndex * shooters + defenderSlot) * 5);
    }
  }
  return data;
}

function turnoverProbabilityFor(
  player: SimulationPlayer,
  pressure: number,
  profile: EraSimulationProfile,
  evidence: HavocEvidence | undefined,
): number {
  return turnoverProbability(
    player,
    pressure,
    eraPossEstimatePerTrip(profile) ?? 1,
    profile,
    0,
    0,
    evidence,
  );
}
function sideName(side: number): 'home' | 'away' {
  return side === 0 ? 'home' : 'away';
}

function shotZoneName(zone: number): (typeof SHOT_ZONES)[number] {
  return SHOT_ZONES[zone] ?? 'rim';
}

function shotKindName(kind: number): 'layup' | 'dunk' | 'jumper' {
  return kind === 2 ? 'dunk' : kind === 1 ? 'layup' : 'jumper';
}

function scoringSourceName(source: number): HavocScoringSource {
  return BATTLE_LEDGER_SCORING_SOURCES[source] ?? 'roulette';
}

function decodeEvents(handle: number, bindings: readonly ParticipantBinding[]): HavocBattleEvent[] {
  const count = battleKernel().battle_event_count(handle);
  const pointer = battleKernel().battle_event_ptr(handle);
  const records = memoryView(pointer, count * BATTLE_EVENT_FIELDS, Float64Array);
  const instance = (index: number): string => {
    const binding = bindings[index];
    return binding?.participant.instanceId ?? '';
  };
  const side = (value: number): 'home' | 'away' => sideName(value);
  const events: HavocBattleEvent[] = [];
  for (let record = 0; record < count; record += 1) {
    const base = record * BATTLE_EVENT_FIELDS;
    const value = (field: number): number => records[base + field] ?? 0;
    const kind = value(BATTLE_EVENT_KIND);
    const common = {
      sequence: value(BATTLE_EVENT_SEQUENCE),
      gameNumber: value(BATTLE_EVENT_GAME_NUMBER),
      period: value(BATTLE_EVENT_PERIOD),
      clockSeconds: value(BATTLE_EVENT_CLOCK_SECONDS),
    };
    let event: HavocBattleEvent;
    switch (kind) {
      case BATTLE_LEDGER_EVENT.periodStart:
        event = { ...common, kind: 'period-start' };
        break;
      case BATTLE_LEDGER_EVENT.periodEnd:
        event = {
          ...common,
          kind: 'period-end',
          homeScore: value(BATTLE_EVENT_PAYLOAD0),
          awayScore: value(BATTLE_EVENT_PAYLOAD1),
        };
        break;
      case BATTLE_LEDGER_EVENT.possessionStart:
        event = {
          ...common,
          kind: 'possession-start',
          possessionId: value(BATTLE_EVENT_PAYLOAD0),
          offenseSide: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.shotAttempt:
        event = {
          ...common,
          kind: 'shot-attempt',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          zone: shotZoneName(value(BATTLE_EVENT_PAYLOAD2)),
          shotKind: shotKindName(value(BATTLE_EVENT_PAYLOAD3)),
          made: value(BATTLE_EVENT_PAYLOAD4) !== 0,
          nominalPoints: value(BATTLE_EVENT_PAYLOAD5) === 3 ? 3 : 2,
        };
        break;
      case BATTLE_LEDGER_EVENT.freeThrowAttempt:
        event = {
          ...common,
          kind: 'free-throw-attempt',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          made: value(BATTLE_EVENT_PAYLOAD2) !== 0,
          bonus: value(BATTLE_EVENT_PAYLOAD3) !== 0,
        };
        break;
      case BATTLE_LEDGER_EVENT.rebound:
        event = {
          ...common,
          kind: 'rebound',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          offensive: value(BATTLE_EVENT_PAYLOAD2) !== 0,
        };
        break;
      case BATTLE_LEDGER_EVENT.assist:
        event = {
          ...common,
          kind: 'assist',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          assisterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          scorerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
        };
        break;
      case BATTLE_LEDGER_EVENT.steal:
        event = {
          ...common,
          kind: 'steal',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          stealerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.block:
        event = {
          ...common,
          kind: 'block',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          blockerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
        };
        break;
      case BATTLE_LEDGER_EVENT.turnover:
        event = {
          ...common,
          kind: 'turnover',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.turnoverCancelled:
        event = {
          ...common,
          kind: 'turnover-cancelled',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          originalSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.foul:
        event = {
          ...common,
          kind: 'foul',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          foulerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          shooting: value(BATTLE_EVENT_PAYLOAD2) !== 0,
          shooterInstanceId:
            value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : instance(value(BATTLE_EVENT_PAYLOAD3)),
          freeThrowsAwarded: value(BATTLE_EVENT_PAYLOAD4),
          technicalFreeThrows: value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.substitution:
        event = {
          ...common,
          kind: 'substitution',
          outInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          inInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          reason: 'foul-out',
        };
        break;
      case BATTLE_LEDGER_EVENT.shotClockViolation:
        event = {
          ...common,
          kind: 'shot-clock-violation',
          possessionId: value(BATTLE_EVENT_PAYLOAD0),
          offenseSide: side(value(BATTLE_EVENT_PAYLOAD1)),
          limitSeconds: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.extraPossession:
        event = {
          ...common,
          kind: 'extra-possession',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'queued'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'started'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          possessionId: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.clone:
        event = {
          ...common,
          kind: 'clone',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'entered' : 'exited',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          cloneInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
          reason:
            value(BATTLE_EVENT_PAYLOAD4) < 0
              ? null
              : value(BATTLE_EVENT_PAYLOAD4) === 0
                ? 'owner-exited'
                : 'fouled-out',
        };
        break;
      case BATTLE_LEDGER_EVENT.timeLord:
        event = {
          ...common,
          kind: 'time-lord',
          side: side(value(BATTLE_EVENT_PAYLOAD0)),
          fullSeconds: value(BATTLE_EVENT_PAYLOAD1),
          reboundSeconds: value(BATTLE_EVENT_PAYLOAD2),
          source: value(BATTLE_EVENT_PAYLOAD3) === 0 ? 'tipoff' : 'owner-exit',
        };
        break;
      case BATTLE_LEDGER_EVENT.bodySnatcher:
        event = {
          ...common,
          kind: 'body-snatcher',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'ended',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          targetInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
        };
        break;
      case BATTLE_LEDGER_EVENT.greatEqualizer: {
        const capped = Array.from({ length: value(BATTLE_EVENT_PAYLOAD2) }, (_v, index) =>
          instance(value(BATTLE_EVENT_PAYLOAD3 + index)),
        );
        event = {
          ...common,
          kind: 'great-equalizer',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'updated',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          cappedInstanceIds: capped,
        };
        break;
      }
      case BATTLE_LEDGER_EVENT.fourPointDunk:
        event = {
          ...common,
          kind: 'four-point-dunk',
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.goldenAssist:
        event = {
          ...common,
          kind: 'golden-assist',
          assisterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.heatCheck:
        event = {
          ...common,
          kind: 'heat-check',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.putback:
        event = {
          ...common,
          kind: 'putback',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'lost',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          reboundSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.andOneBonus:
        event = {
          ...common,
          kind: 'and-one-bonus',
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          bonusFreeThrows: value(BATTLE_EVENT_PAYLOAD3) === 2 ? 2 : 1,
        };
        break;
      case BATTLE_LEDGER_EVENT.doubleOrNothingFoul:
        event = {
          ...common,
          kind: 'double-or-nothing-foul',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          freeThrowsGranted: 1,
        };
        break;
      case BATTLE_LEDGER_EVENT.possessionRefund:
        event = {
          ...common,
          kind: 'possession-refund',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          turnoverSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.reboundLoop:
        event = {
          ...common,
          kind: 'rebound-loop',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          reboundOrdinal: value(BATTLE_EVENT_PAYLOAD2),
          granted: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.bounty:
        event = {
          ...common,
          kind: 'bounty',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          blockedInstanceId:
            value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : instance(value(BATTLE_EVENT_PAYLOAD3)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.foulRelief:
        event = {
          ...common,
          kind: 'foul-relief',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          chargedFoulsAfter: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.roulette:
        event = {
          ...common,
          kind: 'roulette',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          attemptOrdinal: value(BATTLE_EVENT_PAYLOAD2),
          rolled: value(BATTLE_EVENT_PAYLOAD3),
          nominal: value(BATTLE_EVENT_PAYLOAD4) === 3 ? 3 : 2,
          scoringSequence: value(BATTLE_EVENT_PAYLOAD5) < 0 ? null : value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.buzzerBandit:
        event = {
          ...common,
          kind: 'buzzer-bandit',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'doubled' : 'penalized',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
          shotClockTenths: value(BATTLE_EVENT_PAYLOAD4),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD5) < 0 ? null : value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.charityCasino:
        event = {
          ...common,
          kind: 'charity-casino',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'made' : 'missed',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
          bonusSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.fusionDance:
        event = {
          ...common,
          kind: 'fusion-dance',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'ended',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          donorInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
        };
        break;
      case BATTLE_LEDGER_EVENT.darwinism:
        event = {
          ...common,
          kind: 'darwinism',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          shooterDecayAfter: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.coldBlooded:
        event = {
          ...common,
          kind: 'cold-blooded',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : value(BATTLE_EVENT_PAYLOAD0) === 2
                  ? 'reset'
                  : 'penalty',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          missStreak: value(BATTLE_EVENT_PAYLOAD3),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.tripleThreat:
        event = {
          ...common,
          kind: 'triple-threat',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'progress'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'earned'
                : value(BATTLE_EVENT_PAYLOAD0) === 2
                  ? 'consumed'
                  : 'reset',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          shotClass:
            value(BATTLE_EVENT_PAYLOAD3) < 0
              ? null
              : value(BATTLE_EVENT_PAYLOAD3) === 0
                ? 'rim'
                : value(BATTLE_EVENT_PAYLOAD3) === 1
                  ? 'midrange'
                  : 'three',
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.oopsAllCenters: {
        const resized = Array.from({ length: value(BATTLE_EVENT_PAYLOAD3) }, (_v, index) =>
          instance(value(BATTLE_EVENT_PAYLOAD4 + index)),
        );
        event = {
          ...common,
          kind: 'oops-all-centers',
          outcome: 'applied',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          resizedInstanceIds: resized,
        };
        break;
      }
      case BATTLE_LEDGER_EVENT.hostileTakeover:
        event = {
          ...common,
          kind: 'hostile-takeover',
          outcome: 'applied',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          fromInstanceId: instance(value(BATTLE_EVENT_PAYLOAD3)),
          toInstanceId: instance(value(BATTLE_EVENT_PAYLOAD4)),
        };
        break;
      case BATTLE_LEDGER_EVENT.gameEnd:
        event = {
          ...common,
          kind: 'game-end',
          homeScore: value(BATTLE_EVENT_PAYLOAD0),
          awayScore: value(BATTLE_EVENT_PAYLOAD1),
          winner: value(BATTLE_EVENT_PAYLOAD2) === 0 ? 'home' : 'away',
        };
        break;
      default:
        throw new Error(`havoc battle: unknown event kind ${String(kind)}`);
    }
    events.push(event);
  }
  return events;
}

function decodeScoring(
  handle: number,
  bindings: readonly ParticipantBinding[],
): HavocBattleScoringEntry[] {
  const count = battleKernel().battle_scoring_count(handle);
  const pointer = battleKernel().battle_scoring_ptr(handle);
  const records = memoryView(pointer, count * BATTLE_SCORING_FIELDS, Float64Array);
  const instance = (index: number): string => bindings[index]?.participant.instanceId ?? '';
  const entries: HavocBattleScoringEntry[] = [];
  for (let record = 0; record < count; record += 1) {
    const base = record * BATTLE_SCORING_FIELDS;
    const value = (field: number): number => records[base + field] ?? 0;
    const kinds = BATTLE_SCORING_KIND_NAMES;
    const addends = Array.from({ length: value(BATTLE_SCORING_ADDEND_COUNT) }, (_v, index) => ({
      source: scoringSourceName(value(BATTLE_SCORING_ADDENDS + index * 2)),
      points: value(BATTLE_SCORING_ADDENDS + 1 + index * 2),
    }));
    const multipliers: HavocBattleScoringEntry['multipliers'] = Array.from(
      { length: value(BATTLE_SCORING_MULTIPLIER_COUNT) },
      (_v, index) => ({
        source: scoringSourceName(value(BATTLE_SCORING_MULTIPLIERS + index * 2)),
        factor: value(BATTLE_SCORING_MULTIPLIERS + 1 + index * 2) === 3 ? 3 : 2,
      }),
    );
    const owners = Array.from({ length: value(BATTLE_SCORING_OWNER_COUNT) }, (_v, index) =>
      instance(value(BATTLE_SCORING_OWNERS + index)),
    );
    entries.push({
      sequence: value(BATTLE_SCORING_SEQUENCE),
      gameNumber: value(BATTLE_SCORING_GAME_NUMBER),
      period: value(BATTLE_SCORING_PERIOD),
      clockSeconds: value(BATTLE_SCORING_CLOCK_SECONDS),
      possessionId: value(BATTLE_SCORING_POSSESSION_ID),
      side: sideName(value(BATTLE_SCORING_SIDE)),
      kind: kinds[value(BATTLE_SCORING_KIND)] ?? 'adjustment',
      actorInstanceId: instance(value(BATTLE_SCORING_ACTOR_INDEX)),
      beneficiaryInstanceId:
        value(BATTLE_SCORING_BENEFICIARY_INDEX) < 0
          ? null
          : instance(value(BATTLE_SCORING_BENEFICIARY_INDEX)),
      nominalPoints: value(BATTLE_SCORING_NOMINAL_POINTS),
      addends,
      multipliers,
      points: value(BATTLE_SCORING_POINTS),
      owners,
      originalEventSequence:
        value(BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE) < 0
          ? null
          : value(BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE),
    });
  }
  return entries;
}

interface BattleCoreOutput {
  readonly home: HavocTeamResult;
  readonly away: HavocTeamResult;
  readonly rollups: HavocBattleMutationRollup[];
  readonly highlights: HavocHighlight[];
  readonly overtimePeriods: number;
}

interface BattleRawOutput extends BattleCoreOutput {
  readonly events: HavocBattleEvent[];
  readonly scoring: HavocBattleScoringEntry[];
}

export interface BattleLedgerOutput extends BattleCoreOutput {
  readonly ledger: HavocBattleLedger;
}

function decodeTeam(
  input: HavocBattleInput,
  bindings: readonly ParticipantBinding[],
  side: 0 | 1,
  teamRecord: Float64Array,
  participantRecords: Float64Array,
  periods: number[][],
): HavocTeamResult {
  const value = (field: number): number => teamRecord[field] ?? 0;
  const stats = (field: number): number => value(BATTLE_TEAM_RECORD_STATS + field);
  const points = value(BATTLE_TEAM_RECORD_POINTS);
  const fgm = stats(POSSESSION_STAT_FIELD_GOAL_MAKES);
  const fga = stats(POSSESSION_STAT_FIELD_GOAL_ATTEMPTS);
  const tpm = stats(POSSESSION_STAT_THREE_MAKES);
  const tpa = stats(POSSESSION_STAT_THREE_ATTEMPTS);
  const ftm = stats(POSSESSION_STAT_FREE_THROW_MAKES);
  const fta = stats(POSSESSION_STAT_FREE_THROW_ATTEMPTS);
  const nominal = (fgm - tpm) * 2 + tpm * 3 + ftm;
  const teamInput = side === 0 ? input.home : input.away;
  const lines = [];
  for (
    let record = 0;
    record < participantRecords.length / BATTLE_PARTICIPANT_RECORD_FIELDS;
    record += 1
  ) {
    const base = record * BATTLE_PARTICIPANT_RECORD_FIELDS;
    const participant = bindings[record]?.participant;
    if (participant === undefined || bindings[record]?.side !== side) continue;
    if ((participantRecords[base + BATTLE_PARTICIPANT_RECORD_STARTED] ?? 0) === 0) continue;
    const stat = (field: number): number =>
      participantRecords[base + BATTLE_PARTICIPANT_RECORD_STATS + field] ?? 0;
    const playerPoints = participantRecords[base + BATTLE_PARTICIPANT_RECORD_POINTS] ?? 0;
    const playerFgm = stat(POSSESSION_STAT_FIELD_GOAL_MAKES);
    const playerTpm = stat(POSSESSION_STAT_THREE_MAKES);
    const playerFtm = stat(POSSESSION_STAT_FREE_THROW_MAKES);
    const playerNominal = (playerFgm - playerTpm) * 2 + playerTpm * 3 + playerFtm;
    const secondsPlayed = participantRecords[base + BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS] ?? 0;
    lines.push({
      instanceId: participant.instanceId,
      kind: participant.kind,
      slot: participant.slot,
      ownerInstanceId: participant.ownerInstanceId,
      sourcePlayerId: participant.source.playerId,
      sourcePlayerVersionId: participant.source.playerVersionId,
      displayName: participant.source.displayName,
      secondsPlayed,
      minutes: Math.round(secondsPlayed / 60),
      points: playerPoints,
      fieldGoals: { made: playerFgm, attempted: stat(POSSESSION_STAT_FIELD_GOAL_ATTEMPTS) },
      threes: { made: playerTpm, attempted: stat(POSSESSION_STAT_THREE_ATTEMPTS) },
      freeThrows: {
        made: stat(POSSESSION_STAT_FREE_THROW_MAKES),
        attempted: stat(POSSESSION_STAT_FREE_THROW_ATTEMPTS),
      },
      rebounds: {
        total: stat(POSSESSION_STAT_OFFENSIVE_REBOUNDS) + stat(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
        offensive: stat(POSSESSION_STAT_OFFENSIVE_REBOUNDS),
        defensive: stat(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
      },
      assists: stat(POSSESSION_STAT_ASSISTS),
      steals: stat(POSSESSION_STAT_STEALS),
      blocks: stat(POSSESSION_STAT_BLOCKS),
      turnovers: stat(POSSESSION_STAT_TURNOVERS),
      fouls: stat(POSSESSION_STAT_FOULS),
      chargedFouls: participantRecords[base + BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS] ?? 0,
      adjustments: playerPoints - playerNominal,
    });
  }
  return {
    side: side === 0 ? 'home' : 'away',
    teamId: teamInput.teamId,
    displayName: teamInput.displayName,
    points,
    fieldGoals: { made: fgm, attempted: fga },
    threes: { made: tpm, attempted: tpa },
    freeThrows: { made: ftm, attempted: fta },
    rebounds: {
      total:
        stats(POSSESSION_STAT_OFFENSIVE_REBOUNDS) +
        stats(POSSESSION_STAT_DEFENSIVE_REBOUNDS) +
        stats(POSSESSION_STAT_TEAM_REBOUNDS),
      offensive: stats(POSSESSION_STAT_OFFENSIVE_REBOUNDS),
      defensive: stats(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
      team: stats(POSSESSION_STAT_TEAM_REBOUNDS),
    },
    assists: stats(POSSESSION_STAT_ASSISTS),
    steals: stats(POSSESSION_STAT_STEALS),
    blocks: stats(POSSESSION_STAT_BLOCKS),
    turnovers: stats(POSSESSION_STAT_TURNOVERS),
    fouls: stats(POSSESSION_STAT_FOULS),
    adjustments: points - nominal,
    teamBonusPoints: value(BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS),
    periods: periods[side] ?? [],
    courtSeconds: value(BATTLE_TEAM_RECORD_COURT_SECONDS),
    participants: lines,
  };
}

function decodeCoreOutput(
  input: HavocBattleInput,
  bindings: readonly ParticipantBinding[],
  overtimePeriods: number,
): BattleCoreOutput {
  const pointer = battleKernel().battle_output_ptr();
  const output = memoryView(pointer, BATTLE_SCRATCH_DOUBLES, Float64Array);
  const header = (field: number): number => output[field] ?? 0;
  const teamCount = header(BATTLE_OUTPUT_TEAM_COUNT);
  const participantCount = header(BATTLE_OUTPUT_PARTICIPANT_COUNT);
  const rollupCount = header(BATTLE_OUTPUT_ROLLUP_COUNT);
  const highlightCount = header(BATTLE_OUTPUT_HIGHLIGHT_COUNT);
  let cursor = BATTLE_OUTPUT_HEADER_DOUBLES;
  const teamRecords = output.subarray(cursor, cursor + teamCount * BATTLE_TEAM_RECORD_FIELDS);
  cursor += teamCount * BATTLE_TEAM_RECORD_FIELDS;
  const participantRecords = output.subarray(
    cursor,
    cursor + participantCount * BATTLE_PARTICIPANT_RECORD_FIELDS,
  );
  cursor += participantCount * BATTLE_PARTICIPANT_RECORD_FIELDS;
  const rollupRecords = output.subarray(cursor, cursor + rollupCount * BATTLE_ROLLUP_FIELDS);
  cursor += rollupCount * BATTLE_ROLLUP_FIELDS;
  const highlightRecords = output.subarray(
    cursor,
    cursor + highlightCount * BATTLE_HIGHLIGHT_FIELDS,
  );
  cursor += highlightCount * BATTLE_HIGHLIGHT_FIELDS;
  const periods: number[][] = [[], []];
  for (let side = 0; side < 2; side += 1) {
    const sideIndex = output[cursor] ?? 0;
    cursor += 1;
    const count = output[cursor] ?? 0;
    cursor += 1;
    const values = Array.from({ length: count }, (_value, index) => output[cursor + index] ?? 0);
    cursor += count;
    periods[sideIndex === 0 ? 0 : 1] = values;
  }
  const rollups: HavocBattleMutationRollup[] = [];
  for (let record = 0; record < rollupCount; record += 1) {
    const base = record * BATTLE_ROLLUP_FIELDS;
    const value = (field: number): number => rollupRecords[base + field] ?? 0;
    const owner = bindings[value(BATTLE_ROLLUP_RECORD_OWNER_INDEX)]?.participant;
    if (owner === undefined) continue;
    rollups.push({
      ownerInstanceId: owner.instanceId,
      mutationId: HAVOC_MUTATION_IDS[value(BATTLE_ROLLUP_RECORD_MUTATION_INDEX)] ?? 'growth-spurt',
      side: sideName(value(BATTLE_ROLLUP_RECORD_SIDE)),
      triggers: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_TRIGGERS),
      pointsDelta: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_POINTS_DELTA),
      freeThrowsGranted: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_FREE_THROWS),
      turnoversCancelled: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_TURNOVERS_CANCELLED,
      ),
      extraPossessionsEarned: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_EARNED,
      ),
      extraPossessionsUsed: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_USED),
      extraPossessionsExpired: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_EXPIRED,
      ),
      swapPoints: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_SWAP_POINTS),
      swapSeconds: value(BATTLE_ROLLUP_RECORD_SWAP_SECONDS),
      capSeconds: value(BATTLE_ROLLUP_RECORD_CAP_SECONDS),
      activeSeconds: value(BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS),
      ratingChanges: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_RATING_CHANGES),
    });
  }
  const highlightKinds = BATTLE_HIGHLIGHT_KIND_NAMES;
  const highlights: HavocHighlight[] = [];
  for (let record = 0; record < highlightCount; record += 1) {
    const base = record * BATTLE_HIGHLIGHT_FIELDS;
    const value = (field: number): number => highlightRecords[base + field] ?? 0;
    highlights.push({
      kind: highlightKinds[value(BATTLE_HIGHLIGHT_RECORD_KIND)] ?? 'mutation',
      period: value(BATTLE_HIGHLIGHT_RECORD_PERIOD),
      clockSeconds: value(BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS),
      instanceId:
        value(BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX) < 0
          ? null
          : (bindings[value(BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX)]?.participant.instanceId ??
            null),
      mutationId:
        value(BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX) < 0
          ? null
          : (HAVOC_MUTATION_IDS[value(BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX)] ?? null),
      pointsDelta: value(BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA),
    });
  }
  const homeRecord = teamRecords.subarray(0, BATTLE_TEAM_RECORD_FIELDS);
  const awayRecord = teamRecords.subarray(BATTLE_TEAM_RECORD_FIELDS, BATTLE_TEAM_RECORD_FIELDS * 2);
  return {
    home: decodeTeam(input, bindings, 0, homeRecord, participantRecords, periods),
    away: decodeTeam(input, bindings, 1, awayRecord, participantRecords, periods),
    rollups,
    highlights,
    overtimePeriods,
  };
}

function decodeOutput(
  input: HavocBattleInput,
  handle: number,
  bindings: readonly ParticipantBinding[],
  overtimePeriods: number,
): BattleRawOutput {
  return {
    ...decodeCoreOutput(input, bindings, overtimePeriods),
    events: decodeEvents(handle, bindings),
    scoring: decodeScoring(handle, bindings),
  };
}

function ledgerParticipants(
  bindings: readonly ParticipantBinding[],
): HavocBattleLedgerParticipant[] {
  return bindings.map((binding) => ({
    instanceId: binding.participant.instanceId,
    sideIndex: binding.side,
    kind: binding.participant.kind,
    slot: binding.participant.slot,
    ownerInstanceId: binding.participant.ownerInstanceId,
    sourcePlayerId: binding.participant.source.playerId,
    sourcePlayerVersionId: binding.participant.source.playerVersionId,
    mutations: new Set(binding.participant.mutationPackage.map((entry) => entry.mutationId)),
  }));
}

function decodeLedgerOutput(
  input: HavocBattleInput,
  handle: number,
  bindings: readonly ParticipantBinding[],
  overtimePeriods: number,
): BattleLedgerOutput {
  const eventCount = battleKernel().battle_event_count(handle);
  const events = new Float64Array(
    memoryView(
      battleKernel().battle_event_ptr(handle),
      eventCount * BATTLE_LEDGER_EVENT_FIELDS,
      Float64Array,
    ),
  );
  const scoringCount = battleKernel().battle_scoring_count(handle);
  const scoring = new Float64Array(
    memoryView(
      battleKernel().battle_scoring_ptr(handle),
      scoringCount * BATTLE_LEDGER_SCORING_FIELDS,
      Float64Array,
    ),
  );
  return {
    ...decodeCoreOutput(input, bindings, overtimePeriods),
    ledger: {
      participants: ledgerParticipants(bindings),
      events,
      eventCount,
      scoring,
      scoringCount,
    },
  };
}

export class HavocBattleWasmSimulation {
  private readonly input: HavocBattleInput;
  private readonly context: EngineContext;
  private readonly init: BattleInit;
  private offense: 0 | 1 = 0;
  private period = 1;
  private seconds = 720;
  private possessionId = 0;
  private books?: [PreparedSideResult, PreparedSideResult];
  private normalBlocks?: [number[] | null, number[] | null];
  private normalBlockTemplates?: [TeamBlockTemplate | null, TeamBlockTemplate | null];
  private struck: [number, number] = [-1, -1];
  private struckInstalled: [boolean, boolean] = [false, false];

  constructor(
    input: HavocBattleInput,
    context: EngineContext,
    apronSpecs: readonly BattleApronSpec[] = [],
  ) {
    this.input = input;
    this.context = context;
    this.init = initializeBattle(input, context, apronSpecs);
  }

  private installLayouts(): void {
    const changesEvidence = preparedSideChangesEvidence(this.input);
    const books: [PreparedSideResult, PreparedSideResult] = [
      preparedSide(
        this.input,
        this.init.handle,
        0,
        this.init.bindings,
        this.books?.[0],
        changesEvidence,
      ),
      preparedSide(
        this.input,
        this.init.handle,
        1,
        this.init.bindings,
        this.books?.[1],
        changesEvidence,
      ),
    ];
    const struck: [number, number] = [
      battleKernel().battle_struck_index(this.init.handle, 0),
      battleKernel().battle_struck_index(this.init.handle, 1),
    ];
    if (
      this.books?.[0] === books[0] &&
      this.books[1] === books[1] &&
      this.struck[0] === struck[0] &&
      this.struck[1] === struck[1]
    )
      return;
    const previousBooks = this.books;
    const previousStruck = this.struck;
    if (
      previousBooks?.[0] === books[0] &&
      previousBooks[1] === books[1] &&
      previousStruck[0] === struck[0] &&
      previousStruck[1] === struck[1]
    )
      return;
    this.books = books;
    this.struck = struck;
    const preparedBooks: [PreparedSide, PreparedSide] = [books[0].prepared, books[1].prepared];
    preparedBooks[0].defenseTeam = books[1].prepared.team;
    preparedBooks[0].defensePrep = books[1].prepared.prep;
    preparedBooks[1].defenseTeam = books[0].prepared.team;
    preparedBooks[1].defensePrep = books[0].prepared.prep;
    for (const side of [0, 1] as const) {
      const prepared = preparedBooks[side];
      this.installNormalBlock(side, prepared, books);
      this.struckInstalled[side] = false;
    }
  }

  /**
   * Builds (or reuses) a side's normal layout block. When a template hits, it
   * writes directly into Wasm scratch so no 6,000-element JS array is
   * allocated. Custom-RNG runs keep the full build because they register
   * pick-table offsets while writing.
   */
  private installNormalBlock(
    side: 0 | 1,
    prepared: PreparedSide,
    books: [PreparedSideResult, PreparedSideResult],
  ): void {
    this.normalBlocks ??= [null, null];
    this.normalBlockTemplates ??= [null, null];
    if (collectPickTables) {
      const normal = buildBattleTeamBlock(prepared, books);
      this.normalBlocks[side] = normal;
      this.normalBlockTemplates[side] = null;
      this.writeLayout(side, 0, normal);
      return;
    }
    const opposingCount = books[(1 - side) as 0 | 1].prepared.team.players.length;
    const changesEvidence = books[0].prepared.changesEvidence || books[1].prepared.changesEvidence;
    const key = [
      preparedSideKey(books[side]),
      String(opposingCount),
      changesEvidence ? 'e' : 'p',
    ].join('#');
    const template = readTeamBlockTemplate(key);
    if (template !== undefined) {
      const written = applyTeamBlockTemplateToWasm(template, prepared, books);
      this.normalBlocks[side] = null;
      this.normalBlockTemplates[side] = template;
      const status = battleKernel().battle_install_layout(
        this.init.handle,
        side,
        0,
        written.length,
      );
      if (status !== 0) throw new Error(`havoc battle: layout install failed (${String(status)})`);
      return;
    }
    let recorded: TeamBlockTemplate | undefined;
    const normal = buildBattleTeamBlock(prepared, books, undefined, (value) => {
      recorded = value;
    });
    if (recorded !== undefined) storeTeamBlockTemplate(key, recorded);
    this.normalBlocks[side] = normal;
    this.normalBlockTemplates[side] = recorded ?? null;
    this.writeLayout(side, 0, normal);
  }

  private ensureStruckLayouts(): number {
    if (this.books === undefined) return 0;
    let installed = 0;
    for (const side of [0, 1] as const) {
      if (this.struckInstalled[side]) continue;
      if (battleKernel().battle_required_layout(this.init.handle, side) === 0) continue;
      this.installStruckLayout(side, this.books);
      this.struckInstalled[side] = true;
      installed += 1;
    }
    return installed;
  }

  private installStruckLayout(side: 0 | 1, books: [PreparedSideResult, PreparedSideResult]): void {
    const prepared = books[side].prepared;
    const struckIndex = this.struck[side];
    if (struckIndex < 0) return;
    const struckSlot = books[side].bindings.findIndex((binding) => binding.index === struckIndex);
    const pool = books[side].players.filter((_player, slot) => slot !== struckSlot);
    const team: SimulationTeam = {
      teamId: prepared.team.teamId,
      displayName: prepared.team.displayName,
      players: pool,
    };
    const adjustedPrep = prepareTeam(team, this.input.profile, {
      keyOf: (player) =>
        books[side].bindings[books[side].players.indexOf(player)]?.participant.instanceId ??
        player.playerId,
      responsibilitySlotOf: (player) => books[side].slots.get(player) ?? 0,
      evidenceOf: (player) => books[side].evidence.get(player),
      aggregateDivisor: 5,
      rebounderWeightScale: (player) => books[side].scale.get(player) ?? 1,
      reboundMeanReach: (player) => books[side].reach.get(player) ?? 0,
    });
    const struck = buildAdjustedSection(prepared, books, { prep: adjustedPrep, pool });
    const base = this.normalBlocks?.[side];
    const template = this.normalBlockTemplates?.[side];
    if (base !== undefined && base !== null) {
      this.writeLayout(side, 1, [...base.slice(0, base.length - 2), ...struck]);
      return;
    }
    if (template !== undefined && template !== null) {
      const written = applyTeamBlockTemplateToWasm(template, prepared, books);
      const baseLen = written.length - 2;
      const combined = scratch(baseLen + struck.length);
      combined.set(struck, baseLen);
      const status = battleKernel().battle_install_layout(
        this.init.handle,
        side,
        1,
        baseLen + struck.length,
      );
      if (status !== 0) throw new Error(`havoc battle: layout install failed (${String(status)})`);
      return;
    }
    throw new Error('havoc battle: base layout is unavailable for the struck variant');
  }

  private writeLayout(side: 0 | 1, struck: 0 | 1, data: readonly number[]): void {
    const target = scratch(data.length);
    target.set(data);
    const status = battleKernel().battle_install_layout(
      this.init.handle,
      side,
      struck,
      data.length,
    );
    if (status !== 0) throw new Error(`havoc battle: layout install failed (${String(status)})`);
    if (collectPickTables) {
      const pointer = battleKernel().battle_layout_ptr(this.init.handle, side, struck);
      for (const { offset, entry } of pendingPickTables)
        activePickTables.set(pointer + offset, entry);
      pendingPickTables = [];
    }
  }

  run(): BattleRawOutput {
    return this.execute(decodeOutput);
  }

  /**
   * Runs the same battle and returns the kernel's compact event/scoring ledger
   * instead of decoding thousands of typed tape objects. Callers without
   * playback audit that ledger directly; the full path above is unchanged.
   */
  runWithLedger(): BattleLedgerOutput {
    return this.execute(decodeLedgerOutput);
  }

  private execute<T>(
    decode: (
      input: HavocBattleInput,
      handle: number,
      bindings: readonly ParticipantBinding[],
      overtimePeriods: number,
    ) => T,
  ): T {
    const handle = this.init.handle;
    const previousRng = activeExternalRng;
    const previousFactory = derivedFactory;
    const previousStreams = derivedStreams;
    const previousPickTables = activePickTables;
    const previousPendingPickTables = pendingPickTables;
    const previousCollectPickTables = collectPickTables;
    try {
      derivedFactory = this.context.rngFactory;
      derivedStreams = [];
      activePickTables = new Map();
      pendingPickTables = [];
      collectPickTables = this.context.rngFactory !== createRng;
      if (battleKernel().battle_tipoff(handle) !== 0) {
        throw new Error('havoc battle: tipoff failed');
      }
      this.installLayouts();
      activeExternalRng =
        this.context.rngFactory === createRng ? null : this.context.rngFactory(this.input.seed);
      this.offense = battleKernel().battle_open(handle) === 0 ? 0 : 1;
      this.period = 1;
      this.seconds = 720;
      this.possessionId = 0;
      for (;;) {
        this.playPeriod();
        battleKernel().battle_end_period(handle);
        const home = battleKernel().battle_side_points_scalar(handle, 0);
        const away = battleKernel().battle_side_points_scalar(handle, 1);
        if (this.period >= 4 && home !== away) break;
        if (this.period >= MAX_PERIODS_HARD_CAP) {
          throw new HavocSimulationExhaustedError(
            this.period,
            home,
            away,
            `seed ${this.input.seed} game ${String(this.input.gameNumber)}`,
          );
        }
        this.period += 1;
        this.seconds = this.period <= 4 ? 720 : 300;
        battleKernel().battle_begin_period(handle, this.period, this.seconds);
      }
      const overtimePeriods = Math.max(0, this.period - 4);
      const gameSeconds = 4 * 720 + overtimePeriods * 300;
      battleKernel().battle_finalize(handle, gameSeconds);
      return decode(this.input, handle, this.init.bindings, overtimePeriods);
    } finally {
      activeExternalRng = previousRng;
      derivedFactory = previousFactory;
      derivedStreams = previousStreams;
      activePickTables = previousPickTables;
      pendingPickTables = previousPendingPickTables;
      collectPickTables = previousCollectPickTables;
      battleKernel().battle_destroy(handle);
    }
  }

  private playPeriod(): void {
    let first = true;
    let resume = false;
    while (this.seconds > 0) {
      const status = battleKernel().battle_run_segment(
        this.init.handle,
        this.offense,
        this.seconds,
        first ? 1 : 0,
        this.possessionId,
        resume ? 1 : 0,
      );
      if (status >>> 0 >= 0xfffffffe) throw new Error('havoc battle: trip kernel error');
      const output = scratch(4);
      this.offense = (output[0] ?? 0) as 0 | 1;
      this.seconds = output[1] ?? 0;
      this.possessionId = output[2] ?? 0;
      first = false;
      if ((status & 4) !== 0) {
        if (this.ensureStruckLayouts() === 0) {
          throw new Error('havoc battle: kernel requested a struck layout that is unavailable');
        }
        resume = true;
        continue;
      }
      resume = false;
      if ((status & 1) !== 0) this.installLayouts();
      if ((status & 2) !== 0) break;
    }
  }
}

function buildAdjustedSection(
  prepared: PreparedSide,
  books: [PreparedSideResult, PreparedSideResult],
  adjusted: { readonly prep: TeamPrep; readonly pool: SimulationPlayer[] },
): number[] {
  const team = prepared.team;
  const defense = books[(1 - prepared.side) as 0 | 1];
  const shooters = defense.prepared.team.players.length;
  const data: number[] = [1];
  const table = (value: WeightedPickTable): void => {
    data.push(value.total, ...value.weights);
  };
  encodeStruckTables(data, table, adjusted.prep, adjusted.pool, team.players, shooters);
  return data;
}
