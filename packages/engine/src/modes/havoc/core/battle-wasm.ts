import type {
  HavocBattleInput,
  HavocBattleTeamInput,
  HavocMutationId,
  HavocParticipant,
  SimulationPlayer,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import { HAVOC_MUTATION_IDS, havocAuthoritativeChannelSchema } from '@hoop-rush/data-contracts';
import { MAX_PERIODS_HARD_CAP } from '../../../sim/clock.ts';
import { HavocSimulationExhaustedError } from './battle-error.ts';
import { prepareTeam } from '../../../sim/prepare.ts';
import type { TeamPrep } from '../../../sim/prepare.ts';
import type { EngineContext } from '../../../sim/kernel.ts';
import { encodeStruckTables } from '../../../sim/possession-tables.ts';
import { createRng } from '../../../sim/rng.ts';
import type { Rng, WeightedPickTable } from '../../../sim/rng.ts';
import { getPossessionWasmModule } from '../../../sim/wasm-host.ts';
import {
  _applyTeamBlockTemplateToWasm,
  _buildBattleTeamBlock,
  _initializeBattle,
  _preparedSide,
  _preparedSideChangesEvidence,
  _preparedSideKey,
  _readTeamBlockTemplate,
  _storeTeamBlockTemplate,
} from './battle-wasm-prepare.ts';
import type {
  _BattleInit,
  _PreparedSide,
  _PreparedSideResult,
  _TeamBlockTemplate,
} from './battle-wasm-prepare.ts';
import { _decodeLedgerOutput, _decodeOutput } from './battle-wasm-decode.ts';
import type { BattleLedgerOutput, _BattleRawOutput } from './battle-wasm-decode.ts';

export const _CHANNELS = havocAuthoritativeChannelSchema.options;
const MUTATION_INDEX = new Map<HavocMutationId, number>(
  HAVOC_MUTATION_IDS.map((mutation, index) => [mutation, index]),
);
export const _ALL_AUTHORITATIVE = { isAuthoritative: () => true } as const;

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

export let _kernel: BattleKernel | null = null;
let activeExternalRng: Rng | null = null;
let derivedFactory: EngineContext['rngFactory'] | null = null;
let derivedStreams: Rng[] = [];
type PickEntry = { items: readonly unknown[]; table: WeightedPickTable };
let activePickTables = new Map<number, PickEntry>();
export let _pendingPickTables: Array<{ offset: number; entry: PickEntry }> = [];
export let _collectPickTables = false;

export function _memoryView(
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
  if (_kernel === null) throw new Error('havoc battle: _kernel is not initialized');
  return _kernel;
}

export function battleKernel(): BattleKernel {
  if (_kernel !== null) return _kernel;
  const instance = new WebAssembly.Instance(getPossessionWasmModule(), {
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
        throw new Error('havoc battle: trip hook_sync is not available in the battle _kernel');
      },
      hook_full_clock: () => {
        throw new Error(
          'havoc battle: trip hook_full_clock is not available in the battle _kernel',
        );
      },
      hook_rebound_clock: () => {
        throw new Error(
          'havoc battle: trip hook_rebound_clock is not available in the battle _kernel',
        );
      },
      hook_shot_clock_violation: () => {
        throw new Error(
          'havoc battle: trip hook_shot_clock_violation is not available in the battle _kernel',
        );
      },
      hook_cancel_turnover: () => {
        throw new Error(
          'havoc battle: trip hook_cancel_turnover is not available in the battle _kernel',
        );
      },
      hook_turnover: () => {
        throw new Error('havoc battle: trip hook_turnover is not available in the battle _kernel');
      },
      hook_steal: () => {
        throw new Error('havoc battle: trip hook_steal is not available in the battle _kernel');
      },
      hook_shot_plan: () => {
        throw new Error('havoc battle: trip hook_shot_plan is not available in the battle _kernel');
      },
      hook_foul: () => {
        throw new Error('havoc battle: trip hook_foul is not available in the battle _kernel');
      },
      hook_field_goal: () => {
        throw new Error(
          'havoc battle: trip hook_field_goal is not available in the battle _kernel',
        );
      },
      hook_free_throw: () => {
        throw new Error(
          'havoc battle: trip hook_free_throw is not available in the battle _kernel',
        );
      },
      hook_assist: () => {
        throw new Error('havoc battle: trip hook_assist is not available in the battle _kernel');
      },
      hook_rebound: () => {
        throw new Error('havoc battle: trip hook_rebound is not available in the battle _kernel');
      },
      hook_block: () => {
        throw new Error('havoc battle: trip hook_block is not available in the battle _kernel');
      },
      hook_pass_intercepted: () => {
        throw new Error(
          'havoc battle: trip hook_pass_intercepted is not available in the battle _kernel',
        );
      },
      hook_effects_trip: () => {
        throw new Error(
          'havoc battle: trip hook_effects_trip is not available in the battle _kernel',
        );
      },
    },
  });
  _kernel = instance.exports as unknown as BattleKernel;
  return _kernel;
}

export function _scratch(length: number): Float64Array {
  return new Float64Array(
    battleKernel().memory.buffer,
    battleKernel().battle_scratch_ptr(),
    length,
  );
}

const encoder = new TextEncoder();
const encodedInternCache = new Map<string, Uint8Array>();
export function _intern(handle: number, value: string): number {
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
  if (index < 0) throw new Error('havoc battle: failed to _intern a string');
  return index;
}

export function _channelMask(channels: readonly string[]): number {
  let mask = 0;
  for (const [index, channel] of _CHANNELS.entries()) {
    if (channels.includes(channel)) mask |= 1 << index;
  }
  return mask;
}

