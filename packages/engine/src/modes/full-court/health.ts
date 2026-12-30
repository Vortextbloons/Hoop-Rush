import {
  FULL_COURT_HEALTH_VERSION,
  fullCourtTeamHealthSchema,
  type FullCourtHealthProfileSet,
  type FullCourtPlayerHealth,
  type FullCourtRecentLoad,
  type FullCourtTeamHealth,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp } from '../../domain/math.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import {
  runFullCourtGame,
  type FullCourtGameInput,
  type FullCourtGameRun,
  type FullCourtInGameInjury,
  type FullCourtTeamGameInput,
  type FullCourtTeamResult,
} from './game.ts';
import {
  drawFullCourtInjuries,
  fullCourtInjuryParticipants,
  fullCourtInjurySeed,
  projectFullCourtInjuryReturn,
  sampleGamesMissed,
  type FullCourtInjuryEvent,
} from './injuries.ts';
import { planFullCourtOpponent } from './opponent-planning.ts';
import type { FullCourtPerkHealth } from './perks.ts';
import {
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_REGULATION_SECONDS,
  type FullCourtAvailabilityEntry,
} from './rotation.ts';

const FULL_LOAD = 10_000;
const RECOVERY_PER_DAY = 3_500;
const REGULATION_LOAD = 6_000;
/** Projected load at or above one full regulation game reads as heavy. */
export const FULL_COURT_HEAVY_LOAD_BASIS_POINTS = REGULATION_LOAD;
const MAX_ENERGY_LOSS = 0.3;
const CUMULATIVE_RECOVERY_PER_DAY = 240;
const CUMULATIVE_GAME_CAP = 1_500;
const CUMULATIVE_CURVE_MINUTES = 4.5;
const CUMULATIVE_GRACE = 1_500;
const MAX_CUMULATIVE_ENERGY_LOSS = 0.24;
const MAX_CUMULATIVE_INJURY_INCREASE = 0.6;
const RECENT_LOAD_WINDOW_DAYS = 28;
const ACUTE_LOAD_WINDOW_DAYS = 7;
const ACUTE_CHRONIC_GAIN = 0.35;
const MAX_ACUTE_CHRONIC_GAIN = 0.5;
const MAX_INJURY_RISK_MULTIPLIER = 2.2;
const REFERENCE_USAGE = 20;

/**
 * Full Court-only overload policy. Legacy reuses the shared health helpers but
 * never enters this entry point, so these knobs leave Legacy games unchanged.
 * The knee sits above a normal split's minutes and rises quadratically: split
 * minutes stay near baseline while a 45-minute load gets a real penalty.
 */
const FULL_COURT_INJURY_RATE_SCALE = 1;
const FULL_COURT_OVERLOAD_KNEE_MINUTES = 42;
const FULL_COURT_OVERLOAD_DOUBLING_MINUTES = 5;
const FULL_COURT_OVERLOAD_RISK_GAIN = 0.35;
/** One reserve (a six-man roster) carries slightly more risk than deeper benches. */
const FULL_COURT_THIN_ROSTER_RISK = 0.2;
const FULL_COURT_CUMULATIVE_RISK_GAIN = 0.12;
const FULL_COURT_MAX_ABSENCE_INCREASE = 0.08;
const FULL_COURT_OVERLOAD_ABSENCE_GAIN = 0.06;
const FULL_COURT_MAX_ABSENCE_GAMES = 27;
const FULL_COURT_MAX_SEASON_ENERGY_LOSS = 0.04;

function cumulativeStress(load: number): number {
  return Math.max(0, load - CUMULATIVE_GRACE) / (FULL_LOAD - CUMULATIVE_GRACE);
}

/**
 * Usage raises the cost of a minute without changing the neutral rate: a
 * 20%-usage player carries the old load, while a high-usage star pays more.
 */
export function workloadIntensityOf(player: SimulationPlayer): number {
  const usage = Math.min(40, Math.max(0, player.tendencies.usageRate));
  const neutral = 0.9 + (REFERENCE_USAGE / 40) * 0.3;
  return (0.9 + (usage / 40) * 0.3) / neutral;
}

/**
 * Acute:chronic load ratio. A spike over the last week is riskier than the same
 * minutes spread across a month, and an empty history stays neutral.
 */
