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
  personalFouls: [Map<string, number>, Map<string, number>];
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
  /** Made threes per player key (defensive adaptation heat), 5v5 trips. */
  adaptationThreeMade?: Map<string, number>;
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
    personalFouls: [new Map<string, number>(), new Map<string, number>()],
    preps: preps ?? [prepareTeam(teams[0], profile, prepOptions), prepareTeam(teams[1], profile, prepOptions)],
    passingAnchorFactor: 0.5 + (profile.parameters.assistAnchorRating - 50) / 100,
    possessionStart: 'neutral',
    adaptationThreeMade: new Map<string, number>(),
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
  return { secondsElapsed: startedRemaining - ctx.state.secondsRemaining, ended };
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
