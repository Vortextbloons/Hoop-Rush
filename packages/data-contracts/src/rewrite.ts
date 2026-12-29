import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { eraIdSchema, franchiseIdSchema, seasonKeySchema, seedSchema } from './ids.ts';
import { seasonDraftCandidateSchema } from './season-draft-catalog.ts';

export const REWRITE_RUN_SCHEMA_VERSION = 1;
export const REWRITE_WORKER_WIRE_SCHEMA_VERSION = 1;

const idString = z.string().min(1).max(64);
const int = z.number().int();
const nonnegativeInt = z.number().int().nonnegative();
const isoDateTime = z.string().min(1).max(64);

export const REWRITE_SCENARIO_IDS = [
  '1985-86-celtics',
  '1995-96-bulls',
  '2003-04-pistons',
  '2010-11-mavericks',
  '2015-16-warriors',
  '2017-18-cavaliers',
  '2023-24-spurs',
] as const;
export const rewriteScenarioIdSchema = z.enum(REWRITE_SCENARIO_IDS);
export type RewriteScenarioId = z.infer<typeof rewriteScenarioIdSchema>;

export const REWRITE_SYSTEM_IDS = [
  'inside-out',
  'triangle',
  'defense-first',
  'read-and-react',
  'pace-and-space',
  'modern-development',
] as const;
export const rewriteSystemIdSchema = z.enum(REWRITE_SYSTEM_IDS);
export type RewriteSystemId = z.infer<typeof rewriteSystemIdSchema>;

export interface RewriteSystemDefinition {
  readonly id: RewriteSystemId;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
}

export const REWRITE_SYSTEMS: readonly RewriteSystemDefinition[] = [
  {
    id: 'inside-out',
    name: 'Inside-Out',
    tagline: 'Feed the post, play off the kick-out',
    description:
      'Runs sets through interior anchors and crashes the glass; identity fits frontcourt-first rosters.',
  },
  {
    id: 'triangle',
    name: 'Triangle',
    tagline: 'Read, react, and pass out of congestion',
    description:
      'Motion-heavy sets built on spacing reads and cutting; rewards patience and playbook mastery.',
  },
  {
    id: 'defense-first',
    name: 'Defense-First',
    tagline: 'Win the possession battle first',
    description:
      'Help defense, rim protection, and pressure set the tone; offense leans on second chances.',
  },
  {
    id: 'read-and-react',
    name: 'Read-and-React',
    tagline: 'Attack the closeout, keep it simple',
    description: 'Pace with penetration reads; fewer canned sets, more advantage creation.',
  },
  {
    id: 'pace-and-space',
    name: 'Pace-and-Space',
    tagline: 'Push pace and flood the perimeter',
    description:
      'Fast, three-point-heavy offense built around shooting gravity and early-clock pulls.',
  },
  {
    id: 'modern-development',
    name: 'Modern Development',
    tagline: 'Develop the young core while you compete',
    description:
      'Balanced modern scheme with a standing development focus for a chosen young player.',
  },
];

export const rewriteEmphasisSchema = z.enum([
  'balanced',
  'deny-top-shooter',
  'pack-paint',
  'pressure-ballhandler',
]);
export type RewriteEmphasis = z.infer<typeof rewriteEmphasisSchema>;

export const rewriteFocusSchema = z.enum(['shooting', 'conditioning', 'film', 'recovery']);
export type RewriteFocus = z.infer<typeof rewriteFocusSchema>;

export const rewriteTierSchema = z.enum(['star', 'rotation', 'bench']);
export type RewriteTier = z.infer<typeof rewriteTierSchema>;

export const rewriteFidelityGradeSchema = z.enum(['fell-short', 'matched', 'rewrote']);
export type RewriteFidelityGrade = z.infer<typeof rewriteFidelityGradeSchema>;

export const rewritePlayoffFinishSchema = z.enum([
  'missed',
  'first-round',
  'semifinals',
  'conference-finals',
  'finals',
  'champion',
]);
export type RewritePlayoffFinish = z.infer<typeof rewritePlayoffFinishSchema>;

export const rewritePlayerSchema = seasonDraftCandidateSchema.extend({
  age: z.number().int().min(18).max(45),
  isRookie: z.boolean(),
});
export type RewritePlayer = z.infer<typeof rewritePlayerSchema>;