export function fullCourtRecentLoadRiskMultiplier(
  loads: readonly FullCourtRecentLoad[] | undefined,
  dayOffset: number,
): number {
  if (loads === undefined || loads.length === 0) return 1;
  let acute = 0;
  let chronic = 0;
  let oldest = dayOffset;
  for (const load of loads) {
    const age = dayOffset - load.day;
    if (age <= 0) continue;
    if (age <= ACUTE_LOAD_WINDOW_DAYS) acute += load.loadBasisPoints;
    if (age <= RECENT_LOAD_WINDOW_DAYS) {
      chronic += load.loadBasisPoints;
      oldest = Math.min(oldest, load.day);
    }
  }
  if (acute <= 0 || chronic <= 0) return 1;
  // Without a full 28 days of history, divide by the days actually observed so
  // one early-season game is not mistaken for a training-camp spike.
  const observedDays = Math.min(RECENT_LOAD_WINDOW_DAYS, Math.max(1, dayOffset - oldest));
  const chronicPerAcuteWindow = chronic / (observedDays / ACUTE_LOAD_WINDOW_DAYS);
  if (chronicPerAcuteWindow <= 0) return 1;
  const ratio = acute / chronicPerAcuteWindow;
  return 1 + Math.min(MAX_ACUTE_CHRONIC_GAIN, Math.max(0, ratio - 1) * ACUTE_CHRONIC_GAIN);
}

/**
 * Combined cumulative and acute:chronic risk for one player before a game.
 * Bounded so a heavy stretch raises exposure without scripting an injury.
 */
export function fullCourtWorkloadRiskMultiplier(
  prior: FullCourtPlayerHealth | undefined,
  dayOffset: number,
): number {
  const cumulativeMultiplier =
    1 + MAX_CUMULATIVE_INJURY_INCREASE * cumulativeStress(prior?.cumulativeLoadBasisPoints ?? 0);
  const recentMultiplier = fullCourtRecentLoadRiskMultiplier(prior?.recentLoads, dayOffset);
  return Math.min(MAX_INJURY_RISK_MULTIPLIER, cumulativeMultiplier * recentMultiplier);
}

function overloadFactor(minutes: number): number {
  const excess =
    Math.max(0, minutes - FULL_COURT_OVERLOAD_KNEE_MINUTES) / FULL_COURT_OVERLOAD_DOUBLING_MINUTES;
  return 1 + FULL_COURT_OVERLOAD_RISK_GAIN * excess * excess;
}

/** Depth beyond the starting five absorbs an absence; a six-man roster has one. */
function thinRosterRisk(rosterSize: number): number {
  return 1 + FULL_COURT_THIN_ROSTER_RISK / Math.max(1, rosterSize - FULL_COURT_MIN_ROSTER);
}

/**
 * Single-game minutes and season-long cumulative load both scale the postgame
 * draw. The shared multiplier stays intact; this adds the overload knee, a
 * thin-bench factor, and a modest cumulative contribution on top of it.
 */
function fullCourtOverloadRisk(
  seconds: number,
  cumulativeLoadBasisPoints: number | undefined,
  rosterSize: number,
): number {
  const cumulative =
    1 + FULL_COURT_CUMULATIVE_RISK_GAIN * cumulativeStress(cumulativeLoadBasisPoints ?? 0);
  return overloadFactor(seconds / 60) * thinRosterRisk(rosterSize) * cumulative;
}

function absenceOverloadFactor(minutes: number): number {
  const excess = Math.max(0, minutes - FULL_COURT_OVERLOAD_KNEE_MINUTES) / 3;
  return 1 + FULL_COURT_OVERLOAD_ABSENCE_GAIN * excess * excess;
}

function fullCourtAbsenceScale(
  seconds: number,
  cumulativeLoadBasisPoints: number | undefined,
): number {
  const stress = cumulativeStress(cumulativeLoadBasisPoints ?? 0);
  return Math.min(
    1 + FULL_COURT_MAX_ABSENCE_INCREASE + FULL_COURT_OVERLOAD_ABSENCE_GAIN * 4,
    1 + FULL_COURT_MAX_ABSENCE_INCREASE * stress + (absenceOverloadFactor(seconds / 60) - 1),
  );
}

