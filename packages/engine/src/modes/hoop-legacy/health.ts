import {
  FULL_COURT_HEALTH_VERSION,
  NBA_PLAYOFF_ROUNDS,
  NBA_PLAYOFF_SERIES_MAX_GAMES,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  fullCourtTeamHealthSchema,
  type FullCourtHealthProfileSet,
  type FullCourtPlayerHealth,
  type FullCourtTeamHealth,
  type Seed,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import {
  fullCourtAddWorkload,
  fullCourtApplyInjury,
  fullCourtPrepareTeamHealth,
  fullCourtWorkloadRiskMultiplier,
} from '../full-court/health.ts';
import {
  drawFullCourtInjuries,
  fullCourtInjuryParticipants,
  validateFullCourtFutureDays,
  type FullCourtInjuryEvent,
  type FullCourtInjuryFallbackProfile,
} from '../full-court/injuries.ts';
import type { FullCourtAvailabilityEntry } from '../full-court/rotation.ts';
import { HOOP_LEGACY_GAMES_PER_SLATE, hoopLegacyScheduleSlotForOrder } from './league.ts';
import {
  hoopLegacyFixtureSeed,
  runHoopLegacyFixture,
  type HoopLegacyFixtureInput,
  type HoopLegacyFixtureResult,
  type HoopLegacyFixtureRun,
  type HoopLegacyRecordedFixtureResult,
  type HoopLegacyTeamInput,
} from './game.ts';
import { HOOP_LEGACY_MIN_GAME_DAY_ROSTER } from './roster.ts';

export type HoopLegacyFixtureSide = 'home' | 'away';

const SIDES = ['home', 'away'] as const;

/** The fitted population cohort used for players outside the packaged profiles. */
const HOOP_LEGACY_FALLBACK_COHORT_ID = 'all-players';

export interface HoopLegacyTeamHealthPreparation {
  readonly health: FullCourtTeamHealth;
  /** Availability for the full roster, including players who are not dressed. */
  readonly availability: readonly FullCourtAvailabilityEntry[];
  readonly availablePlayerIds: readonly string[];
}

/**
 * Recovers load and injury time between a team's fixtures, then resolves the
 * availability the next game will use. Reuses Full Court's bounded workload and
 * calendar logic; the caller supplies the league day and the prior snapshot.
 */
export function prepareHoopLegacyTeamHealth(input: {
  readonly team: HoopLegacyTeamInput;
  readonly dayOffset: number;
  readonly previous?: FullCourtTeamHealth;
}): HoopLegacyTeamHealthPreparation {
  if (!Number.isSafeInteger(input.dayOffset) || input.dayOffset < 0) {
    throw new Error('hoop legacy: health day must be a nonnegative integer');
  }
  const prepared = fullCourtPrepareTeamHealth(
    input.team,
    input.dayOffset,
    input.previous,
    undefined,
    undefined,
  );
  const availability = prepared.team.availability;
  return {
    health: fullCourtTeamHealthSchema.parse(prepared.health),
    availability,
    availablePlayerIds: availability
      .filter((entry) => entry.available)
      .map((entry) => entry.playerId),
  };
}

/** The availability a scheduled game will use, for previews outside simulation. */
export function hoopLegacyAvailabilityForDay(
  team: HoopLegacyTeamInput,
  dayOffset: number,
  health: FullCourtTeamHealth | undefined,
): readonly FullCourtAvailabilityEntry[] {
  return prepareHoopLegacyTeamHealth({
    team,
    dayOffset,
    ...(health === undefined ? {} : { previous: health }),
  }).availability;
}

/** The scheduling fields the injury calendar needs from a fixture. */
export interface HoopLegacyFixtureDay {
  readonly scheduleOrder: number;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
}

/**
 * Upcoming league days for one team, strictly after the completed fixture. The
 * application passes these so an injury return follows the committed calendar.
 */
export function hoopLegacyFutureGameDays(
  fixtures: readonly HoopLegacyFixtureDay[],
  teamId: string,
  afterDay: number,
): number[] {
  const days = fixtures
    .filter((fixture) => fixture.homeFranchiseId === teamId || fixture.awayFranchiseId === teamId)
    .map((fixture) => fixture.scheduleOrder)
    .filter((day) => day > afterDay)
    .sort((left, right) => left - right);
  validateFullCourtFutureDays(days, afterDay);
  return days;
}

/** V1's reserved postseason range, retained for old health row rebasing. */
export const HOOP_LEGACY_POSTSEASON_MAX_GAMES = 120;

/** The regular season spans about six months, with two or three days per slate. */
export const HOOP_LEGACY_REGULAR_SEASON_CALENDAR_DAYS = 180;

/** Four days separate the final regular-season slate from the playoff opener. */
export const HOOP_LEGACY_POSTSEASON_START_DAY = HOOP_LEGACY_REGULAR_SEASON_CALENDAR_DAYS + 4;

/** Playoff series games are three days apart, with four days between rounds. */
export const HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS = 3;
export const HOOP_LEGACY_PLAYOFF_ROUND_SPACING_DAYS = 22;
export const HOOP_LEGACY_POSTSEASON_CALENDAR_DAYS =
  (NBA_PLAYOFF_ROUNDS - 1) * HOOP_LEGACY_PLAYOFF_ROUND_SPACING_DAYS +
  (NBA_PLAYOFF_SERIES_MAX_GAMES - 1) * HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS +
  1;

/** Days from the latest possible Finals game through the next season opener. */
export const HOOP_LEGACY_OFFSEASON_CALENDAR_DAYS = 96;

/** The next season starts on its annual day, leaving a realistic offseason. */
export const HOOP_LEGACY_SEASON_CALENDAR_DAYS =
  HOOP_LEGACY_POSTSEASON_START_DAY +
  HOOP_LEGACY_POSTSEASON_CALENDAR_DAYS +
  HOOP_LEGACY_OFFSEASON_CALENDAR_DAYS;

// V1 saves wrote one health day for each globally ordered fixture rather than
// one day for each simultaneous slate. Keep this read-only compatibility basis
// here so in-progress saves can be rebased without changing their row schema.
const HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS =
  HOOP_LEGACY_SEASON_FIXTURE_COUNT + HOOP_LEGACY_POSTSEASON_MAX_GAMES;

export function hoopLegacySeasonDayBase(seasonNumber = 1): number {
  if (!Number.isSafeInteger(seasonNumber) || seasonNumber < 1) {
    throw new Error('hoop legacy: season number must be a positive integer');
  }
  return (seasonNumber - 1) * HOOP_LEGACY_SEASON_CALENDAR_DAYS;
}

export function hoopLegacyRegularSeasonDayOffset(
  seasonNumber: number,
  scheduleOrder: number,
): number {
  const slot = hoopLegacyScheduleSlotForOrder(scheduleOrder) - 1;
  const slotCount = HOOP_LEGACY_SEASON_FIXTURE_COUNT / HOOP_LEGACY_GAMES_PER_SLATE;
  const dayWithinSeason = Math.floor(
    (slot * (HOOP_LEGACY_REGULAR_SEASON_CALENDAR_DAYS - 1)) / (slotCount - 1),
  );
  return hoopLegacySeasonDayBase(seasonNumber) + dayWithinSeason;
}

export function hoopLegacyPlayoffDayOffset(
  seasonNumber: number,
  round: number,
  gameOrdinal: number,
): number {
  if (!Number.isSafeInteger(round) || round < 1 || round > NBA_PLAYOFF_ROUNDS) {
    throw new Error('hoop legacy: playoff round is outside the bracket');
  }
  if (
    !Number.isSafeInteger(gameOrdinal) ||
    gameOrdinal < 1 ||
    gameOrdinal > NBA_PLAYOFF_SERIES_MAX_GAMES
  ) {
    throw new Error('hoop legacy: playoff game ordinal is outside the series');
  }
  return (
    hoopLegacySeasonDayBase(seasonNumber) +
    HOOP_LEGACY_POSTSEASON_START_DAY +
    (round - 1) * HOOP_LEGACY_PLAYOFF_ROUND_SPACING_DAYS +
    (gameOrdinal - 1) * HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS
  );
}

/** Potential future team games across this series and later bracket rounds. */
export function hoopLegacyPlayoffFutureGameDays(
  seasonNumber: number,
  round: number,
  gameOrdinal: number,
): number[] {
  // Reuse the date function's validation before building the remaining slate.
  hoopLegacyPlayoffDayOffset(seasonNumber, round, gameOrdinal);
  const futureDays = Array.from(
    { length: NBA_PLAYOFF_SERIES_MAX_GAMES - gameOrdinal },
    (_, index) => hoopLegacyPlayoffDayOffset(seasonNumber, round, gameOrdinal + index + 1),
  );
  for (let futureRound = round + 1; futureRound <= NBA_PLAYOFF_ROUNDS; futureRound += 1) {
    for (let ordinal = 1; ordinal <= NBA_PLAYOFF_SERIES_MAX_GAMES; ordinal += 1) {
      futureDays.push(hoopLegacyPlayoffDayOffset(seasonNumber, futureRound, ordinal));
    }
  }
  return futureDays;
}

/**
 * Re-bases a health row written by V1 for a team's last regular-season game.
 * The caller supplies that fixture's global order from the existing schedule.
 */
export function hoopLegacyRebaseRegularSeasonHealth(
  previous: FullCourtTeamHealth,
  seasonNumber: number,
  lastScheduleOrder: number,
): FullCourtTeamHealth {
  const oldSeasonBase = (seasonNumber - 1) * HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS;
  const oldThroughDay = oldSeasonBase + lastScheduleOrder;
  const currentThroughDay = hoopLegacyRegularSeasonDayOffset(seasonNumber, lastScheduleOrder);
  const newSeasonBase = hoopLegacySeasonDayBase(seasonNumber);
  const hasLegacyDate =
    oldThroughDay === currentThroughDay &&
    Object.values(previous.players).some((player) => {
      const mappedReturnDays = new Set(
        Array.from(
          { length: HOOP_LEGACY_SEASON_FIXTURE_COUNT },
          (_, order) => hoopLegacyRegularSeasonDayOffset(seasonNumber, order) + 1,
        ),
      );
      const mappedLoadDays = new Set(
        Array.from({ length: HOOP_LEGACY_SEASON_FIXTURE_COUNT }, (_, order) =>
          hoopLegacyRegularSeasonDayOffset(seasonNumber, order),
        ),
      );
      return (
        (player.availableFromDay !== null &&
          player.availableFromDay <=
            hoopLegacyRegularSeasonDayOffset(seasonNumber, HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1) +
              1 &&
          !mappedReturnDays.has(player.availableFromDay)) ||
        (player.recentLoads ?? []).some(
          (load) =>
            load.day >= newSeasonBase &&
            load.day <=
              hoopLegacyRegularSeasonDayOffset(
                seasonNumber,
                HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1,
              ) &&
            !mappedLoadDays.has(load.day),
        )
      );
    });
  const legacySnapshot =
    previous.throughDay === oldThroughDay && (oldThroughDay !== currentThroughDay || hasLegacyDate);
  if (!legacySnapshot) {
    return previous;
  }

  const lastRegularDay = hoopLegacyRegularSeasonDayOffset(
    seasonNumber,
    HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1,
  );
  const players = Object.fromEntries(
    Object.entries(previous.players).map(([playerId, player]) => {
      const recentLoads = player.recentLoads?.map((load) => {
        const order = load.day - oldSeasonBase;
        return order >= 0 && order < HOOP_LEGACY_SEASON_FIXTURE_COUNT
          ? { ...load, day: hoopLegacyRegularSeasonDayOffset(seasonNumber, order) }
          : load;
      });
      let availableFromDay = player.availableFromDay;
      if (availableFromDay !== null) {
        const relativeDay = availableFromDay - oldSeasonBase;
        if (relativeDay > 0 && relativeDay <= HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
          availableFromDay = hoopLegacyRegularSeasonDayOffset(seasonNumber, relativeDay - 1) + 1;
        } else if (relativeDay > HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
          availableFromDay =
            relativeDay <= HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS
              ? lastRegularDay + relativeDay - (HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1)
              : newSeasonBase + relativeDay - HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS;
        }
      }
      return [
        playerId,
        {
          ...player,
          ...(recentLoads === undefined ? {} : { recentLoads }),
          availableFromDay,
        },
      ];
    }),
  );
  return fullCourtTeamHealthSchema.parse({
    ...previous,
    throughDay: currentThroughDay,
    players,
  });
}

/**
 * Re-bases the compact carry-forward row written by V1 at a season boundary.
 * Active injuries retain only the days that extended past the old season base.
 */
export function hoopLegacyRebaseCarriedSeasonHealth(
  previous: FullCourtTeamHealth,
  seasonNumber: number,
): FullCourtTeamHealth | null {
  if (!Number.isSafeInteger(seasonNumber) || seasonNumber < 2) return previous;
  const oldSeasonBase = (seasonNumber - 1) * HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS;
  if (previous.throughDay !== oldSeasonBase - 1) return previous;
  const currentSeasonBase = hoopLegacySeasonDayBase(seasonNumber);
  const players = Object.fromEntries(
    Object.entries(previous.players)
      .filter(
        ([, player]) => player.availableFromDay !== null && player.availableFromDay > oldSeasonBase,
      )
      .map(([playerId, player]) => [
        playerId,
        {
          loadBasisPoints: 0,
          availableFromDay: currentSeasonBase + (player.availableFromDay as number) - oldSeasonBase,
        },
      ]),
  );
  if (Object.keys(players).length === 0) return null;
  return fullCourtTeamHealthSchema.parse({
    version: FULL_COURT_HEALTH_VERSION,
    teamId: previous.teamId,
    throughDay: currentSeasonBase - 1,
    players,
  });
}

/**
 * Carries offseason injuries by player identity into the next season's team
 * rows. Fatigue and recent workload reset between seasons; an absence that
 * still reaches the new opening day survives a trade or team change.
 */
export function carryHoopLegacyTeamHealth(input: {
  readonly previous: Readonly<Record<string, FullCourtTeamHealth>>;
  readonly teams: readonly {
    readonly franchiseId: string;
    readonly playerIds: readonly string[];
  }[];
  readonly nextDayOffset: number;
}): Record<string, FullCourtTeamHealth> {
  if (!Number.isSafeInteger(input.nextDayOffset) || input.nextDayOffset < 0) {
    throw new Error('hoop legacy: the next season day must be a nonnegative integer');
  }
  const injuries = new Map<string, number>();
  const nextSeasonNumber = input.nextDayOffset / HOOP_LEGACY_SEASON_CALENDAR_DAYS + 1;
  const annualRollover =
    input.nextDayOffset > 0 &&
    Number.isSafeInteger(nextSeasonNumber) &&
    input.nextDayOffset % HOOP_LEGACY_SEASON_CALENDAR_DAYS === 0;
  const legacyNextSeasonBase = annualRollover
    ? (nextSeasonNumber - 1) * HOOP_LEGACY_PREVIOUS_CALENDAR_DAYS
    : null;
  for (const [franchiseId, team] of Object.entries(input.previous)) {
    const parsed = fullCourtTeamHealthSchema.parse(team);
    if (parsed.teamId !== franchiseId) {
      throw new Error(`hoop legacy: health row ${franchiseId} names a different team`);
    }
    const legacyCalendar =
      legacyNextSeasonBase !== null && parsed.throughDay >= input.nextDayOffset;
    for (const [playerId, player] of Object.entries(parsed.players)) {
      const returnDay = player.availableFromDay;
      if (returnDay === null) continue;
      const carriedReturnDay = legacyCalendar
        ? returnDay > legacyNextSeasonBase
          ? input.nextDayOffset + returnDay - legacyNextSeasonBase
          : null
        : returnDay > input.nextDayOffset
          ? returnDay
          : null;
      if (carriedReturnDay !== null) {
        injuries.set(playerId, Math.max(carriedReturnDay, injuries.get(playerId) ?? 0));
      }
    }
  }
  const throughDay = input.nextDayOffset - 1;
  if (throughDay < 0) return {};
  const carried: Record<string, FullCourtTeamHealth> = {};
  for (const team of input.teams) {
    const players: Record<string, FullCourtPlayerHealth> = {};
    for (const playerId of team.playerIds) {
      const availableFromDay = injuries.get(playerId);
      if (availableFromDay !== undefined) {
        players[playerId] = { loadBasisPoints: 0, availableFromDay };
      }
    }
    if (Object.keys(players).length > 0) {
      carried[team.franchiseId] = fullCourtTeamHealthSchema.parse({
        version: FULL_COURT_HEALTH_VERSION,
        teamId: team.franchiseId,
        throughDay,
        players,
      });
    }
  }
  return carried;
}

/**
 * Shortens one player's recorded injury absence by a bounded summer recovery
 * program. It never invents a new injury, never changes another player, and
 * leaves the calendar from the committed season intact.
 */
export function recoverHoopLegacyTeamHealth(input: {
  readonly previous: Readonly<Record<string, FullCourtTeamHealth>>;
  readonly playerId: string;
  readonly recoveryDays: number;
}): Record<string, FullCourtTeamHealth> {
  if (!Number.isSafeInteger(input.recoveryDays) || input.recoveryDays < 0) {
    throw new Error('hoop legacy: recovery days must be a nonnegative integer');
  }
  if (input.recoveryDays === 0) return { ...input.previous };
  const next: Record<string, FullCourtTeamHealth> = {};
  for (const [franchiseId, team] of Object.entries(input.previous)) {
    const parsed = fullCourtTeamHealthSchema.parse(team);
    const playerKey = input.playerId as keyof typeof parsed.players;
    const player = parsed.players[playerKey];
    if (player === undefined || player.availableFromDay === null) {
      next[franchiseId] = parsed;
      continue;
    }
    next[franchiseId] = fullCourtTeamHealthSchema.parse({
      ...parsed,
      players: {
        ...parsed.players,
        [playerKey]: {
          ...player,
          availableFromDay: Math.max(0, player.availableFromDay - input.recoveryDays),
        },
      },
    });
  }
  return next;
}

/** The packaged population prior, when the profile set has one. */
function fallbackInjuryProfile(
  profiles: FullCourtHealthProfileSet,
): FullCourtInjuryFallbackProfile | undefined {
  const cohort = profiles.cohorts[HOOP_LEGACY_FALLBACK_COHORT_ID];
  if (cohort === undefined) return undefined;
  const episodes = cohort.durationCounts.reduce((sum, count) => sum + count, 0);
  if (episodes <= 0) return undefined;
  const rate = (episodes / cohort.observedAppearances) * 10_000;
  return {
    cohortId: HOOP_LEGACY_FALLBACK_COHORT_ID,
    episodesPer10kAppearances: Math.round(rate * 10) / 10,
  };
}

/**
 * Filters a preferred game-day list to available players. When the preference
 * can no longer field five players, the caller falls back to the automatic
 * selection over every available roster player.
 */
function gameDayTeam(
  team: HoopLegacyTeamInput,
  preparation: HoopLegacyTeamHealthPreparation,
): HoopLegacyTeamInput {
  const unavailable = new Set(
    preparation.availability.filter((entry) => !entry.available).map((entry) => entry.playerId),
  );
  const preferred = team.activePlayerIds?.filter((playerId) => !unavailable.has(playerId));
  return {
    ...team,
    availability: preparation.availability,
    ...(preferred !== undefined && preferred.length >= HOOP_LEGACY_MIN_GAME_DAY_ROSTER
      ? { activePlayerIds: preferred }
      : { activePlayerIds: undefined }),
  };
}

export interface HoopLegacyHealthFixtureOptions {
  /**
   * Zero-based league day, normally the fixture's `scheduleOrder`. The prior
   * snapshot must be from an earlier day; the value must grow across fixtures.
   */
  readonly dayOffset: number;
  /** Prior bounded health snapshot for each side, from its last fixture. */
  readonly health?: Readonly<Partial<Record<HoopLegacyFixtureSide, FullCourtTeamHealth>>>;
  /** Each side's future fixture days, strictly after `dayOffset`. */
  readonly futureGameDays?: Readonly<Partial<Record<HoopLegacyFixtureSide, readonly number[]>>>;
  /** Packaged injury profiles. Absent disables new injury draws. */
  readonly injuryProfiles?: FullCourtHealthProfileSet;
  /** Opt-in event writer. It never consumes RNG, so outcomes stay equal. */
  readonly record?: boolean;
  /** Accumulate compact lineup facts without retaining a playback tape. */
  readonly lineupFacts?: boolean;
}

interface HoopLegacyHealthPlayedFields {
  readonly kind: 'played';
  readonly health: Readonly<Record<HoopLegacyFixtureSide, FullCourtTeamHealth>>;
  /** Pregame availability for the full roster, including injured players. */
  readonly availability: Readonly<
    Record<HoopLegacyFixtureSide, readonly FullCourtAvailabilityEntry[]>
  >;
  /** Time-loss injuries drawn from this completed game. */
  readonly injuries: readonly FullCourtInjuryEvent[];
}

export interface HoopLegacyHealthRun extends HoopLegacyFixtureRun, HoopLegacyHealthPlayedFields {}

export interface HoopLegacyHealthResult
  extends HoopLegacyFixtureResult, HoopLegacyHealthPlayedFields {}

export interface HoopLegacyHealthRecordedResult
  extends HoopLegacyRecordedFixtureResult, HoopLegacyHealthPlayedFields {}

export interface HoopLegacyForfeitOutcome {
  readonly kind: 'forfeit';
  readonly fixtureId: string;
  readonly seed: Seed;
  /** Sides with fewer than five available players. */
  readonly sides: readonly HoopLegacyFixtureSide[];
  readonly winner: HoopLegacyFixtureSide | null;
  readonly health: Readonly<Record<HoopLegacyFixtureSide, FullCourtTeamHealth>>;
  readonly availability: Readonly<
    Record<HoopLegacyFixtureSide, readonly FullCourtAvailabilityEntry[]>
  >;
}

export type HoopLegacyHealthOutcome = HoopLegacyHealthRun | HoopLegacyForfeitOutcome;
export type HoopLegacyHealthResultOutcome = HoopLegacyHealthResult | HoopLegacyForfeitOutcome;
export type HoopLegacyHealthRecordedOutcome =
  HoopLegacyHealthRecordedResult | HoopLegacyForfeitOutcome;
/** Any health-aware played or forfeited outcome, regardless of tape retention. */
export type HoopLegacyAnyHealthOutcome =
  | HoopLegacyHealthRun
  | HoopLegacyHealthResult
  | HoopLegacyHealthRecordedResult
  | HoopLegacyForfeitOutcome;

/**
 * Applies the prior health rows to the fixture's teams, dresses a legal group
 * from available players, and only then decides whether a side must forfeit.
 * No workload or injury is recorded for a forfeit because no game was played.
 */
export function runHoopLegacyHealthFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
  options: HoopLegacyHealthFixtureOptions,
): HoopLegacyHealthOutcome {
  const priorHealth = options.health;
  const prepared = {
    home: prepareHoopLegacyTeamHealth({
      team: input.home,
      dayOffset: options.dayOffset,
      ...(priorHealth?.home === undefined ? {} : { previous: priorHealth.home }),
    }),
    away: prepareHoopLegacyTeamHealth({
      team: input.away,
      dayOffset: options.dayOffset,
      ...(priorHealth?.away === undefined ? {} : { previous: priorHealth.away }),
    }),
  };
  for (const side of SIDES) {
    validateFullCourtFutureDays(options.futureGameDays?.[side] ?? [], options.dayOffset);
  }
  const health = {
    home: prepared.home.health,
    away: prepared.away.health,
  };
  const availability = {
    home: prepared.home.availability,
    away: prepared.away.availability,
  };
  const short = SIDES.filter(
    (side) => prepared[side].availablePlayerIds.length < HOOP_LEGACY_MIN_GAME_DAY_ROSTER,
  );
  if (short.length > 0) {
    // The seed is part of the deterministic fixture identity even though a
    // forfeit consumes no game or injury randomness.
    const seed = input.seed ?? hoopLegacyFixtureSeed(input.runSeed, input.fixtureId);
    return {
      kind: 'forfeit',
      fixtureId: input.fixtureId,
      seed,
      sides: short,
      winner: SIDES.find((side) => !short.includes(side)) ?? null,
      health,
      availability,
    };
  }

  const played = runHoopLegacyFixture(
    {
      ...input,
      home: gameDayTeam(input.home, prepared.home),
      away: gameDayTeam(input.away, prepared.away),
    },
    context,
    {
      ...(options.record === undefined ? {} : { record: options.record }),
      ...(options.lineupFacts === undefined ? {} : { lineupFacts: options.lineupFacts }),
    },
  );
  const injuries: FullCourtInjuryEvent[] = [];
  const profiles = options.injuryProfiles;
  if (profiles !== undefined) {
    const fallback = fallbackInjuryProfile(profiles);
    for (const side of SIDES) {
      const roster = side === 'home' ? played.homeGameDay.players : played.awayGameDay.players;
      const lines = played.result[side].players;
      const drawn = drawFullCourtInjuries({
        seed: played.seed,
        dayOffset: options.dayOffset,
        teamId: played.result[side].teamId,
        participants: fullCourtInjuryParticipants(roster, lines).map((participant) => ({
          ...participant,
          workloadRiskMultiplier: fullCourtWorkloadRiskMultiplier(
            health[side].players[participant.playerId],
            options.dayOffset,
          ),
        })),
        profiles,
        futureDays: options.futureGameDays?.[side] ?? [],
        context,
        ...(fallback === undefined ? {} : { fallback }),
      });
      for (const injury of drawn) fullCourtApplyInjury(health[side], injury);
      injuries.push(...drawn);
    }
  }
  for (const side of SIDES) {
    fullCourtAddWorkload(
      health[side],
      played.result[side],
      {
        teamId: input[side].teamId,
        displayName: input[side].displayName,
        roster: input[side].roster,
        availability: prepared[side].availability,
      },
      profiles,
      1,
      options.dayOffset,
    );
  }
  return {
    kind: 'played',
    ...played,
    health,
    availability,
    injuries,
  };
}

function healthResultOf(run: HoopLegacyHealthRun): HoopLegacyHealthResult {
  return {
    kind: 'played',
    fixtureId: run.fixtureId,
    seed: run.seed,
    homeGameDay: run.homeGameDay,
    awayGameDay: run.awayGameDay,
    result: run.result,
    ...(run.approaches === undefined ? {} : { approaches: run.approaches }),
    health: run.health,
    availability: run.availability,
    injuries: run.injuries,
  };
}

export function simulateHoopLegacyHealthFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
  options: HoopLegacyHealthFixtureOptions,
): HoopLegacyHealthResultOutcome {
  const outcome = runHoopLegacyHealthFixture(input, context, {
    ...options,
    record: false,
    lineupFacts: false,
  });
  if (outcome.kind === 'forfeit') return outcome;
  return healthResultOf(outcome);
}

export function simulateRecordedHoopLegacyHealthFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
  options: HoopLegacyHealthFixtureOptions,
): HoopLegacyHealthRecordedOutcome {
  const outcome = runHoopLegacyHealthFixture(input, context, {
    ...options,
    record: true,
    lineupFacts: false,
  });
  if (outcome.kind === 'forfeit') return outcome;
  return { ...outcome, tape: outcome.tape ?? [] };
}
