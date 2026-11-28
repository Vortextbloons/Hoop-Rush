import { z } from 'zod';
import {
  FULL_COURT_ACHIEVEMENT_IDS,
  fullCourtAchievementIdSchema,
} from './full-court-achievements.ts';
import { fullCourtCoachingPlanSchema } from './full-court-coaching.ts';
import { fullCourtDraftStateSchema } from './full-court-draft.ts';
import { fullCourtStandingsSchema } from './full-court-league.ts';
import { fullCourtPlayoffScoreSchema, type FullCourtPlayoffScore } from './full-court-playoffs.ts';
import { contentHashSchema, idSchema } from './ids.ts';
import {
  NBA_PLAYOFF_ROUNDS,
  NBA_PLAYOFF_SERIES_MAX_GAMES,
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_TEAM_COUNT,
} from './nba-league-format.ts';
import { positionSchema } from './positions.ts';
import { simulationPlayerSchema } from './simulation.ts';

export const FULL_COURT_HISTORY_SCHEMA_VERSION = 2;
export const FULL_COURT_HISTORY_SEASON_FACTS_VERSION = 1;

const FULL_COURT_MAX_COMPLETED_GAMES =
  NBA_REGULAR_SEASON_GAMES_PER_TEAM + NBA_PLAYOFF_ROUNDS * NBA_PLAYOFF_SERIES_MAX_GAMES;

export const fullCourtHistoryBenchGameSchema = z.object({
  gameId: z.string().min(1),
  gameNumber: z.number().int().min(1).max(FULL_COURT_MAX_COMPLETED_GAMES),
  benchPoints: z.number().int(),
});
export type FullCourtHistoryBenchGame = z.infer<typeof fullCourtHistoryBenchGameSchema>;

/**
 * Compact season bench totals. Bench points are signed because deductions
 * can push a bench subtotal below zero.
 */
export const fullCourtHistoryBenchSchema = z
  .object({
    gamesRecorded: z.number().int().min(0).max(FULL_COURT_MAX_COMPLETED_GAMES),
    totalBenchPoints: z.number().int(),
    averageBenchPoints: z.number(),
    bestGame: fullCourtHistoryBenchGameSchema.nullable(),
  })
  .superRefine((bench, context) => {
    if (bench.gamesRecorded === 0) {
      if (
        bench.totalBenchPoints !== 0 ||
        bench.averageBenchPoints !== 0 ||
        bench.bestGame !== null
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Empty bench history requires zero totals and no best game',
        });
      }
      return;
    }
    if (bench.bestGame === null) {
      context.addIssue({
        code: 'custom',
        path: ['bestGame'],
        message: 'Recorded bench history requires a best game',
      });
    }
    const average = Math.round((bench.totalBenchPoints / bench.gamesRecorded) * 10) / 10;
    if (average !== bench.averageBenchPoints) {
      context.addIssue({
        code: 'custom',
        path: ['averageBenchPoints'],
        message: 'Bench average must match its total and game count',
      });
    }
  });
export type FullCourtHistoryBench = z.infer<typeof fullCourtHistoryBenchSchema>;

export const fullCourtHistoryTeamSchema = z.object({
  teamId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(96),
  roster: z.array(simulationPlayerSchema).min(5).max(12),
});
export type FullCourtHistoryTeam = z.infer<typeof fullCourtHistoryTeamSchema>;

export const fullCourtPlayerTeamStintSchema = z.object({
  teamId: z.string().min(1).max(64),
  teamName: z.string().min(1).max(96),
  games: z.number().int().nonnegative(),
  starts: z.number().int().nonnegative(),
  minutes: z.number().nonnegative(),
  points: z.number().int(),
});
export type FullCourtPlayerTeamStint = z.infer<typeof fullCourtPlayerTeamStintSchema>;

const percentSchema = z.number().nonnegative().nullable();

