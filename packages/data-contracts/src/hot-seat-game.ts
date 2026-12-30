import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { LINEUP_PAIR_MAX, lineupPairFactSchema, lineupPairOmittedSchema } from './lineup-facts.ts';
import { HOT_SEAT_MAX_INJURY_GAMES, hotSeatInjurySeveritySchema } from './hot-seat-health.ts';
import { _idString, _nonnegativeInt, _shortName } from './hot-seat-core.ts';


/**
 * One played player's compact line from a single game. `displayName` and
 * `teamId` are a snapshot from tip-off so the line still reads correctly
 * after later trades or renames. Only present on user-team games.
 */
export const hotSeatGameBoxScoreLineSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  displayName: _shortName,
  seconds: _nonnegativeInt,
  points: _nonnegativeInt,
  rebounds: _nonnegativeInt,
  assists: _nonnegativeInt,
  steals: _nonnegativeInt,
  blocks: _nonnegativeInt,
  turnovers: _nonnegativeInt,
  fgm: _nonnegativeInt,
  fga: _nonnegativeInt,
  tpm: _nonnegativeInt,
  tpa: _nonnegativeInt,
  ftm: _nonnegativeInt,
  fta: _nonnegativeInt,
  injuredInGame: z.boolean().optional(),
});
export type HotSeatGameBoxScoreLine = z.infer<typeof hotSeatGameBoxScoreLineSchema>;

export const hotSeatGameLargestDeficitSchema = z.object({
  home: _nonnegativeInt,
  away: _nonnegativeInt,
});
export type HotSeatGameLargestDeficit = z.infer<typeof hotSeatGameLargestDeficitSchema>;

export const hotSeatInjuryEventSchema = z.object({
  eventId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  dayOffset: _nonnegativeInt,
  slot: z.number().int().min(0).max(82).nullable(),
  phase: z.enum(['regular', 'playoff']),
  teamId: franchiseIdSchema,
  playerId: playerIdSchema,
  displayName: _shortName,
  injuryLabel: z.string().min(1).max(64),
  gamesOut: z.number().int().min(1).max(HOT_SEAT_MAX_INJURY_GAMES),
  severity: hotSeatInjurySeveritySchema.optional(),
  inGame: z.boolean().optional(),
  period: z.number().int().min(0).max(12).nullable().optional(),
  clockSeconds: z.number().min(0).max(720).nullable().optional(),
  seasonEnding: z.boolean().optional(),
  careerEnding: z.boolean().optional(),
});
export type HotSeatInjuryEvent = z.infer<typeof hotSeatInjuryEventSchema>;

export const hotSeatGameLineupsSchema = z
  .object({
    side: z.enum(['home', 'away']),
    pairs: z.array(lineupPairFactSchema).max(LINEUP_PAIR_MAX),
    omittedPairs: lineupPairOmittedSchema,
  })
  .superRefine((lineups, context) => {
    const pairKeys = new Set<string>();
    for (const pair of lineups.pairs) {
      const key = `${pair.homePlayerIds.join('|')}~${pair.awayPlayerIds.join('|')}`;
      if (pairKeys.has(key)) {
        addIssue(context, ['pairs'], `Lineup pair ${key} appears twice`);
      }
      pairKeys.add(key);
    }
    if (lineups.pairs.length === 0 && lineups.omittedPairs.pairs === 0) {
      addIssue(context, ['pairs'], 'Recorded lineup pairs require at least one pair');
    }
  });
export type HotSeatGameLineups = z.infer<typeof hotSeatGameLineupsSchema>;

