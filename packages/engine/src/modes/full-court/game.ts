import type {
  EraSimulationProfile,
  FullCourtDefensiveMatchups,
  FullCourtOffensiveHierarchy,
  FullCourtTactics,
  PlayerDiagnostics,
  Seed,
  SimulationPlayer,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import { FULL_COURT_TAPE_STAT_FIELDS } from '@hoop-rush/data-contracts';
import { hexSeed } from '../../challenge/seeds.ts';
import { MAX_PERIODS_HARD_CAP } from '../../sim/clock.ts';
import { ENGINE_CONSTANTS } from '../../sim/constants.ts';
import type { EffectsHook } from '../../game/effects.ts';
import { freeThrowProbability } from '../../sim/fouls.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import { markTeamPrepContentStable } from '../../sim/possession-wasm.ts';
import {
  createGameState,
  createTripContext,
  resolveTrip,
  type TripContext,
} from '../../sim/possession.ts';
import { prepareTeam, type TeamPrep } from '../../sim/prepare.ts';
import { GameRecorder, type RecorderPlayer, type SideIndex } from '../../sim/recorder.ts';
import { createRng, type Rng } from '../../sim/rng.ts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_HALFTIME_RECOVERY,
  FULL_COURT_MAX_PLAYER_SECONDS,
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_OVERTIME_PLAYER_SECONDS,
  FULL_COURT_PERIOD_BREAK_RECOVERY,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
  FullCourtSetupError,
  drainedEnergy,
  fatigueLevelOf,
  fatiguedPlayer,
  planSubstitution,
  recoveredEnergy,
  resolveRotationPlan,
  type FullCourtAvailabilityEntry,
  type FullCourtPlanNote,
  type FullCourtRotationContext,
  type FullCourtRotationPlan,
  type FullCourtRotationPlanInput,
  type FullCourtRotationSnapshot,
  type FullCourtRotationUnit,
  type FullCourtRuleRuntimeState,
  type FullCourtStaggeringInput,
  type FullCourtSubstitutionReason,
} from './rotation.ts';
import {
  activeDefensiveMatchupSignature,
  applyFullCourtDefensiveMatchupsToPrep,
  resolveFullCourtDefensiveMatchups,
} from './matchups.ts';
import {
  applyFullCourtTacticsToPrep,
  fullCourtPaceMultiplier,
  fullCourtPressureEnergyScale,
  fullCourtProfiledPace,
  fullCourtTacticsEffects,
  resolveFullCourtTactics,
} from './tactics.ts';

export {
  FULL_COURT_CLOSING_MARGIN,
  FULL_COURT_CLOSING_MIN_ENERGY,
  FULL_COURT_CLOSING_WINDOW_SECONDS,
  FULL_COURT_FATIGUE_STEPS,
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_MAX_PLAYER_MINUTES,
  FULL_COURT_MAX_PLAYER_SECONDS,
  FULL_COURT_MAX_ROSTER,
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_PACE_DEVIATION_SECONDS,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
  FULL_COURT_ROTATION_VERSION,
  FULL_COURT_RULE_COOLDOWN_SECONDS,
  FULL_COURT_SEVERE_FATIGUE_ENERGY,
  FULL_COURT_TIRED_ENERGY,
  FullCourtSetupError,
  fatigueLevelOf,
  fatiguePenaltyOf,
  fatiguedPlayer,
  isClosingWindow,
  planSubstitution,
  resolveRotationPlan,
  staminaProfileOf,
  unitNameFor,
  type FullCourtAvailabilityEntry,
  type FullCourtAvailabilityReason,
  type FullCourtPlanNote,
  type FullCourtRotationContext,
  type FullCourtRotationPlan,
  type FullCourtRotationPlanInput,
  type FullCourtRotationSnapshot,
  type FullCourtRotationUnit,
  type FullCourtRulePlan,
  type FullCourtRuleRuntimeState,
  type FullCourtSetupErrorCode,
  type FullCourtStaminaProfile,
  type FullCourtStaminaSource,
  type FullCourtStaggeringInput,
  type FullCourtSubstitutionDecision,
  type FullCourtSubstitutionReason,
} from './rotation.ts';

export const FULL_COURT_SEED_VERSION = 'full-court-v1';

const REGULATION_PERIOD_SECONDS = 720;
const OVERTIME_PERIOD_SECONDS = 300;
const MAX_SUBSTITUTIONS_PER_BOUNDARY = 8;

export type FullCourtSeedStream = 'possession' | 'tip' | 'technical' | 'injury';

/** Named per-subsystem seed streams derived from the game seed. */
export function fullCourtStreamSeed(seed: Seed, stream: FullCourtSeedStream): Seed {
  return hexSeed(`hoop-rush:${FULL_COURT_SEED_VERSION}:${seed}:${stream}`);
}

