import {
  type EraSimulationProfile,
  type FullCourtGameResult as FullCourtGameResultContract,
  type FullCourtLineupStint as FullCourtLineupStintContract,
  type FullCourtOffensiveHierarchy,
  type FullCourtPlayerLine as FullCourtPlayerLineContract,
  type FullCourtTactics,
  type FullCourtTapeEvent as FullCourtTapeEventContract,
  type FullCourtTapePlayerDelta as FullCourtTapePlayerDeltaContract,
  type FullCourtTeamResult as FullCourtTeamResultContract,
  type Seed,
  type SimulationPlayer,
  type SimulationTeam,
} from '@hoop-rush/data-contracts';
import { hexSeed } from '../challenge/seeds.ts';
import type { EffectsHook } from '../game/effects.ts';
import { freeThrowProbability } from '../sim/fouls.ts';
import { eraProfileContentId, markTeamPrepContentStable, simulationPlayerContentId } from '../sim/possession-wasm.ts';
import { LEAGUE_TALENT_COMPRESSION, prepareTeam, type TeamPrep } from '../sim/prepare.ts';
import { GameRecorder, type SideIndex } from '../sim/recorder.ts';
import type { TripContext } from '../sim/possession.ts';
import { type Rng } from '../sim/rng.ts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_HALFTIME_RECOVERY,
  FULL_COURT_HARD_CAP_BUFFER_SECONDS,
  FULL_COURT_OVERTIME_PLAYER_SECONDS,
  FULL_COURT_PERIOD_BREAK_RECOVERY,
  FULL_COURT_BENCH_RECOVERY_SECONDS,
  FULL_COURT_STAMINA_SECONDS,
  fatigueBucketOf,
  fatigueLevelOf,
  fatiguedPlayer,
  planSubstitution,
  type FullCourtAvailabilityEntry,
  type FullCourtRotationContext,
  type FullCourtRotationPlan,
  type FullCourtRotationPlanInput,
  type FullCourtRotationSnapshot,
  type FullCourtRotationUnit,
  type FullCourtStaggeringInput,
} from './rotation.ts';
import { applyFullCourtTacticsToPrep, fullCourtPressureEnergyScale } from './tactics.ts';

export const FULL_COURT_SEED_VERSION = 'full-court-v1';

export const REGULATION_PERIOD_SECONDS = 720;
export const OVERTIME_PERIOD_SECONDS = 300;
const MAX_SUBSTITUTIONS_PER_BOUNDARY = 8;

export type FullCourtSeedStream = 'possession' | 'tip' | 'technical' | 'injury';

export function fullCourtStreamSeed(seed: Seed, stream: FullCourtSeedStream): Seed {
  return hexSeed(`hoop-rush:${FULL_COURT_SEED_VERSION}:${seed}:${stream}`);
}

export interface FullCourtTeamGameInput {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
  readonly rotation?: FullCourtRotationPlanInput;
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
}

export interface FullCourtGameInput {
  readonly schemaVersion: 1;
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly dataVersion: string;
  readonly profile: EraSimulationProfile;
  readonly home: FullCourtTeamGameInput;
  readonly away: FullCourtTeamGameInput;
}

type ReadonlyDeep<T> = T extends string | number | boolean | bigint | symbol | null | undefined
  ? T
  : T extends object
    ? { readonly [Key in keyof T]: ReadonlyDeep<T[Key]> }
    : T;

export type FullCourtLineupStint = ReadonlyDeep<FullCourtLineupStintContract>;
export type FullCourtPlayerLine = ReadonlyDeep<FullCourtPlayerLineContract>;
export type FullCourtTeamResult = ReadonlyDeep<Omit<FullCourtTeamResultContract, 'units'>> & {
  readonly units: readonly FullCourtRotationUnit[];
};
export type FullCourtGameResult = ReadonlyDeep<Omit<FullCourtGameResultContract, 'home' | 'away'>> & {
  readonly home: FullCourtTeamResult;
  readonly away: FullCourtTeamResult;
};
export type FullCourtTapeEvent = ReadonlyDeep<FullCourtTapeEventContract>;
export type FullCourtTapePlayerDelta = ReadonlyDeep<FullCourtTapePlayerDeltaContract>;

export interface FullCourtInGameInjury {
  readonly teamId: string;
  readonly playerId: SimulationPlayer['playerId'];
  readonly playerVersionId: string | undefined;
  readonly period: number;
  readonly clockSeconds: number;
}

export interface FullCourtCoachRosterEntry {
  readonly playerId: string;
  readonly playerVersionId: string | undefined;
  readonly displayName: string;
}

