import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { leaguePlayoffFinishSchema } from './league-playoffs.ts';
import { _nonnegativeInt, _shortName } from './hot-seat-core.ts';
import { hotSeatAwardWinnerSchema, hotSeatHonorTeamSchema } from './hot-seat-game.ts';
import { hotSeatPlayoffStateSchema } from './hot-seat-season.ts';
import { hotSeatRetirementRecordSchema } from './hot-seat-offseason-schemas.ts';


export const hotSeatStandingRowSchema = z.object({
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
export type HotSeatStandingRow = z.infer<typeof hotSeatStandingRowSchema>;

export const hotSeatPlayerLeaderSchema = z.object({
  category: z.enum(['points', 'rebounds', 'assists']),
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  teamName: _shortName,
  value: z.number(),
  displayValue: z.string().min(1).max(32),
});
export type HotSeatPlayerLeader = z.infer<typeof hotSeatPlayerLeaderSchema>;

export const HOT_SEAT_PLAYER_GAME_RECORD_CATEGORIES = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
] as const;
export const hotSeatPlayerGameRecordCategorySchema = z.enum(HOT_SEAT_PLAYER_GAME_RECORD_CATEGORIES);
export type HotSeatPlayerGameRecordCategory = z.infer<typeof hotSeatPlayerGameRecordCategorySchema>;

export const hotSeatSeasonGameRecordSchema = z.object({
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
export type HotSeatSeasonGameRecord = z.infer<typeof hotSeatSeasonGameRecordSchema>;

export const hotSeatSeasonStreakRecordSchema = z.object({
  value: _nonnegativeInt,
});
export type HotSeatSeasonStreakRecord = z.infer<typeof hotSeatSeasonStreakRecordSchema>;

export const hotSeatSeasonPlayerGameRecordSchema = z.object({
  category: hotSeatPlayerGameRecordCategorySchema,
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
});
export type HotSeatSeasonPlayerGameRecord = z.infer<typeof hotSeatSeasonPlayerGameRecordSchema>;

export const hotSeatSeasonRecordBookSchema = z.object({
  biggestComeback: hotSeatSeasonGameRecordSchema.nullable(),
  largestBlowout: hotSeatSeasonGameRecordSchema.nullable(),
  mostPoints: hotSeatSeasonGameRecordSchema.nullable(),
  fewestPointsAllowed: hotSeatSeasonGameRecordSchema.nullable(),
  highestScoringGame: hotSeatSeasonGameRecordSchema.nullable(),
  longestWinStreak: hotSeatSeasonStreakRecordSchema.nullable(),
  longestLossStreak: hotSeatSeasonStreakRecordSchema.nullable(),
  playerGameHighs: z.array(hotSeatSeasonPlayerGameRecordSchema).max(12),
  leaguePlayerGameHighs: z.array(hotSeatSeasonPlayerGameRecordSchema).max(12).optional(),
});
export type HotSeatSeasonRecordBook = z.infer<typeof hotSeatSeasonRecordBookSchema>;

export const hotSeatSeasonArchiveSchema = z.object({
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  championTeamId: franchiseIdSchema.nullable(),
  championTeamName: _shortName.nullable(),
  userTeamId: franchiseIdSchema,
  userRegularWins: _nonnegativeInt,
  userRegularLosses: _nonnegativeInt,
  userPlayoffFinish: leaguePlayoffFinishSchema,
  standings: z.array(hotSeatStandingRowSchema),
  playoffs: hotSeatPlayoffStateSchema.nullable(),
  awards: z.array(hotSeatAwardWinnerSchema),
  honorTeams: z.array(hotSeatHonorTeamSchema).max(12).optional(),
  leaders: z.array(hotSeatPlayerLeaderSchema),
  records: hotSeatSeasonRecordBookSchema.optional(),
  retirements: z.array(hotSeatRetirementRecordSchema),
});
export type HotSeatSeasonArchive = z.infer<typeof hotSeatSeasonArchiveSchema>;