export const hotSeatGameSummarySchema = z
  .object({
    gameId: z.string().min(1).max(80),
    phase: z.enum(['regular', 'playoff']),
    slot: z.number().int().min(0).max(82),
    round: z.number().int().min(1).max(4).nullable(),
    seriesId: _idString.nullable(),
    gameOrdinal: z.number().int().min(1).nullable(),
    dayOffset: _nonnegativeInt,
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    homePoints: _nonnegativeInt,
    awayPoints: _nonnegativeInt,
    overtimePeriods: _nonnegativeInt,
    boxScore: z.array(hotSeatGameBoxScoreLineSchema).min(1).max(30).optional(),
    lineups: hotSeatGameLineupsSchema.optional(),
    largestDeficit: hotSeatGameLargestDeficitSchema.optional(),
  })
  .superRefine((game, ctx) => {
    if (game.boxScore !== undefined) {
      const seenPlayerIds = new Set<string>();
      const pointsByTeam = new Map<string, number>([
        [game.homeTeamId, 0],
        [game.awayTeamId, 0],
      ]);
      for (const [index, line] of game.boxScore.entries()) {
        if (seenPlayerIds.has(line.playerId)) {
          addIssue(ctx, ['boxScore', index, 'playerId'], 'box score player lines must be unique');
        }
        seenPlayerIds.add(line.playerId);
        if (!pointsByTeam.has(line.teamId)) {
          addIssue(ctx, ['boxScore', index, 'teamId'], 'box score team must be a game team');
        } else {
          pointsByTeam.set(line.teamId, (pointsByTeam.get(line.teamId) ?? 0) + line.points);
        }
        if (line.seconds <= 0) {
          addIssue(
            ctx,
            ['boxScore', index, 'seconds'],
            'box score lines only include played players',
          );
        }
        if (line.fgm > line.fga) {
          addIssue(ctx, ['boxScore', index, 'fgm'], 'field goals made cannot exceed attempts');
        }
        if (line.tpm > line.tpa || line.tpm > line.fgm) {
          addIssue(
            ctx,
            ['boxScore', index, 'tpm'],
            'threes made cannot exceed attempts or field goals',
          );
        }
        if (line.ftm > line.fta) {
          addIssue(ctx, ['boxScore', index, 'ftm'], 'free throws made cannot exceed attempts');
        }
      }
      if ((pointsByTeam.get(game.homeTeamId) ?? 0) !== game.homePoints) {
        addIssue(ctx, ['boxScore'], 'home player points must sum to home points');
      }
      if ((pointsByTeam.get(game.awayTeamId) ?? 0) !== game.awayPoints) {
        addIssue(ctx, ['boxScore'], 'away player points must sum to away points');
      }
    }
    if (game.lineups !== undefined) {
      const homePoints =
        game.lineups.pairs.reduce((total, pair) => total + pair.homePoints, 0) +
        game.lineups.omittedPairs.homePoints;
      const awayPoints =
        game.lineups.pairs.reduce((total, pair) => total + pair.awayPoints, 0) +
        game.lineups.omittedPairs.awayPoints;
      if (homePoints !== game.homePoints) {
        addIssue(ctx, ['lineups'], 'lineup pair home points must match the home score');
      }
      if (awayPoints !== game.awayPoints) {
        addIssue(ctx, ['lineups'], 'lineup pair away points must match the away score');
      }
    }
  });
export type HotSeatGameSummary = z.infer<typeof hotSeatGameSummarySchema>;

export const hotSeatPlayerSeasonStatsSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  gamesPlayed: _nonnegativeInt,
  starts: _nonnegativeInt,
  seconds: _nonnegativeInt,
  points: _nonnegativeInt,
  rebounds: _nonnegativeInt,
  offRebounds: _nonnegativeInt,
  assists: _nonnegativeInt,
  steals: _nonnegativeInt,
  blocks: _nonnegativeInt,
  turnovers: _nonnegativeInt,
  fouls: _nonnegativeInt,
  fgm: _nonnegativeInt,
  fga: _nonnegativeInt,
  tpm: _nonnegativeInt,
  tpa: _nonnegativeInt,
  ftm: _nonnegativeInt,
  fta: _nonnegativeInt,
});
export type HotSeatPlayerSeasonStats = z.infer<typeof hotSeatPlayerSeasonStatsSchema>;

export const hotSeatAwardWinnerSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  playerId: playerIdSchema.nullable(),
  displayName: _shortName.nullable(),
  teamId: franchiseIdSchema,
  teamName: _shortName,
  statLine: z.string().min(1).max(200),
});
export type HotSeatAwardWinner = z.infer<typeof hotSeatAwardWinnerSchema>;

export const hotSeatHonorTeamSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(96),
  players: z.array(hotSeatAwardWinnerSchema).max(15),
});
export type HotSeatHonorTeam = z.infer<typeof hotSeatHonorTeamSchema>;

export const hotSeatAwardRaceSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  candidates: z.array(hotSeatAwardWinnerSchema).max(5),
  reason: z.string().min(1).max(240).optional(),
});
export type HotSeatAwardRace = z.infer<typeof hotSeatAwardRaceSchema>;

export const hotSeatAwardsLockSchema = z.object({
  races: z.array(hotSeatAwardRaceSchema).max(8),
  winners: z.array(hotSeatAwardWinnerSchema).max(8),
  honorTeams: z.array(hotSeatHonorTeamSchema).max(12),
});
export type HotSeatAwardsLock = z.infer<typeof hotSeatAwardsLockSchema>;
