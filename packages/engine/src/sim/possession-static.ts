import type { SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import type { HavocEvidence } from './havoc-runtime.ts';
import { prepareTeam } from './prepare.ts';
import type { TeamPrep } from './prepare.ts';
import type { SideIndex } from './recorder.ts';
import type { WeightedPickTable } from './rng.ts';
import { eraPossEstimatePerTrip, turnoverProbability } from './security.ts';
import { creationBurdenExtrPressure, neutralInteractionBlock, pressureVsSlots, writeInteractionBlockInto } from './interactions.ts';
import { contestPenalty } from './shooting.ts';
import { apronPlayerKeyOf } from './apron-runtime.ts';
import type { TripContext } from './possession.ts';
import { encodeStruckTables, encodeTeamActionAndShotTables, encodeTeamPickTables } from './possession-tables.ts';
import { possessionProfileFields, shootingFoulRatesForPair, writeShootingFoulRatesInto } from './wasm-host.ts';
import { POSSESSION_DYNAMIC_DOUBLES, POSSESSION_INPUT_DOUBLES, POSSESSION_STATIC_DYNAMIC_OFFSET } from './wasm/possession-layout.gen.ts';
import {
  _ALL_AUTHORITATIVE,
  _AUTHORITATIVE_CHANNELS,
  _playerVersion,
  _staticScratch,
  buildAssistVariants,
  buildBlockVariants,
  buildShotVariants,
} from './possession-player-tables.ts';
import type { _PickTableEntry, _Runtime, _StaticLayout } from './possession-player-tables.ts';
import { _buildCachedTeamTables, _wasmRuntime } from './possession-wasm.ts';
import type { _PossessionWasm } from './possession-wasm.ts';

export function _struckKeyOf(ctx: TripContext, side: SideIndex): string | null {
  const apron = ctx.apron;
  if (apron === undefined) return null;
  const team = ctx.teams[side];
  const struck = apron.struckDefender(team);
  if (struck === null) return null;
  const key = apronPlayerKeyOf(struck);
  const remaining = team.players.filter((player) => apronPlayerKeyOf(player) !== key);
  return remaining.length === team.players.length - 1 ? key : null;
}

export function _canUseInternalRng(ctx: TripContext): boolean {
  return ctx.externalRng !== true && typeof ctx.rng.getState === 'function' && typeof ctx.rng.setState === 'function';
}

export function _buildStatic(ctx: TripContext, directToWasm: boolean): _StaticLayout {
  return _buildStaticInner(ctx, directToWasm);
}

function _buildStaticInner(ctx: TripContext, directToWasm: boolean): _StaticLayout {
  const profile = ctx.profile;
  const teams: readonly [SimulationTeam, SimulationTeam] = ctx.teams;
  const preps: [TeamPrep, TeamPrep] = [ctx.preps[0], ctx.preps[1]];
  const counts: [number, number] = [teams[0].players.length, teams[1].players.length];
  const struckKeys: [string | null, string | null] = [_struckKeyOf(ctx, 0), _struckKeyOf(ctx, 1)];
  const internalRng = _canUseInternalRng(ctx);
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
    adjustedPreps[side] = prepareTeam(pool, profile, { ...ctx.prepOptions, aggregateDivisor: 5 });
  }
  const eraPoss = eraPossEstimatePerTrip(profile) ?? 1;
  const buffer = directToWasm ? _inputView(_wasmRuntime().input_ptr(), POSSESSION_INPUT_DOUBLES) : _staticScratch;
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
  buffer[18] = ctx.havoc !== undefined ? 1 : 0;
  buffer[19] = ctx.effects !== undefined ? 1 : 0;
  buffer[20] = ctx.apron !== undefined ? 1 : 0;
  const profileFields = possessionProfileFields(profile, ctx.passingAnchorFactor);
  for (let index = 0; index < profileFields.length; index += 1) {
    buffer[index < 16 ? index + 2 : index + 5] = profileFields[index] ?? 0;
  }
  buffer[26] = ctx.disqualificationLimit ?? 0;
  buffer[27] = counts[0];
  buffer[28] = counts[1];
  buffer[29] = struckKeys[0] === null ? 0 : 1;
  buffer[30] = struckKeys[1] === null ? 0 : 1;
  buffer[31] = internalRng ? 1 : 0;
  length = 32;
  const pickTables = new Map<number, _PickTableEntry>();
  const table = (value: WeightedPickTable, items: readonly unknown[]): void => {
    if (!internalRng) pickTables.set(length, { items, table: value });
    data.push(value.total, ...value.weights);
  };
  const evidenceOf = (player: SimulationPlayer): HavocEvidence | undefined => ctx.havoc?.evidenceOf(player);
  const variants: ReadonlyArray<(player: SimulationPlayer) => HavocEvidence | undefined> = [
    (player) => evidenceOf(player),
    () => _ALL_AUTHORITATIVE,
  ];
  const variantCount = ctx.havoc?.changesEvidence?.() === true ? 2 : 1;
  for (const side of [0, 1] as const) {
    const other = side === 0 ? 1 : 0;
    const team = teams[side];
    const prep = preps[side];
    const defensePrep = preps[other];
    const shooters = counts[other];
    const keyOf = (player: SimulationPlayer): string => prep.keyOf(player);
    // Built lazily: the interaction pass overwrites this block whenever it
    // is on (every league game), so computing the neutral block up front
    // would be pure waste there. Havoc and interaction-off paths fill it in.
    let interactionBlock: readonly number[] | null = null;
    const neutralBlock = () => {
      interactionBlock ??= neutralInteractionBlock(team.players.length, shooters);
      return interactionBlock;
    };
    let interactionContext: {
      readonly teamPlayers: readonly SimulationPlayer[];
      readonly defensePlayers: readonly SimulationPlayer[];
      readonly turnoverStart: number;
      readonly turnoverBase: readonly number[];
      readonly matchupPressure: readonly number[] | null;
      readonly burden: readonly number[] | null;
      readonly interactionOn: boolean;
    } | null = null;

    if (ctx.havoc === undefined) {
      const cached = _buildCachedTeamTables(team, prep, profile, ctx.passingAnchorFactor, !internalRng);
      if (!internalRng) {
        for (const rel of cached.pickTables) {
          pickTables.set(length + rel.offset, rel.entry);
        }
      }
      append(cached.pickData);
      const teamPlayers = team.players;
      const teamCount = teamPlayers.length;
      const turnoverStart = length;
      const interactionOn = prep.interactionPass;
      const matchupPressure = interactionOn ? pressureVsSlots(teamPlayers, teams[other].players, defensePrep) : null;
      const burden = interactionOn ? creationBurdenExtrPressure(teamPlayers, prep.offense.creatorShares) : null;
      const turnoverBase: number[] = [];
      for (let i = 0; i < teamCount; i += 1) {
        const player = teamPlayers[i];
        if (player === undefined) continue;
        const effectsAdjustment =
          ctx.effects !== undefined
            ? ctx.effects.turnoverAdjustment({ handlerVersion: _playerVersion(player), offenseSide: side }) / 1000000
            : 0;
        const prob = turnoverProbability(
          player,
          matchupPressure?.[i] ?? defensePrep.pressure,
          eraPoss,
          profile,
          burden?.[i] ?? 0,
          effectsAdjustment,
        );
        turnoverBase[i] = prob;
      }
      for (let i = 0; i < teamCount; i += 1) {
        const prob = turnoverBase[i] ?? 0;
        buffer[turnoverStart + i] = prob;
        buffer[turnoverStart + teamCount + i] = prob;
      }
      length = turnoverStart + teamCount * 2;
      interactionContext = {
        teamPlayers,
        defensePlayers: teams[other].players,
        turnoverStart,
        turnoverBase,
        matchupPressure,
        burden,
        interactionOn,
      };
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
          writeShootingFoulRatesInto(shooter, defender, profile, buffer, length);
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
              ? ctx.effects.turnoverAdjustment({ handlerVersion: _playerVersion(player), offenseSide: side }) / 1000000
              : 0;
          values.push(
            turnoverProbability(player, defensePrep.pressure, eraPoss, profile, 0, effectsAdjustment, variants[variant]?.(player)),
          );
        }
        turnoverVariants.push(values);
      }
      data.push(...(turnoverVariants[0] ?? []));
      data.push(...(turnoverVariants[1] ?? turnoverVariants[0] ?? []));
      encodeTeamActionAndShotTables(data, table, prep, team.players, keyOf, 'possession');
      for (const [slot, defender] of team.players.entries()) {
        for (const zone of SHOT_ZONES) data.push(contestPenalty(defender, zone, prep.responsibilitySlots[slot]));
      }
      const shotVariants = buildShotVariants(team.players, profile, prep, keyOf, variants, variantCount);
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
          data.push(...shootingFoulRatesForPair(shooter, defender, profile));
        }
      }
      const assistVariants = buildAssistVariants(team.players, profile, ctx.passingAnchorFactor, variants, variantCount);
      data.push(...(assistVariants[0] ?? []));
      data.push(...(assistVariants[1] ?? assistVariants[0] ?? []));
    }
    for (const shooter of team.players) {
      for (const defenseSide of [0, 1] as const) {
        data.push(
          ctx.effects !== undefined
            ? ctx.effects.makeAdjustment({ shooterVersion: _playerVersion(shooter), offenseSide: side, defenseSide }) / 1000000
            : 0,
        );
      }
    }
    data.push(ctx.effects !== undefined ? ctx.effects.assistAdjustment({ offenseSide: side }) / 1000000 : 0);
    if (interactionContext !== null && interactionContext.interactionOn) {
      const built = writeInteractionBlockInto(
        {
          offense: interactionContext.teamPlayers,
          offensePrep: prep,
          defense: interactionContext.defensePlayers,
          defensePrep,
          turnoverBase: interactionContext.turnoverBase,
          pressureVsSlot: interactionContext.matchupPressure ?? undefined,
          ...(interactionContext.burden === null ? {} : { burden: interactionContext.burden }),
        },
        buffer,
        length,
      );
      length += built.length;
      const teamCount = interactionContext.teamPlayers.length;
      for (let i = 0; i < teamCount; i += 1) {
        const prob = Math.max(0.01, (interactionContext.turnoverBase[i] ?? 0) * (built.securityScale[i] ?? 1));
        buffer[interactionContext.turnoverStart + i] = prob;
        buffer[interactionContext.turnoverStart + teamCount + i] = prob;
      }
    } else {
      append(interactionBlock ?? neutralBlock());
    }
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
  if (dynamicOffset + POSSESSION_DYNAMIC_DOUBLES > POSSESSION_INPUT_DOUBLES) throw new Error('possession: preparation overflow');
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