export const fullCourtHistoryPlayerSeasonRowSchema = z.object({
  playerId: z.string().min(1).max(64),
  playerVersionId: z.string().min(1).max(64).optional(),
  displayName: z.string().min(1).max(96),
  positions: z.array(positionSchema).min(1),
  teamId: z.string().min(1).max(64),
  teamName: z.string().min(1).max(96),
  games: z.number().int().nonnegative(),
  starts: z.number().int().nonnegative(),
  minutes: z.number().nonnegative(),
  mpg: z.number().nonnegative(),
  ppg: z.number().nonnegative(),
  rpg: z.number().nonnegative(),
  apg: z.number().nonnegative(),
  spg: z.number().nonnegative(),
  bpg: z.number().nonnegative(),
  topg: z.number().nonnegative(),
  tpmPg: z.number().nonnegative(),
  fgPct: percentSchema,
  tpPct: percentSchema,
  ftPct: percentSchema,
  tsPct: percentSchema,
  points: z.number().int(),
  rebounds: z.number().int().nonnegative(),
  offRebounds: z.number().int().nonnegative(),
  defRebounds: z.number().int().nonnegative(),
  assists: z.number().int().nonnegative(),
  steals: z.number().int().nonnegative(),
  blocks: z.number().int().nonnegative(),
  turnovers: z.number().int().nonnegative(),
  fouls: z.number().int().nonnegative(),
  fgm: z.number().int().nonnegative(),
  fga: z.number().int().nonnegative(),
  tpm: z.number().int().nonnegative(),
  tpa: z.number().int().nonnegative(),
  ftm: z.number().int().nonnegative(),
  fta: z.number().int().nonnegative(),
  gameScorePg: z.number(),
  teamStints: z.array(fullCourtPlayerTeamStintSchema).min(1).optional(),
});
export type FullCourtHistoryPlayerSeasonRow = z.infer<typeof fullCourtHistoryPlayerSeasonRowSchema>;

export const fullCourtHistoryAwardIdSchema = z.enum([
  'mvp',
  'dpoy',
  'sixth-man',
  'scoring-champ',
  'finals-mvp',
]);
export type FullCourtHistoryAwardId = z.infer<typeof fullCourtHistoryAwardIdSchema>;

export const fullCourtHistoryAwardCandidateSchema = z.object({
  player: fullCourtHistoryPlayerSeasonRowSchema,
  score: z.number(),
  summary: z.string().min(1).max(250),
});
export type FullCourtHistoryAwardCandidate = z.infer<typeof fullCourtHistoryAwardCandidateSchema>;

export const fullCourtHistoryAwardSchema = z.object({
  id: fullCourtHistoryAwardIdSchema,
  title: z.string().min(1).max(96),
  subtitle: z.string().min(1).max(96),
  winner: fullCourtHistoryAwardCandidateSchema.nullable(),
  finalists: z.array(fullCourtHistoryAwardCandidateSchema).max(3),
});
export type FullCourtHistoryAward = z.infer<typeof fullCourtHistoryAwardSchema>;

const awardKeys = ['mvp', 'dpoy', 'sixthMan', 'scoringChamp', 'finalsMvp'] as const;
const AWARD_IDS: Readonly<Record<(typeof awardKeys)[number], FullCourtHistoryAwardId>> = {
  mvp: 'mvp',
  dpoy: 'dpoy',
  sixthMan: 'sixth-man',
  scoringChamp: 'scoring-champ',
  finalsMvp: 'finals-mvp',
};

export const fullCourtHistoryAwardsSchema = z
  .object({
    mvp: fullCourtHistoryAwardSchema,
    dpoy: fullCourtHistoryAwardSchema,
    sixthMan: fullCourtHistoryAwardSchema,
    scoringChamp: fullCourtHistoryAwardSchema,
    finalsMvp: fullCourtHistoryAwardSchema,
  })
  .superRefine((awards, context) => {
    for (const key of awardKeys) {
      if (awards[key].id === AWARD_IDS[key]) continue;
      context.addIssue({
        code: 'custom',
        path: [key, 'id'],
        message: 'award identity must match its slot',
      });
    }
  });
export type FullCourtHistoryAwards = z.infer<typeof fullCourtHistoryAwardsSchema>;