export interface FullCourtTeamGameInput {
  readonly teamId: string;
  readonly displayName: string;
  /** Five to twelve players in stable roster order, used to resolve ties. */
  readonly roster: readonly SimulationPlayer[];
  readonly rotation?: FullCourtRotationPlanInput;
  /** Pregame availability, starting energy, and stamina from the health system. */
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  /** Optional per-game tactics; balanced settings leave the prepared game unchanged. */
  readonly tactics?: FullCourtTactics;
  /** Optional per-player offensive hierarchy; absent leaves opportunity weights untouched. */
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  /** Optional per-fixture defensive matchup assignments; absent leaves default coverage unchanged. */
  readonly defensiveMatchups?: FullCourtDefensiveMatchups;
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

export interface FullCourtLineupStint {
  /** Player ids on the floor for the stint, in tactical slot order. */
  readonly playerIds: readonly string[];
  readonly startSeconds: number;
  readonly seconds: number;
  readonly points: number;
  readonly possessions: number;
}

export interface FullCourtPlayerLine {
  readonly playerId: SimulationPlayer['playerId'];
  readonly displayName: string;
  readonly startedGame: boolean;
  readonly available: boolean;
  /** Planned regulation seconds, normalized so the plan sums to 240 team minutes. */
  readonly plannedSeconds: number;
  /** Exact live seconds played, including overtime. */
  readonly seconds: number;
  /** Minutes to one decimal place; `seconds` remains authoritative. */
  readonly minutes: number;
  readonly points: number;
  readonly fieldGoals: { readonly made: number; readonly attempted: number };
  readonly threes: { readonly made: number; readonly attempted: number };
  readonly freeThrows: { readonly made: number; readonly attempted: number };
  readonly rebounds: {
    readonly total: number;
    readonly offensive: number;
    readonly defensive: number;
  };
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly turnovers: number;
  readonly fouls: number;
  readonly deepFours?: { readonly made: number; readonly attempted: number };
  readonly diagnostics: PlayerDiagnostics;
  /** Energy left at the final horn in 0..1. */
  readonly energyRemaining: number;
  readonly fatigueLevel: number;
  readonly foulsOut: boolean;
  readonly emergencyContinuation: boolean;
  /** The player left this game with an injury and did not return. */
  readonly injuredInGame?: boolean;
  /** Number of recorded lineup stints that include this player. */
  readonly stints: number;
}

export type FullCourtTeamBox = ReturnType<GameRecorder['seasonTeamBox']>;

export interface FullCourtTeamResult {
  readonly teamId: string;
  readonly displayName: string;
  readonly box: FullCourtTeamBox;
  readonly players: readonly FullCourtPlayerLine[];
  /** Live seconds the team was on the floor over regulation and overtime. */
  readonly liveSeconds: number;
  /** Sum of player seconds; always five times `liveSeconds`. */
  readonly teamSeconds: number;
  readonly plannedTeamSeconds: number;
  readonly stints: readonly FullCourtLineupStint[];
  readonly technicalFouls: number;
  readonly disqualifications: number;
  readonly notes: readonly FullCourtPlanNote[];
  readonly units: readonly FullCourtRotationUnit[];
  /** Legacy field; always zero now that mutation games are removed. */
  readonly teamBonusPoints?: number;
}

export interface FullCourtGameResult {
  readonly schemaVersion: 1;
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly engineVersion: string;
  readonly dataVersion: string;
  readonly profileVersion: string;
  readonly home: FullCourtTeamResult;
  readonly away: FullCourtTeamResult;
  readonly periodScores: {
    readonly home: readonly number[];
    readonly away: readonly number[];
  };
  readonly winner: 'home' | 'away';
  readonly overtimePeriods: number;
  /** Live seconds elapsed in the game. */
  readonly totalSeconds: number;
  /**
   * Largest deficit each side faced at any point. Optional on legacy recorded
   * results that predate the field.
   */
  readonly largestDeficit?: { readonly home: number; readonly away: number };
}

export type FullCourtTapeEvent =
  | {
      readonly kind: 'period';
      readonly period: number;
      readonly homeScore: number;
      readonly awayScore: number;
    }
  | {
      readonly kind: 'substitution';
      readonly period: number;
      readonly clockSeconds: number;
      readonly side: SideIndex;
      readonly outPlayerId: string;
      readonly inPlayerId: string;
      readonly reason: FullCourtSubstitutionReason;
    }
  | {
      readonly kind: 'technical';
      readonly period: number;
      readonly clockSeconds: number;
      readonly side: SideIndex;
      readonly shooterPlayerId: string;
      readonly made: boolean;
      readonly againstPlayerId: string;
      readonly homeUnit?: readonly string[];
      readonly awayUnit?: readonly string[];
    }
  | {
      readonly kind: 'trip';
      readonly period: number;
      readonly clockSeconds: number;
      readonly secondsElapsed: number;
      readonly offense: SideIndex;
      readonly ended: boolean;
      readonly nextPossessionStart: TripContext['possessionStart'];
      readonly homeScore: number;
      readonly awayScore: number;
      readonly homeUnit: readonly string[];
      readonly awayUnit: readonly string[];
      /** Players whose counters moved on this possession, so a broadcast can fold a live box. */
      readonly deltas?: readonly FullCourtTapePlayerDelta[];
    };

export interface FullCourtInGameInjury {
  readonly teamId: string;
  readonly playerId: SimulationPlayer['playerId'];
  readonly playerVersionId: string | undefined;
  /** Zero-based period; 4 and above are overtime. */
  readonly period: number;
  readonly clockSeconds: number;
}

export interface FullCourtGameOptions {
  /** Opt-in event writer. It never consumes RNG, so results are unchanged. */
  readonly record?: boolean;
  /** Accumulate compact lineup facts without retaining a playback tape. */
  readonly lineupFacts?: boolean;
  /** Optional possession effects. Within-game fatigue applies through player ratings. */
  readonly effects?: EffectsHook;
  /**
   * Per-second injury hazards by side and player id. Absent leaves the game
   * untouched; the health layer supplies hazards only when profiles are enabled.
   */
  readonly inGameInjuryHazards?: Readonly<
    Partial<Record<'home' | 'away', Readonly<Record<string, number>>>>
  >;
}

export interface FullCourtRecordedGameOutput {
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[];
}

/** One line's compact totals, accumulated without a playback tape. */
export interface FullCourtLineupFactRow {
  readonly playerIds: readonly string[];
  readonly seconds: number;
  readonly offensivePossessions: number;
  readonly defensivePossessions: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
}

/** Both sides of the floor for the same possessions, the RAPM input row. */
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

interface MutableLineupFactRow {
  readonly key: string;
  readonly playerIds: readonly string[];
  seconds: number;
  offensivePossessions: number;
  defensivePossessions: number;
  pointsFor: number;
  pointsAgainst: number;
}

interface OpponentLineupFactRow {
  readonly key: string;
  readonly playerIds: readonly string[];
  pointsAgainst: number;
  defensivePossessions: number;
}

interface MutableLineupPairFactRow {
  readonly key: string;
  readonly homePlayerIds: readonly string[];
  readonly awayPlayerIds: readonly string[];
  homePossessions: number;
  awayPossessions: number;
  homePoints: number;
  awayPoints: number;
  homeFga: number;
  awayFga: number;
  homeFta: number;
  awayFta: number;
  homeTurnovers: number;
  awayTurnovers: number;
  homeAssists: number;
  awayAssists: number;
}

const TAPE_FGA = FULL_COURT_TAPE_STAT_FIELDS.indexOf('fieldGoalAttempts');
const TAPE_FTA = FULL_COURT_TAPE_STAT_FIELDS.indexOf('freeThrowAttempts');
const TAPE_ASSISTS = FULL_COURT_TAPE_STAT_FIELDS.indexOf('assists');
const TAPE_TURNOVERS = FULL_COURT_TAPE_STAT_FIELDS.indexOf('turnovers');

function lineupFactKey(playerIds: readonly string[]): string {
  return [...playerIds].sort().join('|');
}

/**
 * Accumulates the same lineup attribution the tape scanner performs, but only
 * when facts are requested and without materializing one event object per trip.
 */
class LineupFactTracker {
  private readonly rows: [Map<string, OpponentLineupFactRow>, Map<string, OpponentLineupFactRow>] =
    [new Map<string, OpponentLineupFactRow>(), new Map<string, OpponentLineupFactRow>()];
  private readonly scores: [number, number] = [0, 0];
  private readonly pairRows = new Map<string, MutableLineupPairFactRow>();

  recordTrip(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
    offense: SideIndex,
    ended: boolean,
    homeScore: number,
    awayScore: number,
    deltas?: readonly FullCourtTapePlayerDelta[],
  ): void {
    const homeDelta = homeScore - this.scores[0];
    const awayDelta = awayScore - this.scores[1];
    this.scores[0] = homeScore;
    this.scores[1] = awayScore;
    const pair = this.pairRow(homeUnit, awayUnit);
    pair.homePoints += homeDelta;
    pair.awayPoints += awayDelta;
    if (deltas !== undefined) {
      const homeIds = new Set(homeUnit);
      for (const delta of deltas) {
        const home = homeIds.has(delta.playerId);
        const add = (
          value: number | undefined,
          field: 'Fga' | 'Fta' | 'Turnovers' | 'Assists',
        ): void => {
          const amount = value ?? 0;
          if (amount === 0) return;
          if (home) pair[`home${field}`] += amount;
          else pair[`away${field}`] += amount;
        };
        add(delta.line[TAPE_FGA], 'Fga');
        add(delta.line[TAPE_FTA], 'Fta');
        add(delta.line[TAPE_TURNOVERS], 'Turnovers');
        add(delta.line[TAPE_ASSISTS], 'Assists');
      }
    }
    if (homeDelta !== 0) this.row(1, awayUnit).pointsAgainst += homeDelta;
    if (awayDelta !== 0) this.row(0, homeUnit).pointsAgainst += awayDelta;
    if (!ended) return;
    if (offense === 0) {
      pair.homePossessions += 1;
      this.row(1, awayUnit).defensivePossessions += 1;
    } else {
      pair.awayPossessions += 1;
      this.row(0, homeUnit).defensivePossessions += 1;
    }
  }