function withOverloadAbsence(
  event: FullCourtInjuryEvent,
  seconds: number,
  cumulativeLoadBasisPoints: number | undefined,
  dayOffset: number,
  futureDays: readonly number[] | undefined,
): FullCourtInjuryEvent {
  const gamesMissed = clamp(
    Math.round(event.gamesMissed * fullCourtAbsenceScale(seconds, cumulativeLoadBasisPoints)),
    1,
    FULL_COURT_MAX_ABSENCE_GAMES,
  );
  const projection = projectFullCourtInjuryReturn(dayOffset, futureDays ?? [], gamesMissed);
  return {
    ...event,
    gamesMissed,
    availableFromDay: projection.availableFromDay,
    projected: projection.projected,
  };
}

/** Season wear starts the game with less energy, on top of the in-game curve. */
function seasonWornTeam(prepared: ReturnType<typeof fullCourtPrepareTeamHealth>) {
  return {
    ...prepared,
    team: {
      ...prepared.team,
      availability: prepared.team.availability.map((entry) => {
        const stress = cumulativeStress(
          prepared.health.players[entry.playerId]?.cumulativeLoadBasisPoints ?? 0,
        );
        if (stress <= 0) return entry;
        return {
          ...entry,
          energy: clamp(entry.energy * (1 - FULL_COURT_MAX_SEASON_ENERGY_LOSS * stress), 0, 1),
        };
      }),
    },
  };
}

/**
 * Share of time-loss episodes that happen in-game. The postgame draw keeps the
 * rest so aggregate injury frequency stays close to the packaged profile.
 */
const IN_GAME_INJURY_SHARE = 0.2;

type Side = 'home' | 'away';

function inGameHazardOf(rate: number, historicalMpg: number | null, rosterSize: number): number {
  const share =
    (rate / 10_000) *
    IN_GAME_INJURY_SHARE *
    FULL_COURT_INJURY_RATE_SCALE *
    thinRosterRisk(rosterSize);
  if (share <= 0) return 0;
  const exposureSeconds = Math.max(600, (historicalMpg ?? 32) * 60);
  return -Math.log1p(-Math.min(0.99, share)) / exposureSeconds;
}

function inGameHazardsOf(
  team: FullCourtTeamGameInput,
  profiles: FullCourtHealthProfileSet,
): Readonly<Record<string, number>> {
  const hazards: Record<string, number> = {};
  for (const player of team.roster) {
    const version = player.playerVersionId;
    if (version === undefined) continue;
    const profile = profiles.players[version];
    if (profile === undefined) continue;
    const hazard = inGameHazardOf(
      profile.episodesPer10kAppearances,
      player.anchors?.minutesPerGame ?? null,
      team.roster.length,
    );
    if (hazard > 0) hazards[player.playerId] = hazard;
  }
  return hazards;
}

function inGameInjuryEvent(
  event: FullCourtInGameInjury,
  profiles: FullCourtHealthProfileSet,
  seed: Seed,
  dayOffset: number,
  futureDays: readonly number[] | undefined,
  context: EngineContext,
): FullCourtInjuryEvent | null {
  const version = event.playerVersionId;
  if (version === undefined) return null;
  const profile = profiles.players[version];
  if (profile === undefined) return null;
  const cohort = profiles.cohorts[profile.cohortId];
  if (cohort === undefined) {
    throw new Error(`Full Court injury profile references unknown cohort ${profile.cohortId}`);
  }
  const rng = context.rngFactory(fullCourtInjurySeed(seed, event.teamId, `${version}:in-game`));
  const gamesMissed = sampleGamesMissed(rng, cohort.durationCounts);
  const projection = projectFullCourtInjuryReturn(dayOffset, futureDays ?? [], gamesMissed);
  return {
    teamId: event.teamId,
    playerId: event.playerId,
    playerVersionId: version,
    cohortId: profile.cohortId,
    onsetDay: dayOffset,
    gamesMissed,
    availableFromDay: projection.availableFromDay,
    projected: projection.projected,
    inGame: true,
    period: event.period,
    clockSeconds: event.clockSeconds,
  };
}