export const rewriteTeamColorsSchema = z.object({
  primary: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .max(7),
  secondary: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .max(7),
});
export type RewriteTeamColors = z.infer<typeof rewriteTeamColorsSchema>;

export const rewriteTeamRealStatsSchema = z.object({
  pace: z.number().min(0).max(200),
  offRtg: z.number().min(0).max(200),
  defRtg: z.number().min(0).max(200),
  netRtg: z.number().min(-100).max(100),
  benchScoring: z.number().min(0).max(100),
  homeWins: nonnegativeInt,
  homeLosses: nonnegativeInt,
  awayWins: nonnegativeInt,
  awayLosses: nonnegativeInt,
});
export type RewriteTeamRealStats = z.infer<typeof rewriteTeamRealStatsSchema>;

export const rewriteLeagueTeamSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(96),
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  colors: rewriteTeamColorsSchema,
  realWins: nonnegativeInt,
  realLosses: nonnegativeInt,
  realWinPct: z.number().min(0).max(1),
  realStats: rewriteTeamRealStatsSchema,
  roster: z.array(rewritePlayerSchema).min(5).max(20),
});
export type RewriteLeagueTeam = z.infer<typeof rewriteLeagueTeamSchema>;
/** Short alias for a league team in a Rewrite scenario. */
export type RewriteTeam = RewriteLeagueTeam;

export const rewriteScenarioSchema = z.object({
  id: rewriteScenarioIdSchema,
  seasonKey: seasonKeySchema,
  eraId: eraIdSchema,
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  city: z.string().min(1).max(64),
  abbreviation: z.string().min(1).max(8),
  colors: rewriteTeamColorsSchema,
  conference: z.enum(['east', 'west']),
  characterName: z.string().min(1).max(96),
  characterNote: z.string().min(1).max(256),
  coachName: z.string().min(1).max(96),
  nativeSystem: rewriteSystemIdSchema,
  coachSystemLabel: z.string().min(1).max(128),
  directiveTitle: z.string().min(1).max(128),
  directiveDescription: z.string().min(1).max(512),
  benchmarkSummary: z.string().min(1).max(512),
  realWins: nonnegativeInt,
  realLosses: nonnegativeInt,
  realPlayoffWins: nonnegativeInt,
  realPlayoffLosses: nonnegativeInt,
  realPlayoffPointDifferential: int,
  realPlayoffFinish: rewritePlayoffFinishSchema,
  realChampion: z.boolean(),
  firstRoundBestOf: z.union([z.literal(5), z.literal(7)]),
  seasonLeaguePace: z.number().min(70).max(130),
  realStar: z.object({
    playerId: idString,
    displayName: z.string().min(1).max(96),
    ppg: z.number().min(0).max(80),
    rpg: z.number().min(0).max(40),
    apg: z.number().min(0).max(30),
  }),
  fidelityMarginWins: nonnegativeInt.default(3),
  teams: z.array(rewriteLeagueTeamSchema).min(2).max(30),
});
export type RewriteScenario = z.infer<typeof rewriteScenarioSchema>;

export const rewriteCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  catalogVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  scenarios: z.array(rewriteScenarioSchema).length(7),
});
export type RewriteCatalog = z.infer<typeof rewriteCatalogSchema>;

const sliderSchema = z.number().int().min(0).max(4);

export const rewriteGameplanSchema = z.object({
  pace: sliderSchema,
  helpDefense: sliderSchema,
  crashBoards: sliderSchema,
  runSets: sliderSchema,
  defensiveAggression: sliderSchema,
});
export type RewriteGameplan = z.infer<typeof rewriteGameplanSchema>;

export const REWRITE_DEFAULT_GAMEPLAN: RewriteGameplan = {
  pace: 2,
  helpDefense: 2,
  crashBoards: 2,
  runSets: 2,
  defensiveAggression: 2,
};

export const rewriteCoachingSchema = z.object({
  systemId: rewriteSystemIdSchema,
  gameplan: rewriteGameplanSchema,
  defaultEmphasis: rewriteEmphasisSchema,
  trainingFocus: rewriteFocusSchema,
  developmentPlayerId: idString.nullable(),
  tiers: z.record(idString, rewriteTierSchema),
  /** Optional per-player target minutes (0..40). Unlocked players absorb the remainder to 240. */
  minuteTargets: z.record(idString, z.number().int().min(0).max(40)).optional(),
});
export type RewriteCoaching = z.infer<typeof rewriteCoachingSchema>;