  recordTechnical(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
    side: SideIndex,
    made: boolean,
  ): void {
    if (!made) return;
    const pair = this.pairRow(homeUnit, awayUnit);
    if (side === 0) {
      pair.homePoints += 1;
      this.row(1, awayUnit).pointsAgainst += 1;
    } else {
      pair.awayPoints += 1;
      this.row(0, homeUnit).pointsAgainst += 1;
    }
    this.scores[side] += 1;
  }

  finish(result: FullCourtGameResult): FullCourtGameLineupFacts {
    return {
      home: this.sideFacts(result.home, 0),
      away: this.sideFacts(result.away, 1),
      pairs: [...this.pairRows.values()].map((row) => ({
        homePlayerIds: row.homePlayerIds,
        awayPlayerIds: row.awayPlayerIds,
        homePossessions: row.homePossessions,
        awayPossessions: row.awayPossessions,
        homePoints: row.homePoints,
        awayPoints: row.awayPoints,
        homeFga: row.homeFga,
        awayFga: row.awayFga,
        homeFta: row.homeFta,
        awayFta: row.awayFta,
        homeTurnovers: row.homeTurnovers,
        awayTurnovers: row.awayTurnovers,
        homeAssists: row.homeAssists,
        awayAssists: row.awayAssists,
      })),
    };
  }

  private pairRow(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
  ): MutableLineupPairFactRow {
    const homeKey = lineupFactKey(homeUnit);
    const awayKey = lineupFactKey(awayUnit);
    const key = `${homeKey}~${awayKey}`;
    const existing = this.pairRows.get(key);
    if (existing !== undefined) return existing;
    const created: MutableLineupPairFactRow = {
      key,
      homePlayerIds: [...homeUnit].sort(),
      awayPlayerIds: [...awayUnit].sort(),
      homePossessions: 0,
      awayPossessions: 0,
      homePoints: 0,
      awayPoints: 0,
      homeFga: 0,
      awayFga: 0,
      homeFta: 0,
      awayFta: 0,
      homeTurnovers: 0,
      awayTurnovers: 0,
      homeAssists: 0,
      awayAssists: 0,
    };
    this.pairRows.set(key, created);
    return created;
  }

  private row(side: SideIndex, playerIds: readonly string[]): OpponentLineupFactRow {
    const key = lineupFactKey(playerIds);
    const rows = this.rows[side];
    const existing = rows.get(key);
    if (existing !== undefined) return existing;
    const created: OpponentLineupFactRow = {
      key,
      playerIds: [...playerIds].sort(),
      pointsAgainst: 0,
      defensivePossessions: 0,
    };
    rows.set(key, created);
    return created;
  }

  private sideFacts(team: FullCourtTeamResult, side: SideIndex): FullCourtLineupFactRow[] {
    // Stints own the lineup's own minutes, points, and possessions; the tracker
    // only contributes the opponent-side totals that need synchronized fives.
    const rows = new Map<string, MutableLineupFactRow>();
    for (const stint of team.stints) {
      const key = lineupFactKey(stint.playerIds);
      let row = rows.get(key);
      if (row === undefined) {
        row = {
          key,
          playerIds: [...stint.playerIds].sort(),
          seconds: 0,
          offensivePossessions: 0,
          defensivePossessions: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        };
        rows.set(key, row);
      }
      row.seconds += stint.seconds;
      row.pointsFor += stint.points;
      row.offensivePossessions += stint.possessions;
    }
    for (const tracked of this.rows[side].values()) {
      let row = rows.get(tracked.key);
      if (row === undefined) {
        row = {
          key: tracked.key,
          playerIds: tracked.playerIds,
          seconds: 0,
          offensivePossessions: 0,
          defensivePossessions: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        };
        rows.set(tracked.key, row);
      }
      row.pointsAgainst += tracked.pointsAgainst;
      row.defensivePossessions += tracked.defensivePossessions;
    }
    return [...rows.values()].map((row) => ({
      playerIds: row.playerIds,
      seconds: row.seconds,
      offensivePossessions: row.offensivePossessions,
      defensivePossessions: row.defensivePossessions,
      pointsFor: row.pointsFor,
      pointsAgainst: row.pointsAgainst,
    }));
  }
}

/**
 * One side's live state: the five on the floor, exact playing time, energy,
 * fouls, and the lineup preparation the possession kernel currently sees.
 */
class RotationRuntime {
  readonly plan: FullCourtRotationPlan;
  readonly side: SideIndex;
  readonly teamId: string;
  readonly displayName: string;
  readonly slots: number[];
  readonly energy: number[];
  readonly playedSeconds: number[];
  readonly stintSeconds: number[];
  readonly fouls: number[];
  readonly emergency: boolean[];
  readonly injured: boolean[];
  readonly ruleState: FullCourtRuleRuntimeState;
  readonly stints: FullCourtLineupStint[] = [];
  technicalFouls = 0;
  /** Exact live seconds this side has been on the floor. */
  teamSecondsPlayed = 0;
  lineup: LineupState;
  private stint: StintRecord;
  private readonly profile: EraSimulationProfile;
  readonly tactics: FullCourtTactics;
  private readonly opponentDefense: FullCourtTactics['defense'];
  private readonly hierarchy: FullCourtOffensiveHierarchy | undefined;
  private readonly resolvedMatchups: ReadonlyMap<string, string> | null;
  private currentMatchupKey = '';
  private readonly playerCache: Array<Map<number, SimulationPlayer>>;
  private readonly prepCache = new Map<number | string, LineupState>();
  private readonly matchupPrepCache = new Map<string, LineupState>();

