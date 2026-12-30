import { z } from 'zod';
import { addIssue } from './validation-issue.ts';

const idString = z.string().min(1).max(64);
const int = z.number().int();
const nonnegativeInt = z.number().int().nonnegative();

export const leaguePlayoffFinishSchema = z.enum([
  'missed',
  'first-round',
  'semifinals',
  'conference-finals',
  'finals',
  'champion',
]);
export type LeaguePlayoffFinish = z.infer<typeof leaguePlayoffFinishSchema>;

export const leaguePlayoffSeriesGameSchema = z.object({
  gameId: z.string().min(1).max(80),
  gameOrdinal: int.min(1),
  homeTeamId: idString,
  awayTeamId: idString,
  dayOffset: nonnegativeInt,
  homePoints: nonnegativeInt,
  awayPoints: nonnegativeInt,
  winnerTeamId: idString,
});
export type LeaguePlayoffSeriesGame = z.infer<typeof leaguePlayoffSeriesGameSchema>;

export const leaguePlayoffSeriesSchema = z
  .object({
    seriesId: idString,
    round: int.min(1).max(4),
    seriesSlot: int.min(0).max(3),
    highSeed: int.min(1).max(15),
    lowSeed: int.min(1).max(15),
    highTeamId: idString,
    lowTeamId: idString,
    games: z.array(leaguePlayoffSeriesGameSchema).max(7),
  })
  .superRefine((series, context) => {
    if (series.highTeamId === series.lowTeamId) {
      addIssue(context, ['lowTeamId'], 'series teams must differ');
    }
    for (const [index, game] of series.games.entries()) {
      const teams = new Set([game.homeTeamId, game.awayTeamId]);
      if (teams.size !== 2 || !teams.has(series.highTeamId) || !teams.has(series.lowTeamId)) {
        addIssue(context, ['games', index], 'series game teams must match the series teams');
      }
      if (game.winnerTeamId !== game.homeTeamId && game.winnerTeamId !== game.awayTeamId) {
        addIssue(context, ['games', index, 'winnerTeamId'], 'winner must play in the game');
      }
      const expectedWinner = game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId;
      if (game.winnerTeamId !== expectedWinner) {
        addIssue(context, ['games', index, 'winnerTeamId'], 'winner must match the score');
      }
    }
  });
export type LeaguePlayoffSeries = z.infer<typeof leaguePlayoffSeriesSchema>;