export const rewritePlayerBoxSchema = z.object({
  playerId: idString,
  started: z.boolean(),
  seconds: nonnegativeInt,
  points: nonnegativeInt,
  rebounds: nonnegativeInt,
  offRebounds: nonnegativeInt,
  assists: nonnegativeInt,
  steals: nonnegativeInt,
  blocks: nonnegativeInt,
  turnovers: nonnegativeInt,
  fouls: nonnegativeInt,
  fgm: nonnegativeInt,
  fga: nonnegativeInt,
  tpm: nonnegativeInt,
  tpa: nonnegativeInt,
  ftm: nonnegativeInt,
  fta: nonnegativeInt,
});
export type RewritePlayerBox = z.infer<typeof rewritePlayerBoxSchema>;

export const rewriteTeamGameBoxSchema = z.object({
  teamId: idString,
  displayName: z.string().min(1).max(96),
  points: nonnegativeInt,
  quarters: z.array(z.number().int().nonnegative()).max(12),
  players: z.array(rewritePlayerBoxSchema).max(24),
});
export type RewriteTeamGameBox = z.infer<typeof rewriteTeamGameBoxSchema>;

function teamBoxIssues(
  context: z.core.$RefinementCtx,
  path: 'home' | 'away',
  box: z.infer<typeof rewriteTeamGameBoxSchema>,
  teamId: string,
  points: number,
): void {
  if (box.teamId !== teamId) {
    addIssue(context, [path, 'teamId'], 'team box id must match the game team id');
  }
  if (box.points !== points) {
    addIssue(context, [path, 'points'], 'team box points must match the game score');
  }
  const playerPoints = box.players.reduce((sum, player) => sum + player.points, 0);
  if (box.players.length > 0 && playerPoints !== box.points) {
    addIssue(context, [path, 'players'], 'player points must sum to team points');
  }
  if (box.quarters.length > 0) {
    const quarterPoints = box.quarters.reduce((sum, quarter) => sum + quarter, 0);
    if (quarterPoints !== box.points) {
      addIssue(context, [path, 'quarters'], 'quarter points must sum to team points');
    }
  }
}

export const rewriteGameResultSchema = z
  .object({
    gameId: z.string().min(1).max(80),
    phase: z.enum(['regular', 'playoff']),
    slot: int.min(0).max(82),
    round: int.min(1).max(4).nullable(),
    seriesId: idString.nullable(),
    gameOrdinal: int.min(1).nullable(),
    dayOffset: nonnegativeInt,
    homeTeamId: idString,
    awayTeamId: idString,
    homePoints: nonnegativeInt,
    awayPoints: nonnegativeInt,
    overtimePeriods: nonnegativeInt,
    largestDeficit: z.object({
      home: nonnegativeInt,
      away: nonnegativeInt,
    }),
    home: rewriteTeamGameBoxSchema,
    away: rewriteTeamGameBoxSchema,
  })
  .superRefine((game, context) => {
    if (game.homeTeamId === game.awayTeamId) {
      addIssue(context, ['awayTeamId'], 'home and away teams must differ');
    }
    if (game.homePoints === game.awayPoints) {
      addIssue(context, ['awayPoints'], 'a played game cannot end tied');
    }
    if (game.phase === 'regular') {
      if (game.slot < 1 || game.slot > 82) {
        addIssue(context, ['slot'], 'regular season slot must be 1..82');
      }
      if (game.round !== null) addIssue(context, ['round'], 'regular season round must be null');
      if (game.seriesId !== null) {
        addIssue(context, ['seriesId'], 'regular season series must be null');
      }
      if (game.gameOrdinal !== null) {
        addIssue(context, ['gameOrdinal'], 'regular season ordinal must be null');
      }
    } else {
      if (game.slot !== 0) addIssue(context, ['slot'], 'playoff slot must be 0');
      if (game.round === null) addIssue(context, ['round'], 'playoff round is required');
      if (game.seriesId === null) addIssue(context, ['seriesId'], 'playoff series is required');
      if (game.gameOrdinal === null) {
        addIssue(context, ['gameOrdinal'], 'playoff ordinal is required');
      }
    }
    teamBoxIssues(context, 'home', game.home, game.homeTeamId, game.homePoints);
    teamBoxIssues(context, 'away', game.away, game.awayTeamId, game.awayPoints);
  });