  constructor(
    plan: FullCourtRotationPlan,
    side: SideIndex,
    teamId: string,
    displayName: string,
    profile: EraSimulationProfile,
    tactics: FullCourtTactics,
    opponentDefense: FullCourtTactics['defense'],
    hierarchy: FullCourtOffensiveHierarchy | undefined,
    resolvedMatchups: ReadonlyMap<string, string> | null,
  ) {
    this.plan = plan;
    this.side = side;
    this.teamId = teamId;
    this.displayName = displayName;
    this.profile = profile;
    this.tactics = tactics;
    this.opponentDefense = opponentDefense;
    this.hierarchy = hierarchy;
    this.resolvedMatchups = resolvedMatchups;
    this.slots = [...plan.startingSlots];
    this.energy = [...plan.startingEnergy];
    this.playedSeconds = plan.roster.map(() => 0);
    this.stintSeconds = plan.roster.map(() => 0);
    this.fouls = plan.roster.map(() => 0);
    this.emergency = plan.roster.map(() => false);
    this.injured = plan.roster.map(() => false);
    this.ruleState = {
      activated: plan.rules.map(() => false),
      cooldownsUntil: plan.rules.map(() => 0),
      boundarySeconds: -1,
      boundaryRuleIndex: -1,
    };
    this.playerCache = Array.from(
      { length: plan.roster.length },
      () => new Map<number, SimulationPlayer>(),
    );
    this.lineup = this.buildLineup(this.lineupKey());
    this.stint = {
      playerIds: this.activePlayerIds(),
      startSeconds: 0,
      pointsAtStart: 0,
      possessionsAtStart: 0,
    };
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

  /** True when a healthy reserve can replace an injured player. */
  hasHealthyReserve(): boolean {
    const onCourt = new Set(this.slots);
    return this.plan.roster.some(
      (_player, index) =>
        !onCourt.has(index) &&
        this.plan.available[index] === true &&
        this.injured[index] !== true &&
        (this.fouls[index] ?? 0) < FULL_COURT_FOUL_LIMIT,
    );
  }

  activeRecorderIndices(): readonly number[] {
    return this.slots;
  }

  activePlayerIds(): readonly string[] {
    return this.slots.map((index) => this.playerAt(index).playerId);
  }

  /** True when manual defensive assignments can change the prepared lineup. */
  hasResolvedMatchups(): boolean {
    return this.resolvedMatchups !== null;
  }

  private lineupKey(): number | string {
    const indices = this.activeRecorderIndices();
    let key = 0;
    // Each active player's roster index and fatigue level fit in seven bits.
    for (const index of indices) key = key * 128 + index * 8 + this.levelOf(index);
    return key;
  }

  private buildLineup(key: number | string): LineupState {
    const cached = this.prepCache.get(key);
    if (cached !== undefined) return cached;
    const indices = this.activeRecorderIndices();
    const players = indices.map((index) =>
      fatiguedPlayer(this.playerAt(index), this.levelOf(index), this.playerCache[index]),
    );
    const team: SimulationTeam = {
      teamId: this.teamId,
      displayName: this.displayName,
      players,
    };
    const rawPrep = prepareTeam(team, this.profile);
    const prep = applyFullCourtTacticsToPrep(
      rawPrep,
      players,
      this.profile,
      this.tactics,
      this.opponentDefense,
      this.hierarchy,
    );
    if (prep === rawPrep) markTeamPrepContentStable(prep);
    const lineup: LineupState = {
      players,
      team,
      prep,
      units: indices.map((index) => this.plan.playerKeys[index] ?? ''),
      key,
    };
    this.prepCache.set(key, lineup);
    return lineup;
  }

  /**
   * Rebuilds the lineup only when the on-court unit, dynamic mutation profile,
   * or fatigue level changed, so the kernel reuses one prepared layout across
   * ordinary trips.
   */
  refreshLineup(opponentActivePlayerIds?: readonly string[]): boolean {
    const key = this.lineupKey();
    if (this.resolvedMatchups === null) {
      if (key !== this.lineup.key) {
        this.lineup = this.buildLineup(key);
        return true;
      }
      return false;
    }
    const active =
      opponentActivePlayerIds === undefined
        ? null
        : activeDefensiveMatchupSignature(
            this.slots,
            this.plan.roster,
            opponentActivePlayerIds,
            this.resolvedMatchups,
          );
    const nextMatchupKey = active?.key ?? '';
    if (key === this.lineup.key && nextMatchupKey === this.currentMatchupKey) return false;
    const base = this.buildLineup(key);
    if (active === null) {
      this.lineup = base;
      this.currentMatchupKey = '';
      return true;
    }
    const cacheKey = `${String(key)}|${active.key}`;
    let matched = this.matchupPrepCache.get(cacheKey);
    if (matched === undefined) {
      matched = {
        ...base,
        prep: applyFullCourtDefensiveMatchupsToPrep(base.prep, active.pairs),
      };
      this.matchupPrepCache.set(cacheKey, matched);
    }
    this.lineup = matched;
    this.currentMatchupKey = active.key;
    return true;
  }

  snapshot(): FullCourtRotationSnapshot {
    return {
      plan: this.plan,
      slots: this.slots,
      energies: this.energy,
      fouls: this.fouls,
      emergency: this.emergency,
      injured: this.injured,
      playedSeconds: this.playedSeconds,
      stintSeconds: this.slots.map((index) => this.stintSeconds[index] ?? 0),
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
      // A period break does not change the five, so keep one continuous stint.
      this.stints[this.stints.length - 1] = {
        playerIds: previous.playerIds,
        startSeconds: previous.startSeconds,
        seconds: previous.seconds + seconds,
        points: previous.points + points,
        possessions: previous.possessions + possessions,
      };
    } else if (seconds > 0 || points !== 0 || possessions !== 0) {
      this.stints.push({
        playerIds,
        startSeconds: this.stint.startSeconds,
        seconds,
        points,
        possessions,
      });
    }
    this.beginStint(globalSeconds, recorder);
  }
}

/**
 * The staggering preference reuses the saved offensive hierarchy, so it never
 * introduces another roster assignment. Only the two scoring roles count.
 */
function fullCourtStaggering(team: FullCourtTeamGameInput): FullCourtStaggeringInput | undefined {
  if (team.rotation?.staggerStars !== true) return undefined;
  const scorerPlayerIds = [
    team.hierarchy?.primaryPlayerId,
    team.hierarchy?.secondaryPlayerId,
  ].filter((playerId): playerId is string => playerId !== undefined);
  return scorerPlayerIds.length === 0 ? undefined : { scorerPlayerIds };
}

export function simulateFullCourtGame(
  input: FullCourtGameInput,
  context: EngineContext,
  options: FullCourtGameOptions = {},
): FullCourtGameResult {
  return runFullCourtGame(input, context, options).result;
}

export function simulateRecordedFullCourtGame(
  input: FullCourtGameInput,
  context: EngineContext,
  options: FullCourtGameOptions = {},
): FullCourtRecordedGameOutput {
  const run = runFullCourtGame(input, context, { ...options, record: true });
  return { result: run.result, tape: run.tape ?? [] };
}

export interface FullCourtGameRun {
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[] | null;
  /** Null or absent when compact lineup facts were not requested. */
  readonly lineupFacts?: FullCourtGameLineupFacts | null;
  /** Players who left this game with an injury; empty when hazards are absent. */
  readonly inGameInjuries?: readonly FullCourtInGameInjury[];
}

export function runFullCourtGame(
  input: FullCourtGameInput,
  context: EngineContext,
  options: FullCourtGameOptions = {},
): FullCourtGameRun {
  if (input.home.teamId === input.away.teamId) {
    throw new FullCourtSetupError(
      'invalid-lineup',
      'full court requires distinct home and away team ids',
    );
  }
  if (
    input.home.roster.length < FULL_COURT_MIN_ROSTER ||
    input.away.roster.length < FULL_COURT_MIN_ROSTER
  ) {
    throw new FullCourtSetupError(
      'roster-size',
      `full court requires at least ${String(FULL_COURT_MIN_ROSTER)} players per roster`,
    );
  }
  const homePlan = resolveRotationPlan(
    input.home.roster,
    input.home.rotation ?? {},
    input.home.availability ?? [],
    fullCourtStaggering(input.home),
  );
  const awayPlan = resolveRotationPlan(
    input.away.roster,
    input.away.rotation ?? {},
    input.away.availability ?? [],
    fullCourtStaggering(input.away),
  );
  const homeTactics = resolveFullCourtTactics(input.home.tactics);
  const awayTactics = resolveFullCourtTactics(input.away.tactics);
  const profile = fullCourtProfiledPace(
    input.profile,
    fullCourtPaceMultiplier([homeTactics, awayTactics]),
  );
  const homeMatchups = resolveFullCourtDefensiveMatchups({
    ownRoster: homePlan.roster,
    opponentTeamId: input.away.teamId,
    opponentRoster: awayPlan.roster,
    matchups: input.home.defensiveMatchups,
  });
  const awayMatchups = resolveFullCourtDefensiveMatchups({
    ownRoster: awayPlan.roster,
    opponentTeamId: input.home.teamId,
    opponentRoster: homePlan.roster,
    matchups: input.away.defensiveMatchups,
  });
  const home = new RotationRuntime(
    homePlan,
    0,
    input.home.teamId,
    input.home.displayName,
    profile,
    homeTactics,
    awayTactics.defense,
    input.home.hierarchy,
    homeMatchups,
  );
  const away = new RotationRuntime(
    awayPlan,
    1,
    input.away.teamId,
    input.away.displayName,
    profile,
    awayTactics,
    homeTactics.defense,
    input.away.hierarchy,
    awayMatchups,
  );
  const runtimes: readonly [RotationRuntime, RotationRuntime] = [home, away];
  refreshLineups(runtimes);

  const recorder = new GameRecorder([homePlan.roster.length, awayPlan.roster.length]);
  setRecorderActiveUnits(recorder, 0, home.activeRecorderIndices());
  setRecorderActiveUnits(recorder, 1, away.activeRecorderIndices());
  const state = createGameState();
  const possessionRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'possession'));
  const tipRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'tip'));
  const technicalRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'technical'));
  const injuryRng =
    options.inGameInjuryHazards === undefined
      ? null
      : context.rngFactory(fullCourtStreamSeed(input.seed, 'injury'));
  const inGameInjuries: FullCourtInGameInjury[] = [];
  const tacticalEffects = fullCourtTacticsEffects(options.effects, [homeTactics, awayTactics]);
  // The shared effects channel looks up player versions. Legacy rosters still use lineup tactics.
  const effects =
    tacticalEffects !== options.effects &&
    [homePlan, awayPlan].some((plan) =>
      plan.roster.some(
        (player, index) => plan.available[index] && player.playerVersionId === undefined,
      ),
    )
      ? options.effects
      : tacticalEffects;
  const ctx: TripContext = createTripContext(
    possessionRng,
    recorder,
    state,
    profile,
    [home.lineup.team, away.lineup.team],
    undefined,
    effects,
    [home.lineup.prep, away.lineup.prep],
  );
  ctx.externalRng = context.rngFactory !== createRng;
  ctx.disqualificationLimit = FULL_COURT_FOUL_LIMIT;
  ctx.teamUnits = [home.lineup.units, away.lineup.units];
  effects?.setActiveUnits(home.lineup.units, away.lineup.units);

  const tape: FullCourtTapeEvent[] | null = options.record === true ? [] : null;
  const lineupFacts = options.lineupFacts === true ? new LineupFactTracker() : null;
  const tripDeltas =
    tape === null && lineupFacts === null
      ? null
      : new TripDeltaTracker([home.plan.roster, away.plan.roster]);
  home.beginStint(0, recorder);
  away.beginStint(0, recorder);

  const openingTipWinner: SideIndex = tipRng.chance(0.5) ? 0 : 1;
  let offense = openingTipWinner;
  let globalSeconds = 0;
  let period = 0;
  const largestDeficit = { home: 0, away: 0 };
  const trackDeficit = () => {
    const margin = recorder.sides[0].points - recorder.sides[1].points;
    if (margin > largestDeficit.away) largestDeficit.away = margin;
    else if (-margin > largestDeficit.home) largestDeficit.home = -margin;
  };

  for (;;) {
    if (period > 0) {
      const homeScore = recorder.sides[0].points;
      const awayScore = recorder.sides[1].points;
      if (period >= 4 && homeScore !== awayScore) break;
      if (period >= MAX_PERIODS_HARD_CAP) {
        throw new Error(
          `full court: exceeded ${String(MAX_PERIODS_HARD_CAP)} periods without a winner (${String(homeScore)}-${String(awayScore)})`,
        );
      }
      for (const runtime of runtimes) runtime.closeStint(globalSeconds, recorder);
      recorder.nextPeriod();
      state.periodIndex = period;
      state.periodFouls = [0, 0];
      ctx.possessionStart = 'neutral';
      if (period >= 4) {
        offense = tipRng.chance(0.5) ? 0 : 1;
      } else {
        offense = period === 3 ? openingTipWinner : ((1 - openingTipWinner) as SideIndex);
      }
      applyBreakRecovery(runtimes, period, effects);
      tape?.push({
        kind: 'period',
        period,
        homeScore: recorder.sides[0].points,
        awayScore: recorder.sides[1].points,
      });
      refreshFouls(runtimes, ctx);
      resolveSubstitutions(
        runtimes,
        recorder,
        {
          globalSeconds,
          period,
          periodSecondsRemaining: period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS,
          scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points),
          legalWindow: true,
        },
        tape,
      );
      refreshLineups(runtimes);
      syncKernel(ctx, runtimes, recorder, effects);
    } else {
      resolveSubstitutions(
        runtimes,
        recorder,
        {
          globalSeconds,
          period,
          periodSecondsRemaining: REGULATION_PERIOD_SECONDS,
          scoreMargin: 0,
          legalWindow: true,
        },
        tape,
      );
      refreshLineups(runtimes);
      syncKernel(ctx, runtimes, recorder, effects);
    }

    let secondsRemaining = period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS;
    while (secondsRemaining > 0) {
      state.secondsRemaining = secondsRemaining;
      const trackTrip = tape !== null || lineupFacts !== null;
      const homeUnit = trackTrip ? home.activePlayerIds() : null;
      const awayUnit = trackTrip ? away.activePlayerIds() : null;
      const trip = resolveTrip(ctx, offense);
      if (!trip.ended && trip.secondsElapsed === 0 && state.secondsRemaining > 0) {
        if (state.secondsRemaining >= ENGINE_CONSTANTS.minimumStartSeconds) {
          throw new Error(
            `full court: trip stalled with ${String(state.secondsRemaining)}s remaining`,
          );
        }
        // The kernel declines to start a new play. The clock still runs to the horn.
        state.secondsRemaining = 0;
      }
      const secondsElapsed = secondsRemaining - state.secondsRemaining;
      secondsRemaining = state.secondsRemaining;
      globalSeconds += secondsElapsed;
      chargeTime(runtimes, secondsElapsed, effects);
      if (injuryRng !== null && options.inGameInjuryHazards !== undefined) {
        drawInGameInjuries(
          runtimes,
          options.inGameInjuryHazards,
          secondsElapsed,
          injuryRng,
          period,
          secondsRemaining,
          inGameInjuries,
        );
      }
      const foulCharges = refreshFouls(runtimes, ctx);
      trackDeficit();

      const deltas =
        tape !== null || lineupFacts !== null ? tripDeltas?.capture(recorder) : undefined;
      if (tape !== null && homeUnit !== null && awayUnit !== null) {
        tape.push({
          kind: 'trip',
          period,
          clockSeconds: secondsRemaining,
          secondsElapsed,
          offense,
          ended: trip.ended,
          nextPossessionStart: ctx.possessionStart,
          homeScore: recorder.sides[0].points,
          awayScore: recorder.sides[1].points,
          homeUnit,
          awayUnit,
          ...(deltas === undefined ? {} : { deltas }),
        });
      }
      if (lineupFacts !== null && homeUnit !== null && awayUnit !== null) {
        lineupFacts.recordTrip(
          homeUnit,
          awayUnit,
          offense,
          trip.ended,
          recorder.sides[0].points,
          recorder.sides[1].points,
          deltas,
        );
      }

      if (trip.ended) offense = (1 - offense) as SideIndex;
      // Forced disqualification exits apply at once; tactical changes wait for a
      // legal dead ball so live play never gains a fresh defender for free.
      const legalWindow = secondsRemaining > 0 && ctx.possessionStart === 'deadBall';
      const boundary = {
        globalSeconds,
        period,
        periodSecondsRemaining: secondsRemaining,
        scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points),
        legalWindow,
      };
      if (foulCharges.length > 0) {
        const foulUnits: readonly [readonly string[], readonly string[]] = [
          home.lineup.units,
          away.lineup.units,
        ];
        resolveSubstitutions(runtimes, recorder, { ...boundary, legalWindow: false }, tape);
        if (refreshLineups(runtimes)) {
          syncKernel(ctx, runtimes, recorder, effects);
        }
        awardEmergencyTechnicals(
          runtimes,
          recorder,
          foulCharges,
          foulUnits,
          technicalRng,
          profile,
          period,
          secondsRemaining,
          tape,
          lineupFacts,
          trackDeficit,
        );
      }
      resolveSubstitutions(
        runtimes,
        recorder,
        {
          ...boundary,
          scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points),
        },
        tape,
      );
      if (refreshLineups(runtimes)) {
        syncKernel(ctx, runtimes, recorder, effects);
      }
    }
    period += 1;
    if (period >= MAX_PERIODS_HARD_CAP) break;
  }

  for (const runtime of runtimes) runtime.closeStint(globalSeconds, recorder);
  const overtimePeriods = Math.max(0, recorder.sides[0].periodPoints.length - 4);
  const homeScore = recorder.sides[0].points;
  const awayScore = recorder.sides[1].points;
  if (homeScore === awayScore) {
    throw new Error(
      `full court: game ended tied ${String(homeScore)}-${String(awayScore)} after ${String(overtimePeriods)} overtime periods`,
    );
  }
  const result: FullCourtGameResult = {
    schemaVersion: 1,
    seed: input.seed,
    gameNumber: input.gameNumber,
    engineVersion: context.engineVersion,
    dataVersion: input.dataVersion,
    profileVersion: profile.profileVersion,
    home: teamResult(home, recorder),
    away: teamResult(away, recorder),
    periodScores: {
      home: [...recorder.sides[0].periodPoints],
      away: [...recorder.sides[1].periodPoints],
    },
    winner: homeScore > awayScore ? 'home' : 'away',
    overtimePeriods,
    totalSeconds: globalSeconds,
    largestDeficit,
  };
  return {
    result,
    tape,
    lineupFacts: lineupFacts?.finish(result) ?? null,
    ...(options.inGameInjuryHazards === undefined ? {} : { inGameInjuries }),
  };
}