export interface FullCourtGameHealthOptions {
  readonly health?: Readonly<Partial<Record<Side, FullCourtTeamHealth>>>;
  readonly restingPlayerIds?: Readonly<Partial<Record<Side, readonly string[]>>>;
  readonly record?: boolean;
  readonly opponentPlanningSide?: Side;
  /** Accumulate compact lineup facts without retaining a playback tape. */
  readonly lineupFacts?: boolean;
  /**
   * Experimental explicit opt-in for time-loss injuries. There is no default
   * profile set; the caller supplies packaged profiles and checks their catalog
   * hash. Absent profiles leave the game RNG, result, and health as before.
   */
  readonly injuryProfiles?: FullCourtHealthProfileSet;
  /** Draw in-game exits when profiles are present; defaults to true. */
  readonly inGameInjuries?: boolean;
  /** Each side's future fixture days, strictly after this game's day. */
  readonly futureGameDays?: Readonly<Partial<Record<Side, readonly number[]>>>;
  /** Run-perk recovery and injury modifiers, user side only. */
  readonly perkHealth?: Readonly<Partial<Record<Side, FullCourtPerkHealth>>>;
  /** Internal fast path when callers already parsed health via Zod. */
  readonly healthValidated?: boolean;
}

export type FullCourtGameHealthOutcome =
  | { readonly kind: 'rest-conflict'; readonly sides: readonly Side[] }
  | {
      readonly kind: 'forfeit';
      readonly sides: readonly Side[];
      readonly winner: Side | null;
      readonly health: Readonly<Record<Side, FullCourtTeamHealth>>;
    }
  | ({
      readonly kind: 'played';
      readonly health: Readonly<Record<Side, FullCourtTeamHealth>>;
      /** Time-loss events, including in-game exits; empty when the slice is disabled. */
      readonly injuries: readonly FullCourtInjuryEvent[];
      /** Sides whose injury draw was cancelled by an Insurance charge. */
      readonly shieldedSides?: readonly Side[];
      /** Pregame availability actually used, including injury and rest reasons. */
      readonly availability?: Readonly<Record<Side, readonly FullCourtAvailabilityEntry[]>>;
    } & FullCourtGameRun);

function fullCourtPrepareTeamHealth(
  team: FullCourtTeamGameInput,
  dayOffset: number,
  previous: FullCourtTeamHealth | undefined,
  restIds: readonly string[] | undefined,
  perk?: FullCourtPerkHealth,
  mode: 'game' | 'validated-game' | 'preview' = 'game',
) {
  const snapshot =
    previous === undefined
      ? undefined
      : mode === 'validated-game'
        ? previous
        : fullCourtTeamHealthSchema.parse(previous);
  if (
    snapshot !== undefined &&
    (snapshot.teamId !== team.teamId ||
      (mode === 'preview' ? snapshot.throughDay > dayOffset : snapshot.throughDay >= dayOffset))
  ) {
    throw new Error(`Full Court health snapshot does not precede the fixture for ${team.teamId}`);
  }
  const rosterIds = new Set<string>(team.roster.map((player) => player.playerId));
  const rests = new Set(restIds);
  const priorAvailability = new Map(team.availability?.map((entry) => [entry.playerId, entry]));
  for (const id of [
    ...rests,
    ...priorAvailability.keys(),
    ...Object.keys(snapshot?.players ?? {}),
  ]) {
    if (!rosterIds.has(id)) throw new Error(`Full Court health references unknown player ${id}`);
  }
  const days = snapshot === undefined ? 0 : dayOffset - snapshot.throughDay;
  const recoveryDays = days + (perk?.recoveryDaysBonus ?? 0);
  const recovery = recoveryDays * RECOVERY_PER_DAY * (perk?.recoveryScale ?? 1);
  const cumulativeRecovery =
    recoveryDays * CUMULATIVE_RECOVERY_PER_DAY * (perk?.recoveryScale ?? 1);
  const players: Record<string, FullCourtPlayerHealth> = {};
  let eligible = 0;
  let playing = 0;
  const availability = team.roster.map(({ playerId }) => {
    const prior = snapshot?.players[playerId];
    const loadBasisPoints = Math.max(0, (prior?.loadBasisPoints ?? 0) - recovery);
    const cumulativeLoadBasisPoints = Math.max(
      0,
      (prior?.cumulativeLoadBasisPoints ?? 0) - cumulativeRecovery,
    );
    const returnDay = prior?.availableFromDay ?? null;
    const availableFromDay = returnDay !== null && returnDay > dayOffset ? returnDay : null;
    const recentLoads =
      prior?.recentLoads?.filter((load) => dayOffset - load.day <= RECENT_LOAD_WINDOW_DAYS) ?? [];
    if (
      loadBasisPoints > 0 ||
      cumulativeLoadBasisPoints > 0 ||
      availableFromDay !== null ||
      recentLoads.length > 0
    ) {
      players[playerId] = {
        loadBasisPoints,
        availableFromDay,
        ...(cumulativeLoadBasisPoints > 0 ? { cumulativeLoadBasisPoints } : {}),
        ...(recentLoads.length > 0 ? { recentLoads } : {}),
      };
    }
    const base = priorAvailability.get(playerId);
    const injured = availableFromDay !== null;
    const resting = rests.has(playerId);
    const canPlay = !injured && (base?.available ?? true);
    const available = canPlay && !resting;
    if (canPlay) eligible += 1;
    if (available) playing += 1;
    return {
      ...base,
      playerId,
      available,
      ...(injured ? { reason: 'injury' as const } : resting ? { reason: 'rest' as const } : {}),
      energy:
        (base?.energy ?? 1) *
        (1 - (MAX_ENERGY_LOSS * loadBasisPoints) / FULL_LOAD) *
        (1 - MAX_CUMULATIVE_ENERGY_LOSS * cumulativeStress(cumulativeLoadBasisPoints)),
    };
  });
  const health: FullCourtTeamHealth = {
    version: FULL_COURT_HEALTH_VERSION,
    teamId: team.teamId,
    throughDay: dayOffset,
    players,
  };
  return { team: { ...team, availability }, health, eligible, playing };
}

