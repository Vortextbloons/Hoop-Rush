import type { GameRecorder, RecorderPlayer, RecorderSide, SideIndex } from './recorder.ts';
import type { TripContext } from './possession.ts';
import { POSSESSION_STARTS } from './possession-tables.ts';

import {
  POSSESSION_DYNAMIC_DOUBLES,
  POSSESSION_DYNAMIC_FORCED_ACTOR,
  POSSESSION_DYNAMIC_OFFENSE,
  POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE,
  POSSESSION_DYNAMIC_PERIOD_FOULS,
  POSSESSION_DYNAMIC_PERIOD_INDEX,
  POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET,
  POSSESSION_DYNAMIC_POSSESSION_START_INDEX,
  POSSESSION_DYNAMIC_RNG_STATE,
  POSSESSION_DYNAMIC_SCORE_MARGIN,
  POSSESSION_DYNAMIC_SECONDS_REMAINING,
  POSSESSION_DYNAMIC_SHOT_CLOCK,
  POSSESSION_HOOK_DOUBLES,
  POSSESSION_INPUT_DOUBLES,
  POSSESSION_OUTPUT_DOUBLES,
  POSSESSION_OUTPUT_ENDED,
  POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET,
  POSSESSION_OUTPUT_PERIOD_FOULS,
  POSSESSION_OUTPUT_POSSESSION_START_INDEX,
  POSSESSION_OUTPUT_RNG_STATE,
  POSSESSION_OUTPUT_SECONDS_REMAINING,
  POSSESSION_OUTPUT_SHOT_CLOCK,
  POSSESSION_STAT_ASSISTED_FIELD_GOALS,
  POSSESSION_STAT_ASSIST_OPPORTUNITIES,
  POSSESSION_STAT_ASSISTS,
  POSSESSION_STAT_BLOCKS,
  POSSESSION_STAT_CONTESTED_SHOTS,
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
} from './wasm/possession-layout.gen.ts';
import { _NO_STRUCK, _POSSESSION_START_INDEX } from './possession-player-tables.ts';
import type { _Runtime, _StaticLayout } from './possession-player-tables.ts';
import { _wasmRuntime } from './possession-wasm.ts';
import {
  _buildStatic,
  _canUseInternalRng,
  _dynamicView,
  _evidenceState,
  _inputView,
  _outputView,
  _runtimes,
  _struckKeyOf,
  _teamIndex,
  _wasmState,
} from './possession-static.ts';

function createRuntime(ctx: TripContext, recorder: GameRecorder): _Runtime {
  return { ctx, recorder, current: null, entries: [], currentOffense: 0 };
}
function loadStatic(runtime: _Runtime, layout: _StaticLayout): void {
  if (layout.data !== null) {
    const target = _inputView(_wasmRuntime().input_ptr(), layout.data.length);
    target.set(layout.data);
  }
  runtime.current = layout;
  _wasmState.loadedLayout = layout;
}

