import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { eraIdSchema, franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { madeAttemptedBoxSchema } from './schema-primitives.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { universeEditionConferenceSchema } from './universe-edition-franchises.ts';
import { universeParticipantIdSchema } from './universe-edition-identity.ts';
import { universeDigestSchema, universeGameResultSchema } from './universe-edition-game.ts';
import { universePresetIdSchema } from './universe-edition-rules.ts';
import {
  UNIVERSE_CONFERENCE_SIZE,
  UNIVERSE_PLAYOFF_ROUNDS,
  UNIVERSE_PROJECTION_VERSION,
  UNIVERSE_REGULAR_SEASON_GAMES,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
  UNIVERSE_TEAM_COUNT,
} from './universe-edition-versions.ts';

const nonnegativeInt = z.number().int().nonnegative();
const totalReboundsShape = z.object({ total: nonnegativeInt, offensive: nonnegativeInt, defensive: nonnegativeInt });

export const universeLeagueStandingRowSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    abbreviation: z.string().min(1).max(8),
    conference: universeEditionConferenceSchema,
    isUserTeam: z.boolean(),
    seed: z.number().int().min(1).max(UNIVERSE_CONFERENCE_SIZE),
    gamesPlayed: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_GAMES),
    wins: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_GAMES),
    losses: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_GAMES),
    winPct: z.number().min(0).max(1),
    conferenceWins: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_GAMES),
    conferenceLosses: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_GAMES),
    pointsFor: z.number().int(),
    pointsAgainst: z.number().int(),
    pointDifferential: z.number().int(),
    qualified: z.boolean(),
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.wins + row.losses !== row.gamesPlayed) addIssue(ctx, ['gamesPlayed'], 'wins + losses must equal games played');
    if (row.conferenceWins + row.conferenceLosses > row.gamesPlayed) {
      addIssue(ctx, ['conferenceWins'], 'conference games cannot exceed games played');
    }
    if (row.pointDifferential !== row.pointsFor - row.pointsAgainst) {
      addIssue(ctx, ['pointDifferential'], 'point differential must match points');
    }
  });
export type UniverseLeagueStandingRow = z.infer<typeof universeLeagueStandingRowSchema>;

export const universeLeagueTeamStatsSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    abbreviation: z.string().min(1).max(8),
    conference: universeEditionConferenceSchema,
    isUserTeam: z.boolean(),
    gamesPlayed: nonnegativeInt,
    wins: nonnegativeInt,
    losses: nonnegativeInt,
    pointsFor: z.number().int(),
    pointsAgainst: z.number().int(),
    pointDifferential: z.number().int(),
    fieldGoals: madeAttemptedBoxSchema,
    threes: madeAttemptedBoxSchema,
    freeThrows: madeAttemptedBoxSchema,
    rebounds: z.object({ total: nonnegativeInt, offensive: nonnegativeInt, defensive: nonnegativeInt, team: nonnegativeInt }),
    assists: nonnegativeInt,
    steals: nonnegativeInt,
    blocks: nonnegativeInt,
    turnovers: nonnegativeInt,
    fouls: nonnegativeInt,
    possessions: nonnegativeInt,
  })
  .strict();
export type UniverseLeagueTeamStats = z.infer<typeof universeLeagueTeamStatsSchema>;

export const universeLeaguePlayerStatsSchema = z
  .object({
    participantId: universeParticipantIdSchema,
    sourcePlayerId: playerIdSchema,
    playerVersionId: playerVersionIdSchema,
    franchiseId: franchiseIdSchema,
    eraId: eraIdSchema,
    seasonKey: seasonKeySchema,
    displayName: z.string().min(1).max(96),
    teamId: franchiseIdSchema,
    teamDisplayName: z.string().min(1).max(96),
    gamesPlayed: nonnegativeInt,
    minutes: nonnegativeInt,
    points: z.number().int(),
    fieldGoals: madeAttemptedBoxSchema,
    threes: madeAttemptedBoxSchema,
    freeThrows: madeAttemptedBoxSchema,
    rebounds: totalReboundsShape,
    assists: nonnegativeInt,
    steals: nonnegativeInt,
    blocks: nonnegativeInt,
    turnovers: nonnegativeInt,
    fouls: nonnegativeInt,
  })
  .strict();
export type UniverseLeaguePlayerStats = z.infer<typeof universeLeaguePlayerStatsSchema>;

export const universeLeagueLeaderCategorySchema = z.enum(['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes']);
export type UniverseLeagueLeaderCategory = z.infer<typeof universeLeagueLeaderCategorySchema>;