export interface FullCourtHealthProjection {
  /** Health recovered to the fixture day, including perk bonuses and scales. */
  readonly health: FullCourtTeamHealth;
  /** Season-worn availability for that fixture, before voluntary rest. */
  readonly availability: readonly FullCourtAvailabilityEntry[];
}

/**
 * Projects a saved health snapshot onto a fixture day without mutating it:
 * between-game and cumulative recovery (with any perk bonus day or scale),
 * injury return days, and season-worn energy. Unlike game preparation, a
 * preview may use the snapshot day when there is no upcoming fixture.
 */
export function fullCourtHealthProjection(
  team: FullCourtTeamGameInput,
  dayOffset: number,
  previous: FullCourtTeamHealth | undefined,
  perk?: FullCourtPerkHealth,
): FullCourtHealthProjection {
  const prepared = fullCourtPrepareTeamHealth(
    team,
    dayOffset,
    previous,
    undefined,
    perk,
    'preview',
  );
  return {
    health: prepared.health,
    availability: seasonWornTeam(prepared).team.availability,
  };
}

export function staminaStrainScale(rating: number | undefined): number {
  return rating === undefined ? 1 : clamp(1 - (rating - 75) * 0.01, 0.75, 1.35);
}

export function excessWorkloadMinutes(minutes: number, historicalMpg: number): number {
  return Math.max(0, minutes - Math.max(18, historicalMpg) - 1);
}

function playerStrainFactor(
  playerId: string,
  playerVersionId: string | undefined,
  staminaRating: number | undefined,
  injuryProfiles: FullCourtHealthProfileSet | undefined,
): number {
  const staminaScale = staminaStrainScale(staminaRating);
  const rate =
    playerVersionId === undefined
      ? undefined
      : injuryProfiles?.players[playerVersionId]?.episodesPer10kAppearances;
  const durabilityScale =
    rate === undefined ? 1 : Math.max(0.8, Math.min(1.25, 0.8 + (rate / 100) * 0.2));
  void playerId;
  return Math.max(0.65, Math.min(1.45, staminaScale * durabilityScale));
}

