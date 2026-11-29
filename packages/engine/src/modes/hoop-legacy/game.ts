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

/**
 * Simulates one fixture from 16–18 man modern rosters. Each side is cut to a
 * legal 5..12 man game-day group, then the shared Full Court game owns
 * possessions, rotation, and accounting. Accounting failures throw.
 */
export function simulateHoopLegacyFixture(
  input: HoopLegacyFixtureInput,
  context: EngineContext,
): HoopLegacyFixtureResult {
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
  const seed = hoopLegacyFixtureSeed(input.runSeed, input.fixtureId);
  const homeGameDay = gameDayOf(input.home);
  const awayGameDay = gameDayOf(input.away);
  const gameInput: FullCourtGameInput = {
    schemaVersion: 1,
    seed,
    gameNumber: input.gameNumber,
    dataVersion: input.dataVersion,
    profile: input.profile,
    home: {
      teamId: input.home.teamId,
      displayName: input.home.displayName,
      roster: homeGameDay.players,
      availability: homeGameDay.availability,
      ...(input.home.rotation === undefined ? {} : { rotation: input.home.rotation }),
      ...(input.home.tactics === undefined ? {} : { tactics: input.home.tactics }),
      ...(input.home.hierarchy === undefined ? {} : { hierarchy: input.home.hierarchy }),
      ...(input.home.defensiveMatchups === undefined
        ? {}
        : { defensiveMatchups: input.home.defensiveMatchups }),
    },
    away: {
      teamId: input.away.teamId,
      displayName: input.away.displayName,
      roster: awayGameDay.players,
      availability: awayGameDay.availability,
      ...(input.away.rotation === undefined ? {} : { rotation: input.away.rotation }),
      ...(input.away.tactics === undefined ? {} : { tactics: input.away.tactics }),
      ...(input.away.hierarchy === undefined ? {} : { hierarchy: input.away.hierarchy }),
      ...(input.away.defensiveMatchups === undefined
        ? {}
        : { defensiveMatchups: input.away.defensiveMatchups }),
    },
  };
  const result = simulateFullCourtGame(gameInput, context);
  const failures = checkFullCourtGameResult(result);
  if (failures.length > 0) {
    throw new Error(
      `hoop legacy fixture ${input.fixtureId} failed accounting: ${failures.join(', ')}`,
    );
  }
  return { fixtureId: input.fixtureId, seed, homeGameDay, awayGameDay, result };
}