export interface FullCourtCoachContext {
  /** 0-based period index (0 = first quarter, 3 = fourth quarter, 4+ = overtime). */
  readonly period: number;
  readonly secondsRemaining: number;
  readonly periodSecondsRemaining: number;
  readonly globalSeconds: number;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly homePlayerIds: readonly string[];
  readonly awayPlayerIds: readonly string[];
  readonly homeFouls: Readonly<Record<string, number>>;
  readonly awayFouls: Readonly<Record<string, number>>;
  readonly homeRoster: readonly FullCourtCoachRosterEntry[];
  readonly awayRoster: readonly FullCourtCoachRosterEntry[];
  readonly deadBall: boolean;
}

export interface FullCourtCoachDecision {
  readonly homeClosingFive?: readonly string[];
  readonly awayClosingFive?: readonly string[];
  readonly homeTimeout?: boolean;
  readonly awayTimeout?: boolean;
  readonly homeChallenge?: { readonly playerId: string; readonly upheld: boolean };
  readonly awayChallenge?: { readonly playerId: string; readonly upheld: boolean };
}

export interface FullCourtGameOptions {
  readonly record?: boolean;
  readonly lineupFacts?: boolean;
  readonly effects?: EffectsHook;
  readonly coach?: (context: FullCourtCoachContext) => FullCourtCoachDecision | void;
  readonly inGameInjuryHazards?: Readonly<Partial<Record<'home' | 'away', Readonly<Record<string, number>>>>>;
  /** Calibration/experiment switch: disables home-court make bonus. */
  readonly neutralVenue?: boolean;
  /** Multiplies the era-scaled home-court make bonus (playoff crowds: >1). */
  readonly homeCourtBonusScale?: number;
  /** Playoff foul tolerance: 4+ foul players exempt from fatigue/pace pulls. */
  readonly playoffFoulTolerance?: boolean;
  /** Runtime ironman cap in regulation seconds (OT extends per period). */
  readonly maxPlayerSeconds?: number;
  /** Scales on-court fatigue drain; 0 keeps everyone fresh for experiments. */
  readonly fatigueScale?: number;
  /** Disables the league interaction pass when false (default true). */
  readonly interactionPass?: boolean;
  /** Scales defensive adaptation strength (default 1; authored challenge states pass 0). */
  readonly adaptationScale?: number;
}

export interface FullCourtRecordedGameOutput {
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[];
}

export interface FullCourtLineupFactRow {
  readonly playerIds: readonly string[];
  readonly seconds: number;
  readonly offensivePossessions: number;
  readonly defensivePossessions: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
}

export interface FullCourtLineupPairFactRow {
  readonly homePlayerIds: readonly string[];
  readonly awayPlayerIds: readonly string[];
  readonly homePossessions: number;
  readonly awayPossessions: number;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly homeFga: number;
  readonly awayFga: number;
  readonly homeFta: number;
  readonly awayFta: number;
  readonly homeTurnovers: number;
  readonly awayTurnovers: number;
  readonly homeAssists: number;
  readonly awayAssists: number;
}

export interface FullCourtGameLineupFacts {
  readonly home: readonly FullCourtLineupFactRow[];
  readonly away: readonly FullCourtLineupFactRow[];
  readonly pairs: readonly FullCourtLineupPairFactRow[];
}

interface LineupState {
  readonly players: readonly SimulationPlayer[];
  readonly team: SimulationTeam;
  readonly prep: TeamPrep;
  readonly units: readonly string[];
  readonly key: number | string;
}

interface StintRecord {
  readonly playerIds: readonly string[];
  readonly startSeconds: number;
  readonly pointsAtStart: number;
  readonly possessionsAtStart: number;
}

const SHARED_PREP_CACHE_LIMIT = 512;
const SHARED_PREP_CACHE = new Map<string, TeamPrep>();

function stableCacheFragment(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableCacheFragment).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableCacheFragment(record[key])}`)
    .join(',')}}`;
}

function fullCourtTacticsCacheKey(
  tactics: FullCourtTactics,
  opponentDefense: FullCourtTactics['defense'],
  hierarchy: FullCourtOffensiveHierarchy | undefined,
): string {
  const base = `${tactics.offense}|${tactics.defense}|${tactics.ballMovement === true ? '1' : '0'}|${opponentDefense}`;
  return hierarchy === undefined ? base : `${base}|h:${stableCacheFragment(hierarchy)}`;
}