function cacheEntry(runtime: _Runtime): _StaticLayout {
  const ctx = runtime.ctx;
  const struck: readonly [string | null, string | null] =
    ctx.apron === undefined ? _NO_STRUCK : [_struckKeyOf(ctx, 0), _struckKeyOf(ctx, 1)];
  const hasHavoc = ctx.havoc !== undefined;
  const internalRng = _canUseInternalRng(ctx);
  if (
    !hasHavoc &&
    ctx.apron === undefined &&
    runtime.current !== null &&
    _wasmState.loadedLayout === runtime.current &&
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
    const layout = _buildStatic(ctx, true);
    runtime.current = layout;
    _wasmState.loadedLayout = layout;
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
  const layout = _buildStatic(ctx, false);
  runtime.entries.push(layout);
  if (runtime.entries.length > 64) runtime.entries.shift();
  return layout;
}

function writeDynamic(runtime: _Runtime, offense: SideIndex): void {
  const ctx = runtime.ctx;
  const layout = runtime.current;
  if (layout === null) throw new Error('possession: static preparation missing');
  const values = _dynamicView(_wasmRuntime().input_ptr() + layout.dynamicOffset * 8, POSSESSION_DYNAMIC_DOUBLES);
  const clock = ctx.havoc !== undefined ? ctx.havoc.fullShotClock(offense) : -1;
  values[POSSESSION_DYNAMIC_OFFENSE] = offense;
  values[POSSESSION_DYNAMIC_SECONDS_REMAINING] = ctx.state.secondsRemaining;
  values[POSSESSION_DYNAMIC_PERIOD_INDEX] = ctx.state.periodIndex;
  values[POSSESSION_DYNAMIC_PERIOD_FOULS] = ctx.state.periodFouls[0];
  values[POSSESSION_DYNAMIC_PERIOD_FOULS + 1] = ctx.state.periodFouls[1];
  values[POSSESSION_DYNAMIC_POSSESSION_START_INDEX] = _POSSESSION_START_INDEX.get(ctx.possessionStart) ?? -1;
  values[POSSESSION_DYNAMIC_SHOT_CLOCK] = clock;
  values[POSSESSION_DYNAMIC_RNG_STATE] = layout.internalRng ? (ctx.rng.getState?.() ?? 0) >>> 0 : 0;
  values[POSSESSION_DYNAMIC_SCORE_MARGIN] = ctx.recorder.sides[offense].points - ctx.recorder.sides[offense === 0 ? 1 : 0].points;
  for (const side of [0, 1] as const) {
    const forced = ctx.apron?.forcedActor(ctx.teams[side]) ?? null;
    values[POSSESSION_DYNAMIC_FORCED_ACTOR + side] = forced === null ? -1 : _teamIndex(ctx, side, forced);
    values[POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE + side] = ctx.apron?.passInterceptionChance?.(side) ?? 0;
  }
  let cursor = POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET;
  for (const side of [0, 1] as const) {
    const prep = ctx.preps[side];
    const keys = prep.playerKeys;
    const personalFouls = ctx.personalFouls[side];
    const players = ctx.teams[side].players;
    for (let index = 0; index < players.length; index += 1) {
      const key = keys[index];
      values[cursor] = key === undefined ? (personalFouls[prep.keyOf(players[index]!)] ?? 0) : (personalFouls[key] ?? 0);
      cursor += 1;
    }
  }
  const havoc = ctx.havoc;
  if (havoc === undefined) {
    const evidenceCount = ctx.teams[0].players.length + ctx.teams[1].players.length;
    for (let index = 0; index < evidenceCount; index += 1) values[cursor + index] = 0;
    cursor += evidenceCount;
  } else {
    for (const side of [0, 1] as const) {
      const players = ctx.teams[side].players;
      for (let index = 0; index < players.length; index += 1) {
        values[cursor] = _evidenceState(ctx, players[index]!);
        cursor += 1;
      }
    }
  }
  // Adaptation heat rides spare dynamic slots 33..42 (free when both sides
  // field five: header 13 + personal 10 + evidence 10 ends at 33).
  const heat = ctx.adaptationHeat;
  if (layout.count[0] === 5 && layout.count[1] === 5 && heat !== undefined) {
    const keys0 = ctx.preps[0].playerKeys;
    const keys1 = ctx.preps[1].playerKeys;
    const players0 = ctx.teams[0].players;
    const players1 = ctx.teams[1].players;
    for (let slot = 0; slot < 5; slot += 1) {
      const key0 = keys0[slot];
      const key1 = keys1[slot];
      values[33 + slot] = key0 === undefined ? (heat.get(ctx.preps[0].keyOf(players0[slot]!)) ?? 0) : (heat.get(key0) ?? 0);
      values[38 + slot] = key1 === undefined ? (heat.get(ctx.preps[1].keyOf(players1[slot]!)) ?? 0) : (heat.get(key1) ?? 0);
    }
    values[43] = ctx.teamRhythmHeat?.[0] ?? 0;
    values[44] = ctx.teamRhythmHeat?.[1] ?? 0;
  }
}

function applyTeam(team: RecorderSide, data: Float64Array, offset: number): void {
  const points = data[offset + POSSESSION_STAT_POINTS]!;
  team.points += points;
  team.fieldGoalMakes += data[offset + POSSESSION_STAT_FIELD_GOAL_MAKES]!;
  team.fieldGoalAttempts += data[offset + POSSESSION_STAT_FIELD_GOAL_ATTEMPTS]!;
  team.threeMakes += data[offset + POSSESSION_STAT_THREE_MAKES]!;
  team.threeAttempts += data[offset + POSSESSION_STAT_THREE_ATTEMPTS]!;
  team.freeThrowMakes += data[offset + POSSESSION_STAT_FREE_THROW_MAKES]!;
  team.freeThrowAttempts += data[offset + POSSESSION_STAT_FREE_THROW_ATTEMPTS]!;
  team.offensiveRebounds += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUNDS]!;
  team.defensiveRebounds += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUNDS]!;
  team.assists += data[offset + POSSESSION_STAT_ASSISTS]!;
  team.steals += data[offset + POSSESSION_STAT_STEALS]!;
  team.blocks += data[offset + POSSESSION_STAT_BLOCKS]!;
  team.turnovers += data[offset + POSSESSION_STAT_TURNOVERS]!;
  team.fouls += data[offset + POSSESSION_STAT_FOULS]!;
  team.teamRebounds += data[offset + POSSESSION_STAT_TEAM_REBOUNDS]!;
  team.possessions += data[offset + POSSESSION_STAT_POSSESSIONS]!;
  team.freeThrowTrips += data[offset + POSSESSION_STAT_FREE_THROW_TRIPS]!;
  team.reboundOpportunities += data[offset + POSSESSION_STAT_REBOUND_OPPORTUNITIES]!;
  team.assistedFieldGoals += data[offset + POSSESSION_STAT_ASSISTED_FIELD_GOALS]!;
  team.unassistedFieldGoals += data[offset + POSSESSION_STAT_UNASSISTED_FIELD_GOALS]!;
  team.shotClockViolations += data[offset + POSSESSION_STAT_SHOT_CLOCK_VIOLATIONS]!;
  if (points !== 0) {
    const periodPoints = team.periodPoints;
    const last = periodPoints.length - 1;
    periodPoints[last] = periodPoints[last]! + points;
  }
  const zoneAttempts = team.zoneAttempts;
  const zoneMakes = team.zoneMakes;
  const a = offset + POSSESSION_STAT_ZONE_ATTEMPTS;
  const m = offset + POSSESSION_STAT_ZONE_MAKES;
  zoneAttempts.rim += data[a]!;
  zoneAttempts.shortMid += data[a + 1]!;
  zoneAttempts.longMid += data[a + 2]!;
  zoneAttempts.cornerThree += data[a + 3]!;
  zoneAttempts.aboveBreakThree += data[a + 4]!;
  zoneMakes.rim += data[m]!;
  zoneMakes.shortMid += data[m + 1]!;
  zoneMakes.longMid += data[m + 2]!;
  zoneMakes.cornerThree += data[m + 3]!;
  zoneMakes.aboveBreakThree += data[m + 4]!;
}

