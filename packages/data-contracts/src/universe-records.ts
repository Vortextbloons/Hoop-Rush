import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { leaguePlayoffFinishSchema } from './league-playoffs.ts';
import { _nonnegativeInt, _shortName } from './universe-core.ts';
import { universeAwardWinnerSchema, universeHonorTeamSchema } from './universe-game.ts';
import { universePlayoffStateSchema } from './universe-season.ts';
import { universeRetirementRecordSchema } from './universe-offseason-schemas.ts';

export const universeStandingRowSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: _shortName,
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  wins: _nonnegativeInt,
  losses: _nonnegativeInt,
  pointsFor: _nonnegativeInt,
  pointsAgainst: _nonnegativeInt,
  seed: z.number().int().min(1).max(30),
  qualified: z.boolean(),
});
export type UniverseStandingRow = z.infer<typeof universeStandingRowSchema>;

export const universePlayerLeaderSchema = z.object({
  category: z.enum(['points', 'rebounds', 'assists']),
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  teamName: _shortName,
  value: z.number(),
  displayValue: z.string().min(1).max(32),
});
export type UniversePlayerLeader = z.infer<typeof universePlayerLeaderSchema>;

export const UNIVERSE_PLAYER_GAME_RECORD_CATEGORIES = ['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes'] as const;
export const universePlayerGameRecordCategorySchema = z.enum(UNIVERSE_PLAYER_GAME_RECORD_CATEGORIES);
export type UniversePlayerGameRecordCategory = z.infer<typeof universePlayerGameRecordCategorySchema>;

export const universeSeasonGameRecordSchema = z.object({
  value: _nonnegativeInt,
  gameId: z.string().min(1).max(80),
  opponentTeamId: franchiseIdSchema,
  opponentAbbreviation: z.string().min(1).max(8),
  userPoints: _nonnegativeInt,
  opponentPoints: _nonnegativeInt,
  isHome: z.boolean(),
  overtimePeriods: _nonnegativeInt,
  phase: z.enum(['regular', 'playoff']),
  dayOffset: _nonnegativeInt,
  slot: z.number().int().min(0).max(82),
});
export type UniverseSeasonGameRecord = z.infer<typeof universeSeasonGameRecordSchema>;

export const universeSeasonStreakRecordSchema = z.object({ value: _nonnegativeInt });
export const universeSeasonPlayerGameRecordSchema = z.object({
  category: universePlayerGameRecordCategorySchema,
  value: _nonnegativeInt,
  gameId: z.string().min(1).max(80),
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  opponentTeamId: franchiseIdSchema,
  opponentAbbreviation: z.string().min(1).max(8),
  phase: z.enum(['regular', 'playoff']),
  dayOffset: _nonnegativeInt,
  slot: z.number().int().min(0).max(82),
  /** Present on permanent all-time entries merged from evicted archives. */
  seasonKey: seasonKeySchema.optional(),
});
export type UniverseSeasonPlayerGameRecord = z.infer<typeof universeSeasonPlayerGameRecordSchema>;

export const universeSeasonRecordBookSchema = z.object({
  biggestComeback: universeSeasonGameRecordSchema.nullable(),
  largestBlowout: universeSeasonGameRecordSchema.nullable(),
  mostPoints: universeSeasonGameRecordSchema.nullable(),
  fewestPointsAllowed: universeSeasonGameRecordSchema.nullable(),
  highestScoringGame: universeSeasonGameRecordSchema.nullable(),
  longestWinStreak: universeSeasonStreakRecordSchema.nullable(),
  longestLossStreak: universeSeasonStreakRecordSchema.nullable(),
  playerGameHighs: z.array(universeSeasonPlayerGameRecordSchema).max(12),
  // Top ten per category per competition (6 categories × 2 phases × 10).
  leaguePlayerGameHighs: z.array(universeSeasonPlayerGameRecordSchema).max(120).optional(),
});
export type UniverseSeasonRecordBook = z.infer<typeof universeSeasonRecordBookSchema>;

export const universeSeasonArchiveSchema = z.object({
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  championTeamId: franchiseIdSchema.nullable(),
  championTeamName: _shortName.nullable(),
  userTeamId: franchiseIdSchema,
  userRegularWins: _nonnegativeInt,
  userRegularLosses: _nonnegativeInt,
  userPlayoffFinish: leaguePlayoffFinishSchema,
  standings: z.array(universeStandingRowSchema),
  playoffs: universePlayoffStateSchema.nullable(),
  awards: z.array(universeAwardWinnerSchema),
  honorTeams: z.array(universeHonorTeamSchema).max(12).optional(),
  leaders: z.array(universePlayerLeaderSchema),
  records: universeSeasonRecordBookSchema.optional(),
  retirements: z.array(universeRetirementRecordSchema),
});
export type UniverseSeasonArchive = z.infer<typeof universeSeasonArchiveSchema>;