export class RotationRuntime {
  readonly plan: FullCourtRotationPlan;
  readonly side: SideIndex;
  readonly teamId: string;
  readonly displayName: string;
  readonly pressureEnergyScale: number;
  readonly slots: number[];
  readonly energy: number[];
  readonly playedSeconds: number[];
  readonly stintSeconds: number[];
  readonly fouls: number[];
  readonly emergency: boolean[];
  readonly injured: boolean[];
  readonly stints: FullCourtLineupStint[] = [];
  technicalFouls = 0;
  teamSecondsPlayed = 0;
  lineup: LineupState;
  private stint: StintRecord;
  private readonly profile: EraSimulationProfile;
  private readonly profileContentId: number;
  private readonly playerContentIds = new WeakMap<SimulationPlayer, number>();
  readonly tactics: FullCourtTactics;
  private readonly opponentDefense: FullCourtTactics['defense'];
  private readonly hierarchy: FullCourtOffensiveHierarchy | undefined;
  private readonly interactionPass: boolean;
  private readonly adaptationScale: number;
  private readonly tacticsCacheKey: string;
  private readonly playerCache: Array<Map<number, SimulationPlayer>>;
  private readonly prepCache = new Map<number | string, LineupState>();
  private cachedActivePlayerIds: readonly string[] | null = null;
  private cachedSlotIndices: readonly number[] | null = null;

  constructor(
    plan: FullCourtRotationPlan,
    side: SideIndex,
    teamId: string,
    displayName: string,
    profile: EraSimulationProfile,
    tactics: FullCourtTactics,
    opponentDefense: FullCourtTactics['defense'],
    hierarchy: FullCourtOffensiveHierarchy | undefined,
    interactionPass = true,
    adaptationScale = 1,
  ) {
    this.plan = plan;
    this.side = side;
    this.teamId = teamId;
    this.displayName = displayName;
    this.pressureEnergyScale = fullCourtPressureEnergyScale(tactics);
    this.profile = profile;
    this.profileContentId = eraProfileContentId(profile);
    this.tactics = tactics;
    this.opponentDefense = opponentDefense;
    this.hierarchy = hierarchy;
    this.interactionPass = interactionPass;
    this.adaptationScale = adaptationScale;
    this.tacticsCacheKey = fullCourtTacticsCacheKey(tactics, opponentDefense, hierarchy);
    this.slots = [...plan.startingSlots];
    this.energy = [...plan.startingEnergy];
    this.playedSeconds = plan.roster.map(() => 0);
    this.stintSeconds = plan.roster.map(() => 0);
    this.fouls = plan.roster.map(() => 0);
    this.emergency = plan.roster.map(() => false);
    this.injured = plan.roster.map(() => false);
    this.playerCache = Array.from({ length: plan.roster.length }, () => new Map<number, SimulationPlayer>());
    this.lineup = this.buildLineup(this.lineupKey());
    this.stint = { playerIds: this.activePlayerIds(), startSeconds: 0, pointsAtStart: 0, possessionsAtStart: 0 };
  }

  playerAt(index: number): SimulationPlayer {
    const player = this.plan.roster[index];
    if (player === undefined) {
      throw new Error(`full court: no roster player at index ${String(index)}`);
    }
    return player;
  }

  levelOf(index: number): number {
    return fatigueLevelOf(this.energy[index] ?? 0);
  }

  injure(index: number): void {
    this.injured[index] = true;
  }

  hasHealthyReserve(): boolean {
    const roster = this.plan.roster;
    let activeMask = 0;
    for (let slot = 0; slot < this.slots.length; slot += 1) activeMask |= 1 << this.slots[slot]!;
    for (let index = 0; index < roster.length; index += 1) {
      if ((activeMask & (1 << index)) !== 0) continue;
      if (this.plan.available[index] !== true || this.injured[index] === true) continue;
      if ((this.fouls[index] ?? 0) >= FULL_COURT_FOUL_LIMIT) continue;
      return true;
    }
    return false;
  }

  activeRecorderIndices(): readonly number[] {
    return this.slots;
  }

  /**
   * Memoized until a substitution swaps a slot: lineups are read every trip
   * (tape/facts tracking, stints) but only change at dead-ball boundaries.
   * Callers must not mutate the returned array; invalidation replaces it.
   */
  activePlayerIds(): readonly string[] {
    const cached = this.cachedActivePlayerIds;
    const cachedSlots = this.cachedSlotIndices;
    if (cached !== null && cachedSlots !== null && cachedSlots.length === this.slots.length) {
      let unchanged = true;
      for (let index = 0; index < this.slots.length; index += 1) {
        if (cachedSlots[index] !== this.slots[index]) {
          unchanged = false;
          break;
        }
      }
      if (unchanged) return cached;
    }
    const ids = this.slots.map((index) => this.playerAt(index).playerId);
    this.cachedActivePlayerIds = ids;
    this.cachedSlotIndices = [...this.slots];
    return ids;
  }