function applyPlayer(player: RecorderPlayer, data: Float64Array, offset: number): void {
  player.points += data[offset + POSSESSION_STAT_POINTS]!;
  player.fieldGoalMakes += data[offset + POSSESSION_STAT_FIELD_GOAL_MAKES]!;
  player.fieldGoalAttempts += data[offset + POSSESSION_STAT_FIELD_GOAL_ATTEMPTS]!;
  player.threeMakes += data[offset + POSSESSION_STAT_THREE_MAKES]!;
  player.threeAttempts += data[offset + POSSESSION_STAT_THREE_ATTEMPTS]!;
  player.freeThrowMakes += data[offset + POSSESSION_STAT_FREE_THROW_MAKES]!;
  player.freeThrowAttempts += data[offset + POSSESSION_STAT_FREE_THROW_ATTEMPTS]!;
  player.offensiveRebounds += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUNDS]!;
  player.defensiveRebounds += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUNDS]!;
  player.assists += data[offset + POSSESSION_STAT_ASSISTS]!;
  player.steals += data[offset + POSSESSION_STAT_STEALS]!;
  player.blocks += data[offset + POSSESSION_STAT_BLOCKS]!;
  player.turnovers += data[offset + POSSESSION_STAT_TURNOVERS]!;
  player.fouls += data[offset + POSSESSION_STAT_FOULS]!;
  player.assistOpportunities += data[offset + POSSESSION_STAT_ASSIST_OPPORTUNITIES]!;
  player.offensiveReboundChances += data[offset + POSSESSION_STAT_OFFENSIVE_REBOUND_CHANCES]!;
  player.defensiveReboundChances += data[offset + POSSESSION_STAT_DEFENSIVE_REBOUND_CHANCES]!;
  player.contestedShots += data[offset + POSSESSION_STAT_CONTESTED_SHOTS]!;
  const zoneAttempts = player.zoneAttempts;
  const zoneMakes = player.zoneMakes;
  const a = offset + POSSESSION_STAT_ZONE_ATTEMPTS;
  const m = offset + POSSESSION_STAT_ZONE_MAKES;
  zoneAttempts.rim += data[a]!;
  zoneAttempts.shortMid += data[a + 1]!;
  zoneAttempts.longMid += data[a + 2]!;
  zoneAttempts.cornerThree += data[a + 3]!;
  zoneAttempts.aboveBreakThree += data[a + 4]!;
  zoneMakes.rim += data[m]!;
  zoneMakes.shortMid += data[m + 1]!;
  zoneMakes.longMid += data[m + 2]!;
  zoneMakes.cornerThree += data[m + 3]!;
  zoneMakes.aboveBreakThree += data[m + 4]!;
}