export const universeLeagueLeaderEntrySchema = z
  .object({
    rank: z.number().int().min(1).max(10),
    participantId: universeParticipantIdSchema,
    displayName: z.string().min(1).max(96),
    teamId: franchiseIdSchema,
    teamDisplayName: z.string().min(1).max(96),
    gamesPlayed: nonnegativeInt,
    total: z.number().int(),
    perGame: z.number(),
  })
  .strict();
export type UniverseLeagueLeaderEntry = z.infer<typeof universeLeagueLeaderEntrySchema>;

export const universeLeagueLeaderboardSchema = z
  .object({ category: universeLeagueLeaderCategorySchema, entries: z.array(universeLeagueLeaderEntrySchema).max(10) })
  .strict();
export type UniverseLeagueLeaderboard = z.infer<typeof universeLeagueLeaderboardSchema>;

export const universeLeagueAwardIdSchema = z.enum(['mvp', 'defensive-player', 'scoring-champion', 'finals-mvp']);
export type UniverseLeagueAwardId = z.infer<typeof universeLeagueAwardIdSchema>;

export const universeLeagueAwardSchema = z
  .object({
    awardId: universeLeagueAwardIdSchema,
    title: z.string().min(1).max(64),
    participantId: universeParticipantIdSchema.nullable(),
    displayName: z.string().min(1).max(96).nullable(),
    teamId: franchiseIdSchema.nullable(),
    teamDisplayName: z.string().min(1).max(96).nullable(),
    statLine: z.string().min(1).max(200),
  })
  .strict();
export type UniverseLeagueAward = z.infer<typeof universeLeagueAwardSchema>;

export const universeLeaguePlayoffFinishSchema = z.enum([
  'in-progress',
  'missed',
  'first-round',
  'semifinals',
  'conference-finals',
  'finals',
  'champion',
]);
export type UniverseLeaguePlayoffFinish = z.infer<typeof universeLeaguePlayoffFinishSchema>;

export const universePlayoffSeriesGameSummarySchema = z
  .object({
    gameId: z.string().min(1).max(80),
    seed: z.string().min(1).max(64),
    gameOrdinal: z.number().int().min(1).max(7),
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    homePoints: nonnegativeInt,
    awayPoints: nonnegativeInt,
    winnerTeamId: franchiseIdSchema,
    overtimePeriods: nonnegativeInt,
  })
  .strict();
export type UniversePlayoffSeriesGameSummary = z.infer<typeof universePlayoffSeriesGameSummarySchema>;

export const universePlayoffSeriesSchema = z
  .object({
    seriesId: z.string().min(1).max(80),
    round: z.number().int().min(1).max(UNIVERSE_PLAYOFF_ROUNDS),
    seriesSlot: z.number().int().min(0).max(7),
    conference: universeEditionConferenceSchema.nullable(),
    highSeed: z.number().int().min(1).max(UNIVERSE_CONFERENCE_SIZE),
    lowSeed: z.number().int().min(1).max(UNIVERSE_CONFERENCE_SIZE),
    highTeamId: franchiseIdSchema,
    lowTeamId: franchiseIdSchema,
    highWins: z.number().int().min(0).max(4),
    lowWins: z.number().int().min(0).max(4),
    winnerTeamId: franchiseIdSchema.nullable(),
    complete: z.boolean(),
    games: z.array(universePlayoffSeriesGameSummarySchema).max(7),
  })
  .strict()
  .superRefine((series, ctx) => {
    if (series.highTeamId === series.lowTeamId) addIssue(ctx, ['lowTeamId'], 'series teams must differ');
    const highWins = series.games.filter((game) => game.winnerTeamId === series.highTeamId).length;
    const lowWins = series.games.filter((game) => game.winnerTeamId === series.lowTeamId).length;
    if (series.highWins !== highWins || series.lowWins !== lowWins) {
      addIssue(ctx, ['highWins'], 'series win totals must match the recorded games');
    }
    if (highWins > 4 || lowWins > 4) addIssue(ctx, ['highWins'], 'a playoff series winner needs at most four wins');
    if (series.complete !== (series.winnerTeamId !== null)) {
      addIssue(ctx, ['complete'], 'series completion must match its winner');
    }
    if (series.complete) {
      if (highWins === lowWins) addIssue(ctx, ['winnerTeamId'], 'a completed series cannot be tied');
      const expectedWinner = highWins > lowWins ? series.highTeamId : series.lowTeamId;
      if (series.winnerTeamId !== expectedWinner) addIssue(ctx, ['winnerTeamId'], 'series winner must match its wins');
    }
    for (const game of series.games) {
      if (game.winnerTeamId !== (game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId)) {
        addIssue(ctx, ['games'], 'series game winner must match the score');
      }
      if (
        ![series.highTeamId, series.lowTeamId].includes(game.homeTeamId) ||
        ![series.highTeamId, series.lowTeamId].includes(game.awayTeamId)
      ) {
        addIssue(ctx, ['games'], 'series game teams must belong to the series');
      }
    }
  });