  invalidateActivePlayerIds(): void {
    this.cachedActivePlayerIds = null;
    this.cachedSlotIndices = null;
  }

  private lineupKey(): number {
    // Bucket fatigue to the same half-steps fatiguedPlayer() applies, so the
    // key only changes when the prepared players actually change — not on
    // every trip as energy drains continuously.
    const indices = this.activeRecorderIndices();
    let key = 0;
    for (const index of indices) key = key * 256 + index * 16 + fatigueBucketOf(this.levelOf(index)) * 2;
    return key;
  }

  private playerContentIdFor(player: SimulationPlayer): number {
    // A player object at a fixed fatigue bucket is immutable during a game;
    // reuse its content id across lineup builds instead of re-validating the
    // full content snapshot for every lineup change.
    const cached = this.playerContentIds.get(player);
    if (cached !== undefined) return cached;
    const id = simulationPlayerContentId(player);
    this.playerContentIds.set(player, id);
    return id;
  }

  private buildLineup(key: number | string): LineupState {
    const cached = this.prepCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const indices = this.activeRecorderIndices();
    const players = indices.map((index) => fatiguedPlayer(this.playerAt(index), this.levelOf(index), this.playerCache[index]));
    const team: SimulationTeam = { teamId: this.teamId, displayName: this.displayName, players };
    const tacticsKey = this.tacticsCacheKey;
    let playerIdsKey = '';
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      if (i > 0) playerIdsKey += ',';
      playerIdsKey += player === undefined ? '' : String(this.playerContentIdFor(player));
    }
    const sharedKey = `${String(this.profileContentId)}|${tacticsKey}|${this.interactionPass ? 'i1' : 'i0'}|a${String(this.adaptationScale)}|${playerIdsKey}`;
    let prep = SHARED_PREP_CACHE.get(sharedKey);
    if (prep !== undefined) {
      SHARED_PREP_CACHE.delete(sharedKey);
      SHARED_PREP_CACHE.set(sharedKey, prep);
    }
    if (prep === undefined) {
      const rawPrep = prepareTeam(team, this.profile, {
        talentCompression: LEAGUE_TALENT_COMPRESSION,
        interactionPass: this.interactionPass,
        adaptationScale: this.adaptationScale,
      });
      prep = applyFullCourtTacticsToPrep(rawPrep, players, this.profile, this.tactics, this.opponentDefense, this.hierarchy);
      let slotsKey = '';
      for (let i = 0; i < players.length; i += 1) {
        if (i > 0) slotsKey += ',';
        slotsKey += String(prep.responsibilitySlots[i] ?? i);
      }
      markTeamPrepContentStable(prep, prep === rawPrep ? '' : tacticsKey, {
        profileId: this.profileContentId,
        rosterKey: `${String(players.length)}|${slotsKey}|${playerIdsKey}`,
      });
      SHARED_PREP_CACHE.set(sharedKey, prep);
      if (SHARED_PREP_CACHE.size > SHARED_PREP_CACHE_LIMIT) {
        const oldest = SHARED_PREP_CACHE.keys().next().value;
        if (oldest !== undefined) SHARED_PREP_CACHE.delete(oldest);
      }
    }
    const lineup: LineupState = { players, team, prep, units: indices.map((index) => this.plan.playerKeys[index] ?? ''), key };
    this.prepCache.set(key, lineup);
    return lineup;
  }

  refreshLineup(): boolean {
    const key = this.lineupKey();
    if (key !== this.lineup.key) {
      this.lineup = this.buildLineup(key);
      return true;
    }
    return false;
  }

  /** Lab-only live coaching lever: swap the closing five used in crunch time. */
  setClosingFive(playerIds: readonly string[]): boolean {
    const indices: number[] = [];
    const used = new Set<number>();
    for (const playerId of playerIds) {
      const index = this.plan.roster.findIndex(
        (player) =>
          player.playerId === playerId ||
          player.playerVersionId === playerId ||
          this.plan.playerKeys[this.plan.roster.indexOf(player)] === playerId,
      );
      if (index < 0 || used.has(index) || this.plan.available[index] !== true) return false;
      if (this.injured[index] === true) return false;
      used.add(index);
      indices.push(index);
    }
    if (indices.length !== 5) return false;
    (this.plan as { closingSlots: readonly number[] }).closingSlots = indices;
    return true;
  }

  snapshot(): FullCourtRotationSnapshot {
    const stintSeconds = new Array<number>(this.slots.length);
    for (let slot = 0; slot < this.slots.length; slot += 1) {
      stintSeconds[slot] = this.stintSeconds[this.slots[slot]!] ?? 0;
    }
    return {
      plan: this.plan,
      slots: this.slots,
      energies: this.energy,
      fouls: this.fouls,
      emergency: this.emergency,
      injured: this.injured,
      playedSeconds: this.playedSeconds,
      stintSeconds,
    };
  }

  beginStint(globalSeconds: number, recorder: GameRecorder): void {
    this.stint = {
      playerIds: this.activePlayerIds(),
      startSeconds: globalSeconds,
      pointsAtStart: recorder.sides[this.side].points,
      possessionsAtStart: recorder.sides[this.side].possessions,
    };
  }

  closeStint(globalSeconds: number, recorder: GameRecorder): void {
    const side = recorder.sides[this.side];
    const seconds = Math.max(0, globalSeconds - this.stint.startSeconds);
    const points = side.points - this.stint.pointsAtStart;
    const possessions = side.possessions - this.stint.possessionsAtStart;
    const playerIds = this.stint.playerIds;
    const previous = this.stints.at(-1);
    if (
      previous !== undefined &&
      previous.startSeconds + previous.seconds === this.stint.startSeconds &&
      previous.playerIds.length === playerIds.length &&
      previous.playerIds.every((id, index) => id === playerIds[index])
    ) {
      this.stints[this.stints.length - 1] = {
        playerIds: previous.playerIds,
        startSeconds: previous.startSeconds,
        seconds: previous.seconds + seconds,
        points: previous.points + points,
        possessions: previous.possessions + possessions,
      };
    } else if (seconds > 0 || points !== 0 || possessions !== 0) {
      this.stints.push({ playerIds, startSeconds: this.stint.startSeconds, seconds, points, possessions });
    }
    this.beginStint(globalSeconds, recorder);
  }
}