export function _mutationBits(participant: HavocParticipant): {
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

export interface _ParticipantBinding {
  readonly participant: HavocParticipant;
  readonly team: HavocBattleTeamInput;
  readonly side: 0 | 1;
  readonly index: number;
}

export function _battleParticipants(input: HavocBattleInput): _ParticipantBinding[] {
  const bindings: _ParticipantBinding[] = [];
  for (const side of [0, 1] as const) {
    const team = side === 0 ? input.home : input.away;
    for (const participant of [...team.starters, ...team.replacements, ...team.clones]) {
      bindings.push({ participant, team, side, index: bindings.length });
    }
  }
  return bindings;
}

export class HavocBattleWasmSimulation {
  private readonly input: HavocBattleInput;
  private readonly context: EngineContext;
  private readonly init: _BattleInit;
  private offense: 0 | 1 = 0;
  private period = 1;
  private seconds = 720;
  private possessionId = 0;
  private books?: [_PreparedSideResult, _PreparedSideResult];
  private normalBlocks?: [number[] | null, number[] | null];
  private normalBlockTemplates?: [_TeamBlockTemplate | null, _TeamBlockTemplate | null];
  private struck: [number, number] = [-1, -1];
  private struckInstalled: [boolean, boolean] = [false, false];

  constructor(
    input: HavocBattleInput,
    context: EngineContext,
    apronSpecs: readonly BattleApronSpec[] = [],
  ) {
    this.input = input;
    this.context = context;
    this.init = _initializeBattle(input, context, apronSpecs);
  }

  private installLayouts(): void {
    const changesEvidence = _preparedSideChangesEvidence(this.input);
    const books: [_PreparedSideResult, _PreparedSideResult] = [
      _preparedSide(
        this.input,
        this.init.handle,
        0,
        this.init.bindings,
        this.books?.[0],
        changesEvidence,
      ),
      _preparedSide(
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
    const preparedBooks: [_PreparedSide, _PreparedSide] = [books[0].prepared, books[1].prepared];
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

  private installNormalBlock(
    side: 0 | 1,
    prepared: _PreparedSide,
    books: [_PreparedSideResult, _PreparedSideResult],
  ): void {
    this.normalBlocks ??= [null, null];
    this.normalBlockTemplates ??= [null, null];
    if (_collectPickTables) {
      const normal = _buildBattleTeamBlock(prepared, books);
      this.normalBlocks[side] = normal;
      this.normalBlockTemplates[side] = null;
      this.writeLayout(side, 0, normal);
      return;
    }
    const opposingCount = books[(1 - side) as 0 | 1].prepared.team.players.length;
    const changesEvidence = books[0].prepared.changesEvidence || books[1].prepared.changesEvidence;
    const key = [
      _preparedSideKey(books[side]),
      String(opposingCount),
      changesEvidence ? 'e' : 'p',
    ].join('#');
    const template = _readTeamBlockTemplate(key);
    if (template !== undefined) {
      const written = _applyTeamBlockTemplateToWasm(template, prepared, books);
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
    let recorded: _TeamBlockTemplate | undefined;
    const normal = _buildBattleTeamBlock(prepared, books, undefined, (value) => {
      recorded = value;
    });
    if (recorded !== undefined) _storeTeamBlockTemplate(key, recorded);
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

  private installStruckLayout(
    side: 0 | 1,
    books: [_PreparedSideResult, _PreparedSideResult],
  ): void {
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
      const written = _applyTeamBlockTemplateToWasm(template, prepared, books);
      const baseLen = written.length - 2;
      const combined = _scratch(baseLen + struck.length);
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
    const target = _scratch(data.length);
    target.set(data);
    const status = battleKernel().battle_install_layout(
      this.init.handle,
      side,
      struck,
      data.length,
    );
    if (status !== 0) throw new Error(`havoc battle: layout install failed (${String(status)})`);
    if (_collectPickTables) {
      const pointer = battleKernel().battle_layout_ptr(this.init.handle, side, struck);
      for (const { offset, entry } of _pendingPickTables)
        activePickTables.set(pointer + offset, entry);
      _pendingPickTables = [];
    }
  }

  run(): _BattleRawOutput {
    return this.execute(_decodeOutput);
  }

  runWithLedger(): BattleLedgerOutput {
    return this.execute(_decodeLedgerOutput);
  }

  private execute<T>(
    decode: (
      input: HavocBattleInput,
      handle: number,
      bindings: readonly _ParticipantBinding[],
      overtimePeriods: number,
    ) => T,
  ): T {
    const handle = this.init.handle;
    const previousRng = activeExternalRng;
    const previousFactory = derivedFactory;
    const previousStreams = derivedStreams;
    const previousPickTables = activePickTables;
    const previousPendingPickTables = _pendingPickTables;
    const previousCollectPickTables = _collectPickTables;
    try {
      derivedFactory = this.context.rngFactory;
      derivedStreams = [];
      activePickTables = new Map();
      _pendingPickTables = [];
      _collectPickTables = this.context.rngFactory !== createRng;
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
      _pendingPickTables = previousPendingPickTables;
      _collectPickTables = previousCollectPickTables;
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
      if (status >>> 0 >= 0xfffffffe) throw new Error('havoc battle: trip _kernel error');
      const output = _scratch(4);
      this.offense = (output[0] ?? 0) as 0 | 1;
      this.seconds = output[1] ?? 0;
      this.possessionId = output[2] ?? 0;
      first = false;
      if ((status & 4) !== 0) {
        if (this.ensureStruckLayouts() === 0) {
          throw new Error('havoc battle: _kernel requested a struck layout that is unavailable');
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
  prepared: _PreparedSide,
  books: [_PreparedSideResult, _PreparedSideResult],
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

export type { BattleLedgerOutput } from './battle-wasm-decode.ts';
