import type { EraSimulationProfile, ShotZone, SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import type { Rng } from './rng.ts';
import type { GameRecorder, SideIndex } from './recorder.ts';
import type { ActionType, PossessionStartType } from './usage.ts';
import type { HavocRuntimeHooks, HavocEvidence } from './havoc-runtime.ts';
import type { ApronRuntimeHooks } from './apron-runtime.ts';
import { prepareTeam, type TeamPrep, type TeamPrepOptions } from './prepare.ts';
import { assistBase, resolvePossessionTripWithWasm } from './possession-wasm.ts';
import type { EffectsHook } from '../game/effects.ts';

export interface TripResolution {
  secondsElapsed: number;
  ended: boolean;
}
export interface GameState {
  periodFouls: [number, number];
  periodIndex: number;
  secondsRemaining: number;
}
export function createGameState(): GameState {
  return { periodFouls: [0, 0], periodIndex: 0, secondsRemaining: 0 };
}
export interface TripContext {
  rng: Rng;
  recorder: GameRecorder;
  state: GameState;
  profile: EraSimulationProfile;
  teams: [SimulationTeam, SimulationTeam];
  teamUnits: [readonly string[], readonly string[]];
  personalFouls: [Record<string, number>, Record<string, number>];
  preps: [TeamPrep, TeamPrep];
  passingAnchorFactor: number;
  possessionStart: PossessionStartType;
  shotClock?: { remaining: number };
  effects?: EffectsHook;
  havoc?: HavocRuntimeHooks;
  apron?: ApronRuntimeHooks;
  disqualificationLimit?: number;
  externalRng?: boolean;
  prepOptions?: TeamPrepOptions;
  /** Coverage heat per player key (defensive adaptation), 5v5 trips. */
  adaptationHeat?: Map<string, number>;
  /** Team rhythm heat per side (defense keyed to recent makes), 5v5 trips. */
  teamRhythmHeat?: [number, number];
  /** Active player keys cached by the game loop until the next lineup sync. */
  activePlayerKeys?: ReadonlySet<string>;
  /** Set when the kernel reported changed personal-foul counts this trip. */
  foulsChanged?: boolean;
}
export function createTripContext(
  rng: Rng,
  recorder: GameRecorder,
  state: GameState,
  profile: EraSimulationProfile,
  teams: [SimulationTeam, SimulationTeam],
  effects?: EffectsHook,
  preps?: [TeamPrep, TeamPrep],
  prepOptions?: TeamPrepOptions,
): TripContext {
  return {
    rng,
    recorder,
    state,
    profile,
    teams,
    teamUnits: [unitVersionIdsOf(teams[0]), unitVersionIdsOf(teams[1])],
    personalFouls: [Object.create(null) as Record<string, number>, Object.create(null) as Record<string, number>],
    preps: preps ?? [prepareTeam(teams[0], profile, prepOptions), prepareTeam(teams[1], profile, prepOptions)],
    passingAnchorFactor: 0.5 + (profile.parameters.assistAnchorRating - 50) / 100,
    possessionStart: 'neutral',
    adaptationHeat: new Map<string, number>(),
    teamRhythmHeat: [0, 0],
    ...(effects !== undefined ? { effects } : {}),
    ...(prepOptions !== undefined ? { prepOptions } : {}),
  };
}
export function resolveTrip(ctx: TripContext, offenseSide: SideIndex): TripResolution {
  const startedRemaining = ctx.state.secondsRemaining;
  ctx.apron?.beginPossession(offenseSide);
  let ended: boolean;
  try {
    ended = resolvePossessionTripWithWasm(ctx, offenseSide, ctx.recorder);
  } finally {
    ctx.apron?.endPossession();
  }
  decayBenchAdaptationHeat(ctx);
  return { secondsElapsed: startedRemaining - ctx.state.secondsRemaining, ended };
}
/** Match the kernel's per-shot 0.96 heat decay for players sitting on the bench. */
export function decayBenchAdaptationHeat(ctx: TripContext, decay = 0.96): void {
  const heat = ctx.adaptationHeat;
  if (heat === undefined || heat.size === 0) return;
  if (ctx.teams[0].players.length !== 5 || ctx.teams[1].players.length !== 5) return;
  let active = ctx.activePlayerKeys;
  if (active === undefined) {
    const computed = new Set<string>();
    for (const side of [0, 1] as const) {
      const prep = ctx.preps[side];
      for (const player of ctx.teams[side].players) computed.add(prep.keyOf(player));
    }
    active = computed;
  }
  for (const [key, value] of heat) {
    if (!active.has(key)) heat.set(key, value * decay);
  }
}
function unitVersionIdsOf(team: SimulationTeam): readonly string[] {
  return team.players.map((player) => player.playerVersionId ?? `missing:${player.playerId}`);
}
export function assistProbabilityPure(
  profile: EraSimulationProfile,
  passingAnchorFactor: number,
  passer: SimulationPlayer,
  action: ActionType,
  zone: ShotZone,
  shooter: SimulationPlayer,
  effectsAdjustment = 0,
  evidence?: HavocEvidence,
): number {
  const base = assistBase(profile, passingAnchorFactor, passer, action, zone, shooter, evidence);
  return Math.min(0.99, Math.max(0.05, base + effectsAdjustment));
}