export type RewriteGameResult = z.infer<typeof rewriteGameResultSchema>;

export const rewritePlayerHealthSchema = z.object({
  playerId: idString,
  fatigue: z.number().min(0).max(100),
  injuryGamesRemaining: nonnegativeInt.max(60),
  injuryLabel: z.string().min(1).max(64).nullable(),
  gamesMissed: nonnegativeInt,
  totalMinutes: z.number().min(0),
  gamesPlayed: nonnegativeInt,
});
export type RewritePlayerHealth = z.infer<typeof rewritePlayerHealthSchema>;

export const rewriteTeamHealthSchema = z.object({
  teamId: idString,
  players: z.record(idString, rewritePlayerHealthSchema),
  trainingLoad: z.number().min(0).max(100),
});
export type RewriteTeamHealth = z.infer<typeof rewriteTeamHealthSchema>;

export const rewriteSeriesGameSchema = z.object({
  gameId: z.string().min(1).max(80),
  gameOrdinal: int.min(1),
  homeTeamId: idString,
  awayTeamId: idString,
  dayOffset: nonnegativeInt,
  homePoints: nonnegativeInt,
  awayPoints: nonnegativeInt,
  winnerTeamId: idString,
});
export type RewriteSeriesGame = z.infer<typeof rewriteSeriesGameSchema>;

export const rewritePlayoffSeriesSchema = z
  .object({
    seriesId: idString,
    round: int.min(1).max(4),
    seriesSlot: int.min(0).max(3),
    highSeed: int.min(1).max(15),
    lowSeed: int.min(1).max(15),
    highTeamId: idString,
    lowTeamId: idString,
    games: z.array(rewriteSeriesGameSchema).max(7),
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
export type RewritePlayoffSeries = z.infer<typeof rewritePlayoffSeriesSchema>;

export const rewritePlayoffStateSchema = z.object({
  series: z.array(rewritePlayoffSeriesSchema).max(15),
  championTeamId: idString.nullable(),
  userFinish: rewritePlayoffFinishSchema.nullable(),
});
export type RewritePlayoffState = z.infer<typeof rewritePlayoffStateSchema>;

export const rewriteRunStateSchema = z
  .object({
    schemaVersion: z.literal(REWRITE_RUN_SCHEMA_VERSION),
    runId: idString,
    runSeed: seedSchema,
    scenarioId: rewriteScenarioIdSchema,
    status: z.enum(['active', 'completed']),
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
    completedAtIso: isoDateTime.nullable(),
    coaching: rewriteCoachingSchema,
    identityFit: z.number().min(0).max(100),
    playbookMastery: z.number().min(0).max(100),
    completedRegularSlots: nonnegativeInt.max(82),
    games: z.array(rewriteGameResultSchema),
    health: z.record(idString, rewriteTeamHealthSchema),
    playoffs: rewritePlayoffStateSchema,
    emphasisOverride: z
      .object({
        gameId: z.string().min(1).max(80),
        emphasis: rewriteEmphasisSchema,
      })
      .nullable(),
  })
  .superRefine((state, context) => {
    const gameIds = new Set<string>();
    for (const [index, game] of state.games.entries()) {
      if (gameIds.has(game.gameId)) {
        addIssue(context, ['games', index, 'gameId'], 'game ids must be unique');
      }
      gameIds.add(game.gameId);
    }
    for (const [teamId, teamHealth] of Object.entries(state.health)) {
      if (teamHealth.teamId !== teamId) {
        addIssue(context, ['health', teamId, 'teamId'], 'team health id must match its key');
      }
      for (const [playerId, playerHealth] of Object.entries(teamHealth.players)) {
        if (playerHealth.playerId !== playerId) {
          addIssue(
            context,
            ['health', teamId, 'players', playerId, 'playerId'],
            'player health id must match its key',
          );
        }
      }
    }
  });
export type RewriteRunState = z.infer<typeof rewriteRunStateSchema>;
