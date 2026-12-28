import {
  havocInstanceSeed,
  type EraSimulationProfile,
  type FullCourtDefensiveMatchups,
  type FullCourtOffensiveHierarchy,
  type FullCourtTactics,
  type FullCourtRotationPlanInput,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import {
  checkFullCourtGameResult,
  runFullCourtGame,
  type FullCourtGameInput,
  type FullCourtGameLineupFacts,
  type FullCourtGameResult,
  type FullCourtTapeEvent,
} from '../full-court/game.ts';
import { FullCourtSetupError, type FullCourtAvailabilityEntry } from '../full-court/rotation.ts';
import {
  applyHoopLegacyApproach,
  careerGamePlayer,
  type HoopLegacyApproachPlan,
  type HoopLegacyControlledAthlete,
} from './approach.ts';
import { resolveHoopLegacyGameDayRoster, type HoopLegacyGameDayRoster } from './roster.ts';

/** Named seed stream for one regular-season Legacy fixture. */
export const HOOP_LEGACY_GAME_SEED_PURPOSE = 'hoop-legacy-regular-game-v1';

export interface HoopLegacyTeamInput {
  readonly teamId: string;
  readonly displayName: string;
  /** Active universe roster; a modern team carries 16–18 players. */
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  /** Optional explicit 5..12 man game-day list; omitted dresses the best legal group. */
  readonly activePlayerIds?: readonly string[];
  readonly rotation?: FullCourtRotationPlanInput;
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  readonly defensiveMatchups?: FullCourtDefensiveMatchups;
  /** Optional controlled-athlete pregame decision. Absent preserves the baseline game. */
  readonly careerPlayer?: Pick<HoopLegacyControlledAthlete, 'playerId' | 'role'>;
  readonly controlledAthlete?: HoopLegacyControlledAthlete;
}

export interface HoopLegacyFixtureInput {
  readonly schemaVersion: 1;
  readonly runSeed: Seed;
  readonly fixtureId: string;
  readonly gameNumber: number;
  readonly dataVersion: string;
  readonly profile: EraSimulationProfile;
  readonly home: HoopLegacyTeamInput;
  readonly away: HoopLegacyTeamInput;
  /**
   * Optional named game seed. Regular-season fixtures derive theirs from the
   * run seed and fixture id; postseason fixtures supply the shared playoff seed.
   */
  readonly seed?: Seed;
}

export interface HoopLegacyFixtureApproachPlans {
  readonly home: HoopLegacyApproachPlan | null;
  readonly away: HoopLegacyApproachPlan | null;
}

export interface HoopLegacyFixtureResult {
  readonly fixtureId: string;
  readonly seed: Seed;
  readonly homeGameDay: HoopLegacyGameDayRoster;
  readonly awayGameDay: HoopLegacyGameDayRoster;
  /** The shared Full Court result, with home/away box scores and stints. */
  readonly result: FullCourtGameResult;
  /** Present when either side supplied a controlled athlete. */
  readonly approaches?: HoopLegacyFixtureApproachPlans;
}

export interface HoopLegacyFixtureOptions {
  /** Opt-in event writer. It never consumes RNG, so outcomes stay equal. */
  readonly record?: boolean;
  /** Accumulate compact lineup facts without retaining a playback tape. */
  readonly lineupFacts?: boolean;
}

export interface HoopLegacyFixtureRun extends HoopLegacyFixtureResult {
  readonly tape: readonly FullCourtTapeEvent[] | null;
  readonly lineupFacts: FullCourtGameLineupFacts | null;
}

export interface HoopLegacyRecordedFixtureResult extends HoopLegacyFixtureResult {
  readonly tape: readonly FullCourtTapeEvent[];
}

export function hoopLegacyFixtureSeed(runSeed: Seed, fixtureId: string): Seed {
  if (fixtureId.trim().length === 0) {
    throw new Error('hoop legacy: fixture id must not be empty');
  }
  return havocInstanceSeed(runSeed, HOOP_LEGACY_GAME_SEED_PURPOSE, fixtureId);
}

function gameDayOf(team: HoopLegacyTeamInput): HoopLegacyGameDayRoster {
  return resolveHoopLegacyGameDayRoster({
    teamId: team.teamId,
    roster: team.roster,
    ...(team.availability === undefined ? {} : { availability: team.availability }),
    ...(team.activePlayerIds === undefined ? {} : { activePlayerIds: team.activePlayerIds }),
  });
}

function approachPlanOf(
  team: HoopLegacyTeamInput,
  gameDay: HoopLegacyGameDayRoster,
  opponent: HoopLegacyGameDayRoster,
): HoopLegacyApproachPlan | null {
  if (team.controlledAthlete === undefined) return null;
  return applyHoopLegacyApproach({
    athlete: team.controlledAthlete,
    roster: gameDay.players,
    availability: gameDay.availability,
    ...(team.rotation === undefined ? {} : { rotation: team.rotation }),
    ...(team.tactics === undefined ? {} : { tactics: team.tactics }),
    ...(team.hierarchy === undefined ? {} : { hierarchy: team.hierarchy }),
    ...(team.defensiveMatchups === undefined ? {} : { defensiveMatchups: team.defensiveMatchups }),
    opponent: { teamId: opponent.teamId, roster: opponent.players },
  });
}

function teamGameInputOf(
  team: HoopLegacyTeamInput,
  gameDay: HoopLegacyGameDayRoster,
  approach: HoopLegacyApproachPlan | null,
): FullCourtGameInput['home'] {
  const career = team.careerPlayer ?? team.controlledAthlete;
  const rotation = approach?.rotation ?? team.rotation;
  const tactics = approach?.tactics ?? team.tactics;
  const hierarchy = approach?.hierarchy ?? team.hierarchy;
  const defensiveMatchups = approach?.defensiveMatchups ?? team.defensiveMatchups;
  return {
    teamId: team.teamId,
    displayName: team.displayName,
    roster:
      career === undefined
        ? gameDay.players
        : gameDay.players.map((player) =>
            player.playerId === career.playerId ? careerGamePlayer(player, career.role) : player,
          ),
    availability: gameDay.availability,
    ...(rotation === undefined ? {} : { rotation }),
    ...(tactics === undefined ? {} : { tactics }),
    ...(hierarchy === undefined ? {} : { hierarchy }),
    ...(defensiveMatchups === undefined ? {} : { defensiveMatchups }),
  };
}

interface PreparedHoopLegacyFixture {
  readonly seed: Seed;
  readonly homeGameDay: HoopLegacyGameDayRoster;
  readonly awayGameDay: HoopLegacyGameDayRoster;
  readonly gameInput: FullCourtGameInput;
  readonly approaches: HoopLegacyFixtureApproachPlans | undefined;
}

/**
 * Builds the one fixture input both the fast and recorded paths consume. The
 * seed, game-day rosters, and any approach plan are resolved exactly once here.
 */
function prepareHoopLegacyFixture(input: HoopLegacyFixtureInput): PreparedHoopLegacyFixture {
  if (!Number.isSafeInteger(input.gameNumber) || input.gameNumber < 1) {
    throw new Error(
      `hoop legacy: game number must be a positive integer (got ${String(input.gameNumber)})`,
    );
  }
  if (input.home.teamId === input.away.teamId) {
    throw new FullCourtSetupError(
      'invalid-lineup',
      'hoop legacy requires distinct home and away team ids',
    );
  }
  const seed = input.seed ?? hoopLegacyFixtureSeed(input.runSeed, input.fixtureId);
  const homeGameDay = gameDayOf(input.home);
  const awayGameDay = gameDayOf(input.away);
  const homeApproach = approachPlanOf(input.home, homeGameDay, awayGameDay);
  const awayApproach = approachPlanOf(input.away, awayGameDay, homeGameDay);
  const gameInput: FullCourtGameInput = {
    schemaVersion: 1,
    seed,
    gameNumber: input.gameNumber,
    dataVersion: input.dataVersion,
    profile: input.profile,
    home: teamGameInputOf(input.home, homeGameDay, homeApproach),
    away: teamGameInputOf(input.away, awayGameDay, awayApproach),
  };
  return {
    seed,
    homeGameDay,
    awayGameDay,
    gameInput,
    approaches:
      homeApproach === null && awayApproach === null
        ? undefined
        : { home: homeApproach, away: awayApproach },
  };
}

function fixtureResultOf(run: HoopLegacyFixtureRun): HoopLegacyFixtureResult {
  return {
    fixtureId: run.fixtureId,
    seed: run.seed,
    homeGameDay: run.homeGameDay,
    awayGameDay: run.awayGameDay,
    result: run.result,
    ...(run.approaches === undefined ? {} : { approaches: run.approaches }),
  };
}

/**
 * Runs one fixture from 16–18 man modern rosters. Each side is cut to a legal
 * 5..12 man game-day group, then the shared Full Court game owns possessions,
 * rotation, and accounting. Accounting failures throw.
 */
export function runHoopLegacyFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
  options: HoopLegacyFixtureOptions = {},
): HoopLegacyFixtureRun {
  const prepared = prepareHoopLegacyFixture(input);
  const run = runFullCourtGame(prepared.gameInput, context, {
    ...(options.record === undefined ? {} : { record: options.record }),
    ...(options.lineupFacts === undefined ? {} : { lineupFacts: options.lineupFacts }),
  });
  const failures = checkFullCourtGameResult(run.result);
  if (failures.length > 0) {
    throw new Error(
      `hoop legacy fixture ${input.fixtureId} failed accounting: ${failures.join(', ')}`,
    );
  }
  return {
    fixtureId: input.fixtureId,
    seed: prepared.seed,
    homeGameDay: prepared.homeGameDay,
    awayGameDay: prepared.awayGameDay,
    result: run.result,
    tape: run.tape,
    lineupFacts: run.lineupFacts ?? null,
    ...(prepared.approaches === undefined ? {} : { approaches: prepared.approaches }),
  };
}

export function simulateHoopLegacyFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
): HoopLegacyFixtureResult {
  return fixtureResultOf(runHoopLegacyFixture(input, context));
}

/**
 * Simulates the same fixture with an event writer. The fast path and this path
 * share one prepared seed, roster, approach, and Full Court game input.
 */
export function simulateRecordedHoopLegacyFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
): HoopLegacyRecordedFixtureResult {
  const run = runHoopLegacyFixture(input, context, { record: true });
  return { ...fixtureResultOf(run), tape: run.tape ?? [] };
}