export function fullCourtStaggering(team: FullCourtTeamGameInput): FullCourtStaggeringInput | undefined {
  if (team.rotation?.staggerStars !== true) return undefined;
  const scorerPlayerIds = [team.hierarchy?.primaryPlayerId, team.hierarchy?.secondaryPlayerId].filter(
    (playerId): playerId is string => playerId !== undefined,
  );
  return scorerPlayerIds.length === 0 ? undefined : { scorerPlayerIds };
}

export function gameRotationInput(rotation: FullCourtRotationPlanInput | undefined): FullCourtRotationPlanInput {
  if (rotation?.rules === undefined) return rotation ?? {};
  const { rules: _retiredRules, ...rest } = rotation;
  void _retiredRules;
  return rest;
}

export function setRecorderActiveUnits(recorder: GameRecorder, side: SideIndex, indices: readonly number[]): void {
  if (indices.length === 5) recorder.setActiveFive(side, indices);
  else recorder.setActiveUnits(side, indices);
}

export function drawInGameInjuries(
  runtimes: readonly RotationRuntime[],
  hazards: NonNullable<FullCourtGameOptions['inGameInjuryHazards']>,
  secondsElapsed: number,
  rng: Rng,
  period: number,
  clockSeconds: number,
  events: FullCourtInGameInjury[],
): void {
  if (secondsElapsed <= 0) return;
  for (const runtime of runtimes) {
    const side = runtime.side === 0 ? 'home' : 'away';
    const sideHazards = hazards[side];
    if (sideHazards === undefined) continue;
    let hasHealthyReserve: boolean | null = null;
    for (const index of runtime.slots) {
      if (runtime.injured[index] === true) continue;
      const player = runtime.playerAt(index);
      const hazard = sideHazards[player.playerId];
      if (hazard === undefined || hazard <= 0) continue;
      hasHealthyReserve ??= runtime.hasHealthyReserve();
      if (!hasHealthyReserve) break;
      const probability = 1 - Math.exp(-hazard * secondsElapsed);
      if (!rng.chance(probability)) continue;
      runtime.injure(index);
      events.push({ teamId: runtime.teamId, playerId: player.playerId, playerVersionId: player.playerVersionId, period, clockSeconds });
      break;
    }
  }
}