function applyOutput(runtime: _Runtime, output: Float64Array): void {
  const ctx = runtime.ctx;
  const layout = runtime.current;
  if (layout === null) throw new Error('possession: static preparation missing');
  ctx.state.secondsRemaining = output[POSSESSION_OUTPUT_SECONDS_REMAINING]!;
  const periodFouls = ctx.state.periodFouls;
  periodFouls[0] = output[POSSESSION_OUTPUT_PERIOD_FOULS]!;
  periodFouls[1] = output[POSSESSION_OUTPUT_PERIOD_FOULS + 1]!;
  const start = POSSESSION_STARTS[output[POSSESSION_OUTPUT_POSSESSION_START_INDEX]!];
  if (start !== undefined) ctx.possessionStart = start;
  const clock = output[POSSESSION_OUTPUT_SHOT_CLOCK]!;
  if (clock >= 0) {
    const target = ctx.shotClock ?? { remaining: clock };
    target.remaining = clock;
    ctx.shotClock = target;
  } else {
    delete ctx.shotClock;
  }
  let cursor = POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET;
  let foulsChanged = false;
  for (const side of [0, 1] as const) {
    const keys = ctx.preps[side].playerKeys;
    const personalFouls = ctx.personalFouls[side];
    const players = ctx.teams[side].players;
    for (let index = 0; index < players.length; index += 1) {
      const key = keys[index] ?? ctx.preps[side].keyOf(players[index]!);
      const next = output[cursor]!;
      if (personalFouls[key] !== next) {
        personalFouls[key] = next;
        foulsChanged = true;
      }
      cursor += 1;
    }
  }
  if (foulsChanged) ctx.foulsChanged = true;
  const recorder = runtime.recorder;
  for (const side of [0, 1] as const) {
    const count = layout.count[side];
    applyTeam(recorder.sides[side], output, cursor);
    cursor += POSSESSION_STAT_FIELDS;
    const active = recorder.activeRosterIndices(side);
    const sidePlayers = recorder.players[side];
    for (let slot = 0; slot < count; slot += 1) {
      const rosterIndex = active[slot];
      const player = rosterIndex === undefined ? undefined : sidePlayers[rosterIndex];
      if (player === undefined) {
        throw new Error(
          `possession: missing recorder player side=${String(side)} slot=${String(slot)} count=${String(count)} active=${String(active.length)} roster=${String(rosterIndex)}`,
        );
      }
      applyPlayer(player, output, cursor);
      cursor += POSSESSION_STAT_FIELDS;
    }
  }
  const heat = ctx.adaptationHeat;
  if (layout.count[0] === 5 && layout.count[1] === 5 && heat !== undefined) {
    const keys0 = ctx.preps[0].playerKeys;
    const keys1 = ctx.preps[1].playerKeys;
    const players0 = ctx.teams[0].players;
    const players1 = ctx.teams[1].players;
    for (let slot = 0; slot < 5; slot += 1) {
      const key0 = keys0[slot];
      const key1 = keys1[slot];
      heat.set(key0 ?? ctx.preps[0].keyOf(players0[slot]!), output[916 + slot]!);
      heat.set(key1 ?? ctx.preps[1].keyOf(players1[slot]!), output[921 + slot]!);
    }
    if (ctx.teamRhythmHeat !== undefined) {
      ctx.teamRhythmHeat[0] = output[926]!;
      ctx.teamRhythmHeat[1] = output[927]!;
    }
  }
}

