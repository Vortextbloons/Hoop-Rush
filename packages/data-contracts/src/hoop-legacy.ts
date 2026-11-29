import { z } from 'zod';
import {
  commandIdSchema,
  contentHashSchema,
  franchiseIdSchema,
  idSchema,
  seasonKeySchema,
  seedSchema,
} from './ids.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { fullCourtPlayerGameStatsSchema } from './full-court-season.ts';
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM, NBA_TEAM_COUNT } from './nba-league-format.ts';
import { modernRosterSchema, MODERN_ROSTER_VERSION } from './modern-roster.ts';
import { positionNormalizationVersionSchema } from './positions.ts';
import {
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
} from './hoop-legacy-versions.ts';

export const HOOP_LEGACY_SEASON_FIXTURE_COUNT =
  (NBA_TEAM_COUNT * NBA_REGULAR_SEASON_GAMES_PER_TEAM) / 2;
export const HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM = 20;

export const hoopLegacyUniverseSourceSchema = z
  .object({
    provider: z.enum(['nba_api', 'stints-derived']),
    seasonKey: seasonKeySchema,
    snapshotAt: z.iso.datetime(),
    rawRosterHash: contentHashSchema,
    rosterVersion: z.literal(MODERN_ROSTER_VERSION),
    dataVersion: z.string().min(1).max(64),
    ratingsVersion: z.string().min(1).max(64),
    positionNormalizationVersion: positionNormalizationVersionSchema,
  })
  .strict();
export type HoopLegacyUniverseSource = z.infer<typeof hoopLegacyUniverseSourceSchema>;

export const hoopLegacyScheduledFixtureSchema = z
  .object({
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
  })
  .strict()
  .refine((fixture) => fixture.homeFranchiseId !== fixture.awayFranchiseId, {
    message: 'a fixture must have two distinct franchises',
  });
export type HoopLegacyScheduledFixture = z.infer<typeof hoopLegacyScheduledFixtureSchema>;

export const hoopLegacyUniverseSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION),
    universeId: idSchema,
    universeKind: z.enum(['standard', 'custom']),
    seasonKey: seasonKeySchema,
    source: hoopLegacyUniverseSourceSchema,
    rulesVersion: z.literal(HOOP_LEGACY_RULES_VERSION),
    seed: seedSchema,
    revision: z.number().int().nonnegative(),
    nextFixtureIndex: z.number().int().min(0).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    pinnedRoster: modernRosterSchema,
    pinnedProfile: eraSimulationProfileSchema,
    fixtures: z.array(hoopLegacyScheduledFixtureSchema).length(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    createdAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((universe, context) => {
    if (universe.revision < universe.nextFixtureIndex) {
      context.addIssue({
        code: 'custom',
        path: ['revision'],
        message: 'universe revision cannot be behind the committed fixture cursor',
      });
    }
    const source = universe.source;
    const roster = universe.pinnedRoster;
    if (!universe.pinnedProfile.seasons.includes(universe.seasonKey)) {
      context.addIssue({
        code: 'custom',
        path: ['pinnedProfile', 'seasons'],
        message: 'the pinned simulation profile must cover the universe season',
      });
    }
    for (const [field, value] of Object.entries({
      provider: roster.source.provider,
      seasonKey: roster.source.seasonKey,
      snapshotAt: roster.source.snapshotAt,
      rawRosterHash: roster.source.rawRosterHash,
      rosterVersion: roster.rosterVersion,
      dataVersion: roster.dataVersion,
      ratingsVersion: roster.ratingsVersion,
      positionNormalizationVersion: roster.positionNormalizationVersion,
    })) {
      if (source[field as keyof HoopLegacyUniverseSource] !== value) {
        context.addIssue({
          code: 'custom',
          path: ['source', field],
          message: 'source metadata must match the pinned roster',
        });
      }
    }

    const franchiseIds = new Set(roster.franchises.map((franchise) => franchise.franchiseId));
    for (const [franchiseIndex, franchise] of roster.franchises.entries()) {
      if (franchise.players.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
        context.addIssue({
          code: 'custom',
          path: ['pinnedRoster', 'franchises', franchiseIndex, 'players'],
          message: `a pinned roster cannot exceed ${String(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)} players per franchise`,
        });
      }
    }

    const fixtureIds = new Set<string>();
    const appearances = new Map([...franchiseIds].map((franchiseId) => [franchiseId, 0]));
    for (const [index, fixture] of universe.fixtures.entries()) {
      if (fixtureIds.has(fixture.fixtureId)) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures', index, 'fixtureId'],
          message: `duplicate fixture ${fixture.fixtureId}`,
        });
      }
      fixtureIds.add(fixture.fixtureId);
      if (fixture.scheduleOrder !== index) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures', index, 'scheduleOrder'],
          message: 'fixture schedule order must be contiguous and match array order',
        });
      }
      for (const franchiseId of [fixture.homeFranchiseId, fixture.awayFranchiseId]) {
        if (!franchiseIds.has(franchiseId)) {
          context.addIssue({
            code: 'custom',
            path: ['fixtures', index],
            message: `fixture references unknown franchise ${franchiseId}`,
          });
        }
        appearances.set(franchiseId, (appearances.get(franchiseId) ?? 0) + 1);
      }
    }
    for (const [franchiseId, count] of appearances) {
      if (count !== NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures'],
          message: `${franchiseId} must have ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)} scheduled games`,
        });
      }
    }
  });