function setRecorderActiveUnits(
  recorder: GameRecorder,
  side: SideIndex,
  indices: readonly number[],
): void {
  if (indices.length === 5) recorder.setActiveFive(side, indices);
  else recorder.setActiveUnits(side, indices);
}

/**
 * Draws at most one in-game injury per side per trip. The guard skips a team
 * with no healthy reserve so the five-on-the-floor invariant is never broken.
 */
function drawInGameInjuries(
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
    for (const index of runtime.slots) {
      if (runtime.injured[index] === true) continue;
      const player = runtime.playerAt(index);
      const hazard = sideHazards[player.playerId];
      if (hazard === undefined || hazard <= 0) continue;
      if (!runtime.hasHealthyReserve()) continue;
      const probability = 1 - Math.exp(-hazard * secondsElapsed);
      if (!rng.chance(probability)) continue;
      runtime.injure(index);
      events.push({
        teamId: runtime.teamId,
        playerId: player.playerId,
        playerVersionId: player.playerVersionId,
        period,
        clockSeconds,
      });
      break;
    }
  }
}

function chargeTime(
  runtimes: readonly RotationRuntime[],
  seconds: number,
  effects: EffectsHook | undefined,
): void {
  if (seconds <= 0) return;
  for (const runtime of runtimes) {
    let active = 0;
    for (const index of runtime.slots) active |= 1 << index;
    const exertionSeconds = seconds * fullCourtPressureEnergyScale(runtime.tactics);
    for (let index = 0; index < runtime.plan.roster.length; index += 1) {
      const energy = runtime.energy[index] ?? 0;
      const stamina = runtime.plan.stamina[index];
      if (stamina === undefined) {
        throw new Error(`full court: missing stamina profile at index ${String(index)}`);
      }
      const onCourt = (active & (1 << index)) !== 0;
      runtime.energy[index] = onCourt
        ? drainedEnergy(energy, stamina, exertionSeconds)
        : recoveredEnergy(energy, seconds);
      if (!onCourt) continue;
      runtime.playedSeconds[index] = (runtime.playedSeconds[index] ?? 0) + seconds;
      runtime.stintSeconds[index] = (runtime.stintSeconds[index] ?? 0) + seconds;
    }
    runtime.teamSecondsPlayed += seconds;
    effects?.recordStintSeconds(runtime.side, seconds, runtime.lineup.units);
  }
}