export const fullCourtHistoryPlayoffSeriesSchema = z
  .object({
    seriesId: z.string().min(1).max(64),
    round: z.number().int().min(1).max(NBA_PLAYOFF_ROUNDS),
    seriesSlot: z.number().int().nonnegative(),
    highSeed: z.number().int().min(1).max(15),
    lowSeed: z.number().int().min(1).max(15),
    highTeamId: z.string().min(1).max(64),
    lowTeamId: z.string().min(1).max(64),
    games: z.array(fullCourtPlayoffScoreSchema).max(NBA_PLAYOFF_SERIES_MAX_GAMES),
  })
  .superRefine((series, context) => {
    if (series.highTeamId === series.lowTeamId) {
      context.addIssue({ code: 'custom', path: ['lowTeamId'], message: 'series teams repeat' });
    }
    if (series.highSeed >= series.lowSeed) {
      context.addIssue({
        code: 'custom',
        path: ['lowSeed'],
        message: 'the high seed must sit below the low seed',
      });
    }
    for (const game of series.games) {
      if (
        ![series.highTeamId, series.lowTeamId].includes(game.homeTeamId) ||
        ![series.highTeamId, series.lowTeamId].includes(game.awayTeamId)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['games'],
          message: `game ${game.gameId} does not belong to this series`,
        });
      }
    }
  });
export type FullCourtHistoryPlayoffSeries = z.infer<typeof fullCourtHistoryPlayoffSeriesSchema>;

export const fullCourtHistoryPlayoffsSchema = z.object({
  series: z
    .array(fullCourtHistoryPlayoffSeriesSchema)
    .max((NBA_PLAYOFF_ROUNDS * NBA_TEAM_COUNT) / 2),
  championTeamId: z.string().min(1).max(64),
});
export type FullCourtHistoryPlayoffs = z.infer<typeof fullCourtHistoryPlayoffsSchema>;

export const fullCourtHistoryVersionPinsSchema = z.object({
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  catalogAssetHash: contentHashSchema,
  profileVersion: z.string().min(1).max(64),
  profileDigest: contentHashSchema,
});
export type FullCourtHistoryVersionPins = z.infer<typeof fullCourtHistoryVersionPinsSchema>;

/**
 * Everything a historical run needs to render after the packaged catalog has
 * moved on: the pinned inputs, team rosters, standings, awards, and bracket.
 */
export const fullCourtHistorySeasonFactsSchema = z
  .object({
    version: z.literal(FULL_COURT_HISTORY_SEASON_FACTS_VERSION),
    versions: fullCourtHistoryVersionPinsSchema,
    teams: z.array(fullCourtHistoryTeamSchema).length(NBA_TEAM_COUNT),
    standings: fullCourtStandingsSchema,
    awards: fullCourtHistoryAwardsSchema,
    playoffs: fullCourtHistoryPlayoffsSchema,
  })
  .superRefine((facts, context) => {
    const teams = new Map(facts.teams.map((team) => [team.teamId, team]));
    if (teams.size !== facts.teams.length) {
      context.addIssue({ code: 'custom', path: ['teams'], message: 'team ids must be unique' });
    }
    for (const row of [...facts.standings.west, ...facts.standings.east]) {
      if (!teams.has(row.teamId)) {
        context.addIssue({
          code: 'custom',
          path: ['standings'],
          message: `standings reference unknown team ${row.teamId}`,
        });
      }
    }
    if (!teams.has(facts.playoffs.championTeamId)) {
      context.addIssue({
        code: 'custom',
        path: ['playoffs', 'championTeamId'],
        message: 'the champion must be part of the archived field',
      });
    }
    for (const series of facts.playoffs.series) {
      if (!teams.has(series.highTeamId) || !teams.has(series.lowTeamId)) {
        context.addIssue({
          code: 'custom',
          path: ['playoffs', 'series'],
          message: `series ${series.seriesId} references an unknown team`,
        });
      }
    }
  });
export type FullCourtHistorySeasonFacts = z.infer<typeof fullCourtHistorySeasonFactsSchema>;