export type HoopLegacyUniverse = z.infer<typeof hoopLegacyUniverseSchema>;

const hoopLegacyTeamGameStatsSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    points: z.number().int().nonnegative(),
    possessions: z.number().int().nonnegative(),
    periods: z.array(z.number().int().nonnegative()).min(4).max(12),
  })
  .strict();

const hoopLegacyGamePlayerStatsSideSchema = z
  .array(fullCourtPlayerGameStatsSchema)
  .min(5)
  .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)
  .superRefine((players, context) => {
    const ids = new Set<string>();
    for (const [index, player] of players.entries()) {
      if (ids.has(player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'playerId'],
          message: `player ${player.playerId} appears more than once on one side`,
        });
      }
      ids.add(player.playerId);
    }
  });

export const hoopLegacyGameFactsSchema = z
  .object({
    factsVersion: z.literal(HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION),
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    seasonKey: seasonKeySchema,
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
    winnerFranchiseId: franchiseIdSchema,
    homePoints: z.number().int().nonnegative(),
    awayPoints: z.number().int().nonnegative(),
    overtimePeriods: z.number().int().min(0).max(8),
    teamStats: z
      .object({ home: hoopLegacyTeamGameStatsSchema, away: hoopLegacyTeamGameStatsSchema })
      .strict(),
    playerStats: z
      .object({
        home: hoopLegacyGamePlayerStatsSideSchema,
        away: hoopLegacyGamePlayerStatsSideSchema,
      })
      .strict(),
  })
  .strict()
  .superRefine((facts, context) => {
    if (facts.homeFranchiseId === facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        message: 'a game cannot include the same franchise twice',
      });
    }
    if (facts.homePoints === facts.awayPoints) {
      context.addIssue({ code: 'custom', message: 'a completed game cannot end tied' });
    }
    const winner =
      facts.homePoints > facts.awayPoints ? facts.homeFranchiseId : facts.awayFranchiseId;
    if (facts.winnerFranchiseId !== winner) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'winner disagrees with score',
      });
    }
    if (
      facts.teamStats.home.franchiseId !== facts.homeFranchiseId ||
      facts.teamStats.away.franchiseId !== facts.awayFranchiseId ||
      facts.teamStats.home.points !== facts.homePoints ||
      facts.teamStats.away.points !== facts.awayPoints
    ) {
      context.addIssue({
        code: 'custom',
        path: ['teamStats'],
        message: 'team facts must match the fixture and score',
      });
    }
    const playerIds = [...facts.playerStats.home, ...facts.playerStats.away].map(
      (player) => player.playerId,
    );
    if (new Set(playerIds).size !== playerIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['playerStats'],
        message: 'a player cannot appear on both sides of one game',
      });
    }
  });
export type HoopLegacyGameFacts = z.infer<typeof hoopLegacyGameFactsSchema>;

export const hoopLegacyFixtureCommitInputSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    facts: hoopLegacyGameFactsSchema,
  })
  .strict();
export type HoopLegacyFixtureCommitInput = z.infer<typeof hoopLegacyFixtureCommitInputSchema>;

export const hoopLegacyFixtureCommitReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    nextFixtureIndex: z.number().int().positive().max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a fixture commit must advance one revision',
  });
export type HoopLegacyFixtureCommitReceipt = z.infer<typeof hoopLegacyFixtureCommitReceiptSchema>;