function applyBreakRecovery(
  runtimes: readonly RotationRuntime[],
  period: number,
  effects: EffectsHook | undefined,
): void {
  const recovery = period === 2 ? FULL_COURT_HALFTIME_RECOVERY : FULL_COURT_PERIOD_BREAK_RECOVERY;
  for (const runtime of runtimes) {
    for (let index = 0; index < runtime.energy.length; index += 1) {
      runtime.energy[index] = Math.min(1, (runtime.energy[index] ?? 0) + recovery);
    }
  }
  if (period === 2) effects?.halftime();
}

interface FoulCharge {
  readonly side: SideIndex;
  readonly playerIndex: number;
  readonly count: number;
}

/** Per-player counters the broadcast folds into a live box. */
const TAPE_DELTA_FIELDS = [
  'points',
  'fieldGoalMakes',
  'fieldGoalAttempts',
  'threeMakes',
  'threeAttempts',
  'freeThrowMakes',
  'freeThrowAttempts',
  'offensiveRebounds',
  'defensiveRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
] as const satisfies readonly (keyof RecorderPlayer)[];

export type FullCourtTapePlayerDelta = {
  readonly playerId: string;
  readonly line: readonly number[];
};

/**
 * Diffs the recorder between two tape writes so each possession carries only
 * the players whose counters moved. Technical free throws are credited by their
 * own tape event, so the next trip never repeats them.
 */
class TripDeltaTracker {
  #previous: [number[][], number[][]] = [[], []];
  readonly #playerIds: readonly [readonly string[], readonly string[]];

  constructor(
    rosters: readonly [
      readonly { readonly playerId: string }[],
      readonly { readonly playerId: string }[],
    ],
  ) {
    this.#playerIds = [
      rosters[0].map((player) => player.playerId),
      rosters[1].map((player) => player.playerId),
    ];
  }

  capture(recorder: GameRecorder): readonly FullCourtTapePlayerDelta[] | undefined {
    const deltas: FullCourtTapePlayerDelta[] = [];
    for (const side of [0, 1] as const) {
      const players = recorder.players[side];
      const previous = this.#previous[side];
      const ids = this.#playerIds[side];
      for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        const playerId = ids[index];
        if (player === undefined || playerId === undefined) continue;
        const line = TAPE_DELTA_FIELDS.map(
          (field, fieldIndex) => player[field] - (previous[index]?.[fieldIndex] ?? 0),
        );
        previous[index] = TAPE_DELTA_FIELDS.map((field) => player[field]);
        if (line.some((value) => value !== 0)) deltas.push({ playerId, line });
      }
    }
    return deltas.length > 0 ? deltas : undefined;
  }
}

function refreshFouls(runtimes: readonly RotationRuntime[], ctx: TripContext): FoulCharge[] {
  const charges: FoulCharge[] = [];
  for (const runtime of runtimes) {
    const map = ctx.personalFouls[runtime.side];
    runtime.plan.playerKeys.forEach((key, index) => {
      const previous = runtime.fouls[index] ?? 0;
      const current = map.get(key) ?? 0;
      runtime.fouls[index] = current;
      const count = current - Math.max(previous, FULL_COURT_FOUL_LIMIT - 1);
      if (count > 0) charges.push({ side: runtime.side, playerIndex: index, count });
    });
  }
  return charges;
}