export type UniversePlayoffSeries = z.infer<typeof universePlayoffSeriesSchema>;

export const universePlayoffBracketSchema = z
  .object({
    version: z.literal(UNIVERSE_PROJECTION_VERSION),
    revealedThroughRound: z.number().int().min(0).max(4),
    series: z.array(universePlayoffSeriesSchema).max(15),
    championTeamId: franchiseIdSchema.nullable(),
    runnerUpTeamId: franchiseIdSchema.nullable(),
    finalsMvpParticipantId: universeParticipantIdSchema.nullable(),
    complete: z.boolean(),
  })
  .strict()
  .superRefine((bracket, ctx) => {
    if (bracket.complete !== (bracket.championTeamId !== null)) {
      addIssue(ctx, ['complete'], 'bracket completion must match the champion');
    }
    if (bracket.finalsMvpParticipantId !== null && !bracket.complete) {
      addIssue(ctx, ['finalsMvpParticipantId'], 'Finals MVP requires a completed bracket');
    }
  });
export type UniversePlayoffBracket = z.infer<typeof universePlayoffBracketSchema>;

export const universeLeagueSeasonHistorySchema = z
  .object({
    seasonKey: seasonKeySchema,
    presetId: universePresetIdSchema,
    rulesDigest: universeDigestSchema,
    userTeamId: franchiseIdSchema,
    userWins: nonnegativeInt,
    userLosses: nonnegativeInt,
    userPlayoffFinish: universeLeaguePlayoffFinishSchema,
    championTeamId: franchiseIdSchema.nullable(),
    championDisplayName: z.string().min(1).max(96).nullable(),
    runnerUpTeamId: franchiseIdSchema.nullable(),
    finalsMvpParticipantId: universeParticipantIdSchema.nullable(),
    finalsMvpDisplayName: z.string().min(1).max(96).nullable(),
    awards: z.array(universeLeagueAwardSchema).max(8),
  })
  .strict();
export type UniverseLeagueSeasonHistory = z.infer<typeof universeLeagueSeasonHistorySchema>;

export const universeLeagueProjectionSchema = z
  .object({
    version: z.literal(UNIVERSE_PROJECTION_VERSION),
    presetId: universePresetIdSchema,
    runId: z.string().min(1).max(64),
    seasonKey: seasonKeySchema,
    userTeamId: franchiseIdSchema,
    revealedThroughRound: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    revealedThroughPlayoffRound: z.number().int().min(0).max(UNIVERSE_PLAYOFF_ROUNDS),
    standings: z
      .object({
        east: z.array(universeLeagueStandingRowSchema).length(UNIVERSE_CONFERENCE_SIZE),
        west: z.array(universeLeagueStandingRowSchema).length(UNIVERSE_CONFERENCE_SIZE),
      })
      .strict(),
    teamStats: z.array(universeLeagueTeamStatsSchema).length(UNIVERSE_TEAM_COUNT),
    playerStats: z.array(universeLeaguePlayerStatsSchema).max(600),
    leaders: z.array(universeLeagueLeaderboardSchema).length(6),
    awards: z.array(universeLeagueAwardSchema).max(8),
    playoffs: universePlayoffBracketSchema,
    history: universeLeagueSeasonHistorySchema,
    projectionDigest: universeDigestSchema,
  })
  .strict()
  .superRefine((projection, ctx) => {
    for (const conference of ['east', 'west'] as const) {
      const rows = projection.standings[conference];
      rows.forEach((row, index) => {
        if (row.conference !== conference) addIssue(ctx, ['standings', conference], 'standing row conference mismatch');
        if (row.seed !== index + 1) addIssue(ctx, ['standings', conference], 'conference seeds must be sequential');
      });
    }
  });
export type UniverseLeagueProjection = z.infer<typeof universeLeagueProjectionSchema>;

export const universeLeagueResultsSchema = z.array(universeGameResultSchema);