export const _runtimes = new WeakMap<TripContext, _Runtime>();

export function _evidenceState(ctx: TripContext, player: SimulationPlayer): number {
  const evidence = ctx.havoc?.evidenceOf(player);
  if (evidence === undefined) return 0;
  for (const channel of _AUTHORITATIVE_CHANNELS) {
    if (!evidence.isAuthoritative(channel)) return 0;
  }
  return 2;
}

export function _playerAt(ctx: TripContext, side: SideIndex, index: number): SimulationPlayer {
  const player = ctx.teams[side].players[index];
  if (player === undefined) {
    throw new Error(`possession: no player at side ${String(side)} index ${String(index)}`);
  }
  return player;
}

export function _teamIndex(ctx: TripContext, side: SideIndex, player: SimulationPlayer): number {
  const index = ctx.teams[side].players.indexOf(player);
  if (index < 0) throw new Error('possession: hook returned a player outside the active unit');
  return index;
}

export const _wasmState: { sharedWasm: _PossessionWasm | null; loadedLayout: _StaticLayout | null; activeRuntime: _Runtime | null } = {
  sharedWasm: null,
  loadedLayout: null,
  activeRuntime: null,
};
let sharedInputView: Float64Array | null = null;
let sharedOutputView: Float64Array | null = null;
let sharedDynamicView: Float64Array | null = null;

function cachedMemoryView(cached: Float64Array | null, pointer: number, length: number): Float64Array {
  const buffer = _wasmRuntime().memory.buffer;
  if (cached !== null && cached.buffer === buffer && cached.byteOffset === pointer && cached.length === length) {
    return cached;
  }
  return new Float64Array(buffer, pointer, length);
}

export function _inputView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedInputView, pointer, length);
  sharedInputView = view;
  return view;
}

export function _outputView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedOutputView, pointer, length);
  sharedOutputView = view;
  return view;
}

export function _dynamicView(pointer: number, length: number): Float64Array {
  const view = cachedMemoryView(sharedDynamicView, pointer, length);
  sharedDynamicView = view;
  return view;
}
