import { immutableCanonicalSchema } from './season-hash.ts';
import { capRushPlaybackSchema } from './cap-rush-playback.ts';
import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { playerIdSchema, seedSchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import { capRushDigestSchema } from './cap-rush-versions.ts';
import { havocGameAuditSchema, havocGameResultSchema } from './havoc-game.ts';
import {
  NBA_PLAYOFF_ROUNDS,
  NBA_PLAYOFF_SERIES_MAX_GAMES,
  NBA_PLAYOFF_SERIES_WINS,
  NBA_PLAYOFF_TEAM_COUNT,
} from './nba-league-format.ts';
import {
  CAP_RUSH_CONFERENCE_SIZE,
  capRushConferenceSchema,
  capRushBoxScoreSchema,
  capRushConferenceStandingsSchema,
} from './cap-rush-league.ts';
import { capRushParticipantCountingShape } from './schema-primitives.ts';

export const CAP_RUSH_CONFERENCE_POSTSEASON_VERSION = 'cap-rush-postseason-v2';
export const CAP_RUSH_FINALS_MVP_VERSION = 'cap-rush-finals-mvp-v1';
export const CAP_RUSH_PLAYOFF_TEAMS = NBA_PLAYOFF_TEAM_COUNT;
export const CAP_RUSH_PLAYOFF_ROUNDS = NBA_PLAYOFF_ROUNDS;
export const CAP_RUSH_SERIES_WINS = NBA_PLAYOFF_SERIES_WINS;
export const CAP_RUSH_SERIES_GAMES = NBA_PLAYOFF_SERIES_MAX_GAMES;
export const CAP_RUSH_LEAGUE_TEAMS = 31;
export const CAP_RUSH_USER_TEAM_ID = 'cap-rush-human';

export const capRushPlayoffRoundSchema = z.number().int().min(1).max(CAP_RUSH_PLAYOFF_ROUNDS);

export const CAP_RUSH_PLAYOFF_ROUND_NAMES = [
  'First round',
  'Quarterfinals',
  'Semifinals',
  'Finals',
] as const;

export const CAP_RUSH_CONFERENCE_ROUND_NAMES = [
  'First round',
  'Conference semifinals',
  'Conference finals',
  'NBA Finals',
] as const;

export function capRushRoundName(round: number): string {
  return CAP_RUSH_PLAYOFF_ROUND_NAMES[round - 1] ?? `Round ${String(round)}`;
}

export function capRushConferenceRoundName(round: number): string {
  return CAP_RUSH_CONFERENCE_ROUND_NAMES[round - 1] ?? `Round ${String(round)}`;
}

export const capRushSeriesIdSchema = z.string().regex(/^crs-[1-4]-[0-7]$/);

export const capRushPlayoffGameIdSchema = z.string().regex(/^crp-[1-4]-[0-7]-[1-7]$/);

export const capRushPlayoffParticipantSchema = z.object({
  teamId: z.string().min(1).max(64),
  slot: positionSchema,
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  kind: z.enum(['starter', 'replacement', 'clone']),
  ...capRushParticipantCountingShape,
  freeThrowsMade: z.number().int().nonnegative(),
  freeThrowsAttempted: z.number().int().nonnegative(),
  threesMade: z.number().int().nonnegative(),
  threesAttempted: z.number().int().nonnegative(),
  adjustments: z.number().int(),
});
export type CapRushPlayoffParticipant = z.infer<typeof capRushPlayoffParticipantSchema>;

const capRushPlayoffGameSummaryValueSchema = z
  .object({
    gameId: capRushPlayoffGameIdSchema,
    seriesId: capRushSeriesIdSchema,
    round: capRushPlayoffRoundSchema,
    seriesSlot: z.number().int().min(0).max(7),
    gameOrdinal: z.number().int().min(1).max(CAP_RUSH_SERIES_GAMES),
    seed: seedSchema,
    homeTeamId: z.string().min(1).max(64),
    awayTeamId: z.string().min(1).max(64),
    homeSeed: z.number().int().min(1).max(CAP_RUSH_LEAGUE_TEAMS),
    awaySeed: z.number().int().min(1).max(CAP_RUSH_LEAGUE_TEAMS),
    userSide: z.enum(['home', 'away']).nullable(),
    homePoints: z.number().int(),
    awayPoints: z.number().int(),
    winnerTeamId: z.string().min(1).max(64),
    overtimePeriods: z.number().int().nonnegative(),
    inputDigest: capRushDigestSchema,
    resultDigest: capRushDigestSchema,
    finalsLines: z.array(capRushPlayoffParticipantSchema).max(40).optional(),
    box: capRushBoxScoreSchema.optional(),
  })
  .superRefine((game, ctx) => {
    const expectedId = `crp-${String(game.round)}-${String(game.seriesSlot)}-${String(game.gameOrdinal)}`;
    if (game.gameId !== expectedId) {
      addIssue(ctx, 'playoff game id does not match its identity');
    }
    const expectedSeries = `crs-${String(game.round)}-${String(game.seriesSlot)}`;
    if (game.seriesId !== expectedSeries) {
      addIssue(ctx, 'playoff game series id does not match its identity');
    }
    if (game.homePoints === game.awayPoints) {
      addIssue(ctx, 'playoff games never end tied');
    }
    const expectedWinner = game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId;
    if (game.winnerTeamId !== expectedWinner) {
      addIssue(ctx, 'playoff winner disagrees with the scoreline');
    }
    if (game.userSide !== null && game.homeTeamId === game.awayTeamId) {
      addIssue(ctx, 'a playoff game needs two teams');
    }
    if (game.round !== CAP_RUSH_PLAYOFF_ROUNDS && game.finalsLines !== undefined) {
      addIssue(ctx, 'only Finals games carry participant evidence');
    }
    if (game.round === CAP_RUSH_PLAYOFF_ROUNDS && game.finalsLines === undefined) {
      addIssue(ctx, 'Finals games require participant evidence');
    }
  });
export const capRushPlayoffGameSummarySchema = immutableCanonicalSchema(
  capRushPlayoffGameSummaryValueSchema,
);
export type CapRushPlayoffGameSummary = z.infer<typeof capRushPlayoffGameSummarySchema>;

function addPlayoffSeriesGameIssues(
  series: {
    readonly seriesId: string;
    readonly highSeed: number;
    readonly lowSeed: number;
    readonly highTeamId: string;
    readonly lowTeamId: string;
    readonly games: readonly CapRushPlayoffGameSummary[];
  },
  ctx: z.RefinementCtx,
): void {
  series.games.forEach((game, index) => {
    if (game.gameOrdinal !== index + 1) {
      addIssue(ctx, 'series games must be sequential');
    }
    if (game.seriesId !== series.seriesId) {
      addIssue(ctx, 'series game belongs to another series');
    }
    if (
      (game.homeTeamId !== series.highTeamId && game.homeTeamId !== series.lowTeamId) ||
      (game.awayTeamId !== series.highTeamId && game.awayTeamId !== series.lowTeamId) ||
      game.homeTeamId === game.awayTeamId
    ) {
      addIssue(ctx, 'series game teams do not match the matchup');
    }
    const highSeed = game.homeTeamId === series.highTeamId ? game.homeSeed : game.awaySeed;
    const lowSeed = game.homeTeamId === series.lowTeamId ? game.homeSeed : game.awaySeed;
    if (highSeed !== series.highSeed || lowSeed !== series.lowSeed) {
      addIssue(ctx, 'series game seeds do not match the matchup');
    }
    const expectedHome = [1, 2, 5, 7].includes(game.gameOrdinal)
      ? series.highTeamId
      : series.lowTeamId;
    if (game.homeTeamId !== expectedHome) {
      addIssue(ctx, 'series home court does not follow the format');
    }
  });
  const highWins = series.games.filter((game) => game.winnerTeamId === series.highTeamId).length;
  const lowWins = series.games.filter((game) => game.winnerTeamId === series.lowTeamId).length;
  if (highWins > CAP_RUSH_SERIES_WINS || lowWins > CAP_RUSH_SERIES_WINS) {
    addIssue(ctx, 'a series cannot exceed four wins');
  }
  if (
    (highWins === CAP_RUSH_SERIES_WINS || lowWins === CAP_RUSH_SERIES_WINS) &&
    series.games.at(-1)?.winnerTeamId !==
      (highWins === CAP_RUSH_SERIES_WINS ? series.highTeamId : series.lowTeamId)
  ) {
    addIssue(ctx, 'a series must end on its clinching win');
  }
}

export const capRushPlayoffSeriesSchema = z
  .object({
    seriesId: capRushSeriesIdSchema,
    round: capRushPlayoffRoundSchema,
    seriesSlot: z.number().int().min(0).max(7),
    highSeed: z.number().int().min(1).max(CAP_RUSH_PLAYOFF_TEAMS),
    lowSeed: z.number().int().min(1).max(CAP_RUSH_PLAYOFF_TEAMS),
    highTeamId: z.string().min(1).max(64),
    lowTeamId: z.string().min(1).max(64),
    games: z.array(capRushPlayoffGameSummarySchema).max(CAP_RUSH_SERIES_GAMES),
  })
  .superRefine((series, ctx) => {
    const expectedId = `crs-${String(series.round)}-${String(series.seriesSlot)}`;
    if (series.seriesId !== expectedId) {
      addIssue(ctx, 'series id does not match its identity');
    }
    if (series.highSeed >= series.lowSeed) {
      addIssue(ctx, 'the higher seed must carry the lower seed number');
    }
    addPlayoffSeriesGameIssues(series, ctx);
  });
export type CapRushPlayoffSeries = z.infer<typeof capRushPlayoffSeriesSchema>;

export const capRushConferenceSeriesSchema = z
  .object({
    seriesId: capRushSeriesIdSchema,
    round: capRushPlayoffRoundSchema,
    seriesSlot: z.number().int().min(0).max(7),
    conference: capRushConferenceSchema.nullable(),
    highSeed: z.number().int().min(1).max(CAP_RUSH_CONFERENCE_SIZE),
    lowSeed: z.number().int().min(1).max(CAP_RUSH_CONFERENCE_SIZE),
    highTeamId: z.string().min(1).max(64),
    lowTeamId: z.string().min(1).max(64),
    games: z.array(capRushPlayoffGameSummarySchema).max(CAP_RUSH_SERIES_GAMES),
  })
  .superRefine((series, ctx) => {
    const expectedId = `crs-${String(series.round)}-${String(series.seriesSlot)}`;
    if (series.seriesId !== expectedId) {
      addIssue(ctx, 'series id does not match its identity');
    }
    const expectedConference = capRushSeriesConferenceOf(series.round, series.seriesSlot);
    if (series.conference !== expectedConference) {
      addIssue(ctx, 'series conference does not match its slot');
    }
    if (series.round < CAP_RUSH_PLAYOFF_ROUNDS && series.highSeed >= series.lowSeed) {
      addIssue(ctx, 'the higher seed must carry the lower seed number');
    }
    if (series.highTeamId === series.lowTeamId) {
      addIssue(ctx, 'a series needs two teams');
    }
    addPlayoffSeriesGameIssues(series, ctx);
  });
export type CapRushConferenceSeries = z.infer<typeof capRushConferenceSeriesSchema>;

export function capRushSeriesConferenceOf(
  round: number,
  seriesSlot: number,
): 'east' | 'west' | null {
  if (round === 1) return seriesSlot < 4 ? 'west' : 'east';
  if (round === 2) return seriesSlot < 2 ? 'west' : 'east';
  if (round === 3) return seriesSlot === 0 ? 'west' : 'east';
  return null;
}

export const capRushPostseasonUserOutcomeSchema = z.object({
  status: z.enum(['pending', 'not-qualified', 'eliminated', 'champion']),
  round: capRushPlayoffRoundSchema.nullable(),
});
export type CapRushPostseasonUserOutcome = z.infer<typeof capRushPostseasonUserOutcomeSchema>;

export const capRushFinalsMvpSchema = z.object({
  version: z.literal(CAP_RUSH_FINALS_MVP_VERSION),
  selectionRule: z.literal('finals-game-score-then-points-assists-rebounds-player-id'),
  teamId: z.string().min(1).max(64),
  isUserTeam: z.boolean(),
  slot: positionSchema,
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  games: z.number().int().positive(),
  totalGameScore: z.number(),
  totalPoints: z.number().int(),
  totalAssists: z.number().int(),
  totalRebounds: z.number().int(),
  averageGameScore: z.number(),
  averagePoints: z.number(),
  averageAssists: z.number(),
  averageRebounds: z.number(),
});
export type CapRushFinalsMvp = z.infer<typeof capRushFinalsMvpSchema>;

export const capRushConferencePostseasonSchema = z
  .object({
    version: z.literal(CAP_RUSH_CONFERENCE_POSTSEASON_VERSION),
    format: z.literal('conference'),
    phase: z.enum(['awaiting-standings', 'playoffs', 'complete']),
    standings: capRushConferenceStandingsSchema.nullable(),
    series: z.array(capRushConferenceSeriesSchema).max(15),
    userOutcome: capRushPostseasonUserOutcomeSchema,
    championTeamId: z.string().min(1).max(64).nullable(),
    finalsMvp: capRushFinalsMvpSchema.nullable(),
    completedAt: z.iso.datetime().nullable(),
  })
  .superRefine((postseason, ctx) => {
    if (postseason.phase === 'awaiting-standings') {
      if (postseason.standings !== null || postseason.series.length !== 0) {
        addIssue(ctx, 'standings must be accepted before the bracket');
      }
    }
    if (postseason.phase === 'playoffs' && postseason.standings === null) {
      addIssue(ctx, 'a playoff bracket requires final standings');
    }
    if (postseason.phase === 'complete') {
      if (postseason.championTeamId === null) {
        addIssue(ctx, 'a complete postseason requires a champion');
      }
      if (postseason.finalsMvp === null) {
        addIssue(ctx, 'a complete postseason requires a Finals MVP');
      }
      if (postseason.completedAt === null) {
        addIssue(ctx, 'a complete postseason requires a completion time');
      }
      if (postseason.series.length !== 15) {
        addIssue(ctx, 'a complete postseason has fifteen series');
      }
    } else if (postseason.completedAt !== null) {
      addIssue(ctx, 'an unfinished postseason has no completion time');
    }
    const rounds = new Map<number, number>();
    for (const series of postseason.series) {
      rounds.set(series.round, (rounds.get(series.round) ?? 0) + 1);
    }
    for (const [round, count] of rounds) {
      const expected = 8 >> (round - 1);
      if (count !== expected) {
        addIssue(ctx, `round ${String(round)} must contain ${String(expected)} series`);
      }
    }
    if (postseason.championTeamId !== null && postseason.userOutcome.status === 'champion') {
      if (postseason.userOutcome.round !== CAP_RUSH_PLAYOFF_ROUNDS) {
        addIssue(ctx, 'a user championship ends in the Finals');
      }
    }
    if (postseason.championTeamId !== null && postseason.userOutcome.status === 'eliminated') {
      if (postseason.userOutcome.round === null) {
        addIssue(ctx, 'an elimination records its round');
      }
    }
  });
export type CapRushConferencePostseason = z.infer<typeof capRushConferencePostseasonSchema>;

export function capRushEmptyConferencePostseason(): CapRushConferencePostseason {
  return {
    version: CAP_RUSH_CONFERENCE_POSTSEASON_VERSION,
    format: 'conference',
    phase: 'awaiting-standings',
    standings: null,
    series: [],
    userOutcome: { status: 'pending', round: null },
    championTeamId: null,
    finalsMvp: null,
    completedAt: null,
  };
}

export const capRushPostseasonSchema = capRushConferencePostseasonSchema;
export type CapRushPostseason = CapRushConferencePostseason;

export const capRushStoredPlayoffGameSchema = z.object({
  gameId: capRushPlayoffGameIdSchema,
  summary: capRushPlayoffGameSummarySchema,
  audit: havocGameAuditSchema,
  result: havocGameResultSchema.nullable(),
  playback: capRushPlaybackSchema.optional(),
});
export type CapRushStoredPlayoffGame = z.infer<typeof capRushStoredPlayoffGameSchema>;

export const capRushConferencePostseasonReportSchema = z.object({
  format: z.literal('conference'),
  championTeamId: z.string().min(1).max(64),
  championName: z.string().min(1).max(96),
  isUserChampion: z.boolean(),
  userOutcome: capRushPostseasonUserOutcomeSchema,
  seed: z.number().int().min(1).max(CAP_RUSH_CONFERENCE_SIZE).nullable(),
  conference: capRushConferenceSchema,
  series: z.array(capRushConferenceSeriesSchema).length(15),
  standings: capRushConferenceStandingsSchema,
  finalsMvp: capRushFinalsMvpSchema,
});
export const capRushPostseasonReportSchema = capRushConferencePostseasonReportSchema;
export type CapRushPostseasonReport = z.infer<typeof capRushPostseasonReportSchema>;

export const capRushPlayoffGamePlanSchema = z.object({
  seriesId: capRushSeriesIdSchema,
  round: capRushPlayoffRoundSchema,
  seriesSlot: z.number().int().min(0).max(7),
  gameOrdinal: z.number().int().min(1).max(CAP_RUSH_SERIES_GAMES),
  homeTeamId: z.string().min(1).max(64),
  awayTeamId: z.string().min(1).max(64),
  homeSeed: z.number().int().min(1).max(CAP_RUSH_LEAGUE_TEAMS),
  awaySeed: z.number().int().min(1).max(CAP_RUSH_LEAGUE_TEAMS),
  userSide: z.enum(['home', 'away']).nullable(),
  isFinals: z.boolean(),
  seed: seedSchema,
});
export type CapRushPlayoffGamePlan = z.infer<typeof capRushPlayoffGamePlanSchema>;

export const capRushHistoryPostseasonSchema = z.object({
  championTeamId: z.string().min(1).max(64),
  championName: z.string().min(1).max(96),
  isUserChampion: z.boolean(),
  userStatus: z.enum(['not-qualified', 'eliminated', 'champion']),
  userRound: capRushPlayoffRoundSchema.nullable(),
  seed: z.number().int().min(1).max(CAP_RUSH_LEAGUE_TEAMS).nullable(),
  conference: capRushConferenceSchema.optional(),
});
export type CapRushHistoryPostseason = z.infer<typeof capRushHistoryPostseasonSchema>;

export function capRushPlayoffSeriesId(round: number, seriesSlot: number): string {
  return `crs-${String(round)}-${String(seriesSlot)}`;
}

type SeriesWinEvidence = Pick<CapRushPlayoffSeries, 'highTeamId' | 'lowTeamId'> & {
  readonly games: readonly { readonly winnerTeamId: string }[];
};

export function capRushSeriesWins(series: SeriesWinEvidence, teamId: string): number {
  return series.games.filter((game) => game.winnerTeamId === teamId).length;
}

export function capRushSeriesWinner(series: SeriesWinEvidence): string | null {
  const high = capRushSeriesWins(series, series.highTeamId);
  const low = capRushSeriesWins(series, series.lowTeamId);
  if (high >= CAP_RUSH_SERIES_WINS) return series.highTeamId;
  if (low >= CAP_RUSH_SERIES_WINS) return series.lowTeamId;
  return null;
}

export function capRushSeriesComplete(series: SeriesWinEvidence): boolean {
  return capRushSeriesWinner(series) !== null;
}