export function fullCourtAddWorkload(
  health: FullCourtTeamHealth,
  result: FullCourtTeamResult,
  team: FullCourtTeamGameInput,
  injuryProfiles: FullCourtHealthProfileSet | undefined,
  workloadScale: number,
  dayOffset: number,
): void {
  const playersById = new Map(team.roster.map((player) => [player.playerId, player]));
  const staminaById = new Map(
    (team.availability ?? []).map((entry) => [entry.playerId, entry.staminaRating]),
  );

  for (const player of result.players) {
    if (player.seconds === 0) continue;
    const prior = health.players[player.playerId];
    const rosterPlayer = playersById.get(player.playerId);
    const intensity = rosterPlayer === undefined ? 1 : workloadIntensityOf(rosterPlayer);
    const minutesLoad = Math.min(
      FULL_LOAD,
      Math.round(
        (player.seconds / FULL_COURT_REGULATION_SECONDS) *
          REGULATION_LOAD *
          workloadScale *
          intensity,
      ),
    );
    const excessMinutes = excessWorkloadMinutes(
      player.seconds / 60,
      rosterPlayer?.anchors?.minutesPerGame ?? 32,
    );
    const strainFactor = playerStrainFactor(
      player.playerId,
      rosterPlayer?.playerVersionId,
      staminaById.get(player.playerId),
      injuryProfiles,
    );
    const perGameLoad = Math.min(
      CUMULATIVE_GAME_CAP,
      Math.round(
        CUMULATIVE_GAME_CAP *
          (1 - Math.exp(-excessMinutes / CUMULATIVE_CURVE_MINUTES)) *
          strainFactor *
          workloadScale *
          intensity,
      ),
    );
    const cumulativeLoadBasisPoints = Math.min(
      FULL_LOAD,
      (prior?.cumulativeLoadBasisPoints ?? 0) + perGameLoad,
    );
    const recentLoads = [
      ...(prior?.recentLoads ?? []).filter(
        (load) => dayOffset - load.day <= RECENT_LOAD_WINDOW_DAYS,
      ),
      { day: dayOffset, loadBasisPoints: minutesLoad },
    ];
    health.players[player.playerId] = {
      ...(cumulativeLoadBasisPoints > 0 ? { cumulativeLoadBasisPoints } : {}),
      loadBasisPoints: Math.min(FULL_LOAD, (prior?.loadBasisPoints ?? 0) + minutesLoad),
      availableFromDay: prior?.availableFromDay ?? null,
      recentLoads,
    };
  }
}

/** Extends an existing return day; an injury never shortens another absence. */
export function fullCourtApplyInjury(
  health: FullCourtTeamHealth,
  injury: FullCourtInjuryEvent,
): void {
  const prior = health.players[injury.playerId];
  health.players[injury.playerId] = {
    ...prior,
    loadBasisPoints: prior?.loadBasisPoints ?? 0,
    availableFromDay: Math.max(prior?.availableFromDay ?? 0, injury.availableFromDay),
  };
}