export function resolvePossessionTripWithWasm(ctx: TripContext, offenseSide: SideIndex, recorder: GameRecorder): boolean {
  let runtime = _runtimes.get(ctx);
  if (runtime === undefined) {
    runtime = createRuntime(ctx, recorder);
    _runtimes.set(ctx, runtime);
  }
  runtime.recorder = recorder;
  runtime.currentOffense = offenseSide;
  const previous = _wasmState.activeRuntime;
  const nested = previous !== null;
  const snapshot = nested ? snapshotSharedKernel() : null;
  _wasmState.activeRuntime = runtime;
  try {
    return runTrip(runtime, offenseSide);
  } finally {
    _wasmState.activeRuntime = previous;
    if (snapshot !== null) restoreSharedKernel(snapshot);
  }
}

interface KernelSnapshot {
  readonly input: Float64Array;
  readonly output: Float64Array;
  readonly hook: Float64Array;
  readonly layout: _StaticLayout | null;
}

function snapshotSharedKernel(): KernelSnapshot {
  const wasm = _wasmRuntime();
  return {
    input: new Float64Array(wasm.memory.buffer, wasm.input_ptr(), POSSESSION_INPUT_DOUBLES).slice(),
    output: new Float64Array(wasm.memory.buffer, wasm.output_ptr(), POSSESSION_OUTPUT_DOUBLES).slice(),
    hook: new Float64Array(wasm.memory.buffer, wasm.hook_output_ptr(), POSSESSION_HOOK_DOUBLES).slice(),
    layout: _wasmState.loadedLayout,
  };
}

function restoreSharedKernel(snapshot: KernelSnapshot): void {
  const wasm = _wasmRuntime();
  new Float64Array(wasm.memory.buffer, wasm.input_ptr(), POSSESSION_INPUT_DOUBLES).set(snapshot.input);
  new Float64Array(wasm.memory.buffer, wasm.output_ptr(), POSSESSION_OUTPUT_DOUBLES).set(snapshot.output);
  new Float64Array(wasm.memory.buffer, wasm.hook_output_ptr(), POSSESSION_HOOK_DOUBLES).set(snapshot.hook);
  _wasmState.loadedLayout = snapshot.layout;
}

function runTrip(runtime: _Runtime, offenseSide: SideIndex): boolean {
  const ctx = runtime.ctx;
  const layout = cacheEntry(runtime);
  if (_wasmState.loadedLayout !== layout) loadStatic(runtime, layout);
  writeDynamic(runtime, offenseSide);
  const status = _wasmRuntime().run_trip();
  if (status !== 0) throw new Error(`possession kernel failed: ${String(status)}`);
  const output = _outputView(_wasmRuntime().output_ptr(), POSSESSION_OUTPUT_DOUBLES);
  applyOutput(runtime, output);
  if (layout.internalRng) ctx.rng.setState?.(output[POSSESSION_OUTPUT_RNG_STATE] ?? 0);
  return (output[POSSESSION_OUTPUT_ENDED] ?? 0) !== 0;
}

export {
  assistBase,
  blockComponents,
  buildAssistVariants,
  buildBlockVariants,
  buildShotVariants,
  eraProfileContentId,
  markTeamPrepContentStable,
  shotComponents,
  simulationPlayerContentId,
} from './possession-player-tables.ts';