export const fullCourtHistoryRecordSchema = z
  .object({
    schemaVersion: z.literal(FULL_COURT_HISTORY_SCHEMA_VERSION),
    runId: idSchema,
    completedAtIso: z.iso.datetime(),
    draft: fullCourtDraftStateSchema,
    teamId: z.string().min(1),
    teamName: z.string().min(1),
    coaching: fullCourtCoachingPlanSchema,
    regularSeason: z.object({
      wins: z.number().int().nonnegative(),
      losses: z.number().int().nonnegative(),
      pointDifferential: z.number().int(),
    }),
    bench: fullCourtHistoryBenchSchema,
    seasonFacts: fullCourtHistorySeasonFactsSchema,
    playoffs: z.object({
      status: z.enum(['champion', 'eliminated', 'not-qualified']),
      championTeamId: z.string().min(1),
      championName: z.string().min(1),
      seriesWon: z.number().int().min(0).max(NBA_PLAYOFF_ROUNDS),
      eliminatedRound: z.number().int().min(1).max(NBA_PLAYOFF_ROUNDS).nullable(),
    }),
    achievements: z.array(fullCourtAchievementIdSchema).max(FULL_COURT_ACHIEVEMENT_IDS.length),
    /** Evidence must describe a recorded achievement; profile reveals reuse it. */
    achievementEvidence: z
      .partialRecord(fullCourtAchievementIdSchema, z.string().min(1).max(250))
      .optional(),
  })
  .superRefine((record, context) => {
    if (record.draft.runId !== record.runId || record.draft.stage !== 'complete') {
      context.addIssue({
        code: 'custom',
        path: ['draft'],
        message: 'History requires the confirmed draft for this run',
      });
    }
    const archivedTeam = record.seasonFacts.teams.find((team) => team.teamId === record.teamId);
    if (archivedTeam === undefined || archivedTeam.displayName !== record.teamName) {
      context.addIssue({
        code: 'custom',
        path: ['teamId'],
        message: 'History requires the archived user team',
      });
    }
    if (
      record.regularSeason.wins + record.regularSeason.losses !==
      NBA_REGULAR_SEASON_GAMES_PER_TEAM
    ) {
      context.addIssue({
        code: 'custom',
        path: ['regularSeason'],
        message: 'History requires every regular-season result',
      });
    }
    const { playoffs } = record;
    const validFinish =
      playoffs.status === 'champion'
        ? playoffs.championTeamId === record.teamId &&
          playoffs.seriesWon === NBA_PLAYOFF_ROUNDS &&
          playoffs.eliminatedRound === null
        : playoffs.championTeamId !== record.teamId &&
          (playoffs.status === 'eliminated'
            ? playoffs.eliminatedRound === playoffs.seriesWon + 1
            : playoffs.eliminatedRound === null && playoffs.seriesWon === 0);
    if (!validFinish)
      context.addIssue({
        code: 'custom',
        path: ['playoffs'],
        message: 'Playoff history must agree with the bracket finish',
      });
    if (playoffs.championTeamId !== record.seasonFacts.playoffs.championTeamId) {
      context.addIssue({
        code: 'custom',
        path: ['playoffs', 'championTeamId'],
        message: 'Playoff history must agree with the archived bracket',
      });
    }
    if (new Set(record.achievements).size !== record.achievements.length) {
      context.addIssue({
        code: 'custom',
        path: ['achievements'],
        message: 'History achievements must be unique',
      });
    }
    for (const id of Object.keys(record.achievementEvidence ?? {})) {
      if (!record.achievements.includes(id as (typeof record.achievements)[number])) {
        context.addIssue({
          code: 'custom',
          path: ['achievementEvidence', id],
          message: 'Achievement evidence requires the matching achievement',
        });
      }
    }
  });
export type FullCourtHistoryRecord = z.infer<typeof fullCourtHistoryRecordSchema>;

/** Kept for callers that still narrow archived playoff rows independently. */
export type FullCourtHistoryPlayoffScore = FullCourtPlayoffScore;