export function runFullCourtGameWithHealth(
  game: FullCourtGameInput,
  dayOffset: number,
  context: EngineContext,
  options: FullCourtGameHealthOptions = {},
): FullCourtGameHealthOutcome {
  if (!Number.isSafeInteger(dayOffset) || dayOffset < 0)
    throw new Error('Invalid Full Court game day');
  const home = fullCourtPrepareTeamHealth(
    game.home,
    dayOffset,
    options.health?.home,
    options.restingPlayerIds?.home,
    options.perkHealth?.home,
    options.healthValidated === true ? 'validated-game' : 'game',
  );
  const away = fullCourtPrepareTeamHealth(
    game.away,
    dayOffset,
    options.health?.away,
    options.restingPlayerIds?.away,
    options.perkHealth?.away,
    options.healthValidated === true ? 'validated-game' : 'game',
  );
  const prepared = { home: seasonWornTeam(home), away: seasonWornTeam(away) };
  const sides = ['home', 'away'] as const;
  const short = sides.filter((side) => prepared[side].playing < FULL_COURT_MIN_ROSTER);
  const restConflicts = short.filter((side) => prepared[side].eligible >= FULL_COURT_MIN_ROSTER);
  if (restConflicts.length > 0) return { kind: 'rest-conflict', sides: restConflicts };
  const health = { home: home.health, away: away.health };
  if (short.length > 0) {
    const winner = sides.find((side) => !short.includes(side)) ?? null;
    return { kind: 'forfeit', sides: short, winner, health };
  }
  const plannedGame = { ...game, home: home.team, away: away.team };
  const planningSide = options.opponentPlanningSide;
  if (planningSide !== undefined) {
    const rivalSide = planningSide === 'home' ? 'away' : 'home';
    plannedGame[planningSide] = planFullCourtOpponent(
      plannedGame[planningSide],
      [plannedGame[rivalSide]],
      game.profile,
    );
  }
  const profiles = options.injuryProfiles;
  const inGameEnabled = profiles !== undefined && options.inGameInjuries !== false;
  // Insurance suppresses the whole side's draws, including in-game hazards, so
  // a shielded game never loses a player to an injury.
  const inGameHazards =
    profiles === undefined || !inGameEnabled
      ? undefined
      : {
          ...(options.perkHealth?.home?.injuryShield === true
            ? {}
            : { home: inGameHazardsOf(prepared.home.team, profiles) }),
          ...(options.perkHealth?.away?.injuryShield === true
            ? {}
            : { away: inGameHazardsOf(prepared.away.team, profiles) }),
        };
  const run = runFullCourtGame(plannedGame, context, {
    record: options.record === true,
    lineupFacts: options.lineupFacts === true,
    ...(inGameHazards === undefined ? {} : { inGameInjuryHazards: inGameHazards }),
  });
  const injuries: FullCourtInjuryEvent[] = [];
  const shieldedSides: Side[] = [];
  const inGamePlayerIds: Record<Side, Set<string>> = { home: new Set(), away: new Set() };
  if (profiles !== undefined) {
    for (const event of run.inGameInjuries ?? []) {
      const side = event.teamId === prepared.home.team.teamId ? 'home' : 'away';
      const injury = inGameInjuryEvent(
        event,
        profiles,
        game.seed,
        dayOffset,
        options.futureGameDays?.[side],
        context,
      );
      if (injury === null) continue;
      inGamePlayerIds[side].add(event.playerId);
      const line = run.result[side].players.find((player) => player.playerId === event.playerId);
      const scaled = withOverloadAbsence(
        injury,
        line?.seconds ?? 0,
        health[side].players[event.playerId]?.cumulativeLoadBasisPoints,
        dayOffset,
        options.futureGameDays?.[side],
      );
      fullCourtApplyInjury(health[side], scaled);
      injuries.push(scaled);
    }
    for (const side of sides) {
      const drawnParticipants = fullCourtInjuryParticipants(
        prepared[side].team.roster,
        run.result[side].players,
      )
        .filter((participant) => !inGamePlayerIds[side].has(participant.playerId))
        .map((participant) => ({
          ...participant,
          workloadRiskMultiplier:
            fullCourtWorkloadRiskMultiplier(health[side].players[participant.playerId], dayOffset) *
            fullCourtOverloadRisk(
              participant.seconds,
              health[side].players[participant.playerId]?.cumulativeLoadBasisPoints,
              prepared[side].team.roster.length,
            ),
        }));
      const drawn = drawFullCourtInjuries({
        seed: game.seed,
        dayOffset,
        teamId: prepared[side].team.teamId,
        participants: drawnParticipants,
        profiles,
        futureDays: options.futureGameDays?.[side],
        context,
        rateScale: (inGameEnabled ? 1 - IN_GAME_INJURY_SHARE : 1) * FULL_COURT_INJURY_RATE_SCALE,
      });
      if (options.perkHealth?.[side]?.injuryShield === true && drawn.length > 0) {
        shieldedSides.push(side);
        continue;
      }
      const secondsById = new Map(
        drawnParticipants.map((participant) => [participant.playerId, participant.seconds]),
      );
      for (const injury of drawn) {
        const scaled = withOverloadAbsence(
          injury,
          secondsById.get(injury.playerId) ?? 0,
          health[side].players[injury.playerId]?.cumulativeLoadBasisPoints,
          dayOffset,
          options.futureGameDays?.[side],
        );
        fullCourtApplyInjury(health[side], scaled);
        injuries.push(scaled);
      }
    }
  }
  for (const side of sides)
    fullCourtAddWorkload(
      health[side],
      run.result[side],
      prepared[side].team,
      profiles,
      options.perkHealth?.[side]?.workloadScale ?? 1,
      dayOffset,
    );
  return {
    kind: 'played',
    ...run,
    health,
    injuries,
    ...(shieldedSides.length === 0 ? {} : { shieldedSides }),
    availability: {
      home: prepared.home.team.availability,
      away: prepared.away.team.availability,
    },
  };
}
