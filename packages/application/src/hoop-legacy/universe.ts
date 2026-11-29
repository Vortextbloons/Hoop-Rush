import {
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  eraSimulationProfileSchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  modernRosterSchema,
  seedSchema,
  type HoopLegacyGameFacts,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  buildHoopLegacyLeagueSchedule,
  validateHoopLegacyLeagueField,
  validateHoopLegacyLeagueSchedule,
} from '@hoop-rush/engine';
import { z } from 'zod';
import { hoopLegacyLeagueFieldOf, requireHoopLegacyEraProfile } from './game.ts';
import type { HoopLegacyRepositoryDependencies } from './ports.ts';

const createHoopLegacyUniverseSchema = z
  .object({
    universeId: idSchema,
    universeKind: z.enum(['standard', 'custom']),
    seed: seedSchema,
    roster: modernRosterSchema,
    profile: eraSimulationProfileSchema,
    createdAtIso: z.iso.datetime(),
  })
  .strict();
export type CreateHoopLegacyUniverseInput = z.input<typeof createHoopLegacyUniverseSchema>;

const openHoopLegacyUniverseSchema = z
  .object({
    universeId: idSchema,
  })
  .strict();
export type OpenHoopLegacyUniverseInput = z.input<typeof openHoopLegacyUniverseSchema>;

export interface HoopLegacyUniverseSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly nextFixture: HoopLegacyScheduledFixture | null;
  /** The most recent committed fixture, so a reload can show its result. */
  readonly latestFacts: HoopLegacyGameFacts | null;
}

export function hoopLegacyNextFixture(
  universe: HoopLegacyUniverse,
): HoopLegacyScheduledFixture | null {
  return universe.fixtures[universe.nextFixtureIndex] ?? null;
}

export function hoopLegacyUniverseFixtures(
  universe: Pick<HoopLegacyUniverse, 'seed' | 'pinnedRoster'> & {
    readonly seasonKey?: string;
  },
): HoopLegacyScheduledFixture[] {
  const field = hoopLegacyLeagueFieldOf(universe.pinnedRoster);
  validateHoopLegacyLeagueField(field);
  const schedule = buildHoopLegacyLeagueSchedule({ runSeed: universe.seed, field });
  const mismatches = validateHoopLegacyLeagueSchedule(schedule.games, field);
  if (mismatches.length > 0) {
    throw new Error(`hoop legacy: generated schedule is invalid: ${mismatches.join(', ')}`);
  }
  if (schedule.games.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw new Error(
      `hoop legacy: expected ${String(HOOP_LEGACY_SEASON_FIXTURE_COUNT)} fixtures, got ${String(schedule.games.length)}`,
    );
  }
  return schedule.games.map((game, scheduleOrder) =>
    hoopLegacyScheduledFixtureSchema.parse({
      /**
       * Season-scoped fixture keys keep a later season's game from reusing an
       * earlier season's stored box. Without the scope, every season's slot 0
       * would share one key.
       */
      fixtureId:
        universe.seasonKey === undefined
          ? game.gameId
          : idSchema.parse(`${game.gameId}-${universe.seasonKey}`),
      scheduleOrder,
      homeFranchiseId: game.homeTeamId,
      awayFranchiseId: game.awayTeamId,
    }),
  );
}

async function snapshotOf(
  universe: HoopLegacyUniverse,
  dependencies: HoopLegacyRepositoryDependencies,
): Promise<HoopLegacyUniverseSnapshot> {
  requireHoopLegacyEraProfile(
    {
      seasonKey: universe.seasonKey,
      rosterSeasonKey: universe.pinnedRoster.source.seasonKey,
      startingEraId: universe.pinnedRoster.source.startingEraId,
    },
    universe.pinnedProfile,
  );
  const nextFixture = hoopLegacyNextFixture(universe);
  let latestFacts: HoopLegacyGameFacts | null = null;
  if (universe.nextFixtureIndex > 0) {
    const latestFixture = universe.fixtures[universe.nextFixtureIndex - 1];
    if (latestFixture === undefined) {
      throw new Error('hoop legacy: save cursor does not point at a committed fixture');
    }
    latestFacts = await dependencies.repository.getGameFacts(
      universe.universeId,
      latestFixture.fixtureId,
    );
    if (latestFacts === null) {
      throw new Error(
        `hoop legacy: save is missing committed facts for ${latestFixture.fixtureId}`,
      );
    }
  }
  return { universe, nextFixture, latestFacts };
}

/**
 * Creates one versioned universe. The source, seed, rules, pinned roster,
 * pinned simulation profile, and full 1,230-game schedule are fixed at
 * creation; later packaged data does not change this world.
 */
export async function createHoopLegacyUniverse(
  input: CreateHoopLegacyUniverseInput,
  dependencies: HoopLegacyRepositoryDependencies,
): Promise<HoopLegacyUniverseSnapshot> {
  const parsed = createHoopLegacyUniverseSchema.parse(input);
  const roster = parsed.roster;
  const profile = requireHoopLegacyEraProfile(
    {
      seasonKey: roster.source.seasonKey,
      rosterSeasonKey: roster.source.seasonKey,
      startingEraId: roster.source.startingEraId,
    },
    parsed.profile,
  );
  const universe = hoopLegacyUniverseSchema.parse({
    schemaVersion: HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
    universeId: parsed.universeId,
    universeKind: parsed.universeKind,
    seasonKey: roster.source.seasonKey,
    seasonNumber: 1,
    source: {
      provider: roster.source.provider,
      seasonKey: roster.source.seasonKey,
      snapshotAt: roster.source.snapshotAt,
      rawRosterHash: roster.source.rawRosterHash,
      rosterVersion: roster.rosterVersion,
      dataVersion: roster.dataVersion,
      ratingsVersion: roster.ratingsVersion,
      positionNormalizationVersion: roster.positionNormalizationVersion,
    },
    rulesVersion: HOOP_LEGACY_RULES_VERSION,
    seed: parsed.seed,
    revision: 0,
    nextFixtureIndex: 0,
    pinnedRoster: roster,
    pinnedProfile: profile,
    fixtures: hoopLegacyUniverseFixtures({
      seed: parsed.seed,
      pinnedRoster: roster,
      seasonKey: roster.source.seasonKey,
    }),
    createdAtIso: parsed.createdAtIso,
  });
  const created = await dependencies.repository.create(universe);
  return snapshotOf(created, dependencies);
}

/** Reopens the durable checkpoint without reading the latest packaged roster. */
export async function openHoopLegacyUniverse(
  input: OpenHoopLegacyUniverseInput,
  dependencies: HoopLegacyRepositoryDependencies,
): Promise<HoopLegacyUniverseSnapshot | null> {
  const parsed = openHoopLegacyUniverseSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe, dependencies);
}