export function chargeTime(
  runtimes: readonly RotationRuntime[],
  seconds: number,
  effects: EffectsHook | undefined,
  fatigueScale = 1,
): void {
  if (seconds <= 0) return;
  for (const runtime of runtimes) {
    let active = 0;
    for (const index of runtime.slots) active |= 1 << index;
    const exertionSeconds = seconds * runtime.pressureEnergyScale * Math.max(0, fatigueScale);
    const recoveryDelta = seconds / FULL_COURT_BENCH_RECOVERY_SECONDS;
    const rosterLength = runtime.plan.roster.length;
    const energies = runtime.energy;
    const staminaProfiles = runtime.plan.stamina;
    const playedSeconds = runtime.playedSeconds;
    const stintSeconds = runtime.stintSeconds;
    for (let index = 0; index < rosterLength; index += 1) {
      const energy = energies[index]!;
      if ((active & (1 << index)) !== 0) {
        const stamina = staminaProfiles[index];
        if (stamina === undefined) {
          throw new Error(`full court: missing stamina profile at index ${String(index)}`);
        }
        const bar = FULL_COURT_STAMINA_SECONDS * stamina.capacityScale;
        let next = energy - (exertionSeconds * stamina.exertionPerSecond) / bar;
        if (next < 0) next = 0;
        else if (next > 1) next = 1;
        energies[index] = next;
        playedSeconds[index] = playedSeconds[index]! + seconds;
        stintSeconds[index] = stintSeconds[index]! + seconds;
      } else {
        let next = energy + recoveryDelta;
        if (next < 0) next = 0;
        else if (next > 1) next = 1;
        energies[index] = next;
      }
    }
    runtime.teamSecondsPlayed += seconds;
    effects?.recordStintSeconds(runtime.side, seconds, runtime.lineup.units);
  }
}

export function applyBreakRecovery(runtimes: readonly RotationRuntime[], period: number, effects: EffectsHook | undefined): void {
  const recovery = period === 2 ? FULL_COURT_HALFTIME_RECOVERY : FULL_COURT_PERIOD_BREAK_RECOVERY;
  for (const runtime of runtimes) {
    for (let index = 0; index < runtime.energy.length; index += 1) {
      runtime.energy[index] = Math.min(1, (runtime.energy[index] ?? 0) + recovery);
    }
  }
  if (period === 2) effects?.halftime();
}

export interface FoulCharge {
  readonly side: SideIndex;
  readonly playerIndex: number;
  readonly count: number;
}

export function refreshFouls(runtimes: readonly RotationRuntime[], ctx: TripContext): FoulCharge[] {
  const charges: FoulCharge[] = [];
  for (const runtime of runtimes) {
    const map = ctx.personalFouls[runtime.side];
    const keys = runtime.plan.playerKeys;
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (key === undefined) continue;
      const previous = runtime.fouls[index] ?? 0;
      const current = map[key] ?? 0;
      if (current === previous) continue;
      runtime.fouls[index] = current;
      const count = current - Math.max(previous, FULL_COURT_FOUL_LIMIT - 1);
      if (count > 0) charges.push({ side: runtime.side, playerIndex: index, count });
    }
  }
  return charges;
}

interface LineupTechnicalRecorder {
  recordTechnical(homeUnit: readonly string[], awayUnit: readonly string[], side: SideIndex, made: boolean): void;
}

export function awardEmergencyTechnicals(
  runtimes: readonly [RotationRuntime, RotationRuntime],
  recorder: GameRecorder,
  charges: readonly FoulCharge[],
  unitsAtFoul: readonly [readonly string[], readonly string[]],
  rng: Rng,
  profile: EraSimulationProfile,
  period: number,
  clockSeconds: number,
  tape: FullCourtTapeEvent[] | null,
  lineupFacts: LineupTechnicalRecorder | null,
  trackDeficit: () => void,
): void {
  for (const charge of charges) {
    const runtime = runtimes[charge.side];
    if (runtime.emergency[charge.playerIndex] !== true) continue;
    const opponentSide: SideIndex = charge.side === 0 ? 1 : 0;
    const opponent = runtimes[opponentSide];
    const slot = bestFreeThrowSlot(opponent, unitsAtFoul[opponentSide]);
    const shooter = opponent.lineup.players[slot];
    if (shooter === undefined) throw new Error('Full Court technical has no eligible shooter');
    const homeUnit = runtimes[0].activePlayerIds();
    const awayUnit = runtimes[1].activePlayerIds();
    for (let extra = 0; extra < charge.count; extra += 1) {
      runtime.technicalFouls += 1;
      const made = rng.chance(freeThrowProbability(shooter, profile));
      recorder.freeThrow(opponent.side, slot, made);
      if (made) trackDeficit();
      if (!made) recorder.teamRebound(runtime.side);
      lineupFacts?.recordTechnical(homeUnit, awayUnit, opponent.side, made);
      tape?.push({
        kind: 'technical',
        period,
        clockSeconds,
        side: opponent.side,
        shooterPlayerId: shooter.playerId,
        made,
        againstPlayerId: runtime.playerAt(charge.playerIndex).playerId,
        homeUnit,
        awayUnit,
      });
    }
  }
}

