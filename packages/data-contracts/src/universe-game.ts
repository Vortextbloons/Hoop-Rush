import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { LINEUP_PAIR_MAX, lineupPairFactSchema, lineupPairOmittedSchema } from './lineup-facts.ts';
import { UNIVERSE_MAX_INJURY_GAMES, universeInjurySeveritySchema } from './universe-health.ts';
import { _idString, _nonnegativeInt, _shortName } from './universe-core.ts';

/**
 * One played player's compact line from a single game. `displayName` and
 * `teamId` are a snapshot from tip-off so the line still reads correctly
 * after later trades or renames. Only present on user-team games.
 */
export const universeGameBoxScoreLineSchema = z.object({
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
export type UniverseGameBoxScoreLine = z.infer<typeof universeGameBoxScoreLineSchema>;

export const universeGameLargestDeficitSchema = z.object({ home: _nonnegativeInt, away: _nonnegativeInt });

/**
 * One sideline decision the coaching systems actually made during a user
 * game (prep pick, momentum timeout, closing-lineup switch, challenge).
 * Recorded at tip-off production time so the postgame screen can credit
 * the coaches; absent on CPU-vs-CPU games and older saves.
 */
export const universeGameCoachingNoteSchema = z.object({
  teamId: franchiseIdSchema,
  headline: z.string().min(1).max(160),
  detail: z.string().min(1).max(320),
});
export type UniverseGameCoachingNote = z.infer<typeof universeGameCoachingNoteSchema>;
export const universeInjuryEventSchema = z.object({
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
  gamesOut: z.number().int().min(1).max(UNIVERSE_MAX_INJURY_GAMES),
  severity: universeInjurySeveritySchema.optional(),
  inGame: z.boolean().optional(),
  period: z.number().int().min(0).max(12).nullable().optional(),
  clockSeconds: z.number().min(0).max(720).nullable().optional(),
  seasonEnding: z.boolean().optional(),
  careerEnding: z.boolean().optional(),
});
export type UniverseInjuryEvent = z.infer<typeof universeInjuryEventSchema>;

/**
 * Compact lineup-pair observations for one game. Pairs are symmetric
 * (home/away player ids plus each side's totals), so they describe the game
 * regardless of which team the user controls. `side` records the side the
 * user controlled and is present only on user-team games; CPU-vs-CPU
 * regular-season games omit it. Older saves recorded user games only and
 * always carry `side`, which still parses.
 */
export const universeGameLineupsSchema = z
  .object({
    side: z.enum(['home', 'away']).optional(),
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
export type UniverseGameLineups = z.infer<typeof universeGameLineupsSchema>;

export const universeGameSummarySchema = z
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
    boxScore: z.array(universeGameBoxScoreLineSchema).min(1).max(30).optional(),
    coachingNotes: z.array(universeGameCoachingNoteSchema).max(6).optional(),
    lineups: universeGameLineupsSchema.optional(),
    largestDeficit: universeGameLargestDeficitSchema.optional(),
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
          addIssue(ctx, ['boxScore', index, 'seconds'], 'box score lines only include played players');
        }
        if (line.fgm > line.fga) {
          addIssue(ctx, ['boxScore', index, 'fgm'], 'field goals made cannot exceed attempts');
        }
        if (line.tpm > line.tpa || line.tpm > line.fgm) {
          addIssue(ctx, ['boxScore', index, 'tpm'], 'threes made cannot exceed attempts or field goals');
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
      const homePoints = game.lineups.pairs.reduce((total, pair) => total + pair.homePoints, 0) + game.lineups.omittedPairs.homePoints;
      const awayPoints = game.lineups.pairs.reduce((total, pair) => total + pair.awayPoints, 0) + game.lineups.omittedPairs.awayPoints;
      if (homePoints !== game.homePoints) {
        addIssue(ctx, ['lineups'], 'lineup pair home points must match the home score');
      }
      if (awayPoints !== game.awayPoints) {
        addIssue(ctx, ['lineups'], 'lineup pair away points must match the away score');
      }
    }
  });
export type UniverseGameSummary = z.infer<typeof universeGameSummarySchema>;

export const universePlayerSeasonStatsSchema = z.object({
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
export type UniversePlayerSeasonStats = z.infer<typeof universePlayerSeasonStatsSchema>;

export const universeAwardWinnerSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  playerId: playerIdSchema.nullable(),
  displayName: _shortName.nullable(),
  teamId: franchiseIdSchema,
  teamName: _shortName,
  statLine: z.string().min(1).max(200),
});
export type UniverseAwardWinner = z.infer<typeof universeAwardWinnerSchema>;

export const universeHonorTeamSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(96),
  players: z.array(universeAwardWinnerSchema).max(15),
});
export type UniverseHonorTeam = z.infer<typeof universeHonorTeamSchema>;

export const universeAwardRaceSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  candidates: z.array(universeAwardWinnerSchema).max(5),
  reason: z.string().min(1).max(240).optional(),
});
export type UniverseAwardRace = z.infer<typeof universeAwardRaceSchema>;

export const universeAwardsLockSchema = z.object({
  races: z.array(universeAwardRaceSchema).max(8),
  winners: z.array(universeAwardWinnerSchema).max(8),
  honorTeams: z.array(universeHonorTeamSchema).max(12),
});
