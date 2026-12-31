import type { EraSimulationProfile, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import { SHOT_ZONES } from '../domain/zones.ts';
import { ENGINE_CONSTANTS as C } from './constants.ts';
import type { TeamPrep } from './prepare.ts';
import type { SideIndex } from './recorder.ts';
import type { WeightedPickTable } from './rng.ts';
import { ACTION_TYPES } from './usage.ts';
import { encodeTeamActionAndShotTables, encodeTeamPickTables } from './possession-tables.ts';
import { getPossessionWasmModule } from './wasm-host.ts';
import {
  POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET,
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
} from './wasm/possession-layout.gen.ts';
import {
  _TEAM_TABLES_CONTENT_LIMIT,
  _assistPasserFactorsForPlayer,
  _blockTablesForPlayer,
  _contentStablePreps,
  _contestPenaltiesForPlayer,
  _finisherFactorsForPlayer,
  _pickScratchWriter,
  _playerVersion,
  _restScratchWriter,
  _shotBaseDataForPlayer,
  _teamTablesCache,
  _teamTablesContentCache,
  _teamTablesContentKey,
} from './possession-player-tables.ts';
import type { _CachedTeamTables, _RelativePickTable, _Runtime } from './possession-player-tables.ts';
import { _evidenceState, _playerAt, _teamIndex, _wasmState } from './possession-static.ts';

export interface _PossessionWasm {
  memory: WebAssembly.Memory;
  input_ptr(): number;
  output_ptr(): number;
  hook_output_ptr(): number;
  run_trip(): number;
}

export function _buildCachedTeamTables(
  team: SimulationTeam,
  prep: TeamPrep,
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
): _CachedTeamTables {
  const existing = _teamTablesCache.get(prep);
  if (
    existing !== undefined &&
    existing.profile === profile &&
    existing.players === team.players &&
    existing.passingAnchorFactor === passingAnchorFactor
  ) {
    return existing;
  }
  const extraKey = _contentStablePreps.get(prep);
  const contentKey = extraKey !== undefined ? _teamTablesContentKey(team, prep, profile, passingAnchorFactor, extraKey) : null;
  if (contentKey !== null) {
    const shared = _teamTablesContentCache.get(contentKey);
    if (shared !== undefined) {
      _teamTablesContentCache.delete(contentKey);
      _teamTablesContentCache.set(contentKey, shared);
      const promoted: _CachedTeamTables = { ...shared, players: team.players };
      _teamTablesCache.set(prep, promoted);
      return promoted;
    }
  }
  const keyOf = (player: SimulationPlayer): string => prep.keyOf(player);
  const count = team.players.length;
  _pickScratchWriter.length = 0;
  const pickTables: _RelativePickTable[] = [];
  const pushPick = (value: WeightedPickTable, items: readonly unknown[]): void => {
    pickTables.push({ offset: _pickScratchWriter.length, entry: { items, table: value } });
    _pickScratchWriter.pushTable(value);
  };
  encodeTeamPickTables(_pickScratchWriter, pushPick, prep, team.players, profile);

  const actionCount = ACTION_TYPES.length;
  const zoneCount = SHOT_ZONES.length;
  const perPlayerCells = actionCount * zoneCount;
  const cellCount = count * perPlayerCells;
  _restScratchWriter.length = 0;
  const restTables: _RelativePickTable[] = [];
  const pushRest = (value: WeightedPickTable, items: readonly unknown[]): void => {
    restTables.push({ offset: _restScratchWriter.length, entry: { items, table: value } });
    _restScratchWriter.pushTable(value);
  };
  encodeTeamActionAndShotTables(_restScratchWriter, pushRest, prep, team.players, keyOf, 'possession');
  _restScratchWriter.reserve(count * zoneCount + 18 * cellCount + count);
  const contestBuf = _restScratchWriter.buffer;
  for (let slot = 0; slot < count; slot += 1) {
    const defender = team.players[slot];
    if (defender === undefined) continue;
    const responsibilitySlot = prep.responsibilitySlots[slot] ?? slot;
    contestBuf.set(_contestPenaltiesForPlayer(defender, responsibilitySlot), _restScratchWriter.length);
    _restScratchWriter.length += zoneCount;
  }
  const shotStart = _restScratchWriter.length;
  const shotBuf = _restScratchWriter.buffer;
  const spacingBonus = (prep.spacing - 0.5) * C.spacingBonusScale;
  const gravity = prep.interactionPass ? prep.spacingBonusByShooter : null;
  const twoPointStart = 0;
  const threePointStart = 3;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    if (player === undefined) continue;
    const anchor = prep.twoPointAnchor.get(keyOf(player)) ?? null;
    const penalty = prep.interactionPass ? 0 : (prep.volumePenalty.get(keyOf(player)) ?? 0);
    const baseData = _shotBaseDataForPlayer(player, profile, anchor, penalty);
    const offset = playerIndex * perPlayerCells;
    for (let component = 0; component < 7; component += 1) {
      const dst0 = shotStart + component * cellCount + offset;
      const dst1 = dst0 + 7 * cellCount;
      const srcBase = component * perPlayerCells;
      if (component === 3) {
        const shooterGravity = gravity?.[playerIndex];
        for (let actionIndex = 0; actionIndex < actionCount; actionIndex += 1) {
          const aOff = actionIndex * zoneCount;
          for (let zoneIndex = twoPointStart; zoneIndex < threePointStart; zoneIndex += 1) {
            const value = shooterGravity?.[zoneIndex] ?? spacingBonus;
            shotBuf[dst0 + aOff + zoneIndex] = value;
            shotBuf[dst1 + aOff + zoneIndex] = value;
          }
          for (let zoneIndex = threePointStart; zoneIndex < zoneCount; zoneIndex += 1) {
            const value = shooterGravity?.[zoneIndex] ?? 0;
            shotBuf[dst0 + aOff + zoneIndex] = value;
            shotBuf[dst1 + aOff + zoneIndex] = value;
          }
        }
      } else {
        const slice = baseData.subarray(srcBase, srcBase + perPlayerCells);
        shotBuf.set(slice, dst0);
        shotBuf.set(slice, dst1);
        if (component === 5 && prep.interactionPass) {
          const leagueOffset = C.interaction.leagueMakeOffset;
          const rimExtra = C.interaction.leagueRimMakeOffsetExtra;
          for (let cell = 0; cell < perPlayerCells; cell += 1) {
            const offset = leagueOffset + (cell % zoneCount === 0 ? rimExtra : 0);
            shotBuf[dst0 + cell] = (shotBuf[dst0 + cell] ?? 0) - offset;
            shotBuf[dst1 + cell] = (shotBuf[dst1 + cell] ?? 0) - offset;
          }
        }
      }
    }
  }
  _restScratchWriter.length = shotStart + 14 * cellCount;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    _restScratchWriter.buffer[_restScratchWriter.length] = player === undefined ? -1 : (prep.twoPointAnchor.get(keyOf(player)) ?? -1);
    _restScratchWriter.length += 1;
  }
  const blockStart = _restScratchWriter.length;
  const blockBuf = _restScratchWriter.buffer;
  for (let playerIndex = 0; playerIndex < count; playerIndex += 1) {
    const player = team.players[playerIndex];
    if (player === undefined) continue;
    const block = _blockTablesForPlayer(player);
    const offset = playerIndex * perPlayerCells;
    blockBuf.set(block.value, blockStart + offset);
    blockBuf.set(block.value, blockStart + cellCount + offset);
    blockBuf.set(block.max, blockStart + 2 * cellCount + offset);
    blockBuf.set(block.max, blockStart + 3 * cellCount + offset);
  }
  _restScratchWriter.length = blockStart + 4 * cellCount;

  const assistData = new Float64Array(count * count * perPlayerCells);
  const anchorDivisor = 1 / Math.max(1e-9, passingAnchorFactor);
  let assistIndex = 0;
  const finishers: (Float64Array | undefined)[] = new Array<Float64Array | undefined>(count);
  for (let s = 0; s < count; s += 1) {
    const shooter = team.players[s];
    if (shooter !== undefined) finishers[s] = _finisherFactorsForPlayer(shooter);
  }
  for (let p = 0; p < count; p += 1) {
    const passer = team.players[p];
    if (passer === undefined) continue;
    const passerFactors = _assistPasserFactorsForPlayer(passer, profile);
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

  const cached: _CachedTeamTables = {
    profile,
    players: team.players,
    passingAnchorFactor,
    pickData: _pickScratchWriter.finish(),
    pickTables,
    restData: _restScratchWriter.finish(),
    restTables,
    assistData,
  };
  _teamTablesCache.set(prep, cached);
  if (contentKey !== null) {
    _teamTablesContentCache.set(contentKey, cached);
    if (_teamTablesContentCache.size > _TEAM_TABLES_CONTENT_LIMIT) {
      const oldest = _teamTablesContentCache.keys().next().value;
      if (oldest !== undefined) _teamTablesContentCache.delete(oldest);
    }
  }
  return cached;
}