function bestFreeThrowSlot(runtime: RotationRuntime, eligible: readonly string[]): number {
  let best = -1;
  let bestRating = -1;
  for (const [slot, player] of runtime.lineup.players.entries()) {
    const key = runtime.lineup.units[slot];
    if (key === undefined || !eligible.includes(key)) continue;
    if (player.ratings.freeThrow <= bestRating) continue;
    best = slot;
    bestRating = player.ratings.freeThrow;
  }
  return best;
}

interface BoundaryRequest {
  readonly globalSeconds: number;
  readonly period: number;
  readonly periodSecondsRemaining: number;
  readonly scoreMargin: number;
  readonly legalWindow: boolean;
  readonly garbageMarginScale?: number;
  readonly playoffFoulTolerance?: boolean;
  readonly maxPlayerSeconds?: number;
}

export function resolveSubstitutions(
  runtimes: readonly RotationRuntime[],
  recorder: GameRecorder,
  request: BoundaryRequest,
  tape: FullCourtTapeEvent[] | null,
): void {
  const context: FullCourtRotationContext = {
    globalSeconds: request.globalSeconds,
    period: request.period,
    periodSecondsRemaining: request.periodSecondsRemaining,
    scoreMargin: request.scoreMargin,
    legalWindow: request.legalWindow,
    garbageMarginScale: request.garbageMarginScale,
    ...(request.playoffFoulTolerance === undefined ? {} : { playoffFoulTolerance: request.playoffFoulTolerance }),
    ...(request.maxPlayerSeconds === undefined ? {} : { maxPlayerSeconds: request.maxPlayerSeconds }),
  };
  for (const runtime of runtimes) {
    if (!request.legalWindow) {
      let forced = false;
      const slots = runtime.slots;
      const fouls = runtime.fouls;
      const emergency = runtime.emergency;
      const injured = runtime.injured;
      const playedSeconds = runtime.playedSeconds;
      const hardCaps = runtime.plan.hardCapSeconds;
      const overtimeSeconds = Math.max(0, request.period - 3) * FULL_COURT_OVERTIME_PLAYER_SECONDS - FULL_COURT_HARD_CAP_BUFFER_SECONDS;
      for (let slot = 0; slot < slots.length; slot += 1) {
        const index = slots[slot]!;
        if (emergency[index] !== true && (fouls[index] ?? 0) >= FULL_COURT_FOUL_LIMIT) {
          forced = true;
          break;
        }
        if (injured[index] === true) {
          forced = true;
          break;
        }
        if (hardCaps !== undefined) {
          const cap = hardCaps[index];
          if (cap !== undefined && cap !== null) {
            const played = playedSeconds[index] ?? 0;
            if (played > 0 && played >= cap + overtimeSeconds) {
              forced = true;
              break;
            }
          }
        }
      }
      if (!forced) continue;
    }
    for (let attempt = 0; attempt < MAX_SUBSTITUTIONS_PER_BOUNDARY; attempt += 1) {
      const decision = planSubstitution(runtime.snapshot(), context);
      if (decision.kind === 'none') break;
      if (decision.kind === 'emergency') {
        runtime.emergency[decision.playerIndex] = true;
        continue;
      }
      if (!request.legalWindow && decision.reason !== 'foul-out' && decision.reason !== 'injury' && decision.reason !== 'minute-limit') {
        break;
      }
      applySwap(runtime, recorder, request.globalSeconds, decision.slot, decision.inIndex);
      tape?.push({
        kind: 'substitution',
        period: request.period,
        clockSeconds: request.periodSecondsRemaining,
        side: runtime.side,
        outPlayerId: runtime.playerAt(decision.outIndex).playerId,
        inPlayerId: runtime.playerAt(decision.inIndex).playerId,
        reason: decision.reason,
      });
    }
  }
}

function applySwap(runtime: RotationRuntime, recorder: GameRecorder, globalSeconds: number, slot: number, inIndex: number): void {
  runtime.closeStint(globalSeconds, recorder);
  runtime.stintSeconds[inIndex] = 0;
  runtime.slots[slot] = inIndex;
  runtime.invalidateActivePlayerIds();
  runtime.beginStint(globalSeconds, recorder);
}

export function refreshLineups(runtimes: readonly [RotationRuntime, RotationRuntime]): boolean {
  const [home, away] = runtimes;
  const homeChanged = home.refreshLineup();
  const awayChanged = away.refreshLineup();
  return homeChanged || awayChanged;
}