/**
 * NBA-style emergency continuation: a disqualified player who cannot be replaced
 * keeps playing and receives a technical for the disqualifying and later fouls.
 */
function awardEmergencyTechnicals(
  runtimes: readonly [RotationRuntime, RotationRuntime],
  recorder: GameRecorder,
  charges: readonly FoulCharge[],
  unitsAtFoul: readonly [readonly string[], readonly string[]],
  rng: Rng,
  profile: EraSimulationProfile,
  period: number,
  clockSeconds: number,
  tape: FullCourtTapeEvent[] | null,
  lineupFacts: LineupFactTracker | null,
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
  /** True at dead-ball and period-break windows. */
  readonly legalWindow: boolean;
}

function resolveSubstitutions(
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
  };
  for (const runtime of runtimes) {
    const disqualified = runtime.slots.find(
      (index) =>
        (runtime.fouls[index] ?? 0) >= FULL_COURT_FOUL_LIMIT && runtime.emergency[index] !== true,
    );
    const injured = runtime.slots.some((index) => runtime.injured[index] === true);
    const forced = disqualified !== undefined || injured;
    if (!forced && !request.legalWindow) continue;
    for (let attempt = 0; attempt < MAX_SUBSTITUTIONS_PER_BOUNDARY; attempt += 1) {
      const decision = planSubstitution(runtime.snapshot(), context, runtime.ruleState);
      if (decision.kind === 'none') break;
      if (decision.kind === 'emergency') {
        runtime.emergency[decision.playerIndex] = true;
        continue;
      }
      if (!request.legalWindow && decision.reason !== 'foul-out' && decision.reason !== 'injury') {
        break;
      }
      // Close the stint before the swap so minutes, points, and possessions belong
      // to the five that was actually on the floor.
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

function applySwap(
  runtime: RotationRuntime,
  recorder: GameRecorder,
  globalSeconds: number,
  slot: number,
  inIndex: number,
): void {
  runtime.closeStint(globalSeconds, recorder);
  runtime.stintSeconds[inIndex] = 0;
  runtime.slots[slot] = inIndex;
  runtime.beginStint(globalSeconds, recorder);
}

function refreshLineups(runtimes: readonly [RotationRuntime, RotationRuntime]): boolean {
  const [home, away] = runtimes;
  const homeChanged = home.refreshLineup(
    home.hasResolvedMatchups() ? away.activePlayerIds() : undefined,
  );
  const awayChanged = away.refreshLineup(
    away.hasResolvedMatchups() ? home.activePlayerIds() : undefined,
  );
  return homeChanged || awayChanged;
}

function syncKernel(
  ctx: TripContext,
  runtimes: readonly [RotationRuntime, RotationRuntime],
  recorder: GameRecorder,
  effects: EffectsHook | undefined,
): void {
  const [home, away] = runtimes;
  ctx.teams = [home.lineup.team, away.lineup.team];
  ctx.preps = [home.lineup.prep, away.lineup.prep];
  ctx.teamUnits = [home.lineup.units, away.lineup.units];
  setRecorderActiveUnits(recorder, 0, home.activeRecorderIndices());
  setRecorderActiveUnits(recorder, 1, away.activeRecorderIndices());
  effects?.setActiveUnits(home.lineup.units, away.lineup.units);
}

function teamResult(runtime: RotationRuntime, recorder: GameRecorder): FullCourtTeamResult {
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
      ...(line.deepFours === undefined ? {} : { deepFours: line.deepFours }),
      diagnostics: line.diagnostics,
      energyRemaining: Math.round(energy * 1000) / 1000,
      fatigueLevel: fatigueLevelOf(energy),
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

export function fullCourtTeamSeconds(overtimePeriods: number): number {
  return FULL_COURT_REGULATION_SECONDS + overtimePeriods * 5 * 60;
}

export function fullCourtPlayerSecondCeiling(overtimePeriods: number): number {
  return FULL_COURT_MAX_PLAYER_SECONDS + overtimePeriods * FULL_COURT_OVERTIME_PLAYER_SECONDS;
}

/**
 * Structural and accounting checks. Mirrors the shared invariants where they
 * apply and adds rotation guarantees: exact team seconds, legal playing-time
 * ceilings, and five-player lineup stints.
 */
export function checkFullCourtGameResult(result: FullCourtGameResult): string[] {
  const failures: string[] = [];
  const expectedLiveSeconds = fullCourtTeamSeconds(result.overtimePeriods);
  const playerCeiling = fullCourtPlayerSecondCeiling(result.overtimePeriods);

  for (const side of ['home', 'away'] as const) {
    const team = result[side];
    const box = team.box;
    const expectedTeamSeconds = expectedLiveSeconds * FULL_COURT_MIN_ROSTER;
    const ids = new Set<string>(team.players.map((player) => player.playerId));
    if (ids.size !== team.players.length) failures.push(`${side}: duplicate player ids`);
    if (team.players.length < FULL_COURT_MIN_ROSTER) {
      failures.push(`${side}: fewer than five players in the box score`);
    }
    if (team.liveSeconds !== expectedLiveSeconds) {
      failures.push(
        `${side}: live seconds (${String(team.liveSeconds)}) != ${String(expectedLiveSeconds)}`,
      );
    }
    if (team.teamSeconds !== expectedTeamSeconds) {
      failures.push(
        `${side}: team seconds (${String(team.teamSeconds)}) != ${String(expectedTeamSeconds)}`,
      );
    }
    if (Math.abs(team.plannedTeamSeconds - FULL_COURT_REGULATION_TEAM_SECONDS) > 1) {
      failures.push(
        `${side}: planned team seconds (${String(team.plannedTeamSeconds)}) != ${String(FULL_COURT_REGULATION_TEAM_SECONDS)}`,
      );
    }
    const plannedLive = team.players.reduce((sum, player) => sum + player.plannedSeconds, 0);
    if (Math.abs(plannedLive - FULL_COURT_REGULATION_TEAM_SECONDS) > 1) {
      failures.push(
        `${side}: summed minute targets (${String(plannedLive)}) != ${String(FULL_COURT_REGULATION_TEAM_SECONDS)}`,
      );
    }
    for (const player of team.players) {
      if (player.seconds > playerCeiling) {
        failures.push(
          `${side}: ${player.playerId} played ${String(player.seconds)}s above ${String(playerCeiling)}s`,
        );
      }
      if (player.seconds < 0) failures.push(`${side}: ${player.playerId} has negative seconds`);
      if (player.fouls > FULL_COURT_FOUL_LIMIT && !player.emergencyContinuation) {
        failures.push(
          `${side}: ${player.playerId} has ${String(player.fouls)} fouls without emergency continuation`,
        );
      }
    }
    const playerPoints = team.players.reduce((sum, player) => sum + player.points, 0);
    if (playerPoints !== box.points) {
      failures.push(
        `${side}: player points (${String(playerPoints)}) != team points (${String(box.points)})`,
      );
    }
    const deepMakes = box.deepFours?.made ?? 0;
    const pointsIdentity =
      (box.fieldGoals.made - box.threes.made - deepMakes) * 2 +
      box.threes.made * 3 +
      deepMakes * 4 +
      box.freeThrows.made;
    if (box.points !== pointsIdentity) {
      failures.push(
        `${side}: points ${String(box.points)} != 2*2fg + 3*3fg + 4*4fg + ft (${String(pointsIdentity)})`,
      );
    }
    if (box.fieldGoals.made > box.fieldGoals.attempted) {
      failures.push(`${side}: field-goal makes exceed attempts`);
    }
    if (box.threes.made > box.threes.attempted) {
      failures.push(`${side}: three-point makes exceed attempts`);
    }
    if (box.freeThrows.made > box.freeThrows.attempted) {
      failures.push(`${side}: free-throw makes exceed attempts`);
    }
    if (box.assists > box.fieldGoals.made) {
      failures.push(`${side}: assists exceed made field goals`);
    }
    if (
      box.rebounds.offensive + box.rebounds.defensive + box.rebounds.team !==
      box.rebounds.total
    ) {
      failures.push(`${side}: rebound buckets do not sum to total`);
    }
    const reconciliations: Array<[string, number, number]> = [
      [
        'field goals made',
        team.players.reduce((sum, player) => sum + player.fieldGoals.made, 0),
        box.fieldGoals.made,
      ],
      [
        'field goals attempted',
        team.players.reduce((sum, player) => sum + player.fieldGoals.attempted, 0),
        box.fieldGoals.attempted,
      ],
      [
        'three makes',
        team.players.reduce((sum, player) => sum + player.threes.made, 0),
        box.threes.made,
      ],
      [
        'three attempts',
        team.players.reduce((sum, player) => sum + player.threes.attempted, 0),
        box.threes.attempted,
      ],
      [
        'free-throw makes',
        team.players.reduce((sum, player) => sum + player.freeThrows.made, 0),
        box.freeThrows.made,
      ],
      [
        'free-throw attempts',
        team.players.reduce((sum, player) => sum + player.freeThrows.attempted, 0),
        box.freeThrows.attempted,
      ],
      ['assists', team.players.reduce((sum, player) => sum + player.assists, 0), box.assists],
      ['steals', team.players.reduce((sum, player) => sum + player.steals, 0), box.steals],
      ['blocks', team.players.reduce((sum, player) => sum + player.blocks, 0), box.blocks],
      ['turnovers', team.players.reduce((sum, player) => sum + player.turnovers, 0), box.turnovers],
      ['fouls', team.players.reduce((sum, player) => sum + player.fouls, 0), box.fouls],
      [
        'offensive rebounds',
        team.players.reduce((sum, player) => sum + player.rebounds.offensive, 0),
        box.rebounds.offensive,
      ],
      [
        'defensive rebounds',
        team.players.reduce((sum, player) => sum + player.rebounds.defensive, 0),
        box.rebounds.defensive,
      ],
    ];
    for (const [label, playerTotal, teamValue] of reconciliations) {
      if (playerTotal !== teamValue) {
        failures.push(
          `${side}: player ${label} (${String(playerTotal)}) != team (${String(teamValue)})`,
        );
      }
    }
    const other = result[side === 'home' ? 'away' : 'home'];
    const misses =
      box.fieldGoals.attempted -
      box.fieldGoals.made +
      box.freeThrows.attempted -
      box.freeThrows.made;
    const claimed = box.rebounds.offensive + other.box.rebounds.defensive + other.box.rebounds.team;
    if (misses !== claimed) {
      failures.push(
        `${side}: misses (${String(misses)}) != own OReb + opponent DREB/team (${String(claimed)})`,
      );
    }
    const stintSecondsByPlayer = new Map<string, number>();
    let stintSeconds = 0;
    for (const stint of team.stints) {
      const validStintSize = stint.playerIds.length === FULL_COURT_MIN_ROSTER;
      if (!validStintSize) {
        failures.push(`${side}: stint has ${String(stint.playerIds.length)} players`);
      }
      if (new Set(stint.playerIds).size !== stint.playerIds.length) {
        failures.push(`${side}: stint repeats a player`);
      }
      if (stint.seconds < 0) failures.push(`${side}: stint has negative seconds`);
      if (stint.startSeconds !== stintSeconds)
        failures.push(`${side}: noncontiguous lineup stints`);
      stintSeconds += stint.seconds;
      for (const playerId of stint.playerIds) {
        if (!ids.has(playerId)) failures.push(`${side}: stint includes unknown player ${playerId}`);
        stintSecondsByPlayer.set(
          playerId,
          (stintSecondsByPlayer.get(playerId) ?? 0) + stint.seconds,
        );
      }
    }
    if (stintSeconds !== team.liveSeconds) {
      failures.push(
        `${side}: stint seconds (${String(stintSeconds)}) != live seconds (${String(team.liveSeconds)})`,
      );
    }
    for (const player of team.players) {
      if ((stintSecondsByPlayer.get(player.playerId) ?? 0) !== player.seconds) {
        failures.push(`${side}: ${player.playerId} box score seconds differ from lineup stints`);
      }
    }
    const stintPoints = team.stints.reduce((sum, stint) => sum + stint.points, 0);
    if (stintPoints !== box.points) {
      failures.push(
        `${side}: stint points (${String(stintPoints)}) != team points (${String(box.points)})`,
      );
    }
  }

  if (result.home.teamSeconds !== result.away.teamSeconds) {
    failures.push('home and away team seconds differ');
  }
  if (result.home.liveSeconds !== result.away.liveSeconds) {
    failures.push('home and away live seconds differ');
  }
  if (result.periodScores.home.length !== 4 + result.overtimePeriods) {
    failures.push(
      `period count (${String(result.periodScores.home.length)}) != 4 + OT (${String(result.overtimePeriods)})`,
    );
  }
  if (result.periodScores.home.length !== result.periodScores.away.length) {
    failures.push('period score lengths differ');
  }
  for (const side of ['home', 'away'] as const) {
    const total = result.periodScores[side].reduce((sum, value) => sum + value, 0);
    if (total !== result[side].box.points) {
      failures.push(
        `${side} period scores (${String(total)}) != ${side} points (${String(result[side].box.points)})`,
      );
    }
  }
  if (result.largestDeficit !== undefined) {
    if (result.largestDeficit.home < 0 || result.largestDeficit.away < 0) {
      failures.push('largest deficit cannot be negative');
    }
    if (result.largestDeficit.home > result.away.box.points) {
      failures.push('home largest deficit exceeds the away score');
    }
    if (result.largestDeficit.away > result.home.box.points) {
      failures.push('away largest deficit exceeds the home score');
    }
  }
  if (result.home.box.points === result.away.box.points) {
    failures.push('tied final score: exactly one winner required');
  }
  return failures;
}

export function fullCourtGameDigest(result: FullCourtGameResult): string {
  return JSON.stringify({
    seed: result.seed,
    winner: result.winner,
    overtimePeriods: result.overtimePeriods,
    totalSeconds: result.totalSeconds,
    periodScores: result.periodScores,
    home: teamDigest(result.home),
    away: teamDigest(result.away),
  });
}

function teamDigest(team: FullCourtTeamResult): unknown {
  return {
    teamId: team.teamId,
    points: team.box.points,
    teamSeconds: team.teamSeconds,
    technicalFouls: team.technicalFouls,
    disqualifications: team.disqualifications,
    players: team.players.map((player) => [
      player.playerId,
      player.seconds,
      player.points,
      `${String(player.fieldGoals.made)}/${String(player.fieldGoals.attempted)}`,
      `${String(player.threes.made)}/${String(player.threes.attempted)}`,
      `${String(player.freeThrows.made)}/${String(player.freeThrows.attempted)}`,
      `${String(player.rebounds.offensive)}+${String(player.rebounds.defensive)}`,
      player.assists,
      player.steals,
      player.blocks,
      player.turnovers,
      player.fouls,
      player.energyRemaining,
    ]),
  };
}