export function _wasmRuntime(): _PossessionWasm {
  if (_wasmState.sharedWasm !== null) return _wasmState.sharedWasm;
  const kernel = (): _PossessionWasm => {
    if (_wasmState.sharedWasm === null) throw new Error('possession: kernel is not initialized');
    return _wasmState.sharedWasm;
  };
  const memoryView = (pointer: number, length: number): Float64Array => new Float64Array(kernel().memory.buffer, pointer, length);
  const current = (): _Runtime => {
    if (_wasmState.activeRuntime === null) throw new Error('possession: no active trip runtime');
    return _wasmState.activeRuntime;
  };
  const instance = new WebAssembly.Instance(getPossessionWasmModule(), {
    env: {
      ...Object.fromEntries(
        ['derived_create', 'derived_next_host', 'derived_pick_host', 'derived_int_host'].map((name) => [
          name,
          () => {
            throw new Error('possession: derived RNG requires battle context');
          },
        ]),
      ),
      rng_next: () => current().ctx.rng.next(),
      rng_chance: (probability: number) => (current().ctx.rng.chance(probability) ? 1 : 0),
      rng_pick: (pointer: number, length: number) => {
        const runtime = current();
        const offset = (pointer - kernel().input_ptr()) / 8;
        const entry = runtime.current?.pickTables.get(offset);
        if (entry === undefined) {
          throw new Error(`possession: missing pick table offset=${String(offset)} length=${String(length)}`);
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
        return ctx.havoc?.cancelTurnover(offense as SideIndex, _playerAt(ctx, offense as SideIndex, handler)) ? 1 : 0;
      },
      hook_turnover: (offense: number, handler: number, cancelled: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onTurnover(offense as SideIndex, _playerAt(ctx, offense as SideIndex, handler), cancelled !== 0);
      },
      hook_steal: (defense: number, stealer: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onSteal(defense as SideIndex, _playerAt(ctx, defense as SideIndex, stealer));
      },
      hook_shot_plan: (out: number, offense: number, defense: number, shooter: number, zone: number, action: number, passed: number) => {
        const ctx = current().ctx;
        if (ctx.havoc === undefined) return 0;
        const offenseSide = offense as SideIndex;
        const defenseSide = defense as SideIndex;
        const plan = ctx.havoc.planShot({
          offense: offenseSide,
          defense: defenseSide,
          shooter: _playerAt(ctx, offenseSide, shooter),
          zone: SHOT_ZONES[zone] ?? 'rim',
          action: ACTION_TYPES[action] ?? 'isolation',
          passed: passed !== 0,
        });
        const prep = ctx.preps[defenseSide];
        const slot =
          plan.defender === null ? -1 : (prep.slotByPlayerId.get(prep.keyOf(plan.defender)) ?? _teamIndex(ctx, defenseSide, plan.defender));
        const target = memoryView(out, POSSESSION_HOOK_SHOT_PLAN_DOUBLES);
        target[POSSESSION_HOOK_SHOT_PLAN_DEFENDER_SLOT] = slot;
        target[POSSESSION_HOOK_SHOT_PLAN_CONTEST_SCALE] = plan.coverage.contestScale;
        target[POSSESSION_HOOK_SHOT_PLAN_CONTEST_POINT_DELTA] = plan.coverage.contestPointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_MAKE_POINT_DELTA] = plan.coverage.makePointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_BLOCK_POINT_DELTA] = plan.coverage.blockPointDelta;
        target[POSSESSION_HOOK_SHOT_PLAN_SHOT_KIND] = plan.shotKind === 'dunk' ? 2 : plan.shotKind === 'layup' ? 1 : 0;
        target[POSSESSION_HOOK_SHOT_PLAN_PUTBACK] = plan.putback ? 1 : 0;
        target[POSSESSION_HOOK_SHOT_PLAN_RESERVED] = 0;
        if (plan.defender === null && ctx.havoc.shotReach !== undefined) {
          const defenders = ctx.teams[defenseSide].players;
          for (let index = 0; index < defenders.length; index += 1) {
            const defender = defenders[index];
            if (defender === undefined) continue;
            const reach = ctx.havoc.shotReach(defender, SHOT_ZONES[zone] ?? 'rim');
            target[POSSESSION_HOOK_SHOT_PLAN_REACH_CONTEST_POINT_DELTA + index] = reach.contestPointDelta;
            target[POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA + index] = reach.blockPointDelta;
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
          fouler: _playerAt(ctx, foulerSideIndex, fouler),
          foulerSide: foulerSideIndex,
          offenseSide: offenseSideIndex,
          shooter: shooter >= 0 ? _playerAt(ctx, offenseSideIndex, shooter) : null,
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
        target[POSSESSION_HOOK_FOUL_DOUBLE_OR_NOTHING_FREE_THROWS] = awards.doubleOrNothingFreeThrows;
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
          shooter: _playerAt(ctx, offenseSide, shooter),
          made: made !== 0,
          three: three !== 0,
          passed: passed !== 0,
          shotKind: shotKind === 2 ? 'dunk' : shotKind === 1 ? 'layup' : 'jumper',
          putback: putback !== 0,
          zone: SHOT_ZONES[zone] ?? 'rim',
        });
        const layout = runtime.current;
        if (layout !== null && layout.hasHavoc && ctx.havoc !== undefined) {
          const evidenceOffset = POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET + layout.count[0] + layout.count[1];
          const index = evidenceOffset + (offenseSide === 0 ? 0 : layout.count[0]) + shooter;
          const target = memoryView(_wasmRuntime().input_ptr() + (layout.dynamicOffset + index) * 8, 1);
          target[0] = _evidenceState(ctx, _playerAt(ctx, offenseSide, shooter));
        }
      },
      hook_free_throw: (side: number, shooter: number, made: number, bonus: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onFreeThrow({
          side: side as SideIndex,
          shooter: _playerAt(ctx, side as SideIndex, shooter),
          made: made !== 0,
          bonus: bonus !== 0,
        });
      },
      hook_assist: (offense: number, assister: number, scorer: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onAssist(
          offense as SideIndex,
          _playerAt(ctx, offense as SideIndex, assister),
          _playerAt(ctx, offense as SideIndex, scorer),
        );
      },
      hook_rebound: (side: number, rebounder: number, offensive: number) => {
        const ctx = current().ctx;
        ctx.havoc?.onRebound(side as SideIndex, _playerAt(ctx, side as SideIndex, rebounder), offensive !== 0);
      },
      hook_block: (defense: number, blocker: number, shooter: number) => {
        const ctx = current().ctx;
        const defenseSide = defense as SideIndex;
        ctx.havoc?.onBlock(defenseSide, _playerAt(ctx, defenseSide, blocker), _playerAt(ctx, (1 - defenseSide) as SideIndex, shooter));
      },
      hook_pass_intercepted: (passer: number, defender: number) => {
        const runtime = current();
        const ctx = runtime.ctx;
        const offenseSide = runtime.currentOffense;
        const defenseSide = (1 - offenseSide) as SideIndex;
        ctx.apron?.onPassIntercepted?.(_playerAt(ctx, offenseSide, passer), _playerAt(ctx, defenseSide, defender));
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
          handler: _playerVersion(_playerAt(ctx, offense, handler)),
          ...(shooterValid !== 0 ? { shooter: _playerVersion(_playerAt(ctx, offense, shooter)) } : {}),
          ...(defenderValid !== 0 ? { defender: _playerVersion(_playerAt(ctx, defense, defender)) } : {}),
          reboundContestCounts: [rebound0, rebound1],
        });
      },
    },
  });
  const exported: unknown = instance.exports;
  _wasmState.sharedWasm = exported as _PossessionWasm;
  return _wasmState.sharedWasm;
}

export {
  assistBase,
  blockComponents,
  buildAssistVariants,
  buildBlockVariants,
  buildShotVariants,
  eraProfileContentId,
  markTeamPrepContentStable,
  resolvePossessionTripWithWasm,
  shotComponents,
  simulationPlayerContentId,
} from './possession-runtime.ts';