const activeKeySets = new WeakMap<LineupState, WeakMap<LineupState, ReadonlySet<string>>>();

export function syncKernel(
  ctx: TripContext,
  runtimes: readonly [RotationRuntime, RotationRuntime],
  recorder: GameRecorder,
  effects: EffectsHook | undefined,
): void {
  const [home, away] = runtimes;
  ctx.teams[0] = home.lineup.team;
  ctx.teams[1] = away.lineup.team;
  ctx.preps[0] = home.lineup.prep;
  ctx.preps[1] = away.lineup.prep;
  ctx.teamUnits[0] = home.lineup.units;
  ctx.teamUnits[1] = away.lineup.units;
  let byAway = activeKeySets.get(home.lineup);
  if (byAway === undefined) {
    byAway = new WeakMap();
    activeKeySets.set(home.lineup, byAway);
  }
  let activeKeys = byAway.get(away.lineup);
  if (activeKeys === undefined) {
    const created = new Set<string>();
    for (const unit of home.lineup.units) created.add(unit);
    for (const unit of away.lineup.units) created.add(unit);
    activeKeys = created;
    byAway.set(away.lineup, activeKeys);
  }
  ctx.activePlayerKeys = activeKeys;
  setRecorderActiveUnits(recorder, 0, home.activeRecorderIndices());
  setRecorderActiveUnits(recorder, 1, away.activeRecorderIndices());
  effects?.setActiveUnits(home.lineup.units, away.lineup.units);
}

export function teamResult(runtime: RotationRuntime, recorder: GameRecorder): FullCourtTeamResult {
  const box = recorder.seasonTeamBox(runtime.side, runtime.teamId);
  const started = new Set(runtime.plan.startingSlots);
  const liveSeconds = Math.round(runtime.teamSecondsPlayed);
  const stints = runtime.stints.map((stint, index) => {
    const startSeconds = Math.round(stint.startSeconds);
    const endSeconds = Math.round(runtime.stints[index + 1]?.startSeconds ?? liveSeconds);
    return { ...stint, startSeconds, seconds: endSeconds - startSeconds };
  });
  const stintTotalsByPlayer = new Map<string, { seconds: number; count: number }>();
  for (const stint of stints) {
    for (const playerId of stint.playerIds) {
      const totals = stintTotalsByPlayer.get(playerId) ?? { seconds: 0, count: 0 };
      totals.seconds += stint.seconds;
      totals.count += 1;
      stintTotalsByPlayer.set(playerId, totals);
    }
  }
  const players: FullCourtPlayerLine[] = runtime.plan.roster.map((player, index) => {
    const line = recorder.seasonPlayerBox(runtime.side, index);
    const energy = runtime.energy[index] ?? 0;
    const stintTotals = stintTotalsByPlayer.get(player.playerId);
    const played = stintTotals?.seconds ?? 0;
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      startedGame: started.has(index),
      available: runtime.plan.available[index] === true && runtime.injured[index] !== true,
      plannedSeconds: runtime.plan.targetSeconds[index] ?? 0,
      seconds: played,
      minutes: Math.round((played / 60) * 10) / 10,
      points: line.points,
      fieldGoals: line.fieldGoals,
      threes: line.threes,
      freeThrows: line.freeThrows,
      rebounds: line.rebounds,
      assists: line.assists,
      steals: line.steals,
      blocks: line.blocks,
      turnovers: line.turnovers,
      fouls: line.fouls,
      diagnostics: line.diagnostics,
      energyRemaining: Math.round(energy * 1000) / 1000,
      fatigueLevel: Math.round(fatigueLevelOf(energy)),
      foulsOut: (runtime.fouls[index] ?? 0) >= FULL_COURT_FOUL_LIMIT,
      emergencyContinuation: runtime.emergency[index] === true,
      ...(runtime.injured[index] === true ? { injuredInGame: true } : {}),
      stints: stintTotals?.count ?? 0,
    };
  });
  return {
    teamId: runtime.teamId,
    displayName: runtime.displayName,
    box,
    players,
    liveSeconds,
    teamSeconds: players.reduce((sum, player) => sum + player.seconds, 0),
    plannedTeamSeconds: runtime.plan.targetSeconds.reduce((sum, value) => sum + value, 0),
    stints,
    technicalFouls: runtime.technicalFouls,
    disqualifications: players.filter((player) => player.foulsOut).length,
    notes: runtime.plan.notes,
    units: runtime.plan.units,
  };
}
